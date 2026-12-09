/**
 * Full JSON backup of the production database before any population work.
 * Read-only against the DB; writes one file outside the repository.
 *
 *   bun scripts/backup-db.mjs
 */
import { prisma } from "@unisphere/db";
import { writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";

const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const dir = resolve(process.env.USERPROFILE || process.env.HOME || ".", "unisphere-backups");
mkdirSync(dir, { recursive: true });

const models = [
  "user", "department", "studentProfile", "facultyProfile", "courseClass", "enrollment", "timetableSlot",
  "examSchedule", "lab", "resource", "notification", "formTemplate", "formSubmission", "formEvent",
  "complaint", "complaintRecipient", "complaintEvent", "complaintCategory", "complaintRoute",
  "assignment", "assignmentSubmission", "internship", "internshipApplication", "fypApplication",
  "fypProgressUpdate", "resourceRequest", "allocation", "chatSession", "chatMessage", "knowledgeDoc",
  "aiUnanswered", "degreePlanCourse", "clashResolution", "attendanceRecord", "assessment", "score",
  "courseResult", "conversation", "conversationParticipant", "message", "auditLog", "admitCardRule",
  "studentIssue", "studentIssueEvent", "enrollmentRequest", "enrollmentRequestItem",
];

const out = {};
for (const model of models) {
  try {
    out[model] = await prisma[model].findMany();
  } catch (error) {
    out[model] = { error: String(error).slice(0, 120) };
  }
}

const file = resolve(dir, `db-backup-${stamp}.json`);
writeFileSync(file, JSON.stringify(out, null, 1));
const total = Object.values(out).reduce((n, rows) => n + (Array.isArray(rows) ? rows.length : 0), 0);
console.log(`backup: ${file}`);
console.log(`tables: ${models.length} | rows: ${total} | size: ${(JSON.stringify(out).length / 1024 / 1024).toFixed(2)} MB`);
for (const m of models) if (!Array.isArray(out[m])) console.log(`  skipped ${m}: ${out[m].error}`);
await prisma.$disconnect();
