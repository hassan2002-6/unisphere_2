#!/usr/bin/env bun
/**
 * Live E2E verification for the admin account builder, QR quick-login and
 * Gmail credential path. Requires:
 *   - `next start` running on BASE (default http://localhost:3000)
 *   - the live Neon + Clerk env in apps/web/.env.local
 *
 * It creates four temporary accounts, verifies profiles/login resolution/QR
 * image decoding + /qr-login ticket redirect, then deletes every Clerk identity
 * and Neon row in a mandatory finally block.
 */
import { PNG } from "pngjs";
import jsQR from "jsqr";
import { prisma } from "@unisphere/db";
import {
  createAccount,
  ensureDepartments,
  resetUserPassword,
  resolveLoginIdentifier,
  updateAccountInfo,
} from "../src/server/services/accounts";
import { buildQrCard } from "../src/server/qr-auth";
import { deleteClerkUser, findClerkUserByEmail } from "../src/server/clerk-admin";

const BASE = (process.env.BASE || "http://localhost:3000").replace(/\/+$/, "");
const PREFIX = `e2e.${Date.now()}.`;
const ROLES = ["STUDENT", "FACULTY", "COORDINATOR", "FYP_HEAD", "ADMIN"];

const results = [];
const created = [];

function pass(name, detail = "") {
  results.push({ name, ok: true, detail });
  console.log(`  PASS  ${name}${detail ? ` — ${detail}` : ""}`);
}
function fail(name, detail = "") {
  results.push({ name, ok: false, detail });
  console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
}
function check(name, ok, detail = "") {
  if (ok) pass(name, detail);
  else fail(name, detail);
}

async function uniqueInstitutionalId(prefix) {
  for (let n = 900; n <= 999; n += 1) {
    const id = `${prefix}${n}`;
    const existing = await prisma.user.findFirst({
      where: { OR: [{ registrationNo: id }, { employeeId: id }] },
      select: { id: true },
    });
    if (!existing) return id;
  }
  throw new Error(`No free ${prefix} institutional ID`);
}

