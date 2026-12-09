/**
 * Authoritative answers about the signed-in user's own records.
 *
 * Why this exists: the assistant used to receive only a short prose "personal
 * context" that never included examination rows, so "when is my next exam?" was
 * answered from institutional documents (or generically). Personal questions are
 * now answered from the same `getScheduleData()` the /timetable and /exams pages
 * render, so the chat and the dashboard can never disagree, and no date, hall or
 * policy is ever invented.
 *
 * Scope: every query is built from the authenticated `User` (role, department,
 * section, ownership). Nothing here accepts an id from the caller.
 */

import { prisma } from "@/lib/db";
import type { User } from "@unisphere/db";
import { getScheduleData, minToLabel } from "@/server/services/schedule";

export type RecordsAnswer = {
  /** The message shown to the user. */
  answer: string;
  /** One-line provenance stored with the message. */
  detail: string;
  /** Which record set answered it (used for tests and telemetry). */
  kind: "exams" | "timetable" | "assignments" | "complaints";
};

const DAY_MS = 86_400_000;

/** "Tue, 15 Dec 2026" — exactly the format the /exams page renders. */
export function formatExamDate(date: Date): string {
  return date.toLocaleDateString("en-GB", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function daysUntil(date: Date, now = new Date()): number {
  return Math.ceil((date.getTime() - now.getTime()) / DAY_MS);
}

function relativeDays(date: Date, now = new Date()): string {
  const days = daysUntil(date, now);
  if (days < 0) return `${Math.abs(days)} day${Math.abs(days) === 1 ? "" : "s"} ago`;
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  return `in ${days} days`;
}

type ExamRow = {
  courseCode: string;
  courseTitle: string;
  section: string;
  date: Date;
  startMin: number;
  endMin: number;
  hall: string | null;
};

/** Upcoming examinations for this user's own scope, soonest first. */
export async function upcomingExams(user: User, now = new Date()): Promise<ExamRow[]> {
  const data = await getScheduleData(user);
  const startOfToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

  return data.classes
    .flatMap((c) =>
      c.exams.map((e) => ({
        courseCode: c.courseCode,
        courseTitle: e.courseTitle,
        section: c.section,
        date: e.date,
        startMin: e.startMin,
        endMin: e.endMin,
        hall: e.hall,
      })),
    )
    .filter((e) => e.date.getTime() >= startOfToday.getTime())
    .sort((a, b) => a.date.getTime() - b.date.getTime() || a.startMin - b.startMin);
}

function describeExam(exam: ExamRow, now = new Date()): string {
  // The exam's title may already start with its own code ("CS-301 Data
  // Structures…"), so strip it before prefixing, or the answer reads
  // "CS-301 CS-301 Data Structures".
  const title = exam.courseTitle.replace(new RegExp(`^${exam.courseCode}\s*`), "");
  return `${exam.courseCode} ${title} (Section ${exam.section}) on ${formatExamDate(exam.date)}, ${minToLabel(
    exam.startMin,
  )}–${minToLabel(exam.endMin)} in ${exam.hall ?? "hall TBA"} — ${relativeDays(exam.date, now)}`;
}

/** Pure formatter so the wording is testable without a database. */
export function formatExamAnswer(exams: ExamRow[], scope: string, now = new Date()): string {
  if (exams.length === 0) {
    return `I found no upcoming examination scheduled for ${scope} in UniSphere. Your Exams page shows the same records — if you expected an exam, contact the Course Coordinator, because nothing has been published for your section yet.`;
  }
  const [next, ...rest] = exams;
  const lines = [`Your next examination is ${describeExam(next, now)}.`];
  if (rest.length > 0) {
    lines.push("", `Your other upcoming examinations (${rest.length}):`);
    rest.slice(0, 9).forEach((e, i) => lines.push(`${i + 1}. ${describeExam(e, now)}`));
  } else {
    lines.push("", "That is the only examination currently scheduled for your section.");
  }
  return lines.join("\n");
}

/** Pure formatter for the weekly timetable. */
export function formatTimetableAnswer(
  slots: { day: string; startMin: number; endMin: number; room: string | null; courseCode: string; courseTitle: string; section: string }[],
  scope: string,
): string {
  if (slots.length === 0) {
    return `I found no classes scheduled for ${scope} in UniSphere. Your Timetable page shows the same records — contact the Course Coordinator if you believe a class is missing.`;
  }
  const order = ["MON", "TUE", "WED", "THU", "FRI", "SAT"];
  const byDay = new Map<string, typeof slots>();
  for (const slot of slots) {
    const list = byDay.get(slot.day) ?? [];
    list.push(slot);
    byDay.set(slot.day, list);
  }
  const lines = [`Your timetable for ${scope}:`];
  for (const day of order) {
    const list = byDay.get(day);
    if (!list?.length) continue;
    lines.push("", day);
    for (const s of list.sort((a, b) => a.startMin - b.startMin)) {
      lines.push(`- ${minToLabel(s.startMin)}–${minToLabel(s.endMin)} ${s.courseCode} ${s.courseTitle} (${s.section}) in ${s.room ?? "room TBA"}`);
    }
  }
  return lines.join("\n");
}

function scopeLabel(user: User, section: string | null): string {
  const parts = [user.department, section ? `Section ${section}` : null].filter(Boolean);
  return parts.length ? `your ${parts.join(", ")}` : "your record";
}

/**
 * Intent detection for personal questions. Deliberately conservative: anything
 * that smells like a policy/procedure question ("exam policy", "how do I file a
 * complaint", "admit card rules") is left to document retrieval so it is cited
 * from institutional sources instead of being answered from a record query.
 */
export function personalIntent(question: string): "exams" | "timetable" | "assignments" | "complaints" | null {
  const q = question.toLowerCase().replace(/\s+/g, " ").trim();
  const policyish =
    /\b(policy|policies|rule|rules|guideline|guidelines|procedure|process|how (do|to|can) (i|we)|eligib|admit card|fee structure|requirements?)\b/.test(q);

  const personalMarker = /\b(my|mine|next|upcoming|today|tomorrow|this week|i have|do i have|am i)\b/.test(q);

  if (/\b(exam|exams|examination|examinations|paper|papers|test|tests|midterm|final)\b/.test(q)) {
    return personalMarker && !policyish ? "exams" : null;
  }
  if (/\b(timetable|time table|class schedule|classes|class)\b/.test(q)) {
    return personalMarker && !policyish ? "timetable" : null;
  }
  if (/\b(assignment|assignments|deadline|deadlines|due|submission)\b/.test(q) && !policyish) {
    return /\b(my|upcoming|next|due|this week|i have|do i have)\b/.test(q) ? "assignments" : null;
  }
  if (/\b(complaint|complaints|issue|issues|ticket)\b/.test(q) && !policyish) {
    return /\b(my|status|track|update)\b/.test(q) ? "complaints" : null;
  }
  return null;
}

/**
 * Answer a personal question from the database. Returns null when the question
 * is not personal — the caller then falls through to knowledge-base retrieval.
 */
export async function answerFromRecords(user: User, question: string): Promise<RecordsAnswer | null> {
  const intent = personalIntent(question);
  if (!intent) return null;

  const profile = user.role === "STUDENT" ? await prisma.studentProfile.findUnique({ where: { userId: user.id } }) : null;
  const section = profile?.section ?? null;

  if (intent === "exams") {
    const exams = await upcomingExams(user);
    const scope = scopeLabel(user, section);
    return {
      answer: formatExamAnswer(exams, scope),
      detail: exams.length ? `${exams.length} upcoming examination record(s)` : "no upcoming examination record",
      kind: "exams",
    };
  }

  if (intent === "timetable") {
    const data = await getScheduleData(user);
    const slots = data.classes.flatMap((c) =>
      c.slots.map((s) => ({
        day: s.day,
        startMin: s.startMin,
        endMin: s.endMin,
        room: s.room,
        courseCode: c.courseCode,
        courseTitle: c.title,
        section: c.section,
      })),
    );
    return {
      answer: formatTimetableAnswer(slots, scopeLabel(user, section)),
      detail: `${slots.length} timetable slot(s)`,
      kind: "timetable",
    };
  }

  if (intent === "assignments") {
    const data = await getScheduleData(user);
    const ids = data.classes.map((c) => c.id);
    const assignments = await prisma.assignment.findMany({
      where: { classId: { in: ids }, deadline: { gte: new Date(Date.now() - DAY_MS) } },
      orderBy: { deadline: "asc" },
      take: 10,
      include: { class: { select: { courseCode: true, title: true, section: true } } },
    });
    if (assignments.length === 0) {
      return {
        answer: `I found no assignments with a deadline for ${scopeLabel(user, section)} in UniSphere. Your Assignments page shows the same records.`,
        detail: "no assignment records",
        kind: "assignments",
      };
    }
    const lines = ["Your upcoming assignments:"];
    for (const a of assignments) {
      lines.push(
        `- ${a.class.courseCode} ${a.title} — due ${formatExamDate(a.deadline)}, ${relativeDays(a.deadline)} (max ${a.maxMarks} marks)`,
      );
    }
    return { answer: lines.join("\n"), detail: `${assignments.length} assignment record(s)`, kind: "assignments" };
  }

  // Complaints: ownership comes from the session user, never from the question.
  const complaints = await prisma.complaint.findMany({
    where: { submittedById: user.id },
    orderBy: { createdAt: "desc" },
    take: 5,
    select: { refNo: true, subject: true, status: true, updatedAt: true },
  });
  if (complaints.length === 0) {
    return {
      answer: "You have not submitted any complaint in UniSphere, so there is no status to report. You can file one from Complaints in the portal.",
      detail: "no complaint records",
      kind: "complaints",
    };
  }
  const lines = ["Your recent complaints:"];
  for (const c of complaints) {
    lines.push(
      `- ${c.refNo} ${c.subject} — ${c.status.replace(/_/g, " ").toLowerCase()} (updated ${formatExamDate(c.updatedAt)})`,
    );
  }
  return { answer: lines.join("\n"), detail: `${complaints.length} complaint record(s)`, kind: "complaints" };
}
