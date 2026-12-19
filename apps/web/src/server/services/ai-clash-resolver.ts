import { prisma } from "@/lib/db";
import type { User } from "@unisphere/db";
import { can } from "@/lib/rbac";
import {
  detectAllClashes,
  minLabel,
  overlaps,
  type Clash,
  type Day,
  type ExamLike,
  type SlotLike,
} from "@/server/clash";
import { callLLM, type ChatMsg } from "@/server/ai/provider";
import { mayManageClass } from "@/lib/timetable-scope";
import { EXAM_WINDOW_END, EXAM_WINDOW_START, saveExam } from "./exam-manage";
import { WINDOW_END, WINDOW_START, saveSlot } from "./timetable-manage";
import { notifyUser } from "./notifications";
import { recordAudit } from "./audit";
import { resolveClashReport } from "./clash-reports";
import { ServiceError } from "./forms";

/**
 * Hybrid AI clash resolver.
 *
 * Deterministic option generation is authoritative: every proposed move is
 * simulated against the whole timetable and only offered when it removes at
 * least one clash (or, for a student report, removes every clash touching the
 * reported item) and introduces no new clash. The LLM only narrates and ranks
 * those verified options; a malformed/slow/unavailable model falls back to a
 * deterministic summary and never blocks the workflow.
 */

export const RESOLVER_DAYS: Day[] = ["MON", "TUE", "WED", "THU", "FRI", "SAT"];
const STEP_MIN = 30;
const TIGHT_GAP_MIN = 15;
const MAX_ANALYSIS_OPTIONS = 30;

export type ResolverSlot = {
  id: string;
  classId: string;
  day: Day;
  startMin: number;
  endMin: number;
  room: string | null;
  labId: string | null;
};

export type ResolverExam = {
  id: string;
  classId: string | null;
  courseTitle: string;
  date: string;
  startMin: number;
  endMin: number;
  hall: string | null;
  section: string;
  facultyId: string | null;
  term: string;
  courseCode: string;
  className: string;
  department: string;
};

export type ResolverEnrollment = {
  studentId: string;
  classId: string;
  status: string;
  studentName?: string;
  registrationNo?: string | null;
};

export type ResolverClass = {
  id: string;
  courseCode: string;
  title: string;
  section: string;
  department: string;
  semester: string;
  credits: number | null;
  facultyId: string | null;
  coordinatorId: string | null;
  slots: ResolverSlot[];
  exams: ResolverExam[];
  enrollments: ResolverEnrollment[];
};

export type AiClashActionType = "RESCHEDULE_SLOT" | "RESCHEDULE_EXAM" | "REASSIGN_STUDENT_COURSE";

export type AiClashAction = {
  type: AiClashActionType;
  clashKey?: string;
  clashReportId?: string;
  slotId?: string;
  classId?: string;
  day?: Day;
  startMin?: number;
  endMin?: number;
  room?: string | null;
  examId?: string;
  date?: string;
  hall?: string | null;
  studentId?: string;
  fromClassId?: string;
  toClassId?: string;
  note?: string;
};

export type AiClashOption = AiClashAction & {
  id: string;
  label: string;
  before: string;
  after: string;
  rationale: string;
  clashLabel?: string;
  studentName?: string;
  fromLabel?: string;
  toLabel?: string;
};

export type AiNarrative = {
  summary: string;
  recommendedOptionId?: string;
  optionNotes: Record<string, string>;
  suggestions: string[];
};

export type AiClashAnalysis = {
  mode: "live" | "fallback";
  provider: string;
  model: string;
  generatedAt: string;
  summary: string;
  rootCauses: string[];
  suggestions: string[];
  proactiveRisks: string[];
  options: AiClashOption[];
  recommendedOptionId?: string;
  activeClashCount: number;
  openReportCount: number;
};

export type AiApplyResult =
  | { ok: true; message: string; affectedCount: number }
  | { ok: false; error: string };

export type AutoResolveResult = {
  resolved: { clashLabel: string; actionSummary: string }[];
  remainingCount: number;
  aiSummary: string;
};

export type StudentAlternative = { label: string; detail: string };

export type StudentClashSuggestions = {
  mode: "live" | "fallback";
  provider: string;
  summary: string;
  conflicts: string[];
  blockedElectives: string[];
  alternatives: StudentAlternative[];
  suggestions: string[];
  reportDraft: string;
};

// ── Shared pure helpers ────────────────────────────────────────────────────

export function toSlotLikes(classes: ResolverClass[]): SlotLike[] {
  return classes.flatMap((c) =>
    c.slots.map((s) => ({
      id: s.id,
      classId: c.id,
      day: s.day,
      startMin: s.startMin,
      endMin: s.endMin,
      room: s.room,
      labId: s.labId,
      facultyId: c.facultyId,
      courseCode: c.courseCode,
      section: c.section,
      semester: c.semester,
      department: c.department,
    })),
  );
}

export function toExamLikes(classes: ResolverClass[]): ExamLike[] {
  return classes.flatMap((c) =>
    c.exams.map((e) => ({
      id: e.id,
      classId: c.id,
      courseTitle: e.courseTitle,
      date: e.date,
      startMin: e.startMin,
      endMin: e.endMin,
      hall: e.hall,
      section: c.section,
      facultyId: c.facultyId,
      term: c.semester,
      courseCode: c.courseCode,
      className: c.title,
      department: c.department,
    })),
  );
}

export function countScheduleClashes(classes: ResolverClass[]): number {
  return detectAllClashes(toSlotLikes(classes), toExamLikes(classes)).length;
}

export function moveSlotInSchedule(
  classes: ResolverClass[],
  slotId: string,
  change: Partial<Pick<ResolverSlot, "day" | "startMin" | "endMin" | "room">>,
): ResolverClass[] {
  return classes.map((c) => ({
    ...c,
    slots: c.slots.map((s) => (s.id === slotId ? { ...s, ...change } : s)),
  }));
}

export function moveExamInSchedule(
  classes: ResolverClass[],
  examId: string,
  change: Partial<Pick<ResolverExam, "date" | "startMin" | "endMin" | "hall">>,
): ResolverClass[] {
  return classes.map((c) => ({
    ...c,
    exams: c.exams.map((e) => (e.id === examId ? { ...e, ...change } : e)),
  }));
}

const clashKeyOf = (c: Clash) => `${c.kind}:${[c.a.id, c.b.id].sort().join(":")}`;
const isoDay = (date: string) => date.slice(0, 10);
const sameDept = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

function slotText(slot: Pick<ResolverSlot, "day" | "startMin" | "endMin"> & { room?: string | null }): string {
  return `${slot.day} ${minLabel(slot.startMin)}–${minLabel(slot.endMin)}${slot.room ? `, ${slot.room}` : ""}`;
}

function examText(exam: Pick<ResolverExam, "date" | "startMin" | "endMin"> & { hall?: string | null }): string {
  return `${isoDay(exam.date)} ${minLabel(exam.startMin)}–${minLabel(exam.endMin)}${exam.hall ? `, ${exam.hall}` : ""}`;
}

