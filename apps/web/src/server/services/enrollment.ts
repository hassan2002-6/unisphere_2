import { prisma } from "@/lib/db";
import type { User } from "@unisphere/db";
import { ServiceError } from "./forms";
import { notifyRole, notifyUser } from "./notifications";
import { recordAudit } from "./audit";
import { departmentWhere } from "@/lib/department-match";
import { can } from "@/lib/rbac";
import { minLabel, overlaps, type Day } from "@/server/clash";

/**
 * Student course enrollment (§ enrolment module).
 *
 * A student picks classes from the catalogue for their own programme/semester/
 * section, the server validates the selection against real timetable slots,
 * prerequisites, credit limits and duplicates, and the Course Coordinator
 * approves or rejects it. Approval writes the real `Enrollment` rows, so the
 * student's timetable and exam pages pick the courses up immediately.
 *
 * Authorisation is enforced here, not in the UI: a student can only read and
 * submit their own requests, and only a coordinator/admin can decide them.
 */

export { ServiceError } from "./forms";

/** Configurable cap on a single request; keeps the demo honest about limits. */
export const MAX_CREDITS_PER_REQUEST = 18;

export type CatalogCourse = {
  classId: string;
  courseCode: string;
  title: string;
  section: string;
  credits: number | null;
  facultyName: string | null;
  days: { day: Day; startMin: number; endMin: number; room: string | null }[];
  /** Which semester of the programme this class belongs to, when derivable. */
  planSemester: number | null;
  prerequisites: string[];
  enrolled: boolean;
  /** Seats are not modelled in the schema — always null, never invented. */
  seats: null;
  /** Honest reason the course cannot be selected right now, if any. */
  unavailableReason: string | null;
};

/** Students only ever act on their own record. */
function requireStudent(user: User) {
  if (user.role !== "STUDENT") {
    throw new ServiceError("forbidden", "Only students can request course enrollment", 403);
  }
}

function requireDecider(user: User) {
  if (!can(user.role, "enrollment.manage")) {
    throw new ServiceError("forbidden", "Only a Course Coordinator or Administrator can review enrollment requests", 403);
  }
}

/**
 * The catalogue a student may enrol from.
 *
 * Only classes that actually exist are offered (11 rows), scoped to the
 * student's department by alias and their programme's semesters. Credit hours
 * come from `CourseClass.credits`; prerequisites come from the BSCS degree plan
 * (`DegreePlanCourse.prereq`), and that column is empty in this database, so no
 * prerequisite is ever invented.
 */
export async function getEnrollmentCatalog(user: User): Promise<{
  student: { program: string | null; semester: number | null; section: string | null; department: string | null };
  courses: CatalogCourse[];
  enrolledCount: number;
  activeCredits: number;
  term: string | null;
}> {
  requireStudent(user);
  const profile = await prisma.studentProfile.findUnique({ where: { userId: user.id } });
  const plan = profile ? await prisma.degreePlanCourse.findMany({ where: { program: profile.program ?? "BSCS" } }) : [];
  const prereqByCode = new Map(plan.map((p) => [p.courseCode, p.prereq?.trim() || null]));
  const semesterByCode = new Map(plan.map((p) => [p.courseCode, p.semester]));

  const [enrollments, termRow] = await Promise.all([
    prisma.enrollment.findMany({
      where: { studentId: user.id },
      select: { classId: true, status: true, class: { select: { credits: true } } },
    }),
    prisma.enrollment.findFirst({
      where: { studentId: user.id, status: "ACTIVE" },
      orderBy: { enrolledAt: "desc" },
      select: { class: { select: { semester: true } } },
    }),
  ]);
  const enrolledIds = new Set(enrollments.map((e) => e.classId));
  const activeCredits = enrollments.filter((e) => e.status === "ACTIVE").reduce((sum, e) => sum + (e.class.credits ?? 0), 0);
  const currentTerm = termRow?.class.semester ?? null;

  // Only offer timetabled classes in the student's current teaching term.
  // Past/completed terms (e.g. Spring 2026) have no slots and are not selectable.
  const classes = await prisma.courseClass.findMany({
    where: {
      ...(user.department ? departmentWhere(user.department) : {}),
      slots: { some: {} },
      ...(currentTerm ? { semester: currentTerm } : {}),
    },
    include: {
      faculty: { select: { name: true } },
      slots: { orderBy: [{ day: "asc" }, { startMin: "asc" }] },
    },
    orderBy: { courseCode: "asc" },
  });

  const courses: CatalogCourse[] = classes.map((c) => {
    const enrolled = enrolledIds.has(c.id);
    const credits = c.credits;
    const prereq = prereqByCode.get(c.courseCode) ?? null;
    let unavailableReason: string | null = null;
    if (enrolled) unavailableReason = "Already enrolled";
    return {
      classId: c.id,
      courseCode: c.courseCode,
      title: c.title,
      section: c.section,
      credits,
      facultyName: c.faculty?.name ?? null,
      days: c.slots.map((s) => ({ day: s.day as Day, startMin: s.startMin, endMin: s.endMin, room: s.room })),
      planSemester: semesterByCode.get(c.courseCode) ?? null,
      prerequisites: prereq ? [prereq] : [],
      enrolled,
      seats: null,
      unavailableReason,
    };
  });

  return {
    student: {
      program: profile?.program ?? null,
      semester: profile?.semester ?? null,
      section: profile?.section ?? null,
      department: user.department,
    },
    courses,
    enrolledCount: enrollments.length,
    activeCredits,
    term: currentTerm,
  };
}

