/**
 * Approved account repairs (no passwords, no account deletions):
 *  1. F22CSC001 — section "-" → "A" so the timetable/exams pages render.
 *  2. S22CSC011 — clerkId is still "pending:…"; create the real Clerk user and
 *     mint a single-use activation link (never printed).
 *  3. Mirror each user's role into Clerk publicMetadata (display convenience
 *     only; the database remains authoritative — nothing in src/ reads it).
 *
 *   bun scripts/fix-accounts.mjs --dry-run
 *   bun scripts/fix-accounts.mjs --apply
 */
import { prisma } from "@unisphere/db";
import { createClerkSignInToken, findClerkUserByEmail, createClerkUser, clerkConfigured, setClerkPublicMetadata } from "../src/server/clerk-admin";

const APPLY = process.argv.includes("--apply");
const log = (...a) => console.log(...a);

async function main() {
  log(APPLY ? "=== APPLY ===" : "=== DRY RUN ===");

  // ---- 1. F22CSC001 section ----
  const osama = await prisma.user.findFirst({
    where: { email: "osamafarooqi@shu.edu.pk" },
    include: { studentProfile: true },
  });
  if (!osama?.studentProfile) {
    log("F22CSC001: profile not found");
  } else {
    log(`F22CSC001 section: ${JSON.stringify(osama.studentProfile.section)} → "A"`);
    if (APPLY && osama.studentProfile.section !== "A") {
      await prisma.studentProfile.update({ where: { id: osama.studentProfile.id }, data: { section: "A" } });
      log("  updated");
    }
  }

  // ---- 2. S22CSC011 pending Clerk identity ----
  const rabyaan = await prisma.user.findFirst({ where: { email: "gamingweb909@gmail.com" } });
  if (!rabyaan) {
    log("S22CSC011: account not found");
  } else {
    log(`S22CSC011 clerkId: ${rabyaan.clerkId.startsWith("pending:") ? "PENDING (cannot sign in)" : "set"}`);
    if (rabyaan.clerkId.startsWith("pending:")) {
      if (!clerkConfigured()) {
        log("  Clerk is not configured on this environment — cannot provision");
      } else if (!APPLY) {
        log("  would create a Clerk user + activation link");
      } else {
        try {
          const clerkUser = (await findClerkUserByEmail(rabyaan.email)) ?? (await createClerkUser(rabyaan.email, rabyaan.name));
          await prisma.user.update({ where: { id: rabyaan.id }, data: { clerkId: clerkUser.id } });
          const token = await createClerkSignInToken(clerkUser.id, 48 * 3600);
          const base = (process.env.NEXT_PUBLIC_APP_URL || "https://unisphere-hazel.vercel.app").replace(/\/$/, "");
          // The link is written to a file the operator reads privately — never stdout,
          // never the repo, never the logs.
          const { writeFileSync, mkdirSync } = await import("node:fs");
          const { resolve } = await import("node:path");
          const dir = resolve(process.env.USERPROFILE || process.env.HOME || ".", "unisphere-backups");
          mkdirSync(dir, { recursive: true });
          const file = resolve(dir, "activation-links.txt");
          const line = `${rabyaan.email}\t${rabyaan.registrationNo ?? ""}\t${base}/activate?__clerk_ticket=${token}\n`;
          writeFileSync(file, line, { flag: "a", mode: 0o600 });
          log(`  Clerk user created (${clerkUser.id.slice(0, 8)}…) and DB updated; activation link written to ${file}`);
        } catch (e) {
          log(`  FAILED: ${e instanceof Error ? e.message : e}`);
        }
      }
    }
  }

  // ---- 3. Mirror roles into Clerk metadata ----
  const users = await prisma.user.findMany({
    where: { NOT: { clerkId: { startsWith: "pending:" } } },
    select: { id: true, email: true, role: true, clerkId: true },
  });
  log(`\nRole mirror: ${users.length} users with a real Clerk id`);
  for (const u of users) {
    if (!APPLY) continue;
    try {
      await setClerkPublicMetadata(u.clerkId, { role: u.role, unisphereUserId: u.id });
    } catch (e) {
      log(`  ${u.email}: ${e instanceof Error ? e.message.slice(0, 60) : "failed"}`);
    }
  }
  if (APPLY) log("  done");

  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error("failed:", e.message);
  await prisma.$disconnect();
  process.exit(1);
});