function uniqueBy<T>(rows: T[], key: (row: T) => string): T[] {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const k = key(row);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function uniqueStrings(rows: string[]): string[] {
  return [...new Set(rows.filter(Boolean))];
}

export function hasSlotOverlap(a: ResolverClass, b: ResolverClass): boolean {
  return a.slots.some((sa) =>
    b.slots.some((sb) => sa.day === sb.day && overlaps(sa.startMin, sa.endMin, sb.startMin, sb.endMin)),
  );
}

function hasExamOverlap(a: ResolverClass, b: ResolverClass): boolean {
  return a.exams.some((ea) =>
    b.exams.some(
      (eb) => isoDay(ea.date) === isoDay(eb.date) && overlaps(ea.startMin, ea.endMin, eb.startMin, eb.endMin),
    ),
  );
}

const dayOfIso = (dateIso: string): Day => {
  const d = new Date(`${isoDay(dateIso)}T00:00:00.000Z`);
  const names: Day[] = ["MON", "TUE", "WED", "THU", "FRI", "SAT"];
  return names[Math.min((d.getUTCDay() + 6) % 7, 5)];
};

/** A student's own exam overlapping their own class session (same term). */
function examOverlapsClass(exam: ResolverExam, cls: ResolverClass): boolean {
  if (exam.term.trim().toLowerCase() !== cls.semester.trim().toLowerCase()) return false;
  const day = dayOfIso(exam.date);
  return cls.slots.some(
    (slot) => slot.day === day && overlaps(exam.startMin, exam.endMin, slot.startMin, slot.endMin),
  );
}

function coursesOverlap(a: ResolverClass, b: ResolverClass): boolean {
  return (
    hasSlotOverlap(a, b) ||
    hasExamOverlap(a, b) ||
    a.exams.some((exam) => examOverlapsClass(exam, b)) ||
    b.exams.some((exam) => examOverlapsClass(exam, a))
  );
}

function overlapsAny(target: ResolverClass, others: ResolverClass[]): boolean {
  return others.some((other) => coursesOverlap(target, other));
}

function classLabel(cls: ResolverClass): string {
  return `${cls.courseCode} ${cls.section}`;
}

// ── Option generation (pure, deterministic, verified) ──────────────────────

/**
 * Verified slot moves for one computed clash. A move is only returned when the
 * whole schedule loses at least one clash, no clash still touches the moved
 * session, and no clash key appears that did not exist before.
 */
export function findSlotMoveOptions(
  classes: ResolverClass[],
  clash: Clash,
  opts: { limit?: number; allowNoReduction?: boolean } = {},
): AiClashOption[] {
  const limit = opts.limit ?? 4;
  const allowNoReduction = opts.allowNoReduction ?? false;
  const slots = toSlotLikes(classes);
  const exams = toExamLikes(classes);
  const baseline = detectAllClashes(slots, exams);
  const baselineKeys = new Set(baseline.map(clashKeyOf));
  const slotIds = [...new Set([clash.a.id, clash.b.id])].filter((id) => slots.some((s) => s.id === id));
  const rooms = [...new Set(slots.map((s) => s.room).filter((r): r is string => Boolean(r)))].sort();
  const roomChoices: (string | null)[] = rooms.length > 0 ? [...rooms, null] : [null];

  const scored: {
    option: AiClashOption;
    reduction: number;
    dayPenalty: number;
    timeDelta: number;
    roomPenalty: number;
  }[] = [];

  for (const slotId of slotIds) {
    const slot = slots.find((s) => s.id === slotId);
    if (!slot) continue;
    const cls = classes.find((c) => c.id === slot.classId);
    if (!cls) continue;
    const duration = slot.endMin - slot.startMin;
    if (duration <= 0) continue;
    const latestStart = WINDOW_END - duration;

    for (const day of RESOLVER_DAYS) {
      for (let start = WINDOW_START; start <= latestStart; start += STEP_MIN) {
        for (const room of roomChoices) {
          if (day === slot.day && start === slot.startMin && room === slot.room) continue;
          const end = start + duration;
          const next = moveSlotInSchedule(classes, slot.id, { day, startMin: start, endMin: end, room });
          const nextClashes = detectAllClashes(toSlotLikes(next), toExamLikes(next));
          if (!allowNoReduction && nextClashes.length >= baseline.length) continue;
          if (nextClashes.some((c) => c.a.id === slot.id || c.b.id === slot.id)) continue;
          if (nextClashes.some((c) => !baselineKeys.has(clashKeyOf(c)))) continue;

          const reduction = baseline.length - nextClashes.length;
          const after: Pick<ResolverSlot, "day" | "startMin" | "endMin" | "room"> = { day, startMin: start, endMin: end, room };
          const option: AiClashOption = {
            id: `slot:${slot.id}:${day}:${start}:${end}:${room ?? "-"}`,
            type: "RESCHEDULE_SLOT",
            clashKey: clashKeyOf(clash),
            clashLabel: clash.detail,
            label: `Move ${classLabel(cls)} to ${day} ${minLabel(start)}`,
            before: slotText(slot),
            after: slotText(after),
            rationale:
              reduction > 0
                ? `Removes ${reduction} clash${reduction === 1 ? "" : "es"} and introduces none.`
                : "No clash remains involving this session.",
            slotId: slot.id,
            classId: cls.id,
            day,
            startMin: start,
            endMin: end,
            room,
          };
          scored.push({
            option,
            reduction,
            dayPenalty: day === slot.day ? 0 : 1,
            timeDelta: Math.abs(start - slot.startMin),
            roomPenalty: room === slot.room ? 0 : 1,
          });
        }
      }
    }
  }

  return uniqueBy(scored, (s) => s.option.id)
    .sort(
      (a, b) =>
        b.reduction - a.reduction ||
        a.dayPenalty - b.dayPenalty ||
        a.timeDelta - b.timeDelta ||
        a.roomPenalty - b.roomPenalty ||
        a.option.id.localeCompare(b.option.id),
    )
    .slice(0, limit)
    .map((s) => s.option);
}

/** Verified exam moves for one computed clash, respecting the exam window. */
export function findExamMoveOptions(
  classes: ResolverClass[],
  clash: Clash,
  opts: { limit?: number; allowNoReduction?: boolean } = {},
): AiClashOption[] {
  const limit = opts.limit ?? 4;
  const allowNoReduction = opts.allowNoReduction ?? false;
  const slots = toSlotLikes(classes);
  const exams = toExamLikes(classes);
  const baseline = detectAllClashes(slots, exams);
  const baselineKeys = new Set(baseline.map(clashKeyOf));
  const examIds = [...new Set([clash.a.id, clash.b.id])].filter((id) => exams.some((e) => e.id === id));
  const halls = uniqueStrings(
    [...exams.map((e) => e.hall), "Exam Hall A", "Exam Hall B", "Lab 1", "Lab 2"].filter(
      (h): h is string => Boolean(h && h.trim()),
    ),
  ).sort();
  const hallChoices: (string | null)[] = halls.length > 0 ? [...halls, null] : [null];

  const scored: {
    option: AiClashOption;
    reduction: number;
    datePenalty: number;
    timeDelta: number;
    hallPenalty: number;
  }[] = [];

  for (const examId of examIds) {
    const exam = exams.find((e) => e.id === examId);
    if (!exam) continue;
    const duration = exam.endMin - exam.startMin;
    if (duration <= 0) continue;
    const latestStart = EXAM_WINDOW_END - duration;
    const baseDate = new Date(`${isoDay(exam.date)}T00:00:00.000Z`);

    for (let offset = 0; offset <= 7; offset += 1) {
      const date = new Date(baseDate.getTime() + offset * 86_400_000).toISOString().slice(0, 10);
      for (let start = EXAM_WINDOW_START; start <= latestStart; start += STEP_MIN) {
        for (const hall of hallChoices) {
          if (date === isoDay(exam.date) && start === exam.startMin && hall === exam.hall) continue;
          const end = start + duration;
          const next = moveExamInSchedule(classes, exam.id, {
            date: `${date}T00:00:00.000Z`,
            startMin: start,
            endMin: end,
            hall,
          });
          const nextClashes = detectAllClashes(toSlotLikes(next), toExamLikes(next));
          if (!allowNoReduction && nextClashes.length >= baseline.length) continue;
          if (nextClashes.some((c) => c.a.id === exam.id || c.b.id === exam.id)) continue;
          if (nextClashes.some((c) => !baselineKeys.has(clashKeyOf(c)))) continue;

          const reduction = baseline.length - nextClashes.length;
          const after: Pick<ResolverExam, "date" | "startMin" | "endMin" | "hall"> = {
            date: `${date}T00:00:00.000Z`,
            startMin: start,
            endMin: end,
            hall,
          };
          const option: AiClashOption = {
            id: `exam:${exam.id}:${date}:${start}:${end}:${hall ?? "-"}`,
            type: "RESCHEDULE_EXAM",
            clashKey: clashKeyOf(clash),
            clashLabel: clash.detail,
            label: `Move ${exam.courseCode} exam to ${date} ${minLabel(start)}`,
            before: examText(exam),
            after: examText(after),
            rationale:
              reduction > 0
                ? `Removes ${reduction} clash${reduction === 1 ? "" : "es"} and introduces none.`
                : "No clash remains involving this exam.",
            examId: exam.id,
            classId: exam.classId ?? undefined,
            date,
            startMin: start,
            endMin: end,
            hall,
          };
          scored.push({
            option,
            reduction,
            datePenalty: offset,
            timeDelta: Math.abs(start - exam.startMin),
            hallPenalty: hall === exam.hall ? 0 : 1,
          });
        }
      }
    }
  }

  return uniqueBy(scored, (s) => s.option.id)
    .sort(
      (a, b) =>
        b.reduction - a.reduction ||
        a.datePenalty - b.datePenalty ||
        a.timeDelta - b.timeDelta ||
        a.hallPenalty - b.hallPenalty ||
        a.option.id.localeCompare(b.option.id),
    )
    .slice(0, limit)
    .map((s) => s.option);
}

/**
 * Non-clashing alternative sections/courses for a student. Prefers another
 * section of the same course, then any same-department current-term course the
 * student is not already taking.
 */
export function findStudentReassignmentOptions(
  classes: ResolverClass[],
  studentId: string,
  opts: { limit?: number; fromClassId?: string; allowNoConflict?: boolean } = {},
): AiClashOption[] {
  const limit = opts.limit ?? 4;
  const active = classes.filter((c) =>
    c.enrollments.some((e) => e.studentId === studentId && e.status === "ACTIVE"),
  );
  const activeIds = new Set(active.map((c) => c.id));
  const pairs: [ResolverClass, ResolverClass][] = [];

  for (let i = 0; i < active.length; i += 1) {
    for (let j = i + 1; j < active.length; j += 1) {
      const a = active[i];
      const b = active[j];
      if (coursesOverlap(a, b)) pairs.push([a, b]);
    }
  }

  const relevantPairs = opts.fromClassId
    ? pairs.filter(([a, b]) => a.id === opts.fromClassId || b.id === opts.fromClassId)
    : pairs;
  const fromClasses = opts.fromClassId
    ? active.filter((c) => c.id === opts.fromClassId)
    : uniqueBy(
        relevantPairs.flatMap(([a, b]) => [a, b]),
        (c) => c.id,
      );

  const options: AiClashOption[] = [];

  for (const from of fromClasses) {
    const others = active.filter((c) => c.id !== from.id);
    const sameCourse = classes.filter(
      (c) =>
        c.id !== from.id &&
        c.courseCode === from.courseCode &&
        c.semester === from.semester &&
        sameDept(c.department, from.department) &&
        !activeIds.has(c.id),
    );
    const sameDepartment = classes.filter(
      (c) =>
        c.id !== from.id &&
        c.semester === from.semester &&
        sameDept(c.department, from.department) &&
        !activeIds.has(c.id),
    );
    const candidates = uniqueBy([...sameCourse, ...sameDepartment], (c) => c.id);

    for (const to of candidates) {
      if (overlapsAny(to, others)) continue;
      options.push({
        id: `reassign:${studentId}:${from.id}:${to.id}`,
        type: "REASSIGN_STUDENT_COURSE",
        studentId,
        fromClassId: from.id,
        toClassId: to.id,
        fromLabel: classLabel(from),
        toLabel: classLabel(to),
        label: `Reassign ${classLabel(from)} to ${classLabel(to)}`,
        before: classLabel(from),
        after: classLabel(to),
        rationale: `${classLabel(to)} has no timetable or exam overlap with the student's other active courses.`,
      });
      if (options.length >= limit) break;
    }

    if (options.length >= limit) break;

    // A report may name one class without a detectable active conflict; still
    // offer a clean alternative section so the coordinator has an action.
    if (opts.allowNoConflict && relevantPairs.length === 0 && options.length === 0) {
      for (const to of candidates) {
        if (overlapsAny(to, others)) continue;
        options.push({
          id: `reassign:${studentId}:${from.id}:${to.id}`,
          type: "REASSIGN_STUDENT_COURSE",
          studentId,
          fromClassId: from.id,
          toClassId: to.id,
          fromLabel: classLabel(from),
          toLabel: classLabel(to),
          label: `Reassign ${classLabel(from)} to ${classLabel(to)}`,
          before: classLabel(from),
          after: classLabel(to),
          rationale: `${classLabel(to)} has no timetable or exam overlap with the student's other active courses.`,
        });
        if (options.length >= limit) break;
      }
    }
  }

  return uniqueBy(options, (o) => o.id).slice(0, limit);
}

// ── Student-facing schedule facts ──────────────────────────────────────────

export function findStudentTimetableConflicts(classes: ResolverClass[], studentId: string): string[] {
  const active = classes.filter((c) =>
    c.enrollments.some((e) => e.studentId === studentId && e.status === "ACTIVE"),
  );
  const out: string[] = [];
  for (let i = 0; i < active.length; i += 1) {
    for (let j = i + 1; j < active.length; j += 1) {
      const a = active[i];
      const b = active[j];
      for (const sa of a.slots) {
        for (const sb of b.slots) {
          if (sa.day === sb.day && overlaps(sa.startMin, sa.endMin, sb.startMin, sb.endMin)) {
            out.push(
              `${classLabel(a)} (${slotText(sa)}) clashes with ${classLabel(b)} (${slotText(sb)}).`,
            );
          }
        }
      }
      for (const ea of a.exams) {
        for (const eb of b.exams) {
          if (isoDay(ea.date) === isoDay(eb.date) && overlaps(ea.startMin, ea.endMin, eb.startMin, eb.endMin)) {
            out.push(
              `${classLabel(a)} exam (${examText(ea)}) clashes with ${classLabel(b)} exam (${examText(eb)}).`,
            );
          }
        }
      }
      for (const ea of a.exams) {
        if (examOverlapsClass(ea, b)) {
          out.push(`${classLabel(a)} exam (${examText(ea)}) overlaps ${classLabel(b)} class time.`);
        }
      }
      for (const eb of b.exams) {
        if (examOverlapsClass(eb, a)) {
          out.push(`${classLabel(b)} exam (${examText(eb)}) overlaps ${classLabel(a)} class time.`);
        }
      }
    }
  }
  return uniqueStrings(out);
}

/** Current-term department courses the student is not taking but which overlap their active schedule. */
export function findBlockedElectiveClasses(classes: ResolverClass[], studentId: string): ResolverClass[] {
  const active = classes.filter((c) =>
    c.enrollments.some((e) => e.studentId === studentId && e.status === "ACTIVE"),
  );
  if (active.length === 0) return [];
  const activeIds = new Set(active.map((c) => c.id));
  const term = active[0].semester;
  const department = active[0].department;
  const out: ResolverClass[] = [];

  for (const candidate of classes) {
    if (activeIds.has(candidate.id)) continue;
    if (candidate.semester !== term || !sameDept(candidate.department, department)) continue;
    if (overlapsAny(candidate, active)) out.push(candidate);
  }
  return uniqueBy(out, (c) => c.id);
}

export function findBlockedElectives(classes: ResolverClass[], studentId: string): string[] {
  return findBlockedElectiveClasses(classes, studentId).map(
    (candidate) =>
      `${classLabel(candidate)} is not enrolled but conflicts with the student's current timetable or exams.`,
  );
}

/** Free same-department current-term courses that fit the student's schedule. */
export function findFreeAlternatives(
  classes: ResolverClass[],
  studentId: string,
  limit = 4,
): StudentAlternative[] {
  const active = classes.filter((c) =>
    c.enrollments.some((e) => e.studentId === studentId && e.status === "ACTIVE"),
  );
  if (active.length === 0) return [];
  const activeIds = new Set(active.map((c) => c.id));
  const term = active[0].semester;
  const department = active[0].department;
  const out: StudentAlternative[] = [];

  for (const candidate of classes) {
    if (activeIds.has(candidate.id)) continue;
    if (candidate.semester !== term || !sameDept(candidate.department, department)) continue;
    if (overlapsAny(candidate, active)) continue;
    const slots = candidate.slots.map((s) => slotText(s)).join(", ");
    out.push({
      label: `${classLabel(candidate)} — ${candidate.title}`,
      detail: slots || "No scheduled slot yet",
    });
    if (out.length >= limit) break;
  }
  return out;
}

/** Consecutive sessions with less than a 15-minute gap. */
export function findTightGaps(classes: ResolverClass[], studentId: string): string[] {
  const active = classes.filter((c) =>
    c.enrollments.some((e) => e.studentId === studentId && e.status === "ACTIVE"),
  );
  const byDay = new Map<Day, { code: string; startMin: number; endMin: number; room: string | null }[]>();
  for (const cls of active) {
    for (const slot of cls.slots) {
      const list = byDay.get(slot.day) ?? [];
      list.push({ code: cls.courseCode, startMin: slot.startMin, endMin: slot.endMin, room: slot.room });
      byDay.set(slot.day, list);
    }
  }
  const out: string[] = [];
  for (const [day, list] of byDay) {
    const sorted = [...list].sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);
    for (let i = 1; i < sorted.length; i += 1) {
      const gap = sorted[i].startMin - sorted[i - 1].endMin;
      if (gap > 0 && gap < TIGHT_GAP_MIN) {
        out.push(`${day} has a ${gap}-minute gap between ${sorted[i - 1].code} and ${sorted[i].code}.`);
      }
    }
  }
  return uniqueStrings(out);
}

