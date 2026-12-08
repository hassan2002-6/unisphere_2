/**
 * Read-only inventory of every transactional table, so the cleanup preview is
 * built from the real database rather than assumptions.
 *
 * Writes nothing. Run: bun scripts/audit-transactions.mjs
 */
import { prisma } from "@unisphere/db";

const rows = [];
const add = (category, count, note, sample = "") => rows.push({ category, count, note, sample });

const dayAgo = (n) => new Date(Date.now() - n * 86_400_000);

async function main() {
  // ---- Accounts and academic baseline (must be preserved) ----
  const users = await prisma.user.groupBy({ by: ["role"], _count: { _all: true } });
  add("ACCOUNTS: users by role", (await prisma.user.count()), users.map((u) => `${u.role}=${u._count._all}`).join(" "), "preserve");
  add("BASELINE: timetable slots", await prisma.timetableSlot.count(), "", "preserve");
  add("BASELINE: exam records", await prisma.examSchedule.count(), "", "preserve");
  add("BASELINE: course classes", await prisma.courseClass.count(), "", "preserve");
  add("BASELINE: departments", await prisma.department.count(), "", "preserve");
  add("BASELINE: knowledge documents", await prisma.knowledgeDoc.count(), "", "preserve");
  add("BASELINE: form templates", await prisma.formTemplate.count(), "", "preserve");

  // ---- Transactional data ----
  const complaints = await prisma.complaint.findMany({
    select: { id: true, refNo: true, subject: true, status: true, createdAt: true, submittedBy: { select: { email: true } } },
    orderBy: { createdAt: "asc" },
  });
  add("Complaints", complaints.length, `${complaints.filter((c) => c.status !== "RESOLVED" && c.status !== "CLOSED").length} not resolved`, complaints.map((c) => c.refNo).slice(0, 8).join(", "));
  add("Complaint events", await prisma.complaintEvent.count());
  add("Complaint recipients", await prisma.complaintRecipient.count());

  const issues = await prisma.studentIssue.findMany({ select: { id: true, reference: true, kind: true, status: true, createdAt: true, title: true } });
  add("Student issues", issues.length, (await prisma.studentIssue.groupBy({ by: ["status"], _count: { _all: true } })).map((i) => `${i.status}=${i._count._all}`).join(" "), issues.map((i) => i.reference).slice(0, 8).join(", "));
  add("Student issue events", await prisma.studentIssueEvent.count());

  add("FYP applications", await prisma.fypApplication.count(), (await prisma.fypApplication.groupBy({ by: ["status"], _count: { _all: true } })).map((f) => `${f.status}=${f._count._all}`).join(" "));
  add("FYP progress updates", await prisma.fypProgressUpdate.count());

  const convs = await prisma.conversation.count();
  add("Conversations", convs);
  add("Conversation participants", await prisma.conversationParticipant.count());
  add("Messages", await prisma.message.count());

  add("Form submissions", await prisma.formSubmission.count(), (await prisma.formSubmission.groupBy({ by: ["status"], _count: { _all: true } })).map((f) => `${f.status}=${f._count._all}`).join(" "));
  add("Form events", await prisma.formEvent.count());

  const assignments = await prisma.assignment.count();
  add("Assignments", assignments, "", (await prisma.assignment.findMany({ select: { title: true }, take: 5 })).map((a) => a.title).join(" | "));
  add("Assignment submissions", await prisma.assignmentSubmission.count());

  add("Notifications", await prisma.notification.count(), `${await prisma.notification.count({ where: { readAt: null } })} unread`);
  add("Audit log entries", await prisma.auditLog.count());
  add("Timetable revisions", await prisma.timetableRevision.count());
  add("Clash resolutions", await prisma.clashResolution.count());
  add("Clash reports", await prisma.clashReport.count());
  add("Data correction requests", await prisma.dataCorrectionRequest.count());
  add("Internship applications", await prisma.internshipApplication.count());
  add("Resource requests", await prisma.resourceRequest.count());
  add("Allocations", await prisma.allocation.count());
  add("Chat sessions", await prisma.chatSession.count());
  add("Chat messages", await prisma.chatMessage.count());
  add("AI unanswered questions", await prisma.aiUnanswered.count(), `${await prisma.aiUnanswered.count({ where: { reviewedAt: null } })} unreviewed`);
  add("Unanswered (legacy) questions", await prisma.unansweredQuestion.count());
  add("Admit card rules", await prisma.admitCardRule.count());
  add("Enrollments", await prisma.enrollment.count());
  add("Attendance records", await prisma.attendanceRecord.count());
  add("Assessments", await prisma.assessment.count());
  add("Scores", await prisma.score.count());
  add("Course results", await prisma.courseResult.count());
  add("Degree plan courses", await prisma.degreePlanCourse.count());

  // ---- Age split: helps separate "old test noise" from current data ----
  const recent = dayAgo(7);
  add("— complaints newer than 7 days", await prisma.complaint.count({ where: { createdAt: { gte: recent } } }));
  add("— issues newer than 7 days", await prisma.studentIssue.count({ where: { createdAt: { gte: recent } } }));
  add("— messages newer than 7 days", await prisma.message.count({ where: { createdAt: { gte: recent } } }));
  add("— notifications newer than 7 days", await prisma.notification.count({ where: { createdAt: { gte: recent } } }));

  const width = Math.max(...rows.map((r) => r.category.length));
  console.log("\nCATEGORY".padEnd(width + 2) + "COUNT".padStart(7) + "  DETAIL");
  console.log("-".repeat(width + 60));
  for (const r of rows) {
    console.log(`${r.category.padEnd(width + 2)}${String(r.count).padStart(7)}  ${[r.note, r.sample].filter(Boolean).join(" — ").slice(0, 140)}`);
  }

  console.log("\nComplaint subjects (all):");
  for (const c of complaints) console.log(`  ${c.refNo}  ${c.status.padEnd(12)} ${c.submittedBy.email.padEnd(30)} ${c.subject}`);
  console.log("\nStudent issue refs:");
  for (const i of issues) console.log(`  ${i.reference}  ${i.status.padEnd(12)} ${i.kind.padEnd(22)} ${i.title}`);

  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error("audit failed:", e.message);
  await prisma.$disconnect();
  process.exit(1);
});
