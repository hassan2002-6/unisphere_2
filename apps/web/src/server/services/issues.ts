import { prisma } from "@/lib/db";
import type { IssueKind, IssueStatus, Role, User } from "@unisphere/db";
import {
  ISSUE_KIND_LABELS,
  canTransition,
  isCorrectableField,
  issueReference,
  mayDecide,
  requiresResolutionNote,
  validateNewIssue,
  validateNote,
  type CorrectableField,
} from "@/lib/issue-policy";
import { COORDINATION_OFFICE_DEPARTMENT, isCoordinationOffice } from "@/lib/timetable-scope";
import { notifyUser } from "./notifications";
import { recordAudit } from "./audit";
import { ServiceError } from "./forms";

/**
 * Student issues → Course Coordinator resolution (demo phase 3).
 *
 * A student raises an academic/administrative issue; it is routed to the
 * coordinator who owns their section (or their department, or the coordination
 * office). The coordinator reviews it with the student record in front of them,
 * may correct the permitted profile fields, and closes it with a resolution
 * note. Every step is notified and audited; official grades/fees/identity are
 * never editable here (they use the correction-approval workflow).
 */

export { ServiceError } from "./forms";
export {
  CORRECTABLE_FIELDS,
  CORRECTABLE_FIELD_LABELS,
  ISSUE_KINDS,
  ISSUE_KIND_LABELS,
  ISSUE_STATUSES,
  ISSUE_STATUS_LABELS,
  canTransition,
  isCorrectableField,
  isTerminal,
  mayDecide,
  requiresResolutionNote,
  suggestedField,
} from "@/lib/issue-policy";

const issueInclude = {
  student: {
    select: {
      id: true,
      name: true,
      email: true,
      department: true,
      registrationNo: true,
      studentProfile: { select: { program: true, batch: true, semester: true, section: true } },
    },
  },
  coordinator: { select: { id: true, name: true, email: true } },
  courseClass: { select: { id: true, courseCode: true, title: true, section: true, semester: true } },
  events: {
    orderBy: { createdAt: "asc" as const },
    include: { actor: { select: { id: true, name: true, role: true } } },
  },
} as const;

export type IssueDetail = Awaited<ReturnType<typeof getIssue>>;
export type IssueListItem = Awaited<ReturnType<typeof listIssues>>["rows"][number];

const dept = (v: string | null | undefined) => (v ?? "").trim().toLowerCase();

/** May this user see the issue? (admins all, students their own, coordinators their scope) */
export function canViewIssue(user: Pick<User, "id" | "role" | "department">, issue: { studentId: string; coordinatorId: string | null; student?: { department: string | null } | null }): boolean {
  if (user.role === "ADMIN") return true;
  if (user.role === "STUDENT") return issue.studentId === user.id;
  if (user.role === "COORDINATOR") {
    if (issue.coordinatorId === user.id) return true;
    if (isCoordinationOffice({ id: user.id, role: user.role, department: user.department })) return true;
    const studentDept = issue.student?.department ?? null;
    return !!studentDept && dept(studentDept) === dept(user.department);
  }
  return false;
}

/** The coordinator responsible for a student's section/department. */
async function resolveCoordinator(student: User): Promise<{ coordinatorId: string | null; courseClassId: string | null }> {
  // Prefer a class the student is actually enrolled in — that is the most
  // accurate routing signal and avoids arbitrary same-section classes.
  const enrolled = await prisma.enrollment.findFirst({
    where: { studentId: student.id, status: "ACTIVE", class: { coordinatorId: { not: null } } },
    orderBy: { class: { courseCode: "asc" } },
    select: { classId: true, class: { select: { coordinatorId: true } } },
  });
  if (enrolled?.class.coordinatorId) {
    return { coordinatorId: enrolled.class.coordinatorId, courseClassId: enrolled.classId };
  }

  const profile = await prisma.studentProfile.findUnique({ where: { userId: student.id } });
  if (profile?.section) {
    const classes = await prisma.courseClass.findMany({
      where: { section: profile.section, coordinatorId: { not: null } },
      orderBy: [{ courseCode: "asc" }],
      select: { coordinatorId: true, id: true, semester: true },
    });
    const sem = profile.semester !== null && profile.semester !== undefined ? String(profile.semester) : null;
    const cls = (sem ? classes.find((c) => c.semester.trim() === sem) : undefined) ?? classes[0];
    if (cls?.coordinatorId) return { coordinatorId: cls.coordinatorId, courseClassId: cls.id };
  }
  if (student.department) {
    const byDept = await prisma.user.findFirst({
      where: { role: "COORDINATOR", isActive: true, department: { equals: student.department, mode: "insensitive" } },
      orderBy: { name: "asc" },
      select: { id: true },
    });
    if (byDept) return { coordinatorId: byDept.id, courseClassId: null };
  }
  const office = await prisma.user.findFirst({
    where: { role: "COORDINATOR", isActive: true, department: COORDINATION_OFFICE_DEPARTMENT },
    select: { id: true },
  });
  const any = office ?? (await prisma.user.findFirst({ where: { role: "COORDINATOR", isActive: true }, select: { id: true } }));
  return { coordinatorId: any?.id ?? null, courseClassId: null };
}