// ── Narrative: strict JSON parsing + deterministic fallback ────────────────

export function parseAiResolution(raw: string): AiNarrative | null {
  const text = raw.trim();
  if (!text) return null;
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text)?.[1] ?? text;
  const start = fenced.indexOf("{");
  const end = fenced.lastIndexOf("}");
  if (start < 0 || end <= start) return null;

  try {
    const parsed = JSON.parse(fenced.slice(start, end + 1)) as unknown;
    if (!parsed || typeof parsed !== "object") return null;
    const obj = parsed as Record<string, unknown>;
    if (typeof obj.summary !== "string" || obj.summary.trim().length === 0) return null;

    const optionNotes: Record<string, string> = {};
    if (obj.optionNotes && typeof obj.optionNotes === "object" && !Array.isArray(obj.optionNotes)) {
      for (const [key, value] of Object.entries(obj.optionNotes as Record<string, unknown>)) {
        if (typeof value === "string" && value.trim()) optionNotes[key] = value.trim().slice(0, 300);
      }
    }

    const suggestions = Array.isArray(obj.suggestions)
      ? obj.suggestions.filter((v): v is string => typeof v === "string" && v.trim().length > 0).slice(0, 8)
      : [];

    return {
      summary: obj.summary.trim().slice(0, 1200),
      recommendedOptionId:
        typeof obj.recommendedOptionId === "string" ? obj.recommendedOptionId : undefined,
      optionNotes,
      suggestions,
    };
  } catch {
    return null;
  }
}