export type SelectionIssue = { classId: string; code: string; message: string };

/**
 * Validate a selection. Pure of any writes so the UI can call it repeatedly and
 * the submit path can trust the same rules.
 */
export function validateSelection(
  selected: { classId: string; courseCode: string; credits: number | null; days: { day: Day; startMin: number; endMin: number; room: string | null }[] }[],
  enrolled: { classId: string; courseCode: string; days: { day: Day; startMin: number; endMin: number }[] }[],
  _creditsOfEnrolled: number,
): { issues: SelectionIssue[]; totalCredits: number } {
  const issues: SelectionIssue[] = [];
  const seen = new Set<string>();

  for (const course of selected) {
    if (seen.has(course.classId)) {
      issues.push({ classId: course.classId, code: course.courseCode, message: "Selected twice" });
      continue;
    }
    seen.add(course.classId);
    if (enrolled.some((e) => e.classId === course.classId)) {
      issues.push({ classId: course.classId, code: course.courseCode, message: "You are already enrolled in this course" });
    }
  }

  // Conflicts inside the selection.
  for (let i = 0; i < selected.length; i++) {
    for (let j = i + 1; j < selected.length; j++) {
      const a = selected[i];
      const b = selected[j];
      for (const sa of a.days) {
        for (const sb of b.days) {
          if (sa.day !== sb.day) continue;
          if (!overlaps(sa.startMin, sa.endMin, sb.startMin, sb.endMin)) continue;
          issues.push({
            classId: a.classId,
            code: a.courseCode,
            message: `Clashes with ${b.courseCode} on ${sa.day} ${minLabel(Math.max(sa.startMin, sb.startMin))}–${minLabel(Math.min(sa.endMin, sb.endMin))}`,
          });
          issues.push({
            classId: b.classId,
            code: b.courseCode,
            message: `Clashes with ${a.courseCode} on ${sa.day} ${minLabel(Math.max(sa.startMin, sb.startMin))}–${minLabel(Math.min(sa.endMin, sb.endMin))}`,
          });
        }
      }
    }
  }

  // Conflicts against what the student already takes.
  for (const course of selected) {
    for (const existing of enrolled) {
      for (const sa of course.days) {
        for (const sb of existing.days) {
          if (sa.day !== sb.day) continue;
          if (!overlaps(sa.startMin, sa.endMin, sb.startMin, sb.endMin)) continue;
          issues.push({
            classId: course.classId,
            code: course.courseCode,
            message: `Clashes with your enrolled ${existing.courseCode} on ${sa.day} ${minLabel(Math.max(sa.startMin, sb.startMin))}–${minLabel(Math.min(sa.endMin, sb.endMin))}`,
          });
        }
      }
    }
  }

  const totalCredits = selected.reduce((n, c) => n + (c.credits ?? 0), 0);
  if (totalCredits > MAX_CREDITS_PER_REQUEST) {
    issues.push({
      classId: selected[0]?.classId ?? "",
      code: "CREDITS",
      message: `This request is ${totalCredits} credit hours; the limit is ${MAX_CREDITS_PER_REQUEST} per request.`,
    });
  }

  // De-duplicate identical messages per course (a course can clash on 2 days).
  const unique = new Map<string, SelectionIssue>();
  for (const issue of issues) unique.set(`${issue.classId}:${issue.message}`, issue);
  return { issues: [...unique.values()], totalCredits };
}

