/**
 * Fix the five exam rows whose `courseTitle` did not match their own class
 * ("OS — Final" on CS-401 Operating Systems, "DB Systems — Final" on CS-302
 * Database Systems, …). These stale seed titles made every clash message and
 * every exam list show a subject that did not belong to the course.
 *
 * Dates, times and halls are NOT touched. The title is taken from the linked
 * class, which is the authoritative record.
 *
 *   bun scripts/fix-exam-titles.mjs [--apply]
 */
import { prisma } from "@unisphere/db";

const APPLY = process.argv.includes("--apply");
const exams = await prisma.examSchedule.findMany({
  include: { class: { select: { courseCode: true, title: true } } },
  orderBy: { date: "asc" },
});

let changes = 0;
for (const e of exams) {
  const expected = `${e.class.courseCode} ${e.class.title}`;
  if (e.courseTitle === expected) {
    console.log(`ok      ${expected}`);
    continue;
  }
  changes += 1;
  console.log(`fix     ${JSON.stringify(e.courseTitle)}  →  ${JSON.stringify(expected)}`);
  if (APPLY) {
    await prisma.examSchedule.update({ where: { id: e.id }, data: { courseTitle: expected } });
  }
}

console.log(`\n${changes} title(s) ${APPLY ? "corrected" : "would be corrected"} — dates, times and halls untouched.`);
if (!APPLY) console.log("Re-run with --apply.");
await prisma.$disconnect();
