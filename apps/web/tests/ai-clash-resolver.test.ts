import { describe, expect, it } from "vitest";
import { detectAllClashes, type Clash } from "@/server/clash";
import {
  buildDeterministicNarrative,
  countScheduleClashes,
  findExamMoveOptions,
  findSlotMoveOptions,
  findStudentReassignmentOptions,
  findBlockedElectiveClasses,
  findBlockedElectives,
  mergeAiNarrative,
  moveExamInSchedule,
  moveSlotInSchedule,
  parseAiResolution,
  type AiNarrative,
  type ResolverClass,
  type ResolverExam,
  type ResolverSlot,
} from "@/server/services/ai-clash-resolver";

const slot = (over: Partial<ResolverSlot> & Pick<ResolverSlot, "id" | "classId" | "day" | "startMin" | "endMin">): ResolverSlot => ({
  room: null,
  labId: null,
  ...over,
});

const exam = (
  over: Partial<ResolverExam> & Pick<ResolverExam, "id" | "classId" | "courseCode" | "date" | "startMin" | "endMin">,
): ResolverExam => ({
  courseTitle: over.courseCode,
  hall: "Hall A",
  section: "A",
  facultyId: null,
  term: "Fall 2026",
  className: over.courseCode,
  department: "Computer Science",
  ...over,
});

const cls = (
  over: Partial<ResolverClass> & Pick<ResolverClass, "id" | "courseCode" | "section">,
): ResolverClass => ({
  title: over.courseCode,
  department: "Computer Science",
  semester: "Fall 2026",
  credits: 3,
  facultyId: null,
  coordinatorId: null,
  slots: [],
  exams: [],
  enrollments: [],
  ...over,
});

function applySlotOption(classes: ResolverClass[], option: {
  slotId?: string;
  day?: ResolverSlot["day"];
  startMin?: number;
  endMin?: number;
  room?: string | null;
}): ResolverClass[] {
  return moveSlotInSchedule(classes, option.slotId!, {
    day: option.day!,
    startMin: option.startMin!,
    endMin: option.endMin!,
    room: option.room ?? null,
  });
}

describe("findSlotMoveOptions()", () => {
  it("finds a verified conflict-free timetable slot move for room/faculty/cohort collisions", () => {
    const classes = [
      cls({
        id: "class-a",
        courseCode: "CS-101",
        section: "A",
        facultyId: "faculty-1",
        slots: [slot({ id: "slot-a", classId: "class-a", day: "MON", startMin: 540, endMin: 660, room: "R1" })],
      }),
      cls({
        id: "class-b",
        courseCode: "CS-201",
        section: "A",
        facultyId: "faculty-1",
        slots: [slot({ id: "slot-b", classId: "class-b", day: "MON", startMin: 540, endMin: 660, room: "R1" })],
      }),
    ];

    const before = countScheduleClashes(classes);
    expect(before).toBeGreaterThan(1);

    const clash = detectAllClashes(
      classes.flatMap((c) =>
        c.slots.map((s) => ({
          ...s,
          facultyId: c.facultyId,
          courseCode: c.courseCode,
          section: c.section,
          semester: c.semester,
          department: c.department,
        })),
      ),
      [],
    )[0] as Clash;

    const options = findSlotMoveOptions(classes, clash, { limit: 4 });
    expect(options.length).toBeGreaterThan(0);
    expect(options[0].type).toBe("RESCHEDULE_SLOT");

    const after = countScheduleClashes(applySlotOption(classes, options[0]));
    expect(after).toBeLessThan(before);
    expect(after).toBe(0);
  });
});

describe("findExamMoveOptions()", () => {
  it("finds a verified conflict-free exam move for exam-hall and exam-vs-class collisions", () => {
    // 2026-12-15 is a Tuesday.
    const classes = [
      cls({
        id: "class-a",
        courseCode: "CS-301",
        section: "A",
        facultyId: "faculty-1",
        exams: [
          exam({
            id: "exam-a",
            classId: "class-a",
            courseCode: "CS-301",
            date: "2026-12-15T00:00:00.000Z",
            startMin: 960,
            endMin: 1080,
            hall: "Hall A",
            section: "A",
          }),
        ],
      }),
      cls({
        id: "class-b",
        courseCode: "CS-302",
        section: "B",
        facultyId: "faculty-2",
        exams: [
          exam({
            id: "exam-b",
            classId: "class-b",
            courseCode: "CS-302",
            date: "2026-12-15T00:00:00.000Z",
            startMin: 960,
            endMin: 1080,
            hall: "Hall A",
            section: "B",
          }),
        ],
      }),
      cls({
        id: "class-c",
        courseCode: "CS-303",
        section: "A",
        facultyId: "faculty-3",
        slots: [slot({ id: "slot-c", classId: "class-c", day: "TUE", startMin: 960, endMin: 1080, room: "R9" })],
      }),
    ];

    const before = countScheduleClashes(classes);
    expect(before).toBeGreaterThanOrEqual(2);

    const slotLikes = classes.flatMap((c) =>
      c.slots.map((s) => ({
        ...s,
        facultyId: c.facultyId,
        courseCode: c.courseCode,
        section: c.section,
        semester: c.semester,
        department: c.department,
      })),
    );
    const examLikes = classes.flatMap((c) =>
      c.exams.map((e) => ({
        ...e,
        section: c.section,
        facultyId: c.facultyId,
        term: c.semester,
        courseCode: c.courseCode,
        className: c.title,
        department: c.department,
      })),
    );
    const clashes = detectAllClashes(slotLikes, examLikes);
    const examVsClass = clashes.find((c) => c.kind === "exam-vs-class");
    expect(examVsClass).toBeDefined();

    const options = findExamMoveOptions(classes, examVsClass!, { limit: 4 });
    expect(options.length).toBeGreaterThan(0);
    expect(options[0].type).toBe("RESCHEDULE_EXAM");

    const option = options[0];
    const after = moveExamInSchedule(classes, option.examId!, {
      date: `${option.date}T00:00:00.000Z`,
      startMin: option.startMin!,
      endMin: option.endMin!,
      hall: option.hall ?? null,
    });
    expect(countScheduleClashes(after)).toBeLessThan(before);
    expect(countScheduleClashes(after)).toBe(0);
  });
});

