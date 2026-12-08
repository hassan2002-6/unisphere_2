/**
 * Classification detail for the cleanup preview + a JSON backup of everything
 * that could be deleted. Read-only with respect to the live tables.
 */
import { prisma } from "@unisphere/db";
import { writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";

const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const outDir = resolve(process.env.TMPDIR || ".", "unisphere-backup");
mkdirSync(outDir, { recursive: true });

async function main() {
  const out = {};

  out.notifications = await prisma.notification.findMany({
    select: { id: true, userId: true, title: true, body: true, link: true, readAt: true, type: true, createdAt: true },
    orderBy: { createdAt: "asc" },
  });
  out.conversations = await prisma.conversation.findMany({
    include: { participants: true, messages: true },
  });
  out.fypApplications = await prisma.fypApplication.findMany({ include: { progressUpdates: true } });
  out.formSubmissions = await prisma.formSubmission.findMany({ include: { events: true } });
  out.complaints = await prisma.complaint.findMany({ include: { events: true, recipients: true } });
  out.studentIssues = await prisma.studentIssue.findMany({ include: { events: true } });
  out.assignments = await prisma.assignment.findMany({ include: { submissions: true } });
  out.internshipApplications = await prisma.internshipApplication.findMany({});
  out.resourceRequests = await prisma.resourceRequest.findMany({ include: { allocation: true } });
  out.chatSessions = await prisma.chatSession.findMany({ include: { messages: true } });
  out.auditLog = await prisma.auditLog.findMany({});
  out.timetableRevisions = await prisma.timetableRevision.findMany({});
  out.clashReports = await prisma.clashReport.findMany({});
  out.dataCorrections = await prisma.dataCorrectionRequest.findMany({});
  out.aiUnanswered = await prisma.aiUnanswered.findMany({});
  // Baseline, for a restore reference.
  out.baseline = {
    timetableSlots: await prisma.timetableSlot.findMany({}),
    exams: await prisma.examSchedule.findMany({}),
    users: await prisma.user.findMany({ select: { id: true, email: true, name: true, role: true, registrationNo: true, employeeId: true, isActive: true, department: true } }),
    studentProfiles: await prisma.studentProfile.findMany({}),
    facultyProfiles: await prisma.facultyProfile.findMany({}),
  };

  const file = resolve(outDir, `transactions-${stamp}.json`);
  writeFileSync(file, JSON.stringify(out, null, 2));
  const size = (JSON.stringify(out).length / 1024).toFixed(0);
  console.log(`backup written: ${file} (${size} KB)`);

  // ---- Notification analysis: who gets the flood, and from when ----
  const byUser = new Map();
  for (const n of out.notifications) byUser.set(n.userId, (byUser.get(n.userId) ?? 0) + 1);
  const users = await prisma.user.findMany({ select: { id: true, email: true, role: true } });
  const emailOf = new Map(users.map((u) => [u.id, `${u.email} (${u.role})`]));
  console.log("\nNotifications per user:");
  [...byUser.entries()]
    .sort((a, b) => b[1] - a[1])
    .forEach(([id, count]) => console.log(`  ${String(count).padStart(4)}  ${emailOf.get(id) ?? id}`));

  const titles = new Map();
  for (const n of out.notifications) titles.set(n.title, (titles.get(n.title) ?? 0) + 1);
  console.log("\nTop notification titles:");
  [...titles.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .forEach(([title, count]) => console.log(`  ${String(count).padStart(4)}  ${title}`));

  console.log(`\noldest notification: ${out.notifications[0]?.createdAt?.toISOString() ?? "none"}`);
  console.log(`newest notification: ${out.notifications.at(-1)?.createdAt?.toISOString() ?? "none"}`);

  // ---- Messages ----
  console.log("\nConversations:");
  for (const c of out.conversations) {
    console.log(`  ${c.subject?.slice(0, 52).padEnd(54)} msgs=${String(c.messages.length).padEnd(3)} ${c.createdAt.toISOString().slice(0, 10)}`);
  }

  // ---- FYP ----
  console.log("\nFYP applications:");
  for (const a of out.fypApplications) {
    console.log(`  ${a.title?.slice(0, 50).padEnd(52)} ${a.status.padEnd(10)} created ${a.createdAt.toISOString().slice(0, 10)}`);
  }

  // ---- Forms ----
  const formTitles = new Map();
  for (const f of out.formSubmissions) formTitles.set(f.status, (formTitles.get(f.status) ?? 0) + 1);
  console.log("\nForm submissions by status:", JSON.stringify(Object.fromEntries(formTitles)));
  const formDates = out.formSubmissions.map((f) => f.createdAt.toISOString().slice(0, 10)).sort();
  console.log(`  date range: ${formDates[0]} → ${formDates.at(-1)}`);

  // ---- Internship / resources ----
  console.log("\nInternship applications:", out.internshipApplications.length);
  for (const i of out.internshipApplications) console.log(`  ${(i.company ?? i.role ?? "?").slice(0, 48)} ${i.status}`);
  console.log("Resource requests:", out.resourceRequests.length, "| allocations:", out.resourceRequests.filter((r) => r.allocation).length);

  // ---- Chat ----
  console.log("\nChat sessions:", out.chatSessions.length, "| messages:", out.chatSessions.reduce((n, s) => n + s.messages.length, 0));
  for (const s of out.chatSessions) console.log(`  ${s.title?.slice(0, 60)} (${s.messages.length} msgs, ${s.createdAt.toISOString().slice(0, 10)})`);

  console.log("\nAI unanswered:", out.aiUnanswered.length);

  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error("failed:", e.message);
  await prisma.$disconnect();
  process.exit(1);
});
