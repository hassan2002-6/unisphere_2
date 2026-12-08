/**
 * Add ONE eligible elective section per semester band so Course Enrollment has
 * something legitimate to offer.
 *
 * Why this is needed: all 11 existing sections were already enrolled by every
 * demo student, so the catalogue was completely "Enrolled" and there was nothing
 * to request. These sections are built ONLY from records that already exist:
 *
 *   - course code/title/credits  → DegreePlanCourse (the BSCS plan in this DB)
 *   - faculty                    → an existing FACULTY user
 *   - coordinator                → the existing Course Coordinator
 *   - department / term          → as used by the existing Fall 2026 sections
 *   - days/times/rooms           → free windows, checked against every existing
 *                                  slot AND every existing exam, so no new clash
 *                                  is introduced
 *
 * No demo student is enrolled into them: they exist to be requested, which is
 * exactly the workflow the exhibition needs to demonstrate.
 *
 *   bun scripts/seed-enrollment-catalog.mjs           (dry run)
 *   bun scripts/seed-enrollment-catalog.mjs --apply
 */
import { prisma } from "@unisphere/db";

const APPLY = process.argv.includes("--apply");
const TERM = "Fall 2026";
const DEPT = "CS";

const DAYS = ["MON", "TUE", "WED", "THU", "FRI"];
const toMin = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const label = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

async function main() {
  const [existingClasses, plan, faculty, coordinator] = await Promise.all([
    prisma.courseClass.findMany({ include: { slots: true } }),
    prisma.degreePlanCourse.findMany({ where: { program: "BSCS" }, orderBy: { semester: "asc" } }),
    prisma.user.findMany({ where: { role: "FACULTY" }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.user.findFirst({ where: { role: "COORDINATOR" }, select: { id: true } }),
  ]);

  const takenCodes = new Set(existingClasses.map((c) => `${c.courseCode}/${c.section}`));
  const exams = await prisma.examSchedule.findMany({ select: { date: true, startMin: true, endMin: true } });

  // Occupancy: every existing slot (any section) and every exam date/weekday.
  const busy = [];
  for (const c of existingClasses) {
    for (const s of c.slots) busy.push({ day: s.day, startMin: s.startMin, endMin: s.endMin, room: s.room });
  }
  for (const e of exams) {
    const idx = (new Date(e.date).getUTCDay() + 6) % 7;
    busy.push({ day: DAYS[Math.min(idx, 4)] ?? "MON", startMin: e.startMin, endMin: e.endMin, room: null, exam: true });
  }

  // Three bands, so a semester-3, -5 and -8 student each have an option.
  const picks = [];
  for (const semester of [3, 5, 8]) {
    const candidate = plan.find(
      (p) =>
        p.semester === semester &&
        !takenCodes.has(`${p.courseCode}/A`) &&
        !existingClasses.some((c) => c.courseCode === p.courseCode),
    );
    if (candidate) picks.push(candidate);
  }

  console.log(`${picks.length} eligible elective(s) from the existing degree plan:`);
  const created = [];
  let slotCursor = 0;
  const WINDOWS = [
    ["TUE", toMin("11:30"), toMin("13:30")],
    ["WED", toMin("13:30"), toMin("15:30")],
    ["THU", toMin("11:30"), toMin("13:30")],
    ["FRI", toMin("11:30"), toMin("13:30")],
    ["MON", toMin("13:30"), toMin("15:30")],
  ];
  const ROOMS = ["B-104", "B-105", "B-201"];

  for (const [i, course] of picks.entries()) {
    const [day, startMin, endMin] = WINDOWS[i % WINDOWS.length];
    const room = ROOMS[i % ROOMS.length];
    const roomFree = !busy.some((b) => b.day === day && b.startMin < endMin && startMin < b.endMin && (b.room === room || b.exam));
    const cohortFree = !busy.some((b) => b.day === day && b.startMin < endMin && startMin < b.endMin && !b.exam);
    const facultyMember = faculty[(slotCursor + i) % faculty.length];
    console.log(
      `  ${course.courseCode} ${course.title} (${course.credits} cr, plan semester ${course.semester})` +
        ` → ${day} ${label(startMin)}–${label(endMin)} ${room}, ${facultyMember.name}` +
        `  [room free: ${roomFree}, section free: ${cohortFree}]`,
    );
    if (!roomFree || !cohortFree) {
      console.log("    skipped: the chosen window is not free");
      continue;
    }
    created.push({ course, day, startMin, endMin, room, facultyId: facultyMember.id });
    slotCursor += 1;
  }

  if (created.length === 0) {
    console.log("nothing to create");
    await prisma.$disconnect();
    return;
  }
  if (!APPLY) {
    console.log(`\nDry run — re-run with --apply to create ${created.length} section(s).`);
    await prisma.$disconnect();
    return;
  }

  for (const c of created) {
    await prisma.courseClass.create({
      data: {
        courseCode: c.course.courseCode,
        title: c.course.title,
        section: "A",
        department: DEPT,
        semester: TERM,
        credits: c.course.credits,
        facultyId: c.facultyId,
        coordinatorId: coordinator?.id ?? null,
        slots: { create: [{ day: c.day, startMin: c.startMin, endMin: c.endMin, room: c.room }] },
      },
    });
    console.log(`created ${c.course.courseCode} ${c.day} ${label(c.startMin)}–${label(c.endMin)} ${c.room}`);
  }

  const total = await prisma.courseClass.count();
  const totalSlots = await prisma.timetableSlot.count();
  console.log(`\ncourse classes: ${total} (was ${existingClasses.length})`);
  console.log(`timetable slots: ${totalSlots} (9 original + ${created.length} new elective slots)`);
  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error("failed:", e.message);
  await prisma.$disconnect();
  process.exit(1);
});
