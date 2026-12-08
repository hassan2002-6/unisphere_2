import { describe, expect, it } from "vitest";
import { formatExamAnswer, formatTimetableAnswer, personalIntent } from "@/server/ai/records";

/**
 * The assistant answers personal questions from records, not documents. These
 * tests pin the routing (which questions are personal) and the exact wording of
 * the exam answer, because the chatbot must never invent a date or hall.
 */

describe("personal intent routing", () => {
  it("routes personal exam questions to records", () => {
    for (const q of [
      "When is my next exam?",
      "when is my exam",
      "Do I have any exams this week?",
      "my exam schedule",
      "What is my next paper?",
    ]) {
      expect(personalIntent(q), q).toBe("exams");
    }
  });

  it("leaves policy and procedure questions to document retrieval", () => {
    for (const q of [
      "What is the exam policy?",
      "What are the rules for the exam hall?",
      "How do I get my admit card?",
      "What are the eligibility requirements for the final exam?",
      "How do I file a complaint?",
    ]) {
      expect(personalIntent(q), q).toBe(null);
    }
  });

  it("routes timetable, assignment and complaint questions", () => {
    expect(personalIntent("Show me my timetable")).toBe("timetable");
    expect(personalIntent("When is my next class?")).toBe("timetable");
    expect(personalIntent("What assignments are due?")).toBe("assignments");
    expect(personalIntent("What is the status of my complaint?")).toBe("complaints");
  });

  it("does not treat general questions as personal", () => {
    expect(personalIntent("Where is the library?")).toBe(null);
    expect(personalIntent("Who won the cricket match?")).toBe(null);
  });
});

describe("exam answer formatting", () => {
  const now = new Date("2026-12-08T00:00:00.000Z");
  const exams = [
    {
      courseCode: "CS-301",
      courseTitle: "Data Structures & Algorithms",
      section: "A",
      date: new Date("2026-12-15T00:00:00.000Z"),
      startMin: 540,
      endMin: 660,
      hall: "Hall A",
    },
    {
      courseCode: "CS-302",
      courseTitle: "Database Systems",
      section: "A",
      date: new Date("2026-12-17T00:00:00.000Z"),
      startMin: 540,
      endMin: 660,
      hall: "Hall B",
    },
  ];

  it("reports the actual next exam with subject, date, time and hall", () => {
    const answer = formatExamAnswer(exams, "your Computer Science, Section A", now);
    expect(answer).toContain("Your next examination is CS-301 Data Structures & Algorithms (Section A)");
    expect(answer).toContain("Tue, 15 Dec 2026");
    expect(answer).toContain("09:00–11:00");
    expect(answer).toContain("Hall A");
    expect(answer).toContain("in 7 days");
    // The other exam is listed too.
    expect(answer).toContain("CS-302 Database Systems");
    expect(answer).toContain("Hall B");
  });

  it("says plainly when no exam is scheduled", () => {
    const answer = formatExamAnswer([], "your Computer Science, Section A", now);
    expect(answer).toMatch(/no upcoming examination/i);
    expect(answer).toMatch(/Exams page/i);
    expect(answer).not.toMatch(/\d{2}:\d{2}/);
  });
});

describe("timetable answer formatting", () => {
  it("groups slots by day and uses the real room", () => {
    const answer = formatTimetableAnswer(
      [
        { day: "MON", startMin: 540, endMin: 660, room: "A-201", courseCode: "CS-301", courseTitle: "Data Structures & Algorithms", section: "A" },
        { day: "WED", startMin: 660, endMin: 780, room: null, courseCode: "CS-402", courseTitle: "Computer Networks", section: "A" },
      ],
      "your Computer Science, Section A",
    );
    expect(answer).toContain("MON");
    expect(answer).toContain("09:00–11:00 CS-301 Data Structures & Algorithms (A) in A-201");
    expect(answer).toContain("room TBA");
  });

  it("says plainly when there are no classes", () => {
    expect(formatTimetableAnswer([], "your record")).toMatch(/no classes scheduled/i);
  });
});
