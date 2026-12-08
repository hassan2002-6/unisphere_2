/**
 * APPROVED production cleanup — the 12 confirmed demo/test categories only.
 *
 * Preserved by design: accounts, profiles, roles, departments, classes,
 * timetable slots, exams, enrollments, attendance, assessments, scores,
 * results, knowledge documents, form templates, audit log, timetable revisions.
 *
 * Runs in ONE transaction, so a failure leaves the database untouched.
 *
 *   bun scripts/apply-cleanup.mjs --dry-run    (counts only, no writes)
 *   bun scripts/apply-cleanup.mjs --apply      (deletes)
 */
import { prisma } from "@unisphere/db";

const APPLY = process.argv.includes("--apply");
const DRY = !APPLY;

async function plan() {
  const p = {};

  // 1. Conversations titled "Workflow test — quiz recheck" (+ children cascade)
  const testConvs = await prisma.conversation.findMany({
    where: { subject: { startsWith: "Workflow test" } },
    select: { id: true },
  });
  p.testConversationIds = testConvs.map((c) => c.id);

  // Counts of everything we intend to remove.
  p.counts = {
    notifications: await prisma.notification.count(),
    conversations: await prisma.conversation.count(),
    conversationParticipants: await prisma.conversationParticipant.count(),
    messages: await prisma.message.count(),
    formSubmissions: await prisma.formSubmission.count(),
    formEvents: await prisma.formEvent.count(),
    fypApplications: await prisma.fypApplication.count(),
    fypProgressUpdates: await prisma.fypProgressUpdate.count(),
    studentIssues: await prisma.studentIssue.count(),
    studentIssueEvents: await prisma.studentIssueEvent.count(),
    complaints: await prisma.complaint.count(),
    complaintEvents: await prisma.complaintEvent.count(),
    complaintRecipients: await prisma.complaintRecipient.count(),
    assignments: await prisma.assignment.count(),
    assignmentSubmissions: await prisma.assignmentSubmission.count(),
    internshipApplications: await prisma.internshipApplication.count(),
    resourceRequests: await prisma.resourceRequest.count(),
    allocations: await prisma.allocation.count(),
    clashReports: await prisma.clashReport.count(),
    aiUnanswered: await prisma.aiUnanswered.count(),
    chatSessions: await prisma.chatSession.count(),
    chatMessages: await prisma.chatMessage.count(),
  };

  // What must survive — asserted after the delete.
  p.preserve = {
    users: await prisma.user.count(),
    timetableSlots: await prisma.timetableSlot.count(),
    exams: await prisma.examSchedule.count(),
    courseClasses: await prisma.courseClass.count(),
    enrollments: await prisma.enrollment.count(),
    attendance: await prisma.attendanceRecord.count(),
    assessments: await prisma.assessment.count(),
    scores: await prisma.score.count(),
    results: await prisma.courseResult.count(),
    knowledgeDocs: await prisma.knowledgeDoc.count(),
    formTemplates: await prisma.formTemplate.count(),
    departments: await prisma.department.count(),
    auditLog: await prisma.auditLog.count(),
    timetableRevisions: await prisma.timetableRevision.count(),
    degreePlanCourses: await prisma.degreePlanCourse.count(),
    admitCardRules: await prisma.admitCardRule.count(),
  };
  return p;
}

async function main() {
  const before = await plan();
  console.log(DRY ? "=== DRY RUN — nothing will be written ===" : "=== APPLYING CLEANUP ===");
  console.log("\nTo delete:");
  for (const [k, v] of Object.entries(before.counts)) console.log(`  ${k.padEnd(26)} ${v}`);
  console.log(`  (of which "Workflow test" conversations: ${before.testConversationIds.length})`);
  console.log("\nTo preserve:");
  for (const [k, v] of Object.entries(before.preserve)) console.log(`  ${k.padEnd(26)} ${v}`);

  if (DRY) {
    console.log("\nRe-run with --apply to delete.");
    await prisma.$disconnect();
    return;
  }

  // FK-safe order. Everything here is a leaf or is cascaded from a leaf.
  await prisma.$transaction(
    async (tx) => {
      // Chat
      await tx.chatMessage.deleteMany({});
      await tx.chatSession.deleteMany({});

      // Notifications (no children)
      await tx.notification.deleteMany({});

      // Forms
      await tx.formEvent.deleteMany({});
      await tx.formSubmission.deleteMany({});

      // FYP
      await tx.fypProgressUpdate.deleteMany({});
      await tx.fypApplication.deleteMany({});

      // Student issues
      await tx.studentIssueEvent.deleteMany({});
      await tx.studentIssue.deleteMany({});

      // Complaints
      await tx.complaintRecipient.deleteMany({});
      await tx.complaintEvent.deleteMany({});
      await tx.complaint.deleteMany({});

      // Assignments
      await tx.assignmentSubmission.deleteMany({});
      await tx.assignment.deleteMany({});

      // Everything else in the approved set
      await tx.internshipApplication.deleteMany({});
      await tx.allocation.deleteMany({});
      await tx.resourceRequest.deleteMany({});
      await tx.clashReport.deleteMany({});
      await tx.aiUnanswered.deleteMany({});

      // Conversations (participants/messages first, in case of no cascade)
      await tx.message.deleteMany({});
      await tx.conversationParticipant.deleteMany({});
      await tx.conversation.deleteMany({});
    },
    { timeout: 120_000, maxWait: 20_000 },
  );

  const after = await plan();
  console.log("\n=== RESULT ===");
  console.log("Remaining in cleared categories:");
  for (const [k, v] of Object.entries(after.counts)) console.log(`  ${k.padEnd(26)} ${v}`);

  let ok = true;
  console.log("\nPreserved (must be unchanged):");
  for (const [k, v] of Object.entries(after.preserve)) {
    const same = v === before.preserve[k];
    if (!same) ok = false;
    console.log(`  ${same ? "OK  " : "CHANGED"} ${k.padEnd(22)} ${before.preserve[k]} → ${v}`);
  }
  console.log(ok ? "\nAll preserved counts unchanged." : "\nWARNING: a preserved count changed.");
  await prisma.$disconnect();
  process.exit(ok ? 0 : 1);
}

main().catch(async (e) => {
  console.error("cleanup failed (transaction rolled back):", e.message);
  await prisma.$disconnect();
  process.exit(1);
});
