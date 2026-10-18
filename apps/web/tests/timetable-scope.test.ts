import { describe, expect, it } from "vitest";
import {
  COORDINATION_OFFICE_DEPARTMENT,
  hasWideTimetableScope,
  mayAssignCoordinator,
  mayCreateClassIn,
  mayManageClass,
  scopeDescription,
  type ScopeUser,
} from "@/lib/timetable-scope";

/**
 * §19-10 — coordinator timetable scope (unit level; E2E block 4c exercises the
 * services against the database).
 */

const admin: ScopeUser = { id: "a1", role: "ADMIN", department: "Computer Science" };
const coordOffice: ScopeUser = { id: "c0", role: "COORDINATOR", department: COORDINATION_OFFICE_DEPARTMENT };
const coordCs: ScopeUser = { id: "c1", role: "COORDINATOR", department: "Computer Science" };
const coordOther: ScopeUser = { id: "c2", role: "COORDINATOR", department: "Electrical Engineering" };
const coordBare: ScopeUser = { id: "c3", role: "COORDINATOR", department: null };
const faculty: ScopeUser = { id: "f1", role: "FACULTY", department: "Computer Science" };
const student: ScopeUser = { id: "s1", role: "STUDENT", department: null };

const clsCs = { department: "Computer Science", coordinatorId: null };
const clsOther = { department: "Electrical Engineering", coordinatorId: null };
const clsAssigned = { department: "Electrical Engineering", coordinatorId: "c1" };

describe("mayManageClass()", () => {
  it("admin may manage every section", () => {
    expect(mayManageClass(admin, clsCs)).toBe(true);
    expect(mayManageClass(admin, clsOther)).toBe(true);
  });

  it("the coordination office may manage every section", () => {
    expect(mayManageClass(coordOffice, clsOther)).toBe(true);
  });

  it("a department coordinator manages their own department only", () => {
    expect(mayManageClass(coordCs, clsCs)).toBe(true);
    expect(mayManageClass(coordCs, clsOther)).toBe(false);
  });

  it("an explicitly assigned section is manageable even in another department", () => {
    expect(mayManageClass(coordCs, clsAssigned)).toBe(true);
  });

  it("assignment adds access; a department coordinator keeps their own department", () => {
    // clsAssigned lives in coordOther's department but is assigned to coordCs —
    // both criteria grant access (assignment is additive, not exclusive).
    expect(mayManageClass(coordOther, clsAssigned)).toBe(true);
    expect(mayManageClass(coordOther, clsOther)).toBe(true);
    // a coordinator of an unrelated department still has no access at all
    const unrelated = { id: "c9", role: "COORDINATOR", department: "Business Administration" };
    expect(mayManageClass(unrelated, clsAssigned)).toBe(false);
  });

  it("a coordinator with no configured department manages nothing", () => {
    expect(mayManageClass(coordBare, clsCs)).toBe(false);
  });

  it("non-coordinator roles never manage sections through this rule", () => {
    expect(mayManageClass(faculty, clsCs)).toBe(false);
    expect(mayManageClass(student, clsCs)).toBe(false);
  });

  it("department comparison is case/whitespace insensitive", () => {
    expect(mayManageClass(coordCs, { department: " computer science ", coordinatorId: null })).toBe(true);
  });
});

describe("mayCreateClassIn()", () => {
  it("allows the department coordinator and blocks others", () => {
    expect(mayCreateClassIn(coordCs, "Computer Science")).toBe(true);
    expect(mayCreateClassIn(coordCs, "Electrical Engineering")).toBe(false);
    expect(mayCreateClassIn(coordOther, "Computer Science")).toBe(false);
    expect(mayCreateClassIn(admin, "Anything")).toBe(true);
    expect(mayCreateClassIn(coordOffice, "Anything")).toBe(true);
    expect(mayCreateClassIn(coordBare, "Computer Science")).toBe(false);
  });
});

describe("mayAssignCoordinator() / scopeDescription()", () => {
  it("only admins and the coordination office reassign coordinators", () => {
    expect(mayAssignCoordinator(admin)).toBe(true);
    expect(mayAssignCoordinator(coordOffice)).toBe(true);
    expect(mayAssignCoordinator(coordCs)).toBe(false);
  });

  it("describes each scope in plain language", () => {
    expect(hasWideTimetableScope(admin)).toBe(true);
    expect(hasWideTimetableScope(coordCs)).toBe(false);
    expect(scopeDescription(coordCs)).toContain("Computer Science");
    expect(scopeDescription(coordBare).toLowerCase()).toContain("no department");
  });
});