export function buildDeterministicNarrative(input: {
  activeClashCount: number;
  openReportCount: number;
  options: AiClashOption[];
  proactiveRisks: string[];
}): AiNarrative {
  const first = input.options[0];
  const parts: string[] = [];
  if (input.activeClashCount > 0) {
    parts.push(
      `${input.activeClashCount} active timetable/exam clash${input.activeClashCount === 1 ? "" : "es"} detected.`,
    );
    if (first) parts.push(`Top verified fix: ${first.label} (${first.before} -> ${first.after}).`);
  } else if (input.openReportCount > 0) {
    parts.push(
      `No computed clashes, but ${input.openReportCount} student report${input.openReportCount === 1 ? "" : "s"} need review.`,
    );
  } else if (input.proactiveRisks.length > 0) {
    parts.push(
      `No active clashes; ${input.proactiveRisks.length} proactive schedule risk${input.proactiveRisks.length === 1 ? "" : "s"} found.`,
    );
    if (first) parts.push(`Cheapest proactive fix: ${first.label} (${first.before} -> ${first.after}).`);
  } else {
    parts.push("No active timetable or exam clashes detected.");
  }

  const suggestions = [
    ...input.options.slice(0, 3).map((o) => `${o.label}: ${o.before} -> ${o.after}`),
    ...input.proactiveRisks.slice(0, 3),
  ].slice(0, 6);

  return {
    summary: parts.join(" "),
    recommendedOptionId: first?.id,
    optionNotes: Object.fromEntries(input.options.slice(0, 8).map((o) => [o.id, o.rationale])),
    suggestions,
  };
}

export function mergeAiNarrative(
  fallback: AiNarrative,
  parsed: AiNarrative | null,
  validOptionIds: string[],
): AiNarrative {
  if (!parsed) return fallback;
  const recommended =
    parsed.recommendedOptionId && validOptionIds.includes(parsed.recommendedOptionId)
      ? parsed.recommendedOptionId
      : fallback.recommendedOptionId;
  return {
    summary: parsed.summary || fallback.summary,
    recommendedOptionId: recommended,
    optionNotes: { ...fallback.optionNotes, ...parsed.optionNotes },
    suggestions: uniqueStrings([...parsed.suggestions, ...fallback.suggestions]).slice(0, 8),
  };
}

type Narrated = {
  narrative: AiNarrative;
  mode: "live" | "fallback";
  provider: string;
  model: string;
};

