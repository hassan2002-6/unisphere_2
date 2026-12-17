#!/usr/bin/env bun
/**
 * Live student self-registration verification.
 *
 *   bun --env-file=.env.local scripts/verify-registration-flow.mjs
 *
 * Requires the production server on BASE (default http://localhost:3000) for
 * the public page check, plus live Neon/Clerk env. Creates one temporary
 * student, proves the DB/Clerk profile + login resolution + duplicate guards,
 * then removes every trace in a finally block.
 */
import { prisma } from "@unisphere/db";
import { registerStudentAccount, resolveLoginIdentifier } from "../src/server/services/accounts";
import { deleteClerkUser, findClerkUserByEmail } from "../src/server/clerk-admin";

const BASE = (process.env.BASE || "http://localhost:3000").replace(/\/+$/, "");
const PREFIX = `e2e-reg-${Date.now()}-`;
const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}

async function uniqueId() {
  for (let n = 900; n <= 999; n += 1) {
    const candidate = `S26CSC${n}`;
    const exists = await prisma.user.findFirst({
      where: { registrationNo: { equals: candidate, mode: "insensitive" } },
      select: { id: true },
    });
    if (!exists) return candidate;
  }
  throw new Error("No free S26CSC9xx Student ID");
}

let userId = null;
let email = "";
try {
  const page = await fetch(`${BASE}/sign-up`, { redirect: "manual" });
  const html = await page.text();
  check("GET /sign-up returns the public registration page", page.status === 200 && /Create your student account/i.test(html));

  email = `${PREFIX}student@shu.edu.pk`;
  const registrationNo = await uniqueId();
  const result = await registerStudentAccount({
    name: "E2E Registration Flow",
    email,
    registrationNo,
    department: "Computer Science",
    program: "BSCS",
    batch: "2026",
    semester: 1,
    section: "A",
    password: "UniSphere#Registration2026",
    confirmPassword: "UniSphere#Registration2026",
    phone: "+92 300 1234567",
  });
  userId = result.userId;

  const dbUser = await prisma.user.findUnique({
    where: { id: userId },
    include: { studentProfile: true },
  });
  check("account exists as STUDENT with a real Clerk identity", dbUser?.role === "STUDENT" && Boolean(dbUser.clerkId && !dbUser.clerkId.startsWith("pending:")));
  check(
    "StudentProfile stores department, programme, batch, semester and section",
    dbUser?.department === "Computer Science" &&
      dbUser?.studentProfile?.program === "BSCS" &&
      dbUser?.studentProfile?.batch === "2026" &&
      dbUser?.studentProfile?.semester === 1 &&
      dbUser?.studentProfile?.section === "A",
  );

  const resolved = await resolveLoginIdentifier(registrationNo);
  check("Student ID resolves to the new university account", resolved?.email === email);

  let emailRejected = false;
  try {
    await resolveLoginIdentifier(email, { rejectStudentEmail: true });
  } catch (error) {
    emailRejected = error instanceof Error && error.message.includes("Student ID");
  }
  check("student email login is rejected in favour of Student ID", emailRejected);

  let duplicateEmail = false;
  try {
    await registerStudentAccount({
      name: "Duplicate Email",
      email,
      registrationNo: await uniqueId(),
      department: "Computer Science",
      program: "BSCS",
      batch: "2026",
      semester: 1,
      section: "A",
      password: "UniSphere#Registration2026",
      confirmPassword: "UniSphere#Registration2026",
    });
  } catch (error) {
    duplicateEmail = error instanceof Error && /email already exists/i.test(error.message);
  }
  check("duplicate university email is rejected", duplicateEmail);

  let duplicateId = false;
  try {
    await registerStudentAccount({
      name: "Duplicate ID",
      email: `${PREFIX}other@shu.edu.pk`,
      registrationNo,
      department: "Computer Science",
      program: "BSCS",
      batch: "2026",
      semester: 1,
      section: "A",
      password: "UniSphere#Registration2026",
      confirmPassword: "UniSphere#Registration2026",
    });
  } catch (error) {
    duplicateId = error instanceof Error && /already registered/i.test(error.message);
  }
  check("duplicate Student ID is rejected", duplicateId);
} catch (error) {
  check("registration E2E", false, error instanceof Error ? error.message : String(error));
} finally {
  const clerk = email ? await findClerkUserByEmail(email).catch(() => undefined) : undefined;
  if (clerk) await deleteClerkUser(clerk.id).catch(() => {});
  if (userId) {
    await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: userId }, { entityId: userId }] } });
    await prisma.studentProfile.deleteMany({ where: { userId } });
    await prisma.user.deleteMany({ where: { id: userId } });
  }
  if (email) {
    const leftover = await prisma.user.count({ where: { email } });
    const clerkLeft = await findClerkUserByEmail(email).catch(() => undefined);
    check("zero leftover registration test data", leftover === 0 && !clerkLeft, `Neon=${leftover}, Clerk=${clerkLeft ? 1 : 0}`);
  }
  await prisma.$disconnect();
  const failed = results.filter((r) => !r.ok);
  console.log(`\nRegistration E2E: ${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) process.exitCode = 1;
}
