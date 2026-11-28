import { describe, expect, it } from "vitest";
import {
  CORRECTABLE_FIELDS,
  ISSUE_KINDS,
  ISSUE_STATUSES,
  canTransition,
  isCorrectableField,
  isTerminal,
  issueReference,
  mayDecide,
  requiresResolutionNote,
  suggestedField,
  validateNewIssue,
} from "@/lib/issue-policy";

/**
 * Student-issue policy (demo phase 3). These are the rules the coordinator
 * desk and the student form rely on: status machine, permitted corrections and
 * validation — asserted without a database.
 */

describe("issue status machine", () => {
  it("moves an issue forward only", () => {
    expect(canTransition("SUBMITTED", "UNDER_REVIEW")).toBe(true);
    expect(canTransition("SUBMITTED", "RESOLVED")).toBe(true);
    expect(canTransition("UNDER_REVIEW", "WAITING_INFO")).toBe(true);
    expect(canTransition("WAITING_INFO", "UNDER_REVIEW")).toBe(true);
    expect(canTransition("WAITING_INFO", "RESOLVED")).toBe(true);
  });

  it("never reopens a closed issue and never goes backwards", () => {
    expect(canTransition("RESOLVED", "UNDER_REVIEW")).toBe(false);
    expect(canTransition("REJECTED", "SUBMITTED")).toBe(false);
    expect(canTransition("UNDER_REVIEW", "SUBMITTED")).toBe(false);
  });

  it("knows which statuses are terminal", () => {
    expect(isTerminal("RESOLVED")).toBe(true);
    expect(isTerminal("REJECTED")).toBe(true);
    expect(isTerminal("WAITING_INFO")).toBe(false);
  });

  it("requires a written outcome when closing", () => {
    expect(requiresResolutionNote("RESOLVED")).toBe(true);
    expect(requiresResolutionNote("REJECTED")).toBe(true);
    expect(requiresResolutionNote("UNDER_REVIEW")).toBe(false);
  });

  it("only coordinators and admins may decide", () => {
    expect(mayDecide("COORDINATOR")).toBe(true);
    expect(mayDecide("ADMIN")).toBe(true);
    expect(mayDecide("FACULTY")).toBe(false);
    expect(mayDecide("STUDENT")).toBe(false);
    expect(mayDecide("FYP_HEAD")).toBe(false);
  });

  it("covers every status in the enum", () => {
    expect(ISSUE_STATUSES).toEqual(["SUBMITTED", "UNDER_REVIEW", "WAITING_INFO", "RESOLVED", "REJECTED"]);
  });
});

describe("permitted corrections", () => {
  it("allows section and semester only — never grades, GPA, fees or identity", () => {
    expect(CORRECTABLE_FIELDS).toEqual(["section", "semester"]);
    expect(isCorrectableField("section")).toBe(true);
    expect(isCorrectableField("semester")).toBe(true);
    for (const forbidden of ["gpa", "cgpa", "grade", "feeStatus", "registrationNo", "email", "department", "program"]) {
      expect(isCorrectableField(forbidden)).toBe(false);
    }
  });

  it("pre-selects the field an issue kind usually needs", () => {
    expect(suggestedField("SECTION_CORRECTION")).toBe("section");
    expect(suggestedField("SEMESTER_CORRECTION")).toBe("semester");
    expect(suggestedField("TIMETABLE_CONFLICT")).toBeNull();
    expect(suggestedField("MISSING_RESULT")).toBeNull();
  });
});

describe("issue submission validation", () => {
  it("accepts a well-formed issue", () => {
    expect(validateNewIssue({ title: "Wrong section on my record", details: "x".repeat(40) })).toBeNull();
  });

  it("rejects a short title or a thin description", () => {
    expect(validateNewIssue({ title: "Hi", details: "x".repeat(40) })).toMatch(/title/i);
    expect(validateNewIssue({ title: "Wrong section on my record", details: "too short" })).toMatch(/describe/i);
  });

  it("caps the title and the description", () => {
    expect(validateNewIssue({ title: "x".repeat(200), details: "y".repeat(40) })).toMatch(/under/i);
    expect(validateNewIssue({ title: "A real title here", details: "y".repeat(3000) })).toMatch(/under/i);
  });

  it("offers every issue kind", () => {
    expect(ISSUE_KINDS).toContain("TIMETABLE_CONFLICT");
    expect(ISSUE_KINDS).toContain("SECTION_CORRECTION");
    expect(ISSUE_KINDS.length).toBeGreaterThanOrEqual(6);
  });
});

describe("reference numbers", () => {
  it("uses ISS-<year>-<0000> and pads the sequence", () => {
    expect(issueReference(2026, 1)).toBe("ISS-2026-0001");
    expect(issueReference(2026, 42)).toBe("ISS-2026-0042");
    expect(issueReference(2026, 9001)).toBe("ISS-2026-9001");
  });
});
