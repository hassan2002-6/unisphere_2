import { describe, expect, it } from "vitest";
import {
  maySelfEdit,
  maySetAvatar,
  PROTECTED_STUDENT_FIELDS,
  SELF_EDITABLE,
  SELF_FIELDS,
  SELF_FIELD_LABELS,
} from "@/lib/profile-policy";
import type { Role } from "@/lib/rbac";

/**
 * W2 — §5 field-level profile policy and §19 tests 3 & 4:
 *  - students can never edit protected official academic/financial fields;
 *  - only authorized administrators change a student's official photograph.
 */

const ROLES: Role[] = ["STUDENT", "FACULTY", "COORDINATOR", "FYP_HEAD", "ADMIN"];

/** Keys that must be refused for students — derived from the spec's list. */
const PROTECTED_KEYS = [
  "registrationNo",
  "universityId",
  "email",
  "department",
  "program",
  "programme",
  "batch",
  "semester",
  "section",
  "gpa",
  "cgpa",
  "feeStatus",
  "fees",
  "admitCardEligibility",
  "admitCard",
  "role",
  "isActive",
];

describe("self-edit field policy (§5)", () => {
  it("every role self-edits exactly its own permitted list", () => {
    for (const role of ROLES) {
      for (const field of SELF_FIELDS) {
        const expected = (SELF_EDITABLE[role] as readonly string[]).includes(field);
        expect(maySelfEdit(role, field), `${role} × ${field}`).toBe(expected);
      }
    }
  });

  it("students may edit only personal contact fields — never official records", () => {
    expect(SELF_EDITABLE.STUDENT).toEqual(["name", "phone", "personalEmail", "address"]);
    for (const key of PROTECTED_KEYS) {
      expect(maySelfEdit("STUDENT", key), `student × ${key}`).toBe(false);
    }
  });

  it("university ID, official email, department, programme, batch, semester, section, GPA, fees and admit cards are protected", () => {
    const joined = PROTECTED_STUDENT_FIELDS.join(" | ").toLowerCase();
    for (const token of ["university id", "official university email", "department", "programme", "batch", "semester", "section", "gpa", "fee", "admit-card"]) {
      expect(joined).toContain(token);
    }
  });

  it("no role's self-editable list can contain a protected official field", () => {
    for (const role of ROLES) {
      for (const field of SELF_EDITABLE[role]) {
        for (const key of PROTECTED_KEYS) {
          expect(field.toLowerCase()).not.toBe(key.toLowerCase());
        }
      }
    }
  });

  it("staff personal fields differ from student ones (officeHours staff-only, address student-only)", () => {
    expect(maySelfEdit("FACULTY", "officeHours")).toBe(true);
    expect(maySelfEdit("STUDENT", "officeHours")).toBe(false);
    expect(maySelfEdit("STUDENT", "address")).toBe(true);
    expect(maySelfEdit("FACULTY", "address")).toBe(false);
  });

  it("every role may edit its own name; labels exist for every field", () => {
    for (const role of ROLES) expect(maySelfEdit(role, "name")).toBe(true);
    for (const field of SELF_FIELDS) expect(SELF_FIELD_LABELS[field]).toBeTruthy();
  });
});

describe("official-photograph policy (§5, §19-4)", () => {
  const student = { id: "s1", role: "STUDENT" as Role };
  const otherStudent = { id: "s2", role: "STUDENT" as Role };
  const faculty = { id: "f1", role: "FACULTY" as Role };
  const otherFaculty = { id: "f2", role: "FACULTY" as Role };
  const admin = { id: "a1", role: "ADMIN" as Role };

  it("a student cannot change their own official photograph", () => {
    const decision = maySetAvatar(student, student, false);
    expect(decision.ok).toBe(false);
    if (!decision.ok) expect(decision.message.toLowerCase()).toContain("coordination office");
  });

  it("faculty cannot change a student's photograph (admin-managed only)", () => {
    const decision = maySetAvatar(faculty, otherStudent, false);
    expect(decision.ok).toBe(false);
  });

  it("an administrator can change a student's photograph", () => {
    expect(maySetAvatar(admin, student, true).ok).toBe(true);
    expect(maySetAvatar(admin, otherStudent, true).ok).toBe(true);
  });

  it("staff may change their own photograph", () => {
    expect(maySetAvatar(faculty, faculty, false).ok).toBe(true);
    expect(maySetAvatar(admin, admin, true).ok).toBe(true);
  });

  it("nobody changes another staff member's photograph without the admin capability", () => {
    const denied = maySetAvatar(faculty, otherFaculty, false);
    expect(denied.ok).toBe(false);
    expect(maySetAvatar(faculty, otherFaculty, true).ok).toBe(true);
  });
});