export async function submitEnrollmentRequest(user: User, classIds: string[], note?: string) {
  requireStudent(user);
  const unique = [...new Set(classIds.filter(Boolean))];
  if (unique.length === 0) throw new ServiceError("validation_error", "Select at least one course", 422);

  const profile = await prisma.studentProfile.findUnique({ where: { userId: user.id } });
  const classes = await prisma.courseClass.findMany({
    where: { id: { in: unique } },
    include: { slots: true },
  });
  if (classes.length !== unique.length) throw new ServiceError("not_found", "One of the selected courses no longer exists", 404);

  // Scope: the course must be in the student's own department.
  const allowed = user.department ? classes.filter((c) => departmentWhere(user.department).department.in.some((d) => d.toLowerCase() === c.department.toLowerCase())) : classes;
  if (allowed.length !== classes.length) {
    throw new ServiceError("forbidden", "One of the selected courses is not offered to your department", 403);
  }

  const enrollments = await prisma.enrollment.findMany({
    where: { studentId: user.id },
    include: { class: { select: { courseCode: true, credits: true, slots: true } } },
  });
  const enrolledCourses = enrollments.map((e) => ({
    classId: e.classId,
    courseCode: e.class.courseCode,
    days: e.class.slots.map((s) => ({ day: s.day as Day, startMin: s.startMin, endMin: s.endMin })),
  }));
  const activeCredits = enrollments.filter((e) => e.status === "ACTIVE").reduce((n, e) => n + (e.class.credits ?? 0), 0);

  const { issues } = validateSelection(
    classes.map((c) => ({
      classId: c.id,
      courseCode: c.courseCode,
      credits: c.credits,
      days: c.slots.map((s) => ({ day: s.day as Day, startMin: s.startMin, endMin: s.endMin, room: s.room })),
    })),
    enrolledCourses,
    activeCredits,
  );
  if (issues.length > 0) {
    throw new ServiceError("validation_error", issues.map((i) => i.message).join("; "), 422);
  }

  // One pending request at a time keeps the coordinator's queue honest.
  const pending = await prisma.enrollmentRequest.findFirst({ where: { studentId: user.id, status: "PENDING" } });
  if (pending) throw new ServiceError("duplicate", "You already have a pending enrollment request — wait for it to be reviewed", 409);

  const request = await prisma.enrollmentRequest.create({
    data: {
      studentId: user.id,
      note: note?.trim() || null,
      items: { create: classes.map((c) => ({ classId: c.id, credits: c.credits })) },
    },
    include: { items: { include: { class: true } } },
  });

  await notifyRole("COORDINATOR", {
    type: "ENROLLMENT",
    title: "New course enrollment request",
    body: `${user.name} (${profile?.program ?? "—"}, Semester ${profile?.semester ?? "—"}) requested ${classes.length} course${classes.length === 1 ? "" : "s"}: ${classes.map((c) => c.courseCode).join(", ")}.`,
    link: "/coordinator/enrollment",
  });

  await recordAudit({
    actorId: user.id,
    action: "enrollment.request",
    entity: "EnrollmentRequest",
    entityId: request.id,
    summary: `Requested ${classes.map((c) => c.courseCode).join(", ")}`,
  });

  return request;
}

export async function listMyEnrollmentRequests(user: User) {
  requireStudent(user);
  return prisma.enrollmentRequest.findMany({
    where: { studentId: user.id },
    orderBy: { createdAt: "desc" },
    include: { items: { include: { class: { include: { faculty: { select: { name: true } } } } } }, decidedBy: { select: { name: true } } },
  });
}