async function narrateClashes(
  facts: unknown,
  fallback: AiNarrative,
  validOptionIds: string[],
): Promise<Narrated> {
  const messages: ChatMsg[] = [
    {
      role: "system",
      content:
        "You are UniSphere's timetable clash analyst. Reply with ONLY a JSON object: " +
        '{"summary": string, "recommendedOptionId": string|null, "optionNotes": {"<option id>": string}, "suggestions": string[]}. ' +
        "Use only option ids supplied in the facts. Be concise, factual and never invent a clash or a fix.",
    },
    { role: "user", content: JSON.stringify(facts) },
  ];
  try {
    const llm = await callLLM(messages, [fallback.summary, ...fallback.suggestions.slice(0, 2)]);
    if (llm.fallback) {
      return { narrative: fallback, mode: "fallback", provider: llm.provider, model: llm.model };
    }
    const parsed = parseAiResolution(llm.text);
    if (!parsed) {
      return { narrative: fallback, mode: "fallback", provider: llm.provider, model: llm.model };
    }
    return {
      narrative: mergeAiNarrative(fallback, parsed, validOptionIds),
      mode: "live",
      provider: llm.provider,
      model: llm.model,
    };
  } catch {
    return { narrative: fallback, mode: "fallback", provider: "offline", model: "canned-fallback" };
  }
}

// ── DB loading ─────────────────────────────────────────────────────────────

async function loadResolverData(): Promise<ResolverClass[]> {
  const rows = await prisma.courseClass.findMany({
    include: {
      slots: true,
      exams: true,
      enrollments: {
        where: { status: "ACTIVE" },
        select: {
          studentId: true,
          classId: true,
          status: true,
          student: { select: { name: true, registrationNo: true } },
        },
      },
    },
    orderBy: [{ department: "asc" }, { courseCode: "asc" }, { section: "asc" }],
  });

  return rows.map((c) => ({
    id: c.id,
    courseCode: c.courseCode,
    title: c.title,
    section: c.section,
    department: c.department,
    semester: c.semester,
    credits: c.credits,
    facultyId: c.facultyId,
    coordinatorId: c.coordinatorId,
    slots: c.slots.map((s) => ({
      id: s.id,
      classId: c.id,
      day: s.day as Day,
      startMin: s.startMin,
      endMin: s.endMin,
      room: s.room,
      labId: s.labId,
    })),
    exams: c.exams.map((e) => ({
      id: e.id,
      classId: c.id,
      courseTitle: e.courseTitle,
      date: e.date.toISOString(),
      startMin: e.startMin,
      endMin: e.endMin,
      hall: e.hall,
      section: c.section,
      facultyId: c.facultyId,
      term: c.semester,
      courseCode: c.courseCode,
      className: c.title,
      department: c.department,
    })),
    enrollments: c.enrollments.map((e) => ({
      studentId: e.studentId,
      classId: e.classId,
      status: e.status,
      studentName: e.student.name,
      registrationNo: e.student.registrationNo,
    })),
  }));
}

async function loadOpenReports() {
  return prisma.clashReport.findMany({
    where: { status: "OPEN" },
    include: {
      reportedBy: { select: { id: true, name: true, email: true, registrationNo: true } },
    },
    orderBy: { createdAt: "asc" },
  });
}

// ── Coordinator analysis ───────────────────────────────────────────────────

function optionsForClash(classes: ResolverClass[], clash: Clash): AiClashOption[] {
  if (["room", "lab", "faculty", "cohort"].includes(clash.kind)) {
    return findSlotMoveOptions(classes, clash, { limit: 2 });
  }
  if (["exam-hall", "exam-cohort"].includes(clash.kind)) {
    return findExamMoveOptions(classes, clash, { limit: 2 });
  }
  return [
    ...findExamMoveOptions(classes, clash, { limit: 2 }),
    ...findSlotMoveOptions(classes, clash, { limit: 2 }),
  ].slice(0, 4);
}

function fakeSlotClash(slot: ResolverSlot, description: string): Clash {
  return {
    kind: "cohort",
    a: { id: slot.id, label: slot.classId },
    b: { id: slot.id, label: slot.classId },
    day: slot.day,
    startMin: slot.startMin,
    endMin: slot.endMin,
    detail: description,
  };
}

function fakeExamClash(exam: ResolverExam, description: string): Clash {
  return {
    kind: "exam-cohort",
    a: { id: exam.id, label: exam.courseCode },
    b: { id: exam.id, label: exam.courseCode },
    date: isoDay(exam.date),
    startMin: exam.startMin,
    endMin: exam.endMin,
    detail: description,
  };
}

