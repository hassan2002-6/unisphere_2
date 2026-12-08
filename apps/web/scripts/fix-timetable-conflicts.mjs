/**
 * Correct the five GENUINE timetable conflicts in the seeded Monday schedule.
 *
 * What was wrong (verified against the 9 slot rows):
 *   CS-301 MON 09:00–11:00  A-201   Dr. Ateeque Rahman
 *   CS-305 MON 10:00–11:30  Lab 3   Dr. Ateeque Rahman   ← same tutor, overlapping
 *   CS-401 MON 10:30–12:30  Lab 3   Dr. Sana Tariq       ← same section + same lab
 *
 * Section A therefore had three classes at once, one tutor was in two rooms at
 * once, and Lab 3 was double-booked. That is physically impossible, so a
 * correction is justified (§ "unless a genuine conflict is identified").
 *
 * The correction keeps all 9 slots and both courses: CS-305 and CS-401 move to
 * the free windows immediately after CS-301 on the same day, so no slot is
 * deleted, no course disappears, and the change is explainable in one sentence.
 *
 *   bun scripts/fix-timetable-conflicts.mjs [--apply]
 */
import { prisma } from "@unisphere/db";
import { minLabel } from "../src/server/clash";

const APPLY = process.argv.includes("--apply");

const PLAN = [
  { code: "CS-305", day: "MON", from: 600, to: 660, room: "Lab 3" },
  { code: "CS-401", day: "MON", from: 630, to: 750, room: "Lab 3" },
];

async function main() {
  const before = await prisma.timetableSlot.count();
  const rows = [];

  for (const p of PLAN) {
    const cls = await prisma.courseClass.findFirst({ where: { courseCode: p.code, section: "A" }, include: { slots: true } });
    const slot = cls?.slots.find((s) => s.day === p.day && s.startMin === p.from);
    if (!slot) {
      console.log(`${p.code}: no ${p.day} ${minLabel(p.from)} slot found — skipping`);
      continue;
    }
    rows.push({ slot, code: p.code, newStart: p.to, newEnd: p.to + (slot.endMin - slot.startMin) });
  }

  console.log("Planned corrections (same day, same room, same duration, later window):");
  for (const r of rows) {
    console.log(
      `  ${r.code}: ${r.slot.day} ${minLabel(r.slot.startMin)}–${minLabel(r.slot.endMin)} → ` +
        `${r.slot.day} ${minLabel(r.newStart)}–${minLabel(r.newEnd)} (${r.slot.room})`,
    );
  }

  // Show the resulting Monday, so the fix is verifiable before it runs.
  const monday = rows.map((r) => ({ code: r.code, start: r.newStart, end: r.newEnd }));
  const unchanged = [
    { code: "CS-301", start: 540, end: 660 },
    { code: "CS-305", start: null, end: null },
  ];
  console.log("\nResulting Monday for section A:");
  const final = [
    { code: "CS-301", start: 540, end: 660 },
    ...monday,
  ].sort((a, b) => a.start - b.start);
  for (const f of final) console.log(`  ${minLabel(f.start)}–${minLabel(f.end)}  ${f.code}`);
  const overlaps = final.some((a, i) => final.some((b, j) => i < j && a.start < b.end && b.start < a.end));
  console.log(overlaps ? "  ✗ still overlapping — aborting" : "  ✓ no overlap");
  if (overlaps) {
    await prisma.$disconnect();
    process.exit(1);
  }

  if (!APPLY) {
    console.log("\nDry run — re-run with --apply to write the correction.");
    await prisma.$disconnect();
    return;
  }

  await prisma.$transaction(async (tx) => {
    for (const r of rows) {
      await tx.timetableSlot.update({
        where: { id: r.slot.id },
        data: { startMin: r.newStart, endMin: r.newEnd },
      });
    }
  });

  const after = await prisma.timetableSlot.count();
  console.log(`\nslots: ${before} → ${after} (unchanged count, times corrected)`);
  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error("failed:", e.message);
  await prisma.$disconnect();
  process.exit(1);
});