/** ISS-<year>-<seq> — sequential within the year, retry on a race. */
async function nextIssueReference(): Promise<string> {
  const year = new Date().getFullYear();
  const prefix = `ISS-${year}-`;
  // Highest allocated suffix, not row count — deletions must not make the next
  // reference collide with an existing higher number.
  const rows = await prisma.studentIssue.findMany({
    where: { reference: { startsWith: prefix } },
    select: { reference: true },
  });
  let max = 0;
  for (const row of rows) {
    const match = /(\d+)\s*$/.exec(row.reference);
    if (match) max = Math.max(max, Number.parseInt(match[1], 10));
  }
  return issueReference(year, max + 1);
}

export async function createIssue(
  student: User,
  input: { kind: IssueKind; title: string; details: string; courseClassId?: string },
): Promise<{ id: string; reference: string }> {
  if (student.role !== "STUDENT") throw new ServiceError("forbidden", "Only students can raise an issue", 403);
  const invalid = validateNewIssue(input);
  if (invalid) throw new ServiceError("validation_error", invalid, 422);

  const { coordinatorId, courseClassId } = await resolveCoordinator(student);

  // A client-supplied classId must be a class the student can legitimately
  // reference (their own section), never an arbitrary class id.
  let linkedClassId: string | null = input.courseClassId ?? courseClassId ?? null;
  if (input.courseClassId) {
    const profile = await prisma.studentProfile.findUnique({ where: { userId: student.id } });
    const cls = await prisma.courseClass.findUnique({
      where: { id: input.courseClassId },
      select: { id: true, section: true },
    });
    if (!cls) throw new ServiceError("validation_error", "That course class does not exist", 422);
    if (profile?.section && cls.section !== profile.section) {
      throw new ServiceError("validation_error", "Choose a class from your own section", 422);
    }
    linkedClassId = cls.id;
  }

  let created: { id: string } | null = null;
  let reference = await nextIssueReference();
  for (let attempt = 0; attempt < 3 && !created; attempt++) {
    try {
      created = await prisma.studentIssue.create({
        data: {
          reference,
          studentId: student.id,
          coordinatorId,
          courseClassId: linkedClassId,
          kind: input.kind,
          title: input.title.trim(),
          details: input.details.trim(),
          events: {
            create: { actorId: student.id, kind: "STATUS", toStatus: "SUBMITTED", note: "Issue submitted" },
          },
        },
        select: { id: true },
      });
    } catch (e) {
      if (String(e).includes("Unique constraint") && attempt < 2) {
        reference = await nextIssueReference();
        continue;
      }
      throw e;
    }
  }
  if (!created) throw new ServiceError("conflict", "Could not allocate an issue reference — try again", 409);

  if (coordinatorId) {
    await notifyUser(coordinatorId, {
      type: "SYSTEM",
      title: `New student issue · ${reference}`,
      body: `${student.name} (${student.registrationNo ?? student.email}) raised “${input.title.trim()}”.`,
      link: `/coordinator/issues/${created.id}`,
    });
  }

  await recordAudit({
    actorId: student.id,
    action: "issue.create",
    entity: "StudentIssue",
    entityId: created.id,
    summary: `Raised ${reference} (${ISSUE_KIND_LABELS[input.kind]})`,
    meta: { kind: input.kind, coordinatorId },
  });

  return { id: created.id, reference };
}

