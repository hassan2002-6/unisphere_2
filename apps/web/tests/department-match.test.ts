import { describe, expect, it } from "vitest";
import { departmentAliases, departmentWhere, sameDepartment } from "@/lib/department-match";

/**
 * Department matching — the bug this fixes: course sections store a code ("CS")
 * while student records store the full name ("Computer Science"), and Prisma's
 * `in` filter is case-sensitive, so every student's timetable and exam page came
 * back empty.
 */

describe("department matching", () => {
  it("matches a course code against a full department name", () => {
    expect(sameDepartment("CS", "Computer Science")).toBe(true);
    expect(sameDepartment("Computer Science", "CS")).toBe(true);
    expect(sameDepartment("SE", "Software Engineering")).toBe(true);
    expect(sameDepartment("PharmD", "Doctor of Pharmacy")).toBe(true);
  });

  it("keeps different departments apart", () => {
    expect(sameDepartment("CS", "SE")).toBe(false);
    expect(sameDepartment("Computer Science", "Management Science")).toBe(false);
    expect(sameDepartment("CS", null)).toBe(false);
    expect(sameDepartment("", "CS")).toBe(false);
  });

  it("emits the casings the database actually stores", () => {
    const aliases = departmentAliases("Computer Science");
    expect(aliases).toContain("Computer Science");
    expect(aliases).toContain("computer science");
    expect(aliases).toContain("CS");
    expect(aliases).toContain("cs");

    const codeAliases = departmentAliases("CS");
    expect(codeAliases).toContain("CS");
    expect(codeAliases).toContain("Computer Science");
  });

  it("never widens a query", () => {
    // Empty input must match nothing rather than everything.
    expect(departmentWhere(null).department.in).toEqual(["__no_such_department__"]);
    expect(departmentWhere("").department.in).toEqual(["__no_such_department__"]);
    // An unknown department is passed through literally and never picks up
    // another department's aliases.
    const unknown = departmentWhere("No Such Department").department.in;
    expect(unknown.length).toBeGreaterThan(0);
    expect(unknown).not.toContain("CS");
    expect(unknown).not.toContain("Computer Science");
    // Known values carry the casings the data actually uses.
    expect(departmentWhere("CS").department.in).toContain("CS");
    expect(departmentWhere("CS").department.in).toContain("Computer Science");
  });

});
