/**
 * One-off, idempotent live-database cleanup for the FYP presentation.
 *
 * It removes ONLY the explicitly approved leaked/test rows, cleans the noisy
 * audit + notification trail, fixes the demo student's enrollment state, and
 * ensures one realistic StudentIssue exists. Everything it will delete is
 * dumped to a timestamped JSON backup before any write.
 *
 * Run from apps/web with the live env:
 *   bun --env-file=.env.local scripts/cleanup-for-demo.mjs
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { prisma } from "@unisphere/db";

const TEMPLATE_KEY = "e2e-admit-1792186632326";
const TEST_SUBMISSION_IDS = [
  "cmxfw8xkm00h21gq31p9qtzuc",
  "cmxfw8xfy00h11gq3ir1tgva9",
  "cmxfw8xb100h01gq3m2n36t90",
];
const AUDIT_TERMS = ["okay rsolved", "jisajlsajlsakjsa", "nav-verify", "e2e-admit"];
const STUDENT_EMAIL = "student@shu.edu.pk";
const DEMO_ISSUE_REF = "ISS-2026-1007";
const REPO_ROOT = resolve(process.cwd(), "../..");
const BACKUP_DIR = resolve(REPO_ROOT, "docs", "demo", "backups");

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

async function globalCounts(studentId) {
  const [templates, submissions, auditLogs, notifications, activeEnrollments, issues] = await Promise.all([
    prisma.formTemplate.count(),
    prisma.formSubmission.count(),
    prisma.auditLog.count(),
    studentId ? prisma.notification.count({ where: { userId: studentId } }) : Promise.resolve(0),
    studentId ? prisma.enrollment.count({ where: { studentId, status: "ACTIVE" } }) : Promise.resolve(0),
    studentId ? prisma.studentIssue.count({ where: { studentId } }) : Promise.resolve(0),
  ]);
  return { templates, submissions, auditLogs, notifications, activeEnrollments, issues };
}

async function nextFreeIssueReference() {
  const year = new Date().getFullYear();
  const startSeq = Number(DEMO_ISSUE_REF.split("-").at(-1)) || 1007;
  for (let seq = startSeq; seq <= startSeq + 23; seq += 1) {
    const reference = `ISS-${year}-${String(seq).padStart(4, "0")}`;
    const existing = await prisma.studentIssue.findUnique({ where: { reference }, select: { id: true } });
    if (!existing) return reference;
  }
  throw new Error("Could not find a free ISSUE reference in the 1007-1030 range");
}

async function main() {
  const student = await prisma.user.findUnique({
    where: { email: STUDENT_EMAIL },
    select: { id: true, name: true, email: true, registrationNo: true, department: true },
  });
  const studentId = student?.id ?? null;

  const before = await globalCounts(studentId);

  // ── Gather every row this script may delete, for the backup ─────────────
  const template = await prisma.formTemplate.findUnique({
    where: { key: TEMPLATE_KEY },
    select: { id: true, key: true, title: true, active: true, version: true },
  });
  const templateSubmissions = template
    ? await prisma.formSubmission.findMany({
        where: { templateId: template.id },
        omit: { attachmentData: true },
      })
    : [];
  const testSubmissions = await prisma.formSubmission.findMany({
    where: { id: { in: TEST_SUBMISSION_IDS } },
    omit: { attachmentData: true },
  });
  const auditRows = await prisma.auditLog.findMany({
    where: { OR: AUDIT_TERMS.map((term) => ({ summary: { contains: term } })) },
    orderBy: { createdAt: "desc" },
  });
  const admittedNotifications = studentId
    ? await prisma.notification.findMany({
        where: {
          userId: studentId,
          OR: [
            { body: { contains: "okay rsolved" } },
            { body: { contains: "ISS-2026-0001" } },
            { title: { contains: "ISS-2026-0001" } },
          ],
        },
        orderBy: { createdAt: "asc" },
      })
    : [];
  const examNotifications = studentId
    ? await prisma.notification.findMany({
        where: {
          userId: studentId,
          title: { contains: "Exam rescheduled" },
          body: { contains: "CS-301" },
        },
        orderBy: { createdAt: "desc" },
        select: { id: true, title: true, body: true, createdAt: true },
      })
    : [];
  const enrollmentRows = studentId
    ? await prisma.enrollment.findMany({
        where: { studentId, status: "ACTIVE" },
        select: { id: true, class: { select: { courseCode: true, semester: true, section: true } } },
      })
    : [];
  const enrollmentsToDelete = enrollmentRows.filter((row) =>
    ["MA-301", "CS-803"].includes(row.class.courseCode),
  );
  const admitCardRuleBefore = await prisma.admitCardRule.findUnique({ where: { id: "singleton" } });
  const existingIssues = studentId
    ? await prisma.studentIssue.findMany({
        where: { studentId },
        select: { id: true, reference: true, status: true, title: true },
      })
    : [];

  const backup = {
    generatedAt: new Date().toISOString(),
    before,
    template,
    templateSubmissions,
    testSubmissions,
    auditRows,
    student,
    admittedNotifications,
    examNotifications,
    enrollmentsToDelete,
    admitCardRuleBefore,
    existingIssues,
  };
  mkdirSync(BACKUP_DIR, { recursive: true });
  const backupPath = resolve(BACKUP_DIR, `cleanup-for-demo-${stamp()}.json`);
  writeFileSync(backupPath, JSON.stringify(backup, null, 2), "utf8");
  console.log(`Backup written: ${backupPath}`);

  const deleted = {
    template: 0,
    templateSubmissions: 0,
    testSubmissions: 0,
    auditRows: 0,
    notifications: 0,
    duplicateExamNotifications: 0,
    enrollments: 0,
    issue: null,
  };

  // 1. Leaked E2E prerequisite form + its submissions + admit-card link.
  if (template) {
    const submissionIds = (
      await prisma.formSubmission.findMany({ where: { templateId: template.id }, select: { id: true } })
    ).map((row) => row.id);
    if (submissionIds.length > 0) {
      await prisma.formEvent.deleteMany({ where: { submissionId: { in: submissionIds } } });
      const removed = await prisma.formSubmission.deleteMany({ where: { id: { in: submissionIds } } });
      deleted.templateSubmissions = removed.count;
    }
    await prisma.admitCardRule.updateMany({
      where: { requiredFormKey: template.key },
      data: { requiredFormKey: null },
    });
    await prisma.formTemplate.delete({ where: { id: template.id } });
    deleted.template = 1;
  }

  // 2. The three automated test submissions.
  const existingTestIds = (
    await prisma.formSubmission.findMany({
      where: { id: { in: TEST_SUBMISSION_IDS } },
      select: { id: true },
    })
  ).map((row) => row.id);
  if (existingTestIds.length > 0) {
    await prisma.formEvent.deleteMany({ where: { submissionId: { in: existingTestIds } } });
    const removed = await prisma.formSubmission.deleteMany({ where: { id: { in: existingTestIds } } });
    deleted.testSubmissions = removed.count;
  }

  // 3. Gibberish/test audit rows.
  const auditRemoved = await prisma.auditLog.deleteMany({
    where: { OR: AUDIT_TERMS.map((term) => ({ summary: { contains: term } })) },
  });
  deleted.auditRows = auditRemoved.count;

  // 4. Polluted notifications + duplicate exam-reschedule messages.
  if (studentId) {
    const notificationRemoved = await prisma.notification.deleteMany({
      where: {
        userId: studentId,
        OR: [
          { body: { contains: "okay rsolved" } },
          { body: { contains: "ISS-2026-0001" } },
          { title: { contains: "ISS-2026-0001" } },
        ],
      },
    });
    deleted.notifications = notificationRemoved.count;

    const seen = new Set();
    const duplicateIds = [];
    for (const notification of examNotifications) {
      const key = `${notification.title}\u0000${notification.body}`;
      if (seen.has(key)) duplicateIds.push(notification.id);
      else seen.add(key);
    }
    if (duplicateIds.length > 0) {
      const duplicatesRemoved = await prisma.notification.deleteMany({
        where: { id: { in: duplicateIds } },
      });
      deleted.duplicateExamNotifications = duplicatesRemoved.count;
    }
  }

  // 5. Remove only MA-301 / CS-803 active enrollments for the demo student.
  if (enrollmentsToDelete.length > 0) {
    const removed = await prisma.enrollment.deleteMany({
      where: { id: { in: enrollmentsToDelete.map((row) => row.id) } },
    });
    deleted.enrollments = removed.count;
  }

  // 6. Ensure a realistic issue exists for the student demo.
  if (studentId && existingIssues.length === 0) {
    const cs301 = await prisma.courseClass.findFirst({
      where: { courseCode: "CS-301", section: "A" },
      select: { id: true, coordinatorId: true },
    });
    const fallbackCoordinator = cs301?.coordinatorId
      ? null
      : await prisma.user.findFirst({
          where: { role: "COORDINATOR", isActive: true },
          orderBy: { name: "asc" },
          select: { id: true },
        });
    const reference = await nextFreeIssueReference();
    const issue = await prisma.studentIssue.create({
      data: {
        reference,
        studentId,
        coordinatorId: cs301?.coordinatorId ?? fallbackCoordinator?.id ?? null,
        courseClassId: cs301?.id ?? null,
        kind: "TIMETABLE_CONFLICT",
        status: "UNDER_REVIEW",
        title: "CS-301 lab seating",
        details:
          "The CS-301 lab group is larger than the seats available in Lab 3. Please review the seating plan or assign an additional lab slot before the practical.",
        events: {
          create: {
            actorId: studentId,
            kind: "STATUS",
            toStatus: "UNDER_REVIEW",
            note: "Issue submitted by the student",
          },
        },
      },
    });
    deleted.issue = { id: issue.id, reference: issue.reference };
  }

  const after = await globalCounts(studentId);
  const topAudit = await prisma.auditLog.findMany({
    orderBy: { createdAt: "desc" },
    take: 5,
    select: { action: true, entity: true, summary: true, createdAt: true },
  });
  const dirtyTop = topAudit.filter((row) =>
    AUDIT_TERMS.some((term) => (row.summary ?? "").includes(term)),
  );

  console.log("\nCleanup summary");
  console.log(JSON.stringify({ before, after, deleted }, null, 2));
  console.log("\nTop 5 AuditLog entries after cleanup");
  for (const row of topAudit) {
    console.log(`- ${row.createdAt.toISOString()} · ${row.action} · ${row.entity} · ${row.summary ?? "—"}`);
  }
  if (dirtyTop.length > 0) {
    throw new Error(`Audit cleanup incomplete: ${dirtyTop.length} dirty top entries remain`);
  }

  if (deleted.template === 0) console.log("\n(leaked E2E template was already absent — idempotent)");
  if (deleted.testSubmissions === 0) console.log("(test submissions were already absent — idempotent)");
  if (deleted.auditRows === 0) console.log("(no matching audit rows — idempotent)");
  if (deleted.enrollments === 0) console.log("(MA-301 / CS-803 enrollments already absent — idempotent)");
  if (deleted.issue === null && existingIssues.length > 0) console.log("(student issue already present — idempotent)");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
