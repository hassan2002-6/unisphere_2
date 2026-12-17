import { describe, expect, it } from "vitest";
import {
  STUDENT_PROGRAM_DEPARTMENTS,
  STUDENT_REGISTRATION_NO_RE,
  validateStudentRegistration,
  type StudentRegistrationInput,
} from "@/server/services/accounts";

const valid: StudentRegistrationInput = {
  name: "Ayesha Khan",
  email: "ayesha.khan@shu.edu.pk",
  registrationNo: "S26CSC001",
  department: "Computer Science",
  program: "BSCS",
  batch: "2026",
  semester: 1,
  section: "A",
  password: "UniSphere#New2026",
  confirmPassword: "UniSphere#New2026",
};

describe("public student registration validation", () => {
  it("accepts a complete, consistent student application", () => {
    expect(validateStudentRegistration(valid)).toBeNull();
  });

  it("requires a Salim Habib University email address", () => {
    expect(validateStudentRegistration({ ...valid, email: "ayesha@gmail.com" })).toMatch(/@shu\.edu\.pk/);
    expect(validateStudentRegistration({ ...valid, email: "ayesha@student.shu.edu.pk" })).toMatch(/@shu\.edu\.pk/);
  });

  it("accepts the university Student ID formats used by existing cohorts", () => {
    expect(STUDENT_REGISTRATION_NO_RE.test("S22CSC001")).toBe(true);
    expect(STUDENT_REGISTRATION_NO_RE.test("S22PHM002")).toBe(true);
    expect(STUDENT_REGISTRATION_NO_RE.test("S26SE001")).toBe(true);
    expect(STUDENT_REGISTRATION_NO_RE.test("S1CSC001")).toBe(false);
    expect(STUDENT_REGISTRATION_NO_RE.test("S26CSC1")).toBe(false);
  });

  it("requires the department that offers the selected programme", () => {
    expect(validateStudentRegistration({ ...valid, department: "Management Science" })).toMatch(/department/);
    expect(
      validateStudentRegistration({
        ...valid,
        program: "PharmD",
        department: STUDENT_PROGRAM_DEPARTMENTS.PharmD,
        registrationNo: "S26PHM001",
      }),
    ).toBeNull();
  });

  it("enforces password strength and confirmation", () => {
    expect(validateStudentRegistration({ ...valid, password: "short", confirmPassword: "short" })).toMatch(/15/);
    expect(
      validateStudentRegistration({
        ...valid,
        password: "alllowercasepassword1",
        confirmPassword: "alllowercasepassword1",
      }),
    ).toMatch(/uppercase/);
    expect(validateStudentRegistration({ ...valid, confirmPassword: "Different#Password2026" })).toMatch(/match/);
  });

  it("validates batch, semester and section", () => {
    expect(validateStudentRegistration({ ...valid, batch: "26" })).toMatch(/batch/);
    expect(validateStudentRegistration({ ...valid, semester: 9 })).toMatch(/semester/);
    expect(validateStudentRegistration({ ...valid, section: "D" })).toMatch(/section/);
  });
});