/** Issues visible to the caller, newest first, with optional filters. */
export async function listIssues(
  user: User,
  opts: { status?: IssueStatus; studentId?: string; limit?: number } = {},
) {
  const where: Record<string, unknown> = {};
  if (user.role === "STUDENT") where.studentId = user.id;
  else if (user.role === "COORDINATOR" && !isCoordinationOffice(user)) {
    where.OR = [{ coordinatorId: user.id }, { student: { department: { equals: user.department ?? "__none__", mode: "insensitive" } } }];
  } else if (user.role !== "ADMIN" && user.role !== "COORDINATOR") {
    throw new ServiceError("forbidden", "Issues are visible to students, coordinators and admins", 403);
  }
  if (opts.status) where.status = opts.status;
  if (opts.studentId) where.studentId = opts.studentId;

  const rows = await prisma.studentIssue.findMany({
    where,
    orderBy: [{ status: "asc" }, { updatedAt: "desc" }],
    take: opts.limit ?? 100,
    include: {
      student: { select: { id: true, name: true, registrationNo: true, department: true } },
      coordinator: { select: { id: true, name: true } },
      courseClass: { select: { courseCode: true, section: true } },
    },
  });

  const counts = await prisma.studentIssue.groupBy({
    by: ["status"],
    where,
    _count: { _all: true },
  });
  const byStatus = Object.fromEntries(counts.map((c) => [c.status, c._count._all])) as Partial<Record<IssueStatus, number>>;

  return { rows, byStatus };
}

export async function getIssue(user: User, id: string) {
  const issue = await prisma.studentIssue.findUnique({ where: { id }, include: issueInclude });
  if (!issue) throw new ServiceError("not_found", "Issue not found", 404);
  if (!canViewIssue(user, issue)) throw new ServiceError("forbidden", "This issue is not yours", 403);
  return issue;
}

export async function addIssueNote(user: User, id: string, note: string): Promise<void> {
  const invalid = validateNote(note);
  if (invalid) throw new ServiceError("validation_error", invalid, 422);
  const text = note.trim();
  if (!text) throw new ServiceError("validation_error", "Write a note first", 422);

  const issue = await getIssue(user, id);
  const staff = mayDecide(user.role);
  if (!staff && issue.studentId !== user.id) throw new ServiceError("forbidden", "Not your issue", 403);

  await prisma.$transaction([
    prisma.studentIssueEvent.create({ data: { issueId: id, actorId: user.id, kind: "NOTE", note: text } }),
    // A student answering a question automatically moves the issue back to review.
    ...(issue.status === "WAITING_INFO" && !staff
      ? [
          prisma.studentIssue.update({
            where: { id },
            data: {
              status: "UNDER_REVIEW",
              events: { create: { actorId: user.id, kind: "STATUS", fromStatus: "WAITING_INFO", toStatus: "UNDER_REVIEW" } },
            },
          }),
        ]
      : []),
  ]);

  const other = staff ? issue.studentId : issue.coordinatorId;
  if (other) {
    await notifyUser(other, {
      type: "SYSTEM",
      title: `New note on ${issue.reference}`,
      body: text.slice(0, 180),
      link: staff ? `/issues/${issue.id}` : `/coordinator/issues/${issue.id}`,
    });
  }

  await recordAudit({
    actorId: user.id,
    action: "issue.note",
    entity: "StudentIssue",
    entityId: id,
    summary: `Added a note to ${issue.reference}`,
  });
}

/** Move an issue through its status machine with an explanation. */
export async function decideIssue(user: User, id: string, status: IssueStatus, note: string): Promise<void> {
  if (!mayDecide(user.role)) throw new ServiceError("forbidden", "Only the assigned Course Coordinator can decide an issue", 403);
  const issue = await getIssue(user, id);
  if (!canTransition(issue.status as IssueStatus, status)) {
    throw new ServiceError("conflict", `Cannot move “${issue.status}” to “${status}”`, 409);
  }
  if (requiresResolutionNote(status) && note.trim().length < 5) {
    throw new ServiceError("validation_error", "Write a short resolution message for the student", 422);
  }

  await prisma.$transaction([
    prisma.studentIssue.update({
      where: { id },
      data: {
        status,
        ...(status === "RESOLVED" || status === "REJECTED"
          ? { resolution: note.trim() || null, decidedAt: new Date() }
          : {}),
      },
    }),
    prisma.studentIssueEvent.create({
      data: { issueId: id, actorId: user.id, kind: "STATUS", fromStatus: issue.status, toStatus: status, note: note.trim() || null },
    }),
  ]);

  await notifyUser(issue.studentId, {
    type: "SYSTEM",
    title: `${issue.reference} · ${status === "RESOLVED" ? "Resolved" : status === "REJECTED" ? "Rejected" : "Updated"}`,
    body: note.trim() || `Your issue is now ${status.toLowerCase().replace("_", " ")}.`,
    link: `/issues/${issue.id}`,
  });

  await recordAudit({
    actorId: user.id,
    action: "issue.status",
    entity: "StudentIssue",
    entityId: id,
    summary: `${issue.reference}: ${issue.status} → ${status}`,
    meta: { from: issue.status, to: status },
  });
}

/**
 * Correct a permitted student-record field from the issue desk. Grades, GPA,
 * fee status and identity are NOT correctable here by design.
 */