export async function analyzeCoordinatorClashes(actor: User): Promise<AiClashAnalysis> {
  if (!can(actor.role, "clashes.view")) {
    throw new ServiceError("forbidden", "Not permitted to analyse timetable clashes", 403);
  }

  const [classes, reports] = await Promise.all([loadResolverData(), loadOpenReports()]);
  const clashes = detectAllClashes(toSlotLikes(classes), toExamLikes(classes));
  const options: AiClashOption[] = [];
  const add = (list: AiClashOption[]) => {
    for (const option of list) {
      if (!options.some((o) => o.id === option.id)) options.push(option);
    }
  };

  for (const clash of clashes) add(optionsForClash(classes, clash));

  // Open student reports: offer a clean reassignment and relief moves for the
  // named class/exam even when the computed detector sees no active clash.
  for (const report of reports) {
    if (report.classId) {
      const cls = classes.find((c) => c.id === report.classId);
      if (cls) {
        for (const slot of cls.slots) {
          add(
            findSlotMoveOptions(classes, fakeSlotClash(slot, report.description), {
              limit: 1,
              allowNoReduction: true,
            }).map((o) => ({ ...o, clashKey: undefined, clashReportId: report.id, clashLabel: report.description })),
          );
        }
      }
    }
    if (report.examId) {
      const exam = classes.flatMap((c) => c.exams).find((e) => e.id === report.examId);
      if (exam) {
        add(
          findExamMoveOptions(classes, fakeExamClash(exam, report.description), {
            limit: 1,
            allowNoReduction: true,
          }).map((o) => ({ ...o, clashKey: undefined, clashReportId: report.id, clashLabel: report.description })),
        );
      }
    }
    for (const fromClassId of [report.classId, report.otherClassId]) {
      if (!fromClassId) continue;
      add(
        findStudentReassignmentOptions(classes, report.reportedById, {
          fromClassId,
          allowNoConflict: true,
          limit: 1,
        }).map((o) => ({
          ...o,
          clashReportId: report.id,
          clashLabel: report.description,
          studentName: report.reportedBy.name,
        })),
      );
    }
  }

  const studentRefs = new Map<string, string>();
  for (const cls of classes) {
    for (const enrollment of cls.enrollments) {
      studentRefs.set(
        enrollment.studentId,
        enrollment.studentName ?? enrollment.registrationNo ?? enrollment.studentId,
      );
    }
  }

  const proactiveRisks: string[] = [];
  const blockedMap = new Map<string, { blocked: ResolverClass; blockers: Map<string, ResolverClass> }>();

  for (const [studentId, name] of studentRefs) {
    for (const conflict of findStudentTimetableConflicts(classes, studentId)) {
      proactiveRisks.push(`${name}: ${conflict}`);
    }
    const active = classes.filter((c) =>
      c.enrollments.some((e) => e.studentId === studentId && e.status === "ACTIVE"),
    );
    for (const blocked of findBlockedElectiveClasses(classes, studentId)) {
      proactiveRisks.push(
        `${name}: ${classLabel(blocked)} is not enrolled but conflicts with the student's current timetable or exams.`,
      );
      const entry = blockedMap.get(blocked.id) ?? { blocked, blockers: new Map<string, ResolverClass>() };
      for (const activeClass of active) {
        if (activeClass.id !== blocked.id && hasSlotOverlap(activeClass, blocked)) {
          entry.blockers.set(activeClass.id, activeClass);
        }
      }
      blockedMap.set(blocked.id, entry);
    }
    for (const gap of findTightGaps(classes, studentId)) {
      proactiveRisks.push(`${name}: ${gap}`);
    }
  }

  // Proactive elective fixes: move the blocked course to a time that clears
  // every enrolled class currently standing in its way. This keeps the resolver
  // actionable even when the computed clash count is zero.
  for (const { blocked, blockers } of blockedMap.values()) {
    const blockerList = [...blockers.values()];
    for (const slot of blocked.slots) {
      if (
        !blockerList.some((b) =>
          b.slots.some((s) => s.day === slot.day && overlaps(s.startMin, s.endMin, slot.startMin, slot.endMin)),
        )
      ) {
        continue;
      }
      const moves = findSlotMoveOptions(
        classes,
        fakeSlotClash(slot, `Elective conflict: ${classLabel(blocked)}`),
        { limit: 100, allowNoReduction: true },
      );
      for (const move of moves) {
        const stillBlocked = blockerList.some((b) =>
          b.slots.some(
            (s) =>
              s.day === move.day &&
              overlaps(s.startMin, s.endMin, move.startMin ?? 0, move.endMin ?? 0),
          ),
        );
        if (stillBlocked) continue;
        add([
          {
            ...move,
            clashKey: undefined,
            clashLabel: `Elective conflict: ${classLabel(blocked)}`,
            label: `Move ${classLabel(blocked)} to ${move.day} ${minLabel(move.startMin ?? 0)} (frees elective)`,
            rationale: `Frees ${classLabel(blocked)} for students whose current timetable blocks it, with no new clash.`,
          },
        ]);
        break;
      }
    }
  }

  const cappedOptions = uniqueBy(options, (o) => o.id).slice(0, MAX_ANALYSIS_OPTIONS);

  for (const report of reports) {
    if (!cappedOptions.some((o) => o.clashReportId === report.id)) {
      proactiveRisks.push(
        `Open report from ${report.reportedBy.name} needs manual review: ${report.description}`,
      );
    }
  }

  const uniqueRisks = uniqueStrings(proactiveRisks).slice(0, 12);
  const rootCauses = uniqueStrings([
    ...clashes.map((c) => c.detail),
    ...reports.map((r) => r.description),
  ]).slice(0, 10);

  const fallback = buildDeterministicNarrative({
    activeClashCount: clashes.length,
    openReportCount: reports.length,
    options: cappedOptions,
    proactiveRisks: uniqueRisks,
  });

  const facts = {
    task: "Analyse these verified timetable/exam clash facts and recommend one of the supplied options. Do not invent options.",
    activeClashes: clashes.slice(0, 20).map((c) => ({
      kind: c.kind,
      detail: c.detail,
      a: c.a.label,
      b: c.b.label,
      when: c.date ?? (c.day ? `${c.day} ${minLabel(c.startMin)}–${minLabel(c.endMin)}` : undefined),
    })),
    studentReports: reports.slice(0, 10).map((r) => ({
      kind: r.kind,
      description: r.description,
      reporter: r.reportedBy.name,
    })),
    verifiedOptions: cappedOptions.map((o) => ({
      id: o.id,
      type: o.type,
      before: o.before,
      after: o.after,
      rationale: o.rationale,
    })),
    proactiveRisks: uniqueRisks,
  };

  const narrated = await narrateClashes(facts, fallback, cappedOptions.map((o) => o.id));
  const withNotes = cappedOptions.map((o) =>
    narrated.narrative.optionNotes[o.id] ? { ...o, rationale: narrated.narrative.optionNotes[o.id] } : o,
  );

  return {
    mode: narrated.mode,
    provider: narrated.provider,
    model: narrated.model,
    generatedAt: new Date().toISOString(),
    summary: narrated.narrative.summary,
    rootCauses,
    suggestions: narrated.narrative.suggestions,
    proactiveRisks: uniqueRisks,
    options: withNotes,
    recommendedOptionId: narrated.narrative.recommendedOptionId,
    activeClashCount: clashes.length,
    openReportCount: reports.length,
  };
}

// ── Mutations ──────────────────────────────────────────────────────────────

async function markActionResolved(actor: User, action: AiClashAction, note: string): Promise<void> {
  if (action.clashKey) {
    try {
      await prisma.clashResolution.upsert({
        where: { key: action.clashKey },
        update: { note: note.slice(0, 500), resolvedById: actor.id, resolvedAt: new Date() },
        create: { key: action.clashKey, note: note.slice(0, 500), resolvedById: actor.id },
      });
    } catch {
      // The schedule change is already committed; a missing trail entry must
      // not turn a successful fix into an error.
    }
  }
  if (action.clashReportId) {
    try {
      await resolveClashReport(actor, action.clashReportId, { status: "RESOLVED", note });
    } catch {
      // Already closed / removed — the schedule change is still valid.
    }
  }
}

