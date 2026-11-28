/**
 * Student-issue policy (demo phase 3) — pure rules shared by the service, the
 * pages and the unit tests. No Prisma here.
 *
 * An "issue" is a student's academic/administrative request (timetable clash,
 * wrong section/semester, missing result, …) that their Course Coordinator
 * reviews and resolves. It is deliberately separate from a complaint (an
 * official grievance) and from the correction-approval flow (which is how
 * official grades are changed: faculty request → academic authority decision).
 */

export const ISSUE_KINDS = [
  "TIMETABLE_CONFLICT",
  "SECTION_CORRECTION",
  "SEMESTER_CORRECTION",
  "MISSING_RESULT",
  "COURSE_REGISTRATION",
  "ENROLLMENT_CORRECTION",
  "OTHER",
] as const;

export type IssueKind = (typeof ISSUE_KINDS)[number];

export const ISSUE_KIND_LABELS: Record<IssueKind, string> = {
  TIMETABLE_CONFLICT: "Timetable clash",
  SECTION_CORRECTION: "Wrong section",
  SEMESTER_CORRECTION: "Wrong semester",
  MISSING_RESULT: "Missing result",
  COURSE_REGISTRATION: "Course registration",
  ENROLLMENT_CORRECTION: "Enrollment correction",
  OTHER: "Other academic issue",
};

export const ISSUE_STATUSES = ["SUBMITTED", "UNDER_REVIEW", "WAITING_INFO", "RESOLVED", "REJECTED"] as const;

export type IssueStatus = (typeof ISSUE_STATUSES)[number];

export const ISSUE_STATUS_LABELS: Record<IssueStatus, string> = {
  SUBMITTED: "Submitted",
  UNDER_REVIEW: "Under review",
  WAITING_INFO: "Waiting for information",
  RESOLVED: "Resolved",
  REJECTED: "Rejected",
};

/** Pastel tone names used by StatusBadge (see setup2.html signature palette). */
export function statusTone(status: IssueStatus): "info" | "warning" | "success" | "danger" {
  switch (status) {
    case "SUBMITTED":
      return "info";
    case "UNDER_REVIEW":
      return "warning";
    case "WAITING_INFO":
      return "warning";
    case "RESOLVED":
      return "success";
    default:
      return "danger";
  }
}

export const TERMINAL_STATUSES: readonly IssueStatus[] = ["RESOLVED", "REJECTED"];

export function isTerminal(status: IssueStatus): boolean {
  return TERMINAL_STATUSES.includes(status);
}

/**
 * Allowed moves. A resolved/rejected issue is final; the student can add the
 * information a coordinator asked for (WAITING_INFO → UNDER_REVIEW).
 */
const TRANSITIONS: Record<IssueStatus, readonly IssueStatus[]> = {
  SUBMITTED: ["UNDER_REVIEW", "WAITING_INFO", "RESOLVED", "REJECTED"],
  UNDER_REVIEW: ["WAITING_INFO", "RESOLVED", "REJECTED"],
  WAITING_INFO: ["UNDER_REVIEW", "RESOLVED", "REJECTED"],
  RESOLVED: [],
  REJECTED: [],
};

export function canTransition(from: IssueStatus, to: IssueStatus): boolean {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

/** Only the coordinator (or an admin) may move an issue, and only forward. */
export function mayDecide(role: string): boolean {
  return role === "COORDINATOR" || role === "ADMIN";
}

/**
 * Fields a coordinator may correct from an issue. Official academic results,
 * GPA, fee status and identity are intentionally absent — those follow the
 * audited correction-approval workflow with the academic authority.
 */
export const CORRECTABLE_FIELDS = ["section", "semester"] as const;
export type CorrectableField = (typeof CORRECTABLE_FIELDS)[number];

export const CORRECTABLE_FIELD_LABELS: Record<CorrectableField, string> = {
  section: "Section",
  semester: "Semester",
};

export function isCorrectableField(value: string): value is CorrectableField {
  return (CORRECTABLE_FIELDS as readonly string[]).includes(value);
}

/** Corrections that an issue kind naturally leads to (form preselect). */
export function suggestedField(kind: IssueKind): CorrectableField | null {
  if (kind === "SECTION_CORRECTION") return "section";
  if (kind === "SEMESTER_CORRECTION") return "semester";
  return null;
}

export const MIN_DETAILS = 20;
export const MAX_DETAILS = 2000;
export const MAX_TITLE = 120;
export const MAX_NOTE = 1000;

export function validateNewIssue(input: { title: string; details: string }): string | null {
  const title = input.title.trim();
  const details = input.details.trim();
  if (title.length < 5) return "Give the issue a short title (at least 5 characters).";
  if (title.length > MAX_TITLE) return `Keep the title under ${MAX_TITLE} characters.`;
  if (details.length < MIN_DETAILS) return `Describe the issue in at least ${MIN_DETAILS} characters so it can be reviewed.`;
  if (details.length > MAX_DETAILS) return `Keep the description under ${MAX_DETAILS} characters.`;
  return null;
}

/** A resolution/rejection must explain the outcome to the student. */
export function requiresResolutionNote(status: IssueStatus): boolean {
  return status === "RESOLVED" || status === "REJECTED";
}

export function validateNote(note: string): string | null {
  if (note.trim().length > MAX_NOTE) return `Keep the note under ${MAX_NOTE} characters.`;
  return null;
}

/** Reference number: ISS-<year>-<seq>, sequential per year. */
export function issueReference(year: number, sequence: number): string {
  return `ISS-${year}-${String(sequence).padStart(4, "0")}`;
}