async function fetchNoThrow(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    return await fetch(url, { redirect: "manual", signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function cleanup() {
  console.log("\nCleanup");
  for (const row of created) {
    try {
      const clerk =
        row.clerkId && !row.clerkId.startsWith("pending:")
          ? { id: row.clerkId }
          : await findClerkUserByEmail(row.email);
      if (clerk?.id) await deleteClerkUser(clerk.id);
      pass(`Deleted Clerk user ${row.email}`);
    } catch (error) {
      fail(`Clerk cleanup ${row.email}`, error instanceof Error ? error.message : String(error));
    }
  }

  const userIds = created.map((row) => row.userId).filter(Boolean);
  if (userIds.length > 0) {
    await prisma.studentProfile.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.facultyProfile.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.auditLog.deleteMany({
      where: { OR: [{ entityId: { in: userIds } }, { actorId: { in: userIds } }] },
    });
    await prisma.notification.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  }

  const leftoverUsers = await prisma.user.count({ where: { email: { startsWith: PREFIX } } });
  check("Zero leftover E2E users in Neon", leftoverUsers === 0, `${leftoverUsers} found`);
  for (const row of created) {
    try {
      const clerk = await findClerkUserByEmail(row.email);
      check(`Zero leftover Clerk user ${row.email}`, !clerk);
    } catch (error) {
      fail(`Clerk leftover check ${row.email}`, error instanceof Error ? error.message : String(error));
    }
  }
}

async function main() {
  const admin = await prisma.user.findFirst({
    where: { role: "ADMIN", isActive: true },
    select: { id: true, name: true, email: true, role: true, department: true, registrationNo: true, employeeId: true, clerkId: true, isActive: true, createdAt: true, avatarMime: true, avatarData: true, avatarUpdatedAt: true },
  });
  if (!admin) throw new Error("No active ADMIN in Neon — cannot run createAccount E2E");
  check("Active ADMIN actor found", true, admin.email);

  try {
    await ensureDepartments();
    pass("Department upsert helper completed");
  } catch (error) {
    fail("Department upsert helper", error instanceof Error ? error.message : String(error));
  }

  for (const role of ROLES) {
    const prefix =
      role === "STUDENT"
        ? "S26CSC"
        : role === "FACULTY"
          ? "FAC"
          : role === "COORDINATOR"
            ? "COORD"
            : role === "FYP_HEAD"
              ? "FYP"
              : "ADMIN";
    const institutionalId = await uniqueInstitutionalId(prefix);
    const email = `${PREFIX}${role.toLowerCase()}@shu.edu.pk`;
    created.push({ role, email, institutionalId });
    const row = created[created.length - 1];

    try {
      const result = await createAccount(admin, {
        name: `E2E ${role} User`,
        email,
        role,
        department: "Computer Science",
        institutionalId,
        program: role === "STUDENT" ? "BSCS" : undefined,
        batch: role === "STUDENT" ? "2026" : undefined,
        semester: role === "STUDENT" ? 1 : undefined,
        section: role === "STUDENT" ? "A" : undefined,
        phone: "+92 300 1234567",
        personalEmail: email.replace("@shu.edu.pk", "@gmail.com"),
        address: role === "STUDENT" ? "Karachi" : undefined,
        designation: role === "STUDENT" ? undefined : "Assistant Professor — AI/ML",
        office: role === "STUDENT" ? undefined : "F-210",
        officeHours: role === "STUDENT" ? undefined : "Mon–Thu, 11:00–13:00",
        initialPassword: `SHU@E2eProbe${Math.floor(Math.random() * 90 + 10)}Aa1`,
        skipInvitation: true,
      });
      row.userId = result.userId;
      row.clerkId = (await prisma.user.findUnique({ where: { id: result.userId }, select: { clerkId: true } }))?.clerkId;
      check(`createAccount(${role})`, Boolean(result.institutionalId && result.qrUrl && result.qrDataUrl));
    } catch (error) {
      fail(`createAccount(${role})`, error instanceof Error ? error.message : String(error));
    }
  }

  for (const row of created) {
    if (!row.userId) continue;
    const dbUser = await prisma.user.findUnique({
      where: { id: row.userId },
      include: { studentProfile: true, facultyProfile: true },
    });
    check(`Neon row + profile for ${row.role}`, Boolean(dbUser), dbUser ? dbUser.email : "missing");
    check(`Clerk identity linked for ${row.role}`, Boolean(dbUser?.clerkId && !dbUser.clerkId.startsWith("pending:")));
    if (row.role === "STUDENT") {
      check(
        "StudentProfile fields persisted",
        dbUser?.studentProfile?.program === "BSCS" &&
          dbUser.studentProfile.semester === 1 &&
          dbUser.studentProfile.section === "A" &&
          dbUser.studentProfile.phone === "+92 300 1234567",
      );
      check("Student facultyProfile absent", !dbUser?.facultyProfile);
    } else {
      check(
        "FacultyProfile fields persisted",
        dbUser?.facultyProfile?.designation === "Assistant Professor — AI/ML" &&
          dbUser.facultyProfile.office === "F-210" &&
          dbUser.facultyProfile.officeHours === "Mon–Thu, 11:00–13:00",
      );
      check("Staff studentProfile absent", !dbUser?.studentProfile);
    }

    try {
      const resolved = await resolveLoginIdentifier(row.institutionalId);
      check(`resolveLoginIdentifier(${row.institutionalId})`, resolved?.email === row.email);
    } catch (error) {
      fail(`resolveLoginIdentifier(${row.institutionalId})`, error instanceof Error ? error.message : String(error));
    }
  }

  const studentRow = created.find((row) => row.role === "STUDENT");
  if (studentRow?.userId) {
    try {
      const reset = await resetUserPassword(admin, studentRow.userId);
      check(
        "resetUserPassword issues a fresh Clerk password + QR card",
        reset.initialPassword.length >= 15 && reset.qrUrl.includes("/qr-login?t=") && reset.qrDataUrl.startsWith("data:image/png;base64,"),
      );
    } catch (error) {
      fail("resetUserPassword", error instanceof Error ? error.message : String(error));
    }
    try {
      await updateAccountInfo(admin, studentRow.userId, { semester: 2, section: "B" });
      const edited = await prisma.studentProfile.findUnique({
        where: { userId: studentRow.userId },
        select: { semester: true, section: true },
      });
      check("updateAccountInfo edits a StudentProfile", edited?.semester === 2 && edited.section === "B");
    } catch (error) {
      fail("updateAccountInfo", error instanceof Error ? error.message : String(error));
    }
  }
  if (studentRow) {
    try {
      await resolveLoginIdentifier(studentRow.email, { rejectStudentEmail: true });
      fail("Student email rejected by resolveLoginIdentifier", "no error thrown");
    } catch (error) {
      check(
        "Student email rejected by resolveLoginIdentifier",
        error instanceof Error && error.message.includes("Student ID"),
      );
    }
  }

  for (const qrRow of created) {
    if (!qrRow?.userId) {
      fail("QR generation", "no created user");
      continue;
    }
    try {
      const qr = await buildQrCard(
        {
          id: qrRow.userId,
          role: qrRow.role,
          registrationNo: qrRow.role === "STUDENT" ? qrRow.institutionalId : null,
          employeeId: qrRow.role === "STUDENT" ? null : qrRow.institutionalId,
          qrVersion: 0,
        },
        BASE,
      );
      const png = PNG.sync.read(qr.png);
      const decoded = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
      check(`QR PNG decodes with jsqr (${qrRow.role})`, decoded?.data === qr.url, decoded?.data ? "URL matches" : "no QR found");
      const payload = JSON.parse(Buffer.from(qr.token.split(".")[0], "base64url").toString("utf8"));
      check(`QR token carries no plaintext password/email for ${qrRow.role}`, Object.keys(payload).sort().join(",") === "exp,uid,v,ver");

      const response = await fetchNoThrow(`${BASE}/qr-login?t=${encodeURIComponent(qr.token)}`);
      const location = response.headers.get("location") ?? "";
      const responseText = await response.text();
      check(
        `GET /qr-login returns Clerk ticket redirect (${qrRow.role})`,
        [302, 307].includes(response.status) &&
          location.includes("/sign-in?__clerk_ticket=") &&
          location.includes("qr=1"),
        `${response.status} ${location.slice(0, 100)}${response.status === 200 ? ` | ${responseText.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 300)}` : ""}`,
      );

      if (qrRow.role === "STUDENT") {
        const tampered = `${qr.token.slice(0, -1)}${qr.token.endsWith("A") ? "B" : "A"}`;
        const bad = await fetchNoThrow(`${BASE}/qr-login?t=${encodeURIComponent(tampered)}`);
        const badText = await bad.text();
        check("Tampered QR rejected cleanly", bad.status === 200 && badText.includes("Quick login unavailable"));

        const disabled = await prisma.user.update({
          where: { id: qrRow.userId },
          data: { isActive: false, accountStatus: "SUSPENDED" },
          select: { isActive: true, accountStatus: true },
        });
        check("Temporary user suspended for QR test", disabled.isActive === false && disabled.accountStatus === "SUSPENDED");
        const disabledResponse = await fetchNoThrow(`${BASE}/qr-login?t=${encodeURIComponent(qr.token)}`);
        const disabledText = await disabledResponse.text();
        check(
          "Suspended account rejected on /qr-login",
          disabledResponse.status === 200 && /suspended/i.test(disabledText),
        );
      }
    } catch (error) {
      fail(`QR E2E flow (${qrRow.role})`, error instanceof Error ? error.message : String(error));
    }
  }

  for (const path of ["/sign-in", "/profile", "/admin/users", "/coordinator/clashes", "/forms", "/submissions", "/enrollment"]) {
    try {
      const response = await fetchNoThrow(`${BASE}${path}`);
      check(`GET ${path} no 5xx`, response.status < 500, `HTTP ${response.status}`);
    } catch (error) {
      fail(`GET ${path}`, error instanceof Error ? error.message : String(error));
    }
  }
}

try {
  await main();
} catch (error) {
  fail("E2E suite", error instanceof Error ? error.message : String(error));
} finally {
  await cleanup();
  await prisma.$disconnect();
  const failed = results.filter((row) => !row.ok);
  console.log(`\nE2E summary: ${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length > 0) process.exitCode = 1;
}