export async function applyIssueCorrection(
  user: User,
  id: string,
  field: string,
  value: string,
): Promise<void> {
  if (!mayDecide(user.role)) throw new ServiceError("forbidden", "Only the Course Coordinator can correct records here", 403);
  if (!isCorrectableField(field)) {
    throw new ServiceError(
      "forbidden",
      "That field cannot be changed from an issue. Official grades, GPA, fee status and identity use the audited correction workflow.",
      403,
    );
  }
  const next = value.trim();
  if (!next) throw new ServiceError("validation_error", "Enter the corrected value", 422);

  const issue = await getIssue(user, id);
  // A resolved/rejected issue is final; corrections can only be applied while
  // the case is still live.
  if (!canTransition(issue.status, "RESOLVED")) {
    throw new ServiceError("conflict", "This issue is already closed and cannot be corrected", 409);
  }
  const profile = await prisma.studentProfile.findUnique({ where: { userId: issue.studentId } });
  if (!profile) throw new ServiceError("not_found", "Student record not found", 404);

  const fieldName: CorrectableField = field;
  const before = fieldName === "section" ? profile.section : profile.semester === null ? null : String(profile.semester);
  if ((before ?? "") === next) throw new ServiceError("validation_error", "That is already the recorded value", 422);

  let semesterValue: number | null = null;
  if (fieldName === "semester") {
    semesterValue = Number.parseInt(next, 10);
    if (!Number.isInteger(semesterValue) || semesterValue < 1 || semesterValue > 12) {
      throw new ServiceError("validation_error", "Semester must be a number between 1 and 12", 422);
    }
  }

  await prisma.$transaction([
    prisma.studentProfile.update({
      where: { userId: issue.studentId },
      data: fieldName === "section" ? { section: next } : { semester: semesterValue },
    }),
    prisma.studentIssueEvent.create({
      data: {
        issueId: id,
        actorId: user.id,
        kind: "CORRECTION",
        note: `${fieldName === "section" ? "Section" : "Semester"}: ${before ?? "—"} → ${next}`,
      },
    }),
    prisma.studentIssue.update({ where: { id }, data: { status: "RESOLVED", resolution: `Record corrected: ${fieldName} set to ${next}.`, decidedAt: new Date() } }),
  ]);

  await notifyUser(issue.studentId, {
    type: "SYSTEM",
    title: `${issue.reference} · Record corrected`,
    body: `${fieldName === "section" ? "Section" : "Semester"} updated to ${next}. Your timetable and classes follow the corrected record.`,
    link: `/issues/${issue.id}`,
  });

  await recordAudit({
    actorId: user.id,
    action: "issue.correction",
    entity: "StudentProfile",
    entityId: issue.studentId,
    summary: `${issue.reference}: ${fieldName} ${before ?? "—"} → ${next}`,
    meta: { issueId: id, field: fieldName, before, after: next },
  });
}

/** Coordinator dashboard counts (scoped to their visible issues). */
export async function issueOverview(user: User) {
  const { rows, byStatus } = await listIssues(user, { limit: 200 });
  const pending = (byStatus.SUBMITTED ?? 0) + (byStatus.UNDER_REVIEW ?? 0) + (byStatus.WAITING_INFO ?? 0);
  const recent = rows.slice(0, 5);
  let studentCount = 0;
  if (user.role === "COORDINATOR") {
    const where = isCoordinationOffice(user)
      ? {}
      : { OR: [{ coordinatorId: user.id }, { department: { equals: user.department ?? "__none__", mode: "insensitive" as const } }] };
    const students = await prisma.user.findMany({ where: { role: "STUDENT", ...where }, select: { id: true } });
    studentCount = students.length;
  } else {
    studentCount = await prisma.user.count({ where: { role: "STUDENT" } });
  }
  return { byStatus, pending, recent, studentCount, total: rows.length };
}

/** The student's own issues for their dashboard. */
export async function myIssueSummary(student: User) {
  const rows = await prisma.studentIssue.findMany({
    where: { studentId: student.id },
    orderBy: { updatedAt: "desc" },
    take: 5,
    select: { id: true, reference: true, title: true, status: true, kind: true, updatedAt: true, resolution: true },
  });
  const open = rows.filter((r) => r.status !== "RESOLVED" && r.status !== "REJECTED").length;
  return { rows, open };
}

/** Role guard used by pages (coordinators + admins only). */
export function assertIssueDeskRole(role: Role): void {
  if (role !== "COORDINATOR" && role !== "ADMIN") {
    throw new ServiceError("forbidden", "The issue desk is for Course Coordinators and administrators", 403);
  }
}