export async function applyAiClashResolution(actor: User, action: AiClashAction): Promise<AiApplyResult> {
  if (!can(actor.role, "clashes.manage")) {
    return { ok: false, error: "You do not have permission to apply clash fixes." };
  }

  try {
    if (action.type === "RESCHEDULE_SLOT") {
      if (!action.slotId) return { ok: false, error: "Missing session to move." };
      const classes = await loadResolverData();
      const slot = classes.flatMap((c) => c.slots).find((s) => s.id === action.slotId);
      if (!slot) return { ok: false, error: "That session no longer exists — re-run the analysis." };
      const cls = classes.find((c) => c.id === slot.classId);
      if (!cls) return { ok: false, error: "The session's class no longer exists." };
      const day = action.day;
      if (!day || !RESOLVER_DAYS.includes(day)) return { ok: false, error: "Pick a teaching day." };
      const startMin = action.startMin;
      const endMin = action.endMin;
      if (
        startMin === undefined ||
        endMin === undefined ||
        !Number.isInteger(startMin) ||
        !Number.isInteger(endMin) ||
        startMin >= endMin ||
        startMin < WINDOW_START ||
        endMin > WINDOW_END
      ) {
        return { ok: false, error: "That proposed time is outside the teaching window." };
      }

      const baseline = detectAllClashes(toSlotLikes(classes), toExamLikes(classes));
      const baselineKeys = new Set(baseline.map(clashKeyOf));
      const next = moveSlotInSchedule(classes, slot.id, { day, startMin, endMin, room: action.room ?? null });
      const nextClashes = detectAllClashes(toSlotLikes(next), toExamLikes(next));
      if (nextClashes.some((c) => c.a.id === slot.id || c.b.id === slot.id)) {
        return { ok: false, error: "That move still leaves this session in a clash." };
      }
      if (nextClashes.some((c) => !baselineKeys.has(clashKeyOf(c)))) {
        return { ok: false, error: "That move would introduce a new clash." };
      }
      if (nextClashes.length > baseline.length) {
        return { ok: false, error: "That move increases the total number of clashes." };
      }

      const note = `AI clash resolver: moved ${classLabel(cls)} from ${slotText(slot)} to ${slotText({
        day,
        startMin,
        endMin,
        room: action.room ?? null,
      })}.`;
      await saveSlot(
        actor,
        { id: slot.id, classId: slot.classId, day, startMin, endMin, room: action.room ?? null },
        "AI clash resolver",
      );
      await markActionResolved(actor, action, note);
      await recordAudit({
        actorId: actor.id,
        action: "clash.ai_reschedule_slot",
        entity: "TimetableSlot",
        entityId: slot.id,
        summary: note,
      });
      return {
        ok: true,
        message: `${classLabel(cls)} moved to ${slotText({ day, startMin, endMin, room: action.room ?? null })}.`,
        affectedCount: Math.max(1, baseline.length - nextClashes.length),
      };
    }

    if (action.type === "RESCHEDULE_EXAM") {
      if (!action.examId) return { ok: false, error: "Missing exam to move." };
      const classes = await loadResolverData();
      const exam = classes.flatMap((c) => c.exams).find((e) => e.id === action.examId);
      if (!exam) return { ok: false, error: "That exam no longer exists — re-run the analysis." };
      if (!exam.classId) return { ok: false, error: "This exam is not linked to a class." };
      const examClass = classes.find((c) => c.id === exam.classId);
      if (examClass && !mayManageClass(actor, examClass)) {
        return { ok: false, error: "That exam is outside your timetable scope." };
      }
      const date = action.date;
      const startMin = action.startMin;
      const endMin = action.endMin;
      if (
        !date ||
        !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        startMin === undefined ||
        endMin === undefined ||
        !Number.isInteger(startMin) ||
        !Number.isInteger(endMin) ||
        startMin >= endMin ||
        startMin < EXAM_WINDOW_START ||
        endMin > EXAM_WINDOW_END
      ) {
        return { ok: false, error: "That proposed exam slot is outside the exam window." };
      }

      const baseline = detectAllClashes(toSlotLikes(classes), toExamLikes(classes));
      const baselineKeys = new Set(baseline.map(clashKeyOf));
      const next = moveExamInSchedule(classes, exam.id, {
        date: `${date}T00:00:00.000Z`,
        startMin,
        endMin,
        hall: action.hall ?? null,
      });
      const nextClashes = detectAllClashes(toSlotLikes(next), toExamLikes(next));
      if (nextClashes.some((c) => c.a.id === exam.id || c.b.id === exam.id)) {
        return { ok: false, error: "That move still leaves this exam in a clash." };
      }
      if (nextClashes.some((c) => !baselineKeys.has(clashKeyOf(c)))) {
        return { ok: false, error: "That move would introduce a new clash." };
      }
      if (nextClashes.length > baseline.length) {
        return { ok: false, error: "That move increases the total number of clashes." };
      }

      const note = `AI clash resolver: moved ${exam.courseCode} exam from ${examText(exam)} to ${examText({
        date: `${date}T00:00:00.000Z`,
        startMin,
        endMin,
        hall: action.hall ?? null,
      })}.`;
      await saveExam(actor, {
        id: exam.id,
        classId: exam.classId,
        date,
        startMin,
        endMin,
        hall: action.hall ?? null,
      });
      await markActionResolved(actor, action, note);
      await recordAudit({
        actorId: actor.id,
        action: "clash.ai_reschedule_exam",
        entity: "ExamSchedule",
        entityId: exam.id,
        summary: note,
      });
      return {
        ok: true,
        message: `${exam.courseCode} exam moved to ${date} ${minLabel(startMin)}–${minLabel(endMin)}.`,
        affectedCount: Math.max(1, baseline.length - nextClashes.length),
      };
    }

    if (action.type === "REASSIGN_STUDENT_COURSE") {
      if (!action.studentId || !action.fromClassId || !action.toClassId) {
        return { ok: false, error: "Missing student or course for reassignment." };
      }
      const classes = await loadResolverData();
      const from = classes.find((c) => c.id === action.fromClassId);
      const to = classes.find((c) => c.id === action.toClassId);
      if (!from || !to) return { ok: false, error: "That course no longer exists — re-run the analysis." };
      if (!mayManageClass(actor, from)) {
        return { ok: false, error: "The source course is outside your timetable scope." };
      }
      if (from.id === to.id) return { ok: false, error: "Pick a different target course." };
      if (!sameDept(from.department, to.department) || from.semester !== to.semester) {
        return { ok: false, error: "The target section must be in the same department and term." };
      }

      const fromEnrollment = await prisma.enrollment.findUnique({
        where: { studentId_classId: { studentId: action.studentId, classId: from.id } },
      });
      if (!fromEnrollment || fromEnrollment.status !== "ACTIVE") {
        return { ok: false, error: "The student is not actively enrolled in the source course." };
      }
      const already = await prisma.enrollment.findUnique({
        where: { studentId_classId: { studentId: action.studentId, classId: to.id } },
      });
      if (already?.status === "ACTIVE") {
        return { ok: false, error: "The student is already enrolled in the target course." };
      }

      const others = classes.filter(
        (c) =>
          c.id !== from.id &&
          c.enrollments.some((e) => e.studentId === action.studentId && e.status === "ACTIVE"),
      );
      if (overlapsAny(to, others)) {
        return { ok: false, error: "The target section still clashes with another active course." };
      }

      const student = await prisma.user.findUnique({
        where: { id: action.studentId },
        select: { name: true, registrationNo: true },
      });
      if (!student) return { ok: false, error: "The student record no longer exists." };

      const report = action.clashReportId
        ? await prisma.clashReport.findUnique({ where: { id: action.clashReportId } })
        : null;
      const note = `AI clash resolver: reassigned ${student.name} from ${classLabel(from)} to ${classLabel(to)}.`;

      await prisma.$transaction(async (tx) => {
        await tx.enrollment.update({
          where: { studentId_classId: { studentId: action.studentId!, classId: from.id } },
          data: { status: "DROPPED" },
        });
        await tx.enrollment.upsert({
          where: { studentId_classId: { studentId: action.studentId!, classId: to.id } },
          update: { status: "ACTIVE" },
          create: { studentId: action.studentId!, classId: to.id, status: "ACTIVE" },
        });
        if (report && report.status === "OPEN") {
          await tx.clashReport.update({
            where: { id: report.id },
            data: {
              status: "RESOLVED",
              resolutionNote: note.slice(0, 1000),
              handledById: actor.id,
              handledAt: new Date(),
            },
          });
        }
      });

      if (action.clashKey) {
        // Best-effort post-commit ledger write: the reassignment transaction
        // already succeeded, so a ledger failure must not report the fix failed.
        try {
          await prisma.clashResolution.upsert({
            where: { key: action.clashKey },
            update: { note: note.slice(0, 500), resolvedById: actor.id, resolvedAt: new Date() },
            create: { key: action.clashKey, note: note.slice(0, 500), resolvedById: actor.id },
          });
        } catch (error) {
          console.error("[ai] clash resolution ledger failed:", error instanceof Error ? error.message : String(error));
        }
      }
      if (report && report.status === "OPEN") {
        await notifyUser(report.reportedById, {
          type: "CLASH",
          title: "Your clash report was resolved",
          body: note.slice(0, 200),
          link: "/clashes",
        }).catch(() => undefined);
        await recordAudit({
          actorId: actor.id,
          action: "clash.resolve",
          entity: "ClashReport",
          entityId: report.id,
          summary: note,
        });
      }
      await recordAudit({
        actorId: actor.id,
        action: "clash.ai_reassign",
        entity: "Enrollment",
        entityId: to.id,
        summary: `${student.name}: ${classLabel(from)} -> ${classLabel(to)}`,
      });
      await notifyUser(action.studentId, {
        type: "CLASH",
        title: "Course reassigned by the clash resolver",
        body: `You were moved from ${classLabel(from)} to ${classLabel(to)}. Your timetable and exams update automatically.`,
        link: "/timetable",
      }).catch(() => undefined);

      return {
        ok: true,
        message: `${student.name} reassigned from ${classLabel(from)} to ${classLabel(to)}.`,
        affectedCount: 1,
      };
    }

    return { ok: false, error: "Unknown clash action." };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof ServiceError ? error.message : "The clash fix could not be applied — try again.",
    };
  }
}

