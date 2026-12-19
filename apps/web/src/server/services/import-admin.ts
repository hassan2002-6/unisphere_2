import { prisma } from "@/lib/db";
import type { Prisma, User } from "@unisphere/db";
import { can } from "@/lib/rbac";
import { parseCsv } from "@/lib/csv";
import { departmentIndex } from "./departments";
import { recordAudit } from "./audit";
import { ServiceError } from "./forms";

/**
 * Admin data import (§7): students, faculty and course sections from CSV or
 * XLSX, with a two-phase flow — `analyzeImport` plans every row (validation,
 * duplicates, department/programme checks) without writing anything, then
 * `applyImport` writes all valid rows inside ONE transaction. Importing a
 * record never creates a login account; accounts are provisioned separately
 * through the invitation workflow on the accounts page.
 */

export type ImportEntity = "students" | "faculty" | "courses";

export const IMPORT_COLUMNS: Record<ImportEntity, string[]> = {
  students: ["name", "email", "registrationNo", "department", "program", "batch", "semester", "section"],
  faculty: ["name", "email", "employeeId", "designation", "office", "department"],
  courses: ["courseCode", "title", "section", "department", "semester", "credits", "facultyEmail"],
};

export const IMPORT_HELP: Record<ImportEntity, string> = {
  students: "Institutional email + registration number; department must exist in the university structure; program like BSCS; batch like 2023; semester 1–12; section like A.",
  faculty: "Institutional email + employee ID; department must exist in the university structure; designation like Lecturer.",
  courses: "One row per section. Department must exist; facultyEmail must match an existing faculty account (or leave blank).",
};

export function templateCsv(entity: ImportEntity): string {
  const columns = IMPORT_COLUMNS[entity];
  if (!columns) throw new Error(`Unknown import entity: ${entity}`);
  const header = columns.join(",");
  const samples: Record<ImportEntity, string[]> = {
    students: [
      "Ayesha Khan,ayesha.khan@shu.edu.pk,S23CSC001,Computer Science,BSCS,2023,3,A",
      "Bilal Ahmed,bilal.ahmed@shu.edu.pk,S23CSC002,Computer Science,BSCS,2023,3,B",
    ],
    faculty: [
      "Dr. Imran Ali,imran.ali@shu.edu.pk,FAC005,Assistant Professor,C-214,Computer Science",
      "Ms. Hina Raza,hina.raza@shu.edu.pk,FAC006,Lecturer,C-215,Computer Science",
    ],
    courses: [
      "CS-306,Operating Systems,A,Computer Science,Spring 2026,3,imran.ali@shu.edu.pk",
      "CS-310,Computer Networks,B,Computer Science,Spring 2026,3,",
    ],
  };
  return [header, ...samples[entity]].join("\n");
}

export { parseCsv };

/** CSV text or XLSX bytes → a trimmed string matrix (first sheet). */
export async function parseWorkbookFile(entity: ImportEntity, fileName: string, data: ArrayBuffer): Promise<string[][]> {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".xlsx") || lower.endsWith(".xls")) {
    const XLSX = await import("xlsx");
    const book = XLSX.read(new Uint8Array(data), { type: "array" });
    const sheetName = book.SheetNames[0];
    if (!sheetName) throw new ServiceError("validation_error", "The workbook has no sheets", 422);
    const rows = XLSX.utils.sheet_to_json<string[]>(book.Sheets[sheetName], { header: 1, raw: false, defval: "" });
    return rows.map((r) => (Array.isArray(r) ? r.map((c) => String(c ?? "").trim()) : [])).filter((r) => r.some((c) => c !== ""));
  }
  if (lower.endsWith(".csv") || lower.endsWith(".txt")) {
    return parseCsv(new TextDecoder().decode(data).slice(0, 2_000_000));
  }
  void entity;
  throw new ServiceError("validation_error", "Upload a .csv or .xlsx file (download a template below)", 422);
}