describe("findStudentReassignmentOptions()", () => {
  it("finds a non-clashing alternative section for a student with overlapping enrollments", () => {
    const classes = [
      cls({
        id: "cs803-a",
        courseCode: "CS-803",
        section: "A",
        facultyId: "faculty-1",
        slots: [slot({ id: "s803a", classId: "cs803-a", day: "WED", startMin: 810, endMin: 930, room: "C-102" })],
        enrollments: [{ studentId: "S22CSC001", classId: "cs803-a", status: "ACTIVE" }],
      }),
      cls({
        id: "cs802-b",
        courseCode: "CS-802",
        section: "B",
        facultyId: "faculty-2",
        slots: [slot({ id: "s802b", classId: "cs802-b", day: "WED", startMin: 810, endMin: 930, room: "C-104" })],
        enrollments: [{ studentId: "S22CSC001", classId: "cs802-b", status: "ACTIVE" }],
      }),
      cls({
        id: "cs803-b",
        courseCode: "CS-803",
        section: "B",
        facultyId: "faculty-4",
        slots: [slot({ id: "s803b", classId: "cs803-b", day: "TUE", startMin: 600, endMin: 720, room: "C-106" })],
      }),
      cls({
        id: "cs802-a",
        courseCode: "CS-802",
        section: "A",
        facultyId: "faculty-5",
        slots: [slot({ id: "s802a", classId: "cs802-a", day: "TUE", startMin: 600, endMin: 720, room: "C-108" })],
      }),
    ];

    const options = findStudentReassignmentOptions(classes, "S22CSC001", { limit: 6 });
    expect(options.length).toBeGreaterThan(0);

    const sameCourseSwap = options.find(
      (o) => o.fromClassId === "cs803-a" && o.toClassId === "cs803-b" && o.type === "REASSIGN_STUDENT_COURSE",
    );
    expect(sameCourseSwap).toBeDefined();
    expect(sameCourseSwap?.fromLabel).toBe("CS-803 A");
    expect(sameCourseSwap?.toLabel).toBe("CS-803 B");
  });
});

describe("proactive elective scan", () => {
  it("finds a current-term course the student is not enrolled in but which collides with their timetable", () => {
    const classes = [
      cls({
        id: "cs803-a",
        courseCode: "CS-803",
        section: "A",
        slots: [slot({ id: "s803a", classId: "cs803-a", day: "WED", startMin: 810, endMin: 930, room: "C-102" })],
        enrollments: [{ studentId: "S22CSC001", classId: "cs803-a", status: "ACTIVE" }],
      }),
      cls({
        id: "cs802-b",
        courseCode: "CS-802",
        section: "B",
        slots: [slot({ id: "s802b", classId: "cs802-b", day: "WED", startMin: 810, endMin: 930, room: "C-104" })],
      }),
    ];

    const blocked = findBlockedElectiveClasses(classes, "S22CSC001");
    expect(blocked.map((c) => c.id)).toEqual(["cs802-b"]);
    expect(findBlockedElectives(classes, "S22CSC001")[0]).toContain("CS-802 B");

    const moves = findSlotMoveOptions(
      classes,
      {
        kind: "cohort",
        a: { id: "s802b", label: "CS-802 B" },
        b: { id: "s802b", label: "CS-802 B" },
        day: "WED",
        startMin: 810,
        endMin: 930,
        detail: "Elective conflict",
      },
      { allowNoReduction: true, limit: 5 },
    );
    expect(moves.length).toBeGreaterThan(0);
  });
});

describe("deterministic AI narrative fallback", () => {
  it("rejects malformed JSON and non-string summaries", () => {
    expect(parseAiResolution("not json at all")).toBeNull();
    expect(parseAiResolution('{"summary": 42}')).toBeNull();
    expect(parseAiResolution('{"recommendedOptionId": "x"}')).toBeNull();
  });

  it("parses a fenced strict-JSON reply", () => {
    const parsed = parseAiResolution(
      '```json\n{"summary":"One room clash.","recommendedOptionId":"slot:1","optionNotes":{"slot:1":"Move it."},"suggestions":["Apply the move."]}\n```',
    );
    expect(parsed?.summary).toBe("One room clash.");
    expect(parsed?.recommendedOptionId).toBe("slot:1");
    expect(parsed?.optionNotes["slot:1"]).toBe("Move it.");
  });

  it("falls back deterministically when the model is unavailable or returns garbage", () => {
    const fallback = buildDeterministicNarrative({
      activeClashCount: 0,
      openReportCount: 0,
      options: [],
      proactiveRisks: ["CS-802 B conflicts with CS-803 A."],
    });
    expect(fallback.summary).toContain("proactive schedule risk");

    const merged = mergeAiNarrative(fallback, null, []);
    expect(merged.summary).toBe(fallback.summary);
    expect(merged.recommendedOptionId).toBeUndefined();

    const invalidRecommendation = mergeAiNarrative(
      fallback,
      {
        summary: "Model summary.",
        recommendedOptionId: "does-not-exist",
        optionNotes: {},
        suggestions: [],
      } satisfies AiNarrative,
      [],
    );
    expect(invalidRecommendation.summary).toBe("Model summary.");
    expect(invalidRecommendation.recommendedOptionId).toBeUndefined();
  });
});