// ── Auto-resolve ───────────────────────────────────────────────────────────

export async function autoResolveAllClashes(actor: User): Promise<AutoResolveResult> {
  if (!can(actor.role, "clashes.manage")) {
    throw new ServiceError("forbidden", "Not permitted to resolve timetable clashes", 403);
  }

  const resolved: AutoResolveResult["resolved"] = [];
  const attempted = new Set<string>();

  for (let round = 0; round < 10; round += 1) {
    const classes = await loadResolverData();
    const clashes = detectAllClashes(toSlotLikes(classes), toExamLikes(classes));
    if (clashes.length === 0) break;

    let appliedThisRound = false;
    for (const clash of clashes) {
      const options = optionsForClash(classes, clash);
      for (const option of options) {
        if (attempted.has(option.id)) continue;
        attempted.add(option.id);
        const result = await applyAiClashResolution(actor, option);
        if (result.ok) {
          resolved.push({ clashLabel: clash.detail, actionSummary: result.message });
          appliedThisRound = true;
          break;
        }
      }
      if (appliedThisRound) break;
    }
    if (!appliedThisRound) break;
  }

  // Student reports: try a clean reassignment, then schedule relief.
  const reports = await loadOpenReports();
  for (const report of reports) {
    if (resolved.length >= 20) break;
    const classes = await loadResolverData();
    const candidates: AiClashOption[] = [];
    candidates.push(
      ...findStudentReassignmentOptions(classes, report.reportedById, {
        fromClassId: report.classId ?? undefined,
        allowNoConflict: true,
        limit: 2,
      }),
    );
    if (report.classId) {
      const cls = classes.find((c) => c.id === report.classId);
      if (cls) {
        for (const slot of cls.slots) {
          candidates.push(
            ...findSlotMoveOptions(classes, fakeSlotClash(slot, report.description), {
              limit: 1,
              allowNoReduction: true,
            }).map((o) => ({ ...o, clashKey: undefined })),
          );
        }
      }
    }
    if (report.examId) {
      const exam = classes.flatMap((c) => c.exams).find((e) => e.id === report.examId);
      if (exam) {
        candidates.push(
          ...findExamMoveOptions(classes, fakeExamClash(exam, report.description), {
            limit: 1,
            allowNoReduction: true,
          }).map((o) => ({ ...o, clashKey: undefined })),
        );
      }
    }

    for (const candidate of uniqueBy(candidates, (c) => c.id)) {
      if (attempted.has(candidate.id)) continue;
      attempted.add(candidate.id);
      const result = await applyAiClashResolution(actor, { ...candidate, clashReportId: report.id });
      if (result.ok) {
        resolved.push({ clashLabel: report.description, actionSummary: result.message });
        break;
      }
    }
  }

  const finalClasses = await loadResolverData();
  const remainingClashes = detectAllClashes(toSlotLikes(finalClasses), toExamLikes(finalClasses)).length;
  const remainingReports = (await loadOpenReports()).length;
  const remainingCount = remainingClashes + remainingReports;

  const fallbackSummary =
    resolved.length > 0
      ? `Resolved ${resolved.length} item${resolved.length === 1 ? "" : "s"}; ${remainingCount} still need attention.`
      : remainingCount > 0
        ? `No verified automatic fix was applied; ${remainingCount} item${remainingCount === 1 ? "" : "s"} need manual review.`
        : "No clashes or open reports remain.";

  try {
    const llm = await callLLM(
      [
        {
          role: "system",
          content:
            "Summarise this UniSphere clash-resolution changelog in 2 concise sentences. Return plain text only.",
        },
        {
          role: "user",
          content: JSON.stringify({ resolved: resolved.slice(0, 10), remainingCount }),
        },
      ],
      [fallbackSummary],
    );
    return {
      resolved,
      remainingCount,
      aiSummary: llm.fallback ? fallbackSummary : llm.text.trim().slice(0, 800) || fallbackSummary,
    };
  } catch {
    return { resolved, remainingCount, aiSummary: fallbackSummary };
  }
}

// ── Student advisor ────────────────────────────────────────────────────────

export async function getStudentClashSuggestions(student: User): Promise<StudentClashSuggestions> {
  if (student.role !== "STUDENT") {
    throw new ServiceError("forbidden", "Clash suggestions are for students", 403);
  }

  const classes = await loadResolverData();
  const conflicts = findStudentTimetableConflicts(classes, student.id);
  const blockedElectives = findBlockedElectives(classes, student.id);
  const tightGaps = findTightGaps(classes, student.id);
  const reassignments = findStudentReassignmentOptions(classes, student.id, { limit: 3 });
  const freeAlternatives = findFreeAlternatives(classes, student.id, 3);

  const alternatives: StudentAlternative[] = uniqueBy(
    [
      ...reassignments.map((o) => ({
        label: o.label,
        detail: `${o.before} -> ${o.after}. ${o.rationale}`,
      })),
      ...freeAlternatives,
    ],
    (a) => a.label,
  );

  const reportDraft =
    conflicts[0] ??
    blockedElectives[0] ??
    tightGaps[0] ??
    "Please review my timetable for a possible clash.";

  const fallback = buildDeterministicNarrative({
    activeClashCount: conflicts.length,
    openReportCount: 0,
    options: reassignments,
    proactiveRisks: uniqueStrings([...blockedElectives, ...tightGaps]),
  });

  // Student summaries should read as advice, not an operator console.
  const fallbackNarrative: AiNarrative = {
    ...fallback,
    summary:
      conflicts.length > 0
        ? `Your timetable has ${conflicts.length} clash${conflicts.length === 1 ? "" : "es"}.${reassignments[0] ? ` A safe swap is ${reassignments[0].label}.` : ""}`
        : blockedElectives.length > 0
          ? `No active clash, but ${blockedElectives.length} current-term option${blockedElectives.length === 1 ? "" : "s"} would collide with your schedule. Ask your coordinator about a section change or submit a report.`
          : "No timetable or exam clash was detected in your current schedule.",
    suggestions: uniqueStrings([
      ...reassignments.slice(0, 2).map((o) => `${o.label} — ${o.rationale}`),
      ...freeAlternatives.slice(0, 2).map((a) => `${a.label} is free: ${a.detail}`),
      ...(conflicts.length > 0 || blockedElectives.length > 0
        ? ["If the clash is real, submit a clash report so the coordinator can correct the official record."]
        : []),
    ]).slice(0, 6),
  };

  const facts = {
    task: "Advise the student on verified timetable/exam clashes and safe alternatives. Do not invent courses or times.",
    conflicts,
    blockedElectives,
    tightGaps,
    verifiedAlternatives: alternatives,
    reportDraft,
  };
  const narrated = await narrateClashes(
    facts,
    fallbackNarrative,
    reassignments.map((o) => o.id),
  );

  return {
    mode: narrated.mode,
    provider: narrated.provider,
    summary: narrated.narrative.summary,
    conflicts,
    blockedElectives,
    alternatives,
    suggestions: narrated.narrative.suggestions,
    reportDraft,
  };
}