export type ImportRowError = { line: number; message: string };
export type ImportRowPlan = { line: number; action: "create" | "update" | "error"; subject: string; message?: string };
export type ImportPreview = {
  entity: ImportEntity;
  fileName: string;
  totalRows: number;
  createCount: number;
  updateCount: number;
  errorCount: number;
  rows: ImportRowPlan[];
};
export type ImportReport = {
  entity: ImportEntity;
  fileName: string;
  created: number;
  updated: number;
  skipped: number;
  errors: ImportRowError[];
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SECTION_RE = /^[A-Za-z0-9-]{1,8}$/;

function assertImporter(user: User) {
  if (!can(user.role, "users.manage")) throw new ServiceError("forbidden", "Only administrators import records", 403);
}

type PlannedRow =
  | { action: "create"; line: number; subject: string; write: (tx: Prisma.TransactionClient) => Promise<void> }
  | { action: "update"; line: number; subject: string; write: (tx: Prisma.TransactionClient) => Promise<void> }
  | { action: "error"; line: number; subject: string; message: string };

type HeaderMap = { header: string[]; idx: Record<string, number> };

function readHeader(entity: ImportEntity, rows: string[][]): HeaderMap {
  if (rows.length < 2) throw new ServiceError("validation_error", "The file needs a header row and at least one record", 422);
  const header = rows[0].map((h) => String(h).trim());
  const missing = IMPORT_COLUMNS[entity].filter((c) => !header.includes(c));
  if (missing.length) {
    throw new ServiceError(
      "validation_error",
      `Missing column${missing.length > 1 ? "s" : ""}: ${missing.join(", ")} — download the current template`,
      422,
    );
  }
  return { header, idx: Object.fromEntries(IMPORT_COLUMNS[entity].map((c) => [c, header.indexOf(c)])) };
}

/**
 * Plan every row: validation + duplicate detection (in-file and against the
 * database) + department/programme checks. Nothing is written.
 */
async function planRows(user: User, entity: ImportEntity, rows: string[][]): Promise<{ plans: PlannedRow[]; preview: ImportPreview; fileName: string }> {
  void user;
  const { idx } = readHeader(entity, rows);
  if (rows.length - 1 > 500) throw new ServiceError("validation_error", "Import at most 500 rows at a time", 422);

  const depts = await departmentIndex();
  const allProgrammes = new Set<string>();
  for (const d of depts.values()) for (const p of d.programmes) allProgrammes.add(p);

  const seenEmails = new Map<string, number>();
  const seenRegNos = new Map<string, number>();
  const seenEmployeeIds = new Map<string, number>();
  const seenCourseKeys = new Map<string, number>();
  const plans: PlannedRow[] = [];

  const pushError = (line: number, subject: string, message: string) => plans.push({ action: "error", line, subject, message });

  for (let r = 1; r < rows.length; r++) {
    const line = r + 1;
    const row = rows[r];
    const get = (col: string) => (row[idx[col]] ?? "").trim();
    try {
      if (entity === "students") {
        const name = get("name");
        const email = get("email").toLowerCase();
        const registrationNo = get("registrationNo");
        const departmentRaw = get("department");
        const program = (get("program") || "BSCS").toUpperCase();
        const batch = get("batch") || null;
        const semesterRaw = get("semester");
        const section = get("section") || null;

        if (!name) throw new Error("name is required");
        if (name.length > 120) throw new Error("name is too long (120 max)");
        if (!EMAIL_RE.test(email)) throw new Error(`“${email || "(empty)"}” is not a valid email`);
        if (!registrationNo) throw new Error("registrationNo is required");
        if (!/^[A-Za-z0-9-]{3,20}$/.test(registrationNo)) throw new Error(`registrationNo “${registrationNo}” has an unexpected format`);
        if (semesterRaw && (!/^\d{1,2}$/.test(semesterRaw) || Number(semesterRaw) < 1 || Number(semesterRaw) > 12)) throw new Error("semester must be 1–12");
        if (batch && !/^(19|20)\d{2}$/.test(batch)) throw new Error("batch must be a 4-digit year");
        if (section && !SECTION_RE.test(section)) throw new Error("section must be 1–8 letters/digits");

        let departmentName: string | null = null;
        if (departmentRaw) {
          const dept = depts.get(departmentRaw.toLowerCase());
          if (!dept) throw new Error(`department “${departmentRaw}” is not configured — add it under University structure first`);
          if (!dept.isActive) throw new Error(`department “${dept.name}” is inactive`);
          departmentName = dept.name;
          if (dept.programmes.length > 0 && !dept.programmes.includes(program)) {
            throw new Error(`program “${program}” is not offered by ${dept.name} (${dept.programmes.join(", ")})`);
          }
        } else if (allProgrammes.size > 0 && !allProgrammes.has(program)) {
          throw new Error(`program “${program}” is not configured (${[...allProgrammes].join(", ")})`);
        }

        const dupEmailLine = seenEmails.get(email);
        if (dupEmailLine) throw new Error(`duplicate email in this file (also line ${dupEmailLine})`);
        const dupRegLine = seenRegNos.get(registrationNo);
        if (dupRegLine) throw new Error(`duplicate registrationNo in this file (also line ${dupRegLine})`);
        seenEmails.set(email, line);
        seenRegNos.set(registrationNo, line);

        const existing = await prisma.user.findUnique({ where: { email }, select: { id: true, role: true } });
        if (existing && existing.role !== "STUDENT") throw new Error(`email belongs to a ${existing.role} account — not overwritten`);
        const taken = await prisma.user.findFirst({ where: { registrationNo, NOT: existing ? { id: existing.id } : undefined }, select: { email: true } });
        if (taken) throw new Error(`registrationNo ${registrationNo} is already assigned to ${taken.email}`);

        const semester = semesterRaw ? Number(semesterRaw) : null;
        const profileData = { program, batch, semester, section, ...(departmentName ? {} : {}) };
        if (existing) {
          plans.push({
            line,
            action: "update",
            subject: `${name} (${email})`,
            write: async (tx) => {
              await tx.user.update({ where: { id: existing.id }, data: { name, registrationNo, ...(departmentName ? { department: departmentName } : {}) } });
              await tx.studentProfile.upsert({
                where: { userId: existing.id },
                create: { userId: existing.id, ...profileData },
                update: profileData,
              });
            },
          });
        } else {
          plans.push({
            line,
            action: "create",
            subject: `${name} (${email})`,
            write: async (tx) => {
              await tx.user.create({
                data: {
                  clerkId: `pending:${crypto.randomUUID()}`,
                  email,
                  name,
                  role: "STUDENT",
                  registrationNo,
                  isActive: false,
                  accountStatus: "PENDING_ACTIVATION",
                  ...(departmentName ? { department: departmentName } : {}),
                  studentProfile: { create: profileData },
                },
              });
            },
          });
        }
      } else if (entity === "faculty") {
        const name = get("name");
        const email = get("email").toLowerCase();
        const employeeId = get("employeeId");
        const designation = get("designation") || null;
        const office = get("office") || null;
        const departmentRaw = get("department");

        if (!name) throw new Error("name is required");
        if (!EMAIL_RE.test(email)) throw new Error(`“${email || "(empty)"}” is not a valid email`);
        if (!employeeId) throw new Error("employeeId is required");

        let departmentName: string | null = null;
        if (departmentRaw) {
          const dept = depts.get(departmentRaw.toLowerCase());
          if (!dept) throw new Error(`department “${departmentRaw}” is not configured — add it under University structure first`);
          if (!dept.isActive) throw new Error(`department “${dept.name}” is inactive`);
          departmentName = dept.name;
        }

        const dupEmailLine = seenEmails.get(email);
        if (dupEmailLine) throw new Error(`duplicate email in this file (also line ${dupEmailLine})`);
        const dupEmpLine = seenEmployeeIds.get(employeeId);
        if (dupEmpLine) throw new Error(`duplicate employeeId in this file (also line ${dupEmpLine})`);
        seenEmails.set(email, line);
        seenEmployeeIds.set(employeeId, line);

        const existing = await prisma.user.findUnique({ where: { email }, select: { id: true, role: true } });
        if (existing && existing.role !== "FACULTY") throw new Error(`email belongs to a ${existing.role} account — not overwritten`);
        const taken = await prisma.user.findFirst({ where: { employeeId, NOT: existing ? { id: existing.id } : undefined }, select: { email: true } });
        if (taken) throw new Error(`employeeId ${employeeId} is already assigned to ${taken.email}`);

        if (existing) {
          plans.push({
            line,
            action: "update",
            subject: `${name} (${email})`,
            write: async (tx) => {
              await tx.user.update({
                where: { id: existing.id },
                data: { name, employeeId, ...(departmentName ? { department: departmentName } : {}) },
              });
              await tx.facultyProfile.upsert({
                where: { userId: existing.id },
                create: { userId: existing.id, designation, office },
                update: { designation, office },
              });
            },
          });
        } else {
          plans.push({
            line,
            action: "create",
            subject: `${name} (${email})`,
            write: async (tx) => {
              await tx.user.create({
                data: {
                  clerkId: `pending:${crypto.randomUUID()}`,
                  email,
                  name,
                  role: "FACULTY",
                  employeeId,
                  isActive: false,
                  accountStatus: "PENDING_ACTIVATION",
                  ...(departmentName ? { department: departmentName } : {}),
                  facultyProfile: { create: { designation, office } },
                },
              });
            },
          });
        }
      } else {
        const courseCode = get("courseCode");
        const title = get("title");
        const section = get("section");
        const departmentRaw = get("department");
        const semester = get("semester");
        const creditsRaw = get("credits");
        const facultyEmail = get("facultyEmail").toLowerCase();

        if (!courseCode) throw new Error("courseCode is required");
        if (!title) throw new Error("title is required");
        if (!section) throw new Error("section is required");
        if (!SECTION_RE.test(section)) throw new Error("section must be 1–8 letters/digits");
        if (!semester) throw new Error("semester is required (e.g. “Spring 2026”)");
        if (creditsRaw && (!/^\d{1,2}$/.test(creditsRaw) || Number(creditsRaw) < 0 || Number(creditsRaw) > 10)) throw new Error("credits must be 0–10");

        let departmentName = "Computer Science";
        if (departmentRaw) {
          const dept = depts.get(departmentRaw.toLowerCase());
          if (!dept) throw new Error(`department “${departmentRaw}” is not configured — add it under University structure first`);
          if (!dept.isActive) throw new Error(`department “${dept.name}” is inactive`);
          departmentName = dept.name;
        }

        const courseKey = `${courseCode.toUpperCase()}||${section}`;
        const dupKeyLine = seenCourseKeys.get(courseKey);
        if (dupKeyLine) throw new Error(`duplicate courseCode+section in this file (also line ${dupKeyLine})`);
        seenCourseKeys.set(courseKey, line);

        let facultyId: string | null = null;
        if (facultyEmail) {
          const fac = await prisma.user.findUnique({ where: { email: facultyEmail }, select: { id: true, role: true } });
          if (!fac || fac.role !== "FACULTY") throw new Error(`facultyEmail “${facultyEmail}” does not match an existing faculty account`);
          facultyId = fac.id;
        }

        const credits = creditsRaw ? Number(creditsRaw) : null;
        const existingClass = await prisma.courseClass.findFirst({ where: { courseCode, section }, select: { id: true } });
        if (existingClass) {
          plans.push({
            line,
            action: "update",
            subject: `${courseCode}-${section} “${title}”`,
            write: async (tx) => {
              await tx.courseClass.update({
                where: { id: existingClass.id },
                data: { title, department: departmentName, semester, credits, ...(facultyId ? { facultyId } : {}) },
              });
            },
          });
        } else {
          plans.push({
            line,
            action: "create",
            subject: `${courseCode}-${section} “${title}”`,
            write: async (tx) => {
              await tx.courseClass.create({ data: { courseCode, title, section, department: departmentName, semester, credits, facultyId } });
            },
          });
        }
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : "unknown error";
      pushError(line, entity === "courses" ? `${get("courseCode") || "row"}-${get("section")}` : get("name") || get("email") || `row ${line}`, message);
    }
  }

  const previewRows: ImportRowPlan[] = plans.map((p) => ({
    line: p.line,
    action: p.action,
    subject: p.subject,
    ...(p.action === "error" ? { message: p.message } : {}),
  }));

  const preview: ImportPreview = {
    entity,
    fileName: "",
    totalRows: rows.length - 1,
    createCount: plans.filter((p) => p.action === "create").length,
    updateCount: plans.filter((p) => p.action === "update").length,
    errorCount: plans.filter((p) => p.action === "error").length,
    rows: previewRows,
  };
  return { plans, preview, fileName: "" };
}

export async function analyzeImport(user: User, entity: ImportEntity, fileName: string, data: ArrayBuffer): Promise<ImportPreview> {
  assertImporter(user);
  if (!Object.hasOwn(IMPORT_COLUMNS, entity)) throw new ServiceError("validation_error", "Unknown import type", 422);
  const rows = await parseWorkbookFile(entity, fileName, data);
  const { preview } = await planRows(user, entity, rows);
  return { ...preview, fileName };
}

/**
 * Apply the valid rows of a file in a single transaction. Any validation
 * failure keeps that row out of the write set (reported per line); an
 * unexpected database error aborts the whole transaction — nothing partial.
 */
export async function applyImport(user: User, entity: ImportEntity, fileName: string, data: ArrayBuffer): Promise<ImportReport> {
  assertImporter(user);
  if (!Object.hasOwn(IMPORT_COLUMNS, entity)) throw new ServiceError("validation_error", "Unknown import type", 422);
  const rows = await parseWorkbookFile(entity, fileName, data);
  const { plans } = await planRows(user, entity, rows);

  const report: ImportReport = { entity, fileName, created: 0, updated: 0, skipped: 0, errors: [] };
  const writes = plans.filter((p): p is Extract<PlannedRow, { write: unknown }> => p.action !== "error");

  try {
    await prisma.$transaction(
      async (tx) => {
        for (const plan of writes) await plan.write(tx);
      },
      { timeout: 60_000 },
    );
  } catch (e) {
    const message = e instanceof Error ? e.message : "unknown database error";
    throw new ServiceError("conflict", `Import aborted — nothing was saved (${message.slice(0, 160)})`, 409);
  }

  for (const plan of plans) {
    if (plan.action === "create") report.created++;
    else if (plan.action === "update") report.updated++;
    else {
      report.skipped++;
      report.errors.push({ line: plan.line, message: plan.message });
    }
  }

  await recordAudit({
    actorId: user.id,
    action: "admin.import",
    entity: "Import",
    entityId: entity,
    summary: `Imported ${entity} from ${fileName}: ${report.created} created, ${report.updated} updated, ${report.skipped} skipped`,
    meta: { entity, fileName, created: report.created, updated: report.updated, skipped: report.skipped, errors: report.errors.length },
  });
  return report;
}