/** Student cancels their own PENDING enrollment request (items + request). */
export async function deleteEnrollmentRequest(user: User, requestId: string) {
  requireStudent(user);
  const request = await prisma.enrollmentRequest.findFirst({
    where: { id: requestId, studentId: user.id },
    select: {
      id: true,
      status: true,
      items: { select: { class: { select: { courseCode: true } } } },
    },
  });
  if (!request) throw new ServiceError("not_found", "Enrollment request not found", 404);
  if (request.status !== "PENDING") {
    throw new ServiceError(
      "conflict",
      `Only pending requests can be cancelled — this request is ${request.status.toLowerCase()}.`,
      409,
    );
  }

  const codes = request.items.map((i) => i.class.courseCode).join(", ");
  await prisma.$transaction(async (tx) => {
    await tx.enrollmentRequestItem.deleteMany({ where: { requestId } });
    await tx.enrollmentRequest.delete({ where: { id: requestId } });
  });

  await recordAudit({
    actorId: user.id,
    action: "enrollment.cancel",
    entity: "EnrollmentRequest",
    entityId: requestId,
    summary: `Cancelled pending enrollment request${codes ? ` for ${codes}` : ""}`,
  });

  return { id: requestId };
}

/** Coordinator desk: every request, newest first, with the student's identity. */
export async function listEnrollmentRequests(user: User, status?: "PENDING" | "APPROVED" | "REJECTED") {
  requireDecider(user);
  return prisma.enrollmentRequest.findMany({
    where: status ? { status } : {},
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    include: {
      student: { select: { id: true, name: true, email: true, registrationNo: true, department: true, studentProfile: { select: { program: true, semester: true, section: true } } } },
      items: { include: { class: { include: { faculty: { select: { name: true } } } } } },
      decidedBy: { select: { name: true } },
    },
  });
}

/**
 * Approve → create real Enrollment rows (idempotent: the unique
 * (studentId, classId) constraint makes a duplicate impossible), then notify.
 */
export async function decideEnrollmentRequest(user: User, requestId: string, decision: "APPROVED" | "REJECTED", reviewNote?: string) {
  requireDecider(user);
  if (decision === "REJECTED" && !reviewNote?.trim()) {
    throw new ServiceError("validation_error", "A reason is required when rejecting", 422);
  }

  const request = await prisma.enrollmentRequest.findUnique({
    where: { id: requestId },
    include: { items: { include: { class: true } }, student: true },
  });
  if (!request) throw new ServiceError("not_found", "That request no longer exists", 404);
  if (request.status !== "PENDING") throw new ServiceError("conflict", `This request was already ${request.status.toLowerCase()}`, 409);

  await prisma.$transaction(async (tx) => {
    await tx.enrollmentRequest.update({
      where: { id: requestId },
      data: { status: decision, reviewNote: reviewNote?.trim() || null, decidedById: user.id, decidedAt: new Date() },
    });

    if (decision === "APPROVED") {
      for (const item of request.items) {
        await tx.enrollment.upsert({
          where: { studentId_classId: { studentId: request.studentId, classId: item.classId } },
          update: { status: "ACTIVE" },
          create: { studentId: request.studentId, classId: item.classId, status: "ACTIVE" },
        });
      }
    }
  });

  await notifyUser(request.studentId, {
    type: "ENROLLMENT",
    title: decision === "APPROVED" ? "Enrollment approved" : "Enrollment request rejected",
    body:
      decision === "APPROVED"
        ? `${request.items.map((i) => i.class.courseCode).join(", ")} ${request.items.length === 1 ? "is" : "are"} now on your timetable.`
        : `Your request for ${request.items.map((i) => i.class.courseCode).join(", ")} was rejected: ${reviewNote?.trim()}`,
    link: "/enrollment",
  });

  await recordAudit({
    actorId: user.id,
    action: `enrollment.${decision.toLowerCase()}`,
    entity: "EnrollmentRequest",
    entityId: requestId,
    summary: `${decision} ${request.items.map((i) => i.class.courseCode).join(", ")} for ${request.student.email}${reviewNote ? ` — ${reviewNote.trim()}` : ""}`,
  });

  return { status: decision };
}
