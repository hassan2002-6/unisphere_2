import { describe, expect, it } from "vitest";
import { detectAllClashes, minLabel, type ExamLike, type SlotLike } from "@/server/clash";
import { validateSelection, MAX_CREDITS_PER_REQUEST } from "@/server/services/enrollment";

/**
 * The clash detector must report genuine overlaps and stay silent otherwise.
 * The live database showed 13 findings; 5 slot-level overlaps are real data, and
 * the exam-vs-class ones are genuine only because the term matches.
 */

const slot = (over: Partial<SlotLike> & { id: string }): SlotLike => ({
  classId: over.classId ?? `c-${over.id}`,
  day: "MON",
  startMin: 540,
  endMin: 660,
  courseCode: "CS-301",
  section: "A",
  semester: "Fall 2026",
  ...over,
});

const exam = (over: Partial<ExamLike> & { id: string }): ExamLike => ({
  courseTitle: "CS-301 Data Structures & Algorithms",
  date: "2026-12-15T00:00:00.000Z", // a Tuesday
  startMin: 540,
  endMin: 660,
  hall: "Hall A",
  section: "A",
  term: "Fall 2026",
  courseCode: "CS-301",
  className: "Data Structures & Algorithms",
  ...over,
});

describe("exam-vs-class clashes are term aware", () => {
  it("flags an exam that overlaps a class in the same term on that weekday", () => {
    // 15 Dec 2026 is a Tuesday; this class runs Tuesday 09:00–11:00.
    const clashes = detectAllClashes([slot({ id: "s1", day: "TUE", semester: "Fall 2026" })], [exam({ id: "e1", classId: "other" })]);
    const examClash = clashes.filter((c) => c.kind === "exam-vs-class");
    expect(examClash).toHaveLength(1);
    expect(examClash[0].detail).toContain("CS-301 Data Structures & Algorithms exam");
    expect(examClash[0].detail).toContain("TUE 09:00–11:00");
  });

  it("does NOT flag a class from another term", () => {
    const clashes = detectAllClashes([slot({ id: "s1", day: "TUE", semester: "Spring 2026" })], [exam({ id: "e1", classId: "other" })]);
    expect(clashes.filter((c) => c.kind === "exam-vs-class")).toHaveLength(0);
  });

  it("never flags the exam against its own class", () => {
    const clashes = detectAllClashes([slot({ id: "s1", day: "TUE", classId: "c1" })], [exam({ id: "e1", classId: "c1" })]);
    expect(clashes.filter((c) => c.kind === "exam-vs-class")).toHaveLength(0);
  });

  it("labels the exam from its class, not a stale courseTitle", () => {
    const clashes = detectAllClashes(
      [slot({ id: "s1", day: "TUE", courseCode: "CS-302", section: "A" })],
      [exam({ id: "e1", classId: "c1", courseTitle: "DB Systems — Final", courseCode: "CS-302", className: "Database Systems" })],
    );
    const detail = clashes.find((c) => c.kind === "exam-vs-class")?.detail ?? "";
    expect(detail).toContain("CS-302 Database Systems exam");
    expect(detail).not.toContain("DB Systems — Final");
  });

  it("keeps a clean timetable clean", () => {
    const clashes = detectAllClashes(
      [slot({ id: "s1", day: "MON", startMin: 540, endMin: 660, room: "A-201" }), slot({ id: "s2", day: "WED", startMin: 540, endMin: 660, room: "A-201", classId: "c2", courseCode: "CS-302" })],
      [],
    );
    expect(clashes).toHaveLength(0);
  });

  it("formats minutes as HH:MM", () => {
    expect(minLabel(540)).toBe("09:00");
    expect(minLabel(0)).toBe("00:00");
    expect(minLabel(750)).toBe("12:30");
  });
});

describe("enrollment selection validation", () => {
  const course = (code: string, day: "MON" | "TUE" | "WED" | "THU" | "FRI", start: number, end: number, credits = 3) => ({
    classId: `id-${code}`,
    courseCode: code,
    credits,
    days: [{ day, startMin: start, endMin: end, room: "A-101" }],
  });

  it("accepts two non-overlapping courses", () => {
    const { issues } = validateSelection([course("CS-301", "MON", 540, 660), course("CS-302", "TUE", 540, 660)], [], 0);
    expect(issues).toHaveLength(0);
  });

  it("rejects two courses that overlap on the same day", () => {
    const { issues } = validateSelection([course("CS-301", "MON", 540, 660), course("CS-305", "MON", 600, 690)], [], 0);
    expect(issues.length).toBeGreaterThan(0);
    expect(issues.some((i) => /Clashes with CS-305/.test(i.message))).toBe(true);
    expect(issues.some((i) => /Clashes with CS-301/.test(i.message))).toBe(true);
  });

  it("allows touching blocks (end == start)", () => {
    const { issues } = validateSelection([course("CS-301", "MON", 540, 660), course("CS-305", "MON", 660, 780)], [], 0);
    expect(issues).toHaveLength(0);
  });

  it("rejects a course the student already takes", () => {
    const { issues } = validateSelection(
      [course("CS-301", "MON", 540, 660)],
      [{ classId: "id-CS-301", courseCode: "CS-301", days: [{ day: "MON", startMin: 540, endMin: 660 }] }],
      0,
    );
    expect(issues.some((i) => /already enrolled/i.test(i.message))).toBe(true);
  });

  it("rejects a clash with an already-enrolled course", () => {
    const { issues } = validateSelection(
      [course("CS-305", "MON", 600, 690)],
      [{ classId: "id-CS-301", courseCode: "CS-301", days: [{ day: "MON", startMin: 540, endMin: 660 }] }],
      0,
    );
    expect(issues.some((i) => /Clashes with your enrolled CS-301/.test(i.message))).toBe(true);
  });

  it("enforces the per-request credit limit without counting existing enrolments", () => {
    // A student already carrying 22 credits must still be able to request 3 more;
    // the limit is per request, otherwise no valid student could ever submit.
    const small = validateSelection([course("CS-301", "MON", 540, 660, 3)], [], 22);
    expect(small.issues.some((i) => /credit hours/.test(i.message))).toBe(false);
    expect(small.totalCredits).toBe(3);

    const big = validateSelection(
      [
        course("CS-301", "MON", 540, 660, 4),
        course("CS-302", "TUE", 540, 660, 4),
        course("CS-305", "WED", 540, 660, 4),
        course("CS-401", "THU", 540, 660, 4),
        course("CS-402", "FRI", 540, 660, 4),
      ],
      [],
      0,
    );
    expect(big.totalCredits).toBe(20);
    expect(big.issues.some((i) => /the limit is 18 per request/.test(i.message))).toBe(true);
  });

  it("does not double-report a course selected twice", () => {
    const same = course("CS-301", "MON", 540, 660);
    const { issues } = validateSelection([same, same], [], 0);
    expect(issues.some((i) => i.message === "Selected twice")).toBe(true);
  });
});
