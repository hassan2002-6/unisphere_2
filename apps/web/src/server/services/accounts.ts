import { randomInt } from "node:crypto";
import { prisma } from "@/lib/db";
import type { Role, User } from "@unisphere/db";
import { can } from "@/lib/rbac";
import { activationPath, appBaseUrl } from "@/lib/app-url";
import { recordAudit } from "./audit";
import { ServiceError } from "./forms";
import { notifyUser } from "./notifications";
import {
  ClerkAdminError,
  clerkConfigured,
  createClerkSignInToken,
  createClerkUser,
  deleteClerkUser,
  findClerkUserByEmail,
  getClerkAuthSummary,
  getClerkUserById,
  setClerkBanned,
  setClerkBypassClientTrust,
  setClerkPassword,
} from "@/server/clerk-admin";
import { sendWelcomeEmail } from "@/server/mailer";
import { buildQrCard } from "@/server/qr-auth";

/**
 * Account lifecycle service (spec §4 institutional IDs, §5 user management).
 *
 * One institution ID scheme for every role — students S22CSC001…, staff
 * FAC001 / COORD001 / FYP001 / ADMIN001 / ALU001. The DB row stays the source
 * of truth for role; Clerk provides identity + credentials only.
 */

const PROGRAM_PREFIX: Record<string, string> = {
  BSCS: "CSC",
  BSSE: "SE",
  BSAI: "AI",
  BSCY: "CY",
  BBA: "BBA",
};

type IdField = "registrationNo" | "employeeId";

function idPrefixFor(role: Role, program = "BSCS", batch = "2022"): string {
  switch (role) {
    case "STUDENT": {
      const yy = /^20\d\d$/.test(batch) ? batch.slice(2) : "22";
      return `S${yy}${PROGRAM_PREFIX[program.toUpperCase()] ?? "CSC"}`;
    }
    case "FACULTY":
      return "FAC";
    case "COORDINATOR":
      return "COORD";
    case "FYP_HEAD":
      return "FYP";
    case "ADMIN":
      return "ADMIN";
    default:
      return "EMP";
  }
}

/** Next free institutional ID for the role (e.g. S22CSC011, FAC004). */
export async function nextInstitutionalId(role: Role, program = "BSCS", batch = "2022"): Promise<string> {
  const prefix = idPrefixFor(role, program, batch);
  const field: IdField = role === "STUDENT" ? "registrationNo" : "employeeId";
  const rows = await prisma.user.findMany({
    where: { [field]: { startsWith: prefix } },
    select: { registrationNo: true, employeeId: true },
  });
  let max = 0;
  for (const row of rows) {
    const value = (role === "STUDENT" ? row.registrationNo : row.employeeId) ?? "";
    const m = /(\d+)\s*$/.exec(value);
    if (m) max = Math.max(max, Number.parseInt(m[1], 10));
  }
  return `${prefix}${String(max + 1).padStart(3, "0")}`;
}

/**
 * Login screen support (§4): resolve a Student / University ID (or, as a quiet
 * staff fallback, an email) to the linked account email so Clerk can
 * authenticate it. Inactive accounts never resolve.
 *
 * Students must use their assigned ID; `rejectStudentEmail` is set by the
 * sign-in action so an email address produces a clear, user-facing message.
 */
export async function resolveLoginIdentifier(
  identifier: string,
  opts: { rejectStudentEmail?: boolean } = {},
): Promise<{ email: string; name: string } | null> {
  const value = identifier.trim();
  if (!value) return null;

  if (value.includes("@")) {
    const user = await prisma.user.findFirst({
      where: { email: { equals: value.toLowerCase(), mode: "insensitive" } },
      select: { email: true, name: true, role: true, isActive: true, accountStatus: true },
    });
    if (!user || !user.isActive || user.accountStatus !== "ACTIVE") return null;
    if (opts.rejectStudentEmail && user.role === "STUDENT") {
      throw new ServiceError(
        "validation_error",
        "Students must sign in using their assigned Student ID (e.g. S22CSC001), not an email address.",
        422,
      );
    }
    return { email: user.email, name: user.name };
  }

  const user = await prisma.user.findFirst({
    where: {
      OR: [
        { registrationNo: { equals: value, mode: "insensitive" } },
        { employeeId: { equals: value, mode: "insensitive" } },
      ],
    },
    select: { email: true, name: true, isActive: true, accountStatus: true },
  });
  if (!user || !user.isActive || user.accountStatus !== "ACTIVE") return null;
  return { email: user.email, name: user.name };
}

/** Why a known identifier cannot sign in yet (null when active or unknown). */
export async function loginBlockReason(identifier: string): Promise<"PENDING_ACTIVATION" | "SUSPENDED" | null> {
  const value = identifier.trim();
  if (!value) return null;
  const user = value.includes("@")
    ? await prisma.user.findFirst({
        where: { email: { equals: value.toLowerCase(), mode: "insensitive" } },
        select: { isActive: true, accountStatus: true },
      })
    : await prisma.user.findFirst({
        where: {
          OR: [
            { registrationNo: { equals: value, mode: "insensitive" } },
            { employeeId: { equals: value, mode: "insensitive" } },
          ],
        },
        select: { isActive: true, accountStatus: true },
      });
  if (!user) return null;
  if (user.accountStatus === "PENDING_ACTIVATION") return "PENDING_ACTIVATION";
  if (user.accountStatus === "SUSPENDED" || !user.isActive) return "SUSPENDED";
  return null;
}

export type SignInMethod = "password" | "google" | "unknown";

/**
 * Which credential does this account actually have? University accounts are
 * provisioned with a password (invitation → the holder sets it); accounts
 * created through Google have no password at all and can only use the Google
 * button. The sign-in form asks before showing a raw error (spec §4).
 */
export async function signInHintFor(identifier: string): Promise<SignInMethod | null> {
  const base = await resolveLoginIdentifier(identifier);
  if (!base) return null;
  if (!clerkConfigured()) return "unknown";
  try {
    const summary = await getClerkAuthSummary(base.email);
    if (!summary) return "unknown";
    if (summary.passwordEnabled) return "password";
    return summary.googleLinked ? "google" : "unknown";
  } catch {
    return "unknown";
  }
}

export type CreateAccountInput = {
  name: string;
  email: string;
  role: Role;
  department?: string;
  institutionalId?: string;
  /** Students */
  program?: string;
  batch?: string;
  semester?: number;
  section?: string;
  /** Student contact (StudentProfile) */
  phone?: string;
  personalEmail?: string;
  address?: string;
  /** Staff profile (FacultyProfile) — also used by coordinator/FYP head/admin */
  designation?: string;
  office?: string;
  officeHours?: string;
  /** Test/automation: create the DB row without contacting Clerk. */
  skipInvitation?: boolean;
  /** Optional initial password; a strong one is generated when omitted. */
  initialPassword?: string;
};

function requireUsersManage(actor: User) {
  if (!can(actor.role, "users.manage")) {
    throw new ServiceError("forbidden", "Only administrators can manage accounts", 403);
  }
}

/**
 * Admins may create any role; coordinators may provision STUDENT accounts only.
 * Re-checked in the service so a forged form cannot escalate a role.
 */
function requireAccountCreator(actor: User, role: Role) {
  if (can(actor.role, "users.manage")) return;
  if (can(actor.role, "students.provision")) {
    if (role !== "STUDENT") {
      throw new ServiceError("forbidden", "Coordinators can only create student accounts", 403);
    }
    return;
  }
  throw new ServiceError("forbidden", "Only administrators can manage accounts", 403);
}

const PASSWORD_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";

/** `SHU@` + 12 random alphanumerics (16 chars, Clerk's minimum is 15), with a letter and a digit. */
export function generateInitialPassword(): string {
  for (;;) {
    let tail = "";
    for (let i = 0; i < 12; i += 1) tail += PASSWORD_ALPHABET[randomInt(PASSWORD_ALPHABET.length)];
    if (/[A-Za-z]/.test(tail) && /\d/.test(tail)) return `SHU@${tail}`;
  }
}

export const SHU_DEPARTMENTS = [
  "Computer Science",
  "Software Engineering",
  "Management Science",
  "Doctor of Pharmacy",
  "Examinations & Coordination",
  "IT Services",
] as const;

/** Idempotently make sure the admin dropdown has the real SHU departments. */
export async function ensureDepartments(): Promise<string[]> {
  for (const name of SHU_DEPARTMENTS) {
    await prisma.department.upsert({
      where: { name },
      update: {},
      create: {
        name,
        programmes:
          name === "Computer Science"
            ? ["BSCS", "BSAI", "BSCY"]
            : name === "Software Engineering"
              ? ["BSSE"]
              : name === "Management Science"
                ? ["BBA"]
                : name === "Doctor of Pharmacy"
                  ? ["PharmD"]
                  : [],
      },
    });
  }
  const rows = await prisma.department.findMany({
    where: { isActive: true },
    select: { name: true },
    orderBy: { name: "asc" },
  });
  return rows.map((row) => row.name);
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateCreateAccountInput(name: string, email: string): string | null {
  if (name.trim().length < 3) return "Enter the full name";
  if (!EMAIL_RE.test(email.trim().toLowerCase())) return "Enter a valid email address";
  return null;
}

export type AccountProfilePayload = {
  studentProfile?: {
    create: {
      program: string;
      batch: string | null;
      semester: number | null;
      section: string | null;
      phone: string | null;
      personalEmail: string | null;
      address: string | null;
    };
  };
  facultyProfile?: {
    create: {
      designation: string | null;
      office: string | null;
      officeHours: string | null;
      phone: string | null;
      personalEmail: string | null;
    };
  };
};

/**
 * Role-specific profile payload used by createAccount. Kept pure/exported so
 * the five-role matrix is unit-tested without touching Clerk or Neon.
 */
export function buildAccountProfileData(input: CreateAccountInput): AccountProfilePayload {
  if (input.role === "STUDENT") {
    return {
      studentProfile: {
        create: {
          program: input.program?.trim() || "BSCS",
          batch: input.batch?.trim() || null,
          semester: input.semester ?? null,
          section: input.section?.trim() || null,
          phone: input.phone?.trim() || null,
          personalEmail: input.personalEmail?.trim() || null,
          address: input.address?.trim() || null,
        },
      },
    };
  }

  return {
    facultyProfile: {
      create: {
        designation: input.designation?.trim() || null,
        office: input.office?.trim() || null,
        officeHours: input.officeHours?.trim() || null,
        phone: input.phone?.trim() || null,
        personalEmail: input.personalEmail?.trim() || null,
      },
    },
  };
}

function isPasswordPolicyError(error: unknown): boolean {
  return error instanceof ClerkAdminError && /password|pwned|breach|compromised|weak|leaked/i.test(error.message);
}

export type CreateAccountResult = {
  userId: string;
  institutionalId: string;
  role: Role;
  name: string;
  /** Clerk invitation (the e-mail path) — `sent` means Clerk accepted it as pending. */
  invitation: "sent" | "failed" | "skipped";
  invitationNote?: string;
  /** Our own single-use activation link — always offered, e-mail or no e-mail. */
  activationUrl?: string;
  activationNote?: string;
  /** Present only when an explicit initial password was accepted by Clerk. */
  initialPassword?: string;
  passwordWasSet: boolean;
  accountStatus: "ACTIVE" | "PENDING_ACTIVATION" | "SUSPENDED";
  loginUrl: string;
  emailDelivery: { sent: boolean; reason?: string };
  qrUrl?: string;
  qrDataUrl?: string;
};

/**
 * Create an account + DB row, then hand the holder a secure way to activate it.
 *
 * Admins may create any role; coordinators may create students only. By default
 * the Clerk user is created without a password and the account starts in
 * PENDING_ACTIVATION: the holder receives/gets a single-use 24 h activation link
 * and chooses their own password on `/activate`. An explicit initialPassword is
 * still accepted by the service for controlled automation/tests, but the admin UI
 * does not expose it. QR credentials are issued only once the account is active.
 */
export async function createAccount(actor: User, input: CreateAccountInput): Promise<CreateAccountResult> {
  requireAccountCreator(actor, input.role);
  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();
  const invalid = validateCreateAccountInput(name, email);
  if (invalid) throw new ServiceError("validation_error", invalid, 422);

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) throw new ServiceError("duplicate", `${email} already has an account`, 409);

  const institutionalId =
    input.institutionalId?.trim() || (await nextInstitutionalId(input.role, input.program, input.batch));

  const clash = await prisma.user.findFirst({
    where:
      input.role === "STUDENT"
        ? { registrationNo: { equals: institutionalId, mode: "insensitive" } }
        : { employeeId: { equals: institutionalId, mode: "insensitive" } },
  });
  if (clash) throw new ServiceError("duplicate", `University ID ${institutionalId} is already in use`, 409);

  if (!clerkConfigured()) {
    throw new ServiceError("not_configured", "Clerk authentication is not configured on this deployment; the account was not created.", 503);
  }
  const existingClerk = await findClerkUserByEmail(email);
  if (existingClerk) {
    throw new ServiceError("duplicate", `${email} already has a Clerk authentication identity. Resolve the existing identity before creating a new account.`, 409);
  }

  const base = await appBaseUrl();
  const loginUrl = `${base}/sign-in`;

  // ── Clerk identity + single-use activation link ─────────────────────────
  let password = input.initialPassword?.trim() || null;
  let clerkId: string | null = null;
  let activationUrl: string | undefined;
  let passwordWasSet = false;

  try {
    try {
      clerkId = (await createClerkUser(email, name, password ?? undefined)).id;
    } catch (e) {
      if (password && isPasswordPolicyError(e)) {
        throw new ServiceError("validation_error", "Clerk rejected that initial password — use a stronger password of at least 15 characters.", 422);
      }
      throw e;
    }
    passwordWasSet = Boolean(password);
    await setClerkBypassClientTrust(clerkId).catch(() => {});
    const token = await createClerkSignInToken(clerkId, 24 * 3600);
    activationUrl = `${base}${activationPath(token)}`;
  } catch (e) {
    if (clerkId) await deleteClerkUser(clerkId).catch(() => {});
    if (e instanceof ServiceError) throw e;
    if (e instanceof ClerkAdminError) {
      throw new ServiceError("clerk_error", `The authentication service rejected the account: ${e.message}`, 502);
    }
    throw new ServiceError("clerk_error", "The authentication service could not create the account. Try again.", 502);
  }
  if (!clerkId) {
    throw new ServiceError("clerk_error", "The authentication service did not return a user identity.", 502);
  }

  let user: User | null = null;
  try {
    user = await prisma.user.create({
      data: {
        clerkId,
        email,
        name,
        role: input.role,
        department: input.department?.trim() || null,
        registrationNo: input.role === "STUDENT" ? institutionalId : null,
        employeeId: input.role === "STUDENT" ? null : institutionalId,
        isActive: passwordWasSet,
        accountStatus: passwordWasSet ? "ACTIVE" : "PENDING_ACTIVATION",
        activatedAt: passwordWasSet ? new Date() : null,
        ...buildAccountProfileData(input),
      },
    });
  } catch (e) {
    await deleteClerkUser(clerkId).catch(() => {});
    if ((e as { code?: string }).code === "P2002") {
      throw new ServiceError("duplicate", "An account with this email or University ID already exists.", 409);
    }
    throw new ServiceError("database_error", "The Clerk identity was created but the portal account could not be saved; the identity was rolled back. Try again.", 500);
  }
  if (!user) throw new ServiceError("database_error", "The portal account could not be saved. Try again.", 500);

  // ── Credential delivery (activation email; QR only after activation) ────
  const accountStatus: CreateAccountResult["accountStatus"] = passwordWasSet ? "ACTIVE" : "PENDING_ACTIVATION";
  const qr = passwordWasSet
    ? await buildQrCard(
        { id: user.id, role: user.role, registrationNo: user.registrationNo, employeeId: user.employeeId, qrVersion: user.qrVersion },
        base,
      )
    : null;

  const invitation: CreateAccountResult["invitation"] = "skipped";
  const invitationNote = input.skipInvitation
    ? "Invitation/e-mail delivery skipped (automation)"
    : "Clerk invitations are disabled — UniSphere sends its own activation link by the portal mailer.";

  const emailDelivery = input.skipInvitation
    ? { sent: false, reason: "skipped" }
    : await sendWelcomeEmail({
        to: email,
        name,
        role: user.role,
        institutionalId,
        initialPassword: passwordWasSet ? (password ?? undefined) : undefined,
        loginUrl,
        activationUrl,
        kind: passwordWasSet ? "welcome" : "activation",
        qrUrl: qr?.url,
        qrPng: qr?.png,
      });

  await recordAudit({
    actorId: actor.id,
    action: "account.create",
    entity: "User",
    entityId: user.id,
    summary: `Created ${input.role} account ${institutionalId} (${email}) — ${accountStatus === "ACTIVE" ? "active" : "pending activation"}`,
    meta: {
      role: input.role,
      institutionalId,
      invitation,
      activationLink: Boolean(activationUrl),
      passwordWasSet,
      accountStatus,
      emailed: emailDelivery.sent,
    },
  });

  return {
    userId: user.id,
    institutionalId,
    role: user.role,
    name,
    invitation,
    invitationNote,
    activationUrl,
    initialPassword: passwordWasSet ? (password ?? undefined) : undefined,
    passwordWasSet,
    accountStatus,
    loginUrl,
    emailDelivery,
    qrUrl: qr?.url,
    qrDataUrl: qr?.dataUrl,
  };
}

export type ResetPasswordResult = {
  userId: string;
  name: string;
  email: string;
  role: Role;
  institutionalId: string;
  initialPassword: string;
  passwordWasSet: boolean;
  loginUrl: string;
  emailDelivery: { sent: boolean; reason?: string };
  qrUrl: string;
  qrDataUrl: string;
};

/**
 * Admin reset: set a fresh strong password in Clerk, then offer the same
 * credentials + QR card (and a Gmail SMTP attempt) as a newly created account.
 */
export async function resetUserPassword(actor: User, userId: string): Promise<ResetPasswordResult> {
  requireUsersManage(actor);
  const target = await prisma.user.findUnique({ where: { id: userId } });
  if (!target) throw new ServiceError("not_found", "Account not found", 404);
  if (!clerkConfigured()) throw new ServiceError("not_configured", "CLERK_SECRET_KEY is not configured", 500);
  if (target.clerkId.startsWith("pending:")) {
    throw new ServiceError("conflict", "This account is not linked to Clerk yet — use the activation link instead.", 409);
  }
  if (target.accountStatus !== "ACTIVE") {
    throw new ServiceError("conflict", "This account is not active yet — use the activation link or reactivate it first.", 409);
  }

  let password = generateInitialPassword();
  try {
    await setClerkPassword(target.clerkId, password, { signOutOfOtherSessions: true });
  } catch (e) {
    if (!isPasswordPolicyError(e)) throw e;
    password = generateInitialPassword();
    await setClerkPassword(target.clerkId, password);
  }
  await setClerkBypassClientTrust(target.clerkId).catch(() => {});

  const base = await appBaseUrl();
  const loginUrl = `${base}/sign-in`;
  const qr = await buildQrCard(
    { id: target.id, role: target.role, registrationNo: target.registrationNo, employeeId: target.employeeId, qrVersion: target.qrVersion },
    base,
  );
  const institutionalId = target.registrationNo ?? target.employeeId ?? target.email;
  const emailDelivery = await sendWelcomeEmail({
    to: target.email,
    name: target.name,
    role: target.role,
    institutionalId,
    initialPassword: password,
    loginUrl,
    qrUrl: qr.url,
    qrPng: qr.png,
  });

  await recordAudit({
    actorId: actor.id,
    action: "account.password_reset",
    entity: "User",
    entityId: target.id,
    summary: `Reset password for ${target.email} (${target.role})`,
    meta: { emailed: emailDelivery.sent, qrIssued: true },
  });

  return {
    userId: target.id,
    name: target.name,
    email: target.email,
    role: target.role,
    institutionalId,
    initialPassword: password,
    passwordWasSet: true,
    loginUrl,
    emailDelivery,
    qrUrl: qr.url,
    qrDataUrl: qr.dataUrl,
  };
}

export type AccountStatusValue = "ACTIVE" | "PENDING_ACTIVATION" | "SUSPENDED";

/**
 * Admin: move an account between active and suspended. A never-activated
 * account cannot be flipped straight to ACTIVE — it returns to
 * PENDING_ACTIVATION so the student still chooses their own password via a
 * single-use link. Suspension blocks authentication at Clerk as well as the DB.
 */
export async function setAccountStatus(
  actor: User,
  userId: string,
  next: "ACTIVE" | "SUSPENDED",
): Promise<{ status: AccountStatusValue; message: string }> {
  requireUsersManage(actor);
  if (actor.id === userId) throw new ServiceError("forbidden", "You cannot change your own account status", 400);

  const target = await prisma.user.findUnique({ where: { id: userId } });
  if (!target) throw new ServiceError("not_found", "Account not found", 404);

  // §17: never lock out the last authorized administrator.
  if (target.role === "ADMIN" && next === "SUSPENDED") {
    const activeAdmins = await prisma.user.count({ where: { role: "ADMIN", isActive: true, accountStatus: "ACTIVE" } });
    if (activeAdmins <= 1) {
      throw new ServiceError("conflict", "This is the last active administrator — suspending it would lock everyone out of administration.", 409);
    }
  }

  let finalStatus: AccountStatusValue;
  let active: boolean;
  if (next === "SUSPENDED") {
    finalStatus = "SUSPENDED";
    active = false;
  } else if (target.accountStatus === "PENDING_ACTIVATION" || !target.activatedAt) {
    finalStatus = "PENDING_ACTIVATION";
    active = false;
  } else {
    finalStatus = "ACTIVE";
    active = true;
  }

  await prisma.user.update({ where: { id: userId }, data: { isActive: active, accountStatus: finalStatus } });

  let clerkNote = "";
  if (clerkConfigured() && !target.clerkId.startsWith("pending:")) {
    try {
      await setClerkBanned(target.clerkId, finalStatus === "SUSPENDED");
    } catch (e) {
      clerkNote = e instanceof ClerkAdminError ? ` · Clerk: ${e.message}` : " · Clerk update failed";
    }
  }

  const action =
    finalStatus === "SUSPENDED"
      ? "account.suspend"
      : finalStatus === "ACTIVE"
        ? "account.activate"
        : "account.pending_activation";
  const summary =
    finalStatus === "SUSPENDED"
      ? `Suspended ${target.email}`
      : finalStatus === "ACTIVE"
        ? `Reactivated ${target.email}`
        : `Returned ${target.email} to pending activation`;
  await recordAudit({ actorId: actor.id, action, entity: "User", entityId: userId, summary: `${summary}${clerkNote}` });
  await notifyUser(userId, {
    type: "SYSTEM",
    title:
      finalStatus === "SUSPENDED"
        ? "Your UniSphere account was suspended"
        : finalStatus === "ACTIVE"
          ? "Your UniSphere account was reactivated"
          : "Your account is pending activation",
    body:
      finalStatus === "SUSPENDED"
        ? "Sign-in is blocked. Contact the administration office for help."
        : finalStatus === "ACTIVE"
          ? "You can sign in again with your existing password."
          : "Set your password using the fresh activation link from the administration office.",
    link: "/profile",
  }).catch(() => undefined);

  return {
    status: finalStatus,
    message:
      finalStatus === "SUSPENDED"
        ? "Account suspended — sign-in is blocked."
        : finalStatus === "ACTIVE"
          ? "Account reactivated — the holder can sign in again."
          : "Account is pending activation — the holder must set a password using a fresh activation link.",
  };
}

/** Backwards-compatible wrapper used by older callers/tests. */
export async function setAccountActive(actor: User, userId: string, active: boolean) {
  return setAccountStatus(actor, userId, active ? "ACTIVE" : "SUSPENDED");
}

/**
 * Called from `/activate` after the account holder sets their own password.
 * Server-side proof that Clerk now has a password is required before the DB
 * status flips to ACTIVE, so a bare activation ticket cannot bypass the step.
 */
export async function confirmAccountActivation(userId: string): Promise<{ status: AccountStatusValue; message: string }> {
  const target = await prisma.user.findUnique({ where: { id: userId } });
  if (!target) throw new ServiceError("not_found", "Account not found", 404);
  if (target.accountStatus === "SUSPENDED") {
    throw new ServiceError("forbidden", "This account is suspended — contact the administration office.", 403);
  }
  if (target.accountStatus === "ACTIVE" && target.isActive) {
    return { status: "ACTIVE", message: "Your account is already active." };
  }
  if (target.clerkId.startsWith("pending:")) {
    throw new ServiceError("conflict", "This account is not linked to Clerk yet — contact the administration office.", 409);
  }
  if (!clerkConfigured()) throw new ServiceError("not_configured", "Authentication is not configured on this deployment.", 503);
  const clerkUser = await getClerkUserById(target.clerkId);
  if (!clerkUser?.password_enabled) {
    throw new ServiceError("validation_error", "Set your own password before activating the account.", 422);
  }

  await prisma.user.update({
    where: { id: target.id },
    data: { accountStatus: "ACTIVE", isActive: true, activatedAt: new Date() },
  });
  await recordAudit({
    actorId: target.id,
    action: "account.activate",
    entity: "User",
    entityId: target.id,
    summary: `Activated ${target.email} after the holder set their own password`,
  });
  return { status: "ACTIVE", message: "Your account is active." };
}

export type ResendActivationResult = {
  url: string;
  emailDelivery: { sent: boolean; reason?: string };
};

/**
 * Admin: issue a fresh single-use activation link for a pending account and
 * attempt delivery through the portal mailer. Truthful about SMTP state; the
 * caller only claims "sent" when `emailDelivery.sent` is true.
 */
export async function resendActivationEmail(actor: User, userId: string): Promise<ResendActivationResult> {
  requireUsersManage(actor);
  const target = await prisma.user.findUnique({ where: { id: userId } });
  if (!target) throw new ServiceError("not_found", "Account not found", 404);
  if (target.accountStatus === "SUSPENDED") {
    throw new ServiceError("conflict", "Reactivate this account before sending an activation link.", 409);
  }
  if (target.accountStatus !== "PENDING_ACTIVATION") {
    throw new ServiceError("conflict", "This account is already active — use Forgot Password or a recovery link instead.", 409);
  }
  if (!clerkConfigured()) {
    throw new ServiceError("not_configured", "Clerk authentication is not configured on this deployment.", 503);
  }

  let clerkId = target.clerkId;
  if (clerkId.startsWith("pending:")) {
    const existing = await findClerkUserByEmail(target.email);
    const clerkUser = existing ?? (await createClerkUser(target.email, target.name));
    clerkId = clerkUser.id;
    await prisma.user.update({ where: { id: target.id }, data: { clerkId } });
  }
  await setClerkBypassClientTrust(clerkId).catch(() => {});
  const token = await createClerkSignInToken(clerkId, 24 * 3600);
  const base = await appBaseUrl();
  const url = `${base}${activationPath(token)}`;
  const institutionalId = target.registrationNo ?? target.employeeId ?? target.email;
  const emailDelivery = await sendWelcomeEmail({
    to: target.email,
    name: target.name,
    role: target.role,
    institutionalId,
    loginUrl: `${base}/sign-in`,
    activationUrl: url,
    kind: "activation",
  });
  await recordAudit({
    actorId: actor.id,
    action: "account.activation_resend",
    entity: "User",
    entityId: target.id,
    summary: `Issued a fresh activation link for ${target.email}${emailDelivery.sent ? " (emailed)" : " (email not sent)"}`,
    meta: { emailed: emailDelivery.sent, reason: emailDelivery.reason },
  });
  return { url, emailDelivery };
}

/**
 * Admin-assisted activation / recovery: mint a single-use sign-in ticket for
 * the account holder and point it at our own `/activate` page, where they set
 * (or replace) their own password. Works for rows that were never activated —
 * the Clerk user is created on demand. The link is shown once in the admin UI,
 * expires in 24 hours and is never logged.
 */
export async function initiateAccountRecovery(actor: User, userId: string): Promise<{ url: string }> {
  requireUsersManage(actor);
  const target = await prisma.user.findUnique({ where: { id: userId } });
  if (!target) throw new ServiceError("not_found", "Account not found", 404);
  if (target.accountStatus === "SUSPENDED") {
    throw new ServiceError("conflict", "Reactivate this account before issuing a recovery link.", 409);
  }
  if (!clerkConfigured()) throw new ServiceError("not_configured", "CLERK_SECRET_KEY is not configured", 500);

  const clerkUser = (await findClerkUserByEmail(target.email)) ?? (await createClerkUser(target.email, target.name));
  if (target.clerkId.startsWith("pending:")) {
    await prisma.user.update({ where: { id: target.id }, data: { clerkId: clerkUser.id } });
  }

  const token = await createClerkSignInToken(clerkUser.id, 24 * 3600);
  await recordAudit({
    actorId: actor.id,
    action: "account.activation_link",
    entity: "User",
    entityId: userId,
    summary: `Issued a single-use activation link for ${target.email}`,
  });

  const base = await appBaseUrl();
  return { url: `${base}${activationPath(token)}` };
}

/** Owner: rotate the QR credential version — old downloaded cards stop working. */
export async function regenerateOwnQrCard(actor: User): Promise<{ qrVersion: number }> {
  if (!actor.isActive || actor.accountStatus !== "ACTIVE") {
    throw new ServiceError("forbidden", "Activate your account before generating a QR card.", 403);
  }
  const updated = await prisma.user.update({
    where: { id: actor.id },
    data: { qrVersion: { increment: 1 } },
    select: { qrVersion: true },
  });
  await recordAudit({
    actorId: actor.id,
    action: "account.qr_regenerate",
    entity: "User",
    entityId: actor.id,
    summary: "Regenerated the personal QR quick-login card (older cards revoked)",
  });
  return { qrVersion: updated.qrVersion };
}

/** Admin: correct permitted account information (role stays out of this call). */
export type AccountInfoInput = {
  name?: string;
  department?: string;
  semester?: number | null;
  section?: string | null;
  batch?: string | null;
  program?: string;
  designation?: string | null;
  office?: string | null;
  // §5 contact fields (admin-corrected; contact data, never official IDs).
  phone?: string | null;
  personalEmail?: string | null;
  address?: string | null;
  officeHours?: string | null;
};

export async function updateAccountInfo(actor: User, userId: string, input: AccountInfoInput): Promise<void> {
  requireUsersManage(actor);
  const target = await prisma.user.findUnique({
    where: { id: userId },
    include: { studentProfile: true, facultyProfile: true },
  });
  if (!target) throw new ServiceError("not_found", "Account not found", 404);

  const changed: string[] = [];
  const userData: Record<string, string | null> = {};
  if (input.name?.trim() && input.name.trim() !== target.name) {
    userData.name = input.name.trim();
    changed.push("name");
  }
  if (input.department !== undefined && (input.department.trim() || null) !== target.department) {
    userData.department = input.department.trim() || null;
    changed.push("department");
  }
  if (Object.keys(userData).length > 0) {
    await prisma.user.update({ where: { id: userId }, data: userData });
  }

  if (target.role === "STUDENT" && target.studentProfile) {
    const profileData: Record<string, string | number | null> = {};
    if (input.semester !== undefined && input.semester !== target.studentProfile.semester) {
      profileData.semester = input.semester;
      changed.push("semester");
    }
    if (input.section !== undefined && (input.section?.trim() || null) !== target.studentProfile.section) {
      profileData.section = input.section?.trim() || null;
      changed.push("section");
    }
    if (input.batch !== undefined && (input.batch?.trim() || null) !== target.studentProfile.batch) {
      profileData.batch = input.batch?.trim() || null;
      changed.push("batch");
    }
    if (input.program?.trim() && input.program.trim() !== target.studentProfile.program) {
      profileData.program = input.program.trim();
      changed.push("program");
    }
    if (Object.keys(profileData).length > 0) {
      await prisma.studentProfile.update({ where: { userId }, data: profileData });
    }
  }

  if (target.role !== "STUDENT") {
    const profileData: Record<string, string | null> = {};
    if (input.designation !== undefined && (input.designation?.trim() || null) !== (target.facultyProfile?.designation ?? null)) {
      profileData.designation = input.designation?.trim() || null;
      changed.push("designation");
    }
    if (input.office !== undefined && (input.office?.trim() || null) !== (target.facultyProfile?.office ?? null)) {
      profileData.office = input.office?.trim() || null;
      changed.push("office");
    }
    if (Object.keys(profileData).length > 0) {
      await prisma.facultyProfile.upsert({
        where: { userId },
        update: profileData,
        create: { userId, ...profileData },
      });
    }
  }

  // §5 contact fields — recorded per field; address is student-only, office
  // hours staff-only, phone/personal email shared.
  const contact: Record<string, string | null> = {};
  if (input.phone !== undefined && (input.phone?.trim() || null) !== (target.studentProfile?.phone ?? target.facultyProfile?.phone ?? null)) {
    contact.phone = input.phone?.trim() || null;
    changed.push("phone");
  }
  if (
    input.personalEmail !== undefined &&
    (input.personalEmail?.trim() || null) !== (target.studentProfile?.personalEmail ?? target.facultyProfile?.personalEmail ?? null)
  ) {
    contact.personalEmail = input.personalEmail?.trim() || null;
    changed.push("personalEmail");
  }
  if (target.role === "STUDENT") {
    if (input.address !== undefined && (input.address?.trim() || null) !== (target.studentProfile?.address ?? null)) {
      contact.address = input.address?.trim() || null;
      changed.push("address");
    }
    if (Object.keys(contact).length > 0) {
      await prisma.studentProfile.upsert({ where: { userId }, update: contact, create: { userId, ...contact } });
    }
  } else {
    if (input.officeHours !== undefined && (input.officeHours?.trim() || null) !== (target.facultyProfile?.officeHours ?? null)) {
      contact.officeHours = input.officeHours?.trim() || null;
      changed.push("officeHours");
    }
    if (Object.keys(contact).length > 0) {
      await prisma.facultyProfile.upsert({ where: { userId }, update: contact, create: { userId, ...contact } });
    }
  }

  if (changed.length === 0) throw new ServiceError("no_changes", "Nothing changed", 400);

  await recordAudit({
    actorId: actor.id,
    action: "account.update",
    entity: "User",
    entityId: userId,
    summary: `Updated ${target.email}: ${changed.join(", ")}`,
    meta: { changed },
  });
}

/** Everything that ever happened to this account (spec §5 "account history"). */
export async function listAccountHistory(userId: string, take = 40) {
  return prisma.auditLog.findMany({
    where: { OR: [{ entityId: userId }, { actorId: userId }] },
    orderBy: { createdAt: "desc" },
    take,
    include: { actor: { select: { name: true, email: true, role: true } } },
  });
}

export type CsvImportRow = {
  line: number;
  email: string;
  name: string;
  role: string;
  institutionalId: string;
};

export type CsvImportResult = { created: CsvImportRow[]; failed: (CsvImportRow & { reason: string })[] };

const VALID_ROLES = new Set(["STUDENT", "FACULTY", "COORDINATOR", "FYP_HEAD", "ADMIN"]);

/** Minimal RFC-4180-ish split (quotes + doubled quotes), one row per line. */
function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else inQuotes = false;
      } else cur += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ",") {
      out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

/**
 * CSV bulk import (§5). Expected header:
 * name,email,role[,department,program,batch,semester,section,institutional_id]
 * Each row is validated and created independently; per-row results are returned.
 */
export async function importAccountsFromCsv(actor: User, csvText: string): Promise<CsvImportResult> {
  requireUsersManage(actor);
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) throw new ServiceError("validation_error", "CSV needs a header row and at least one data row", 422);

  const header = splitCsvLine(lines[0]).map((h) => h.toLowerCase().replace(/\s+/g, "_"));
  const col = (cells: string[], name: string) => {
    const idx = header.indexOf(name);
    return idx >= 0 ? (cells[idx] ?? "") : "";
  };

  const created: CsvImportRow[] = [];
  const failed: (CsvImportRow & { reason: string })[] = [];

  for (let i = 1; i < lines.length; i += 1) {
    const cells = splitCsvLine(lines[i]);
    const role = col(cells, "role").toUpperCase();
    const row: CsvImportRow = {
      line: i + 1,
      email: col(cells, "email").toLowerCase(),
      name: col(cells, "name"),
      role,
      institutionalId: col(cells, "institutional_id") || col(cells, "id"),
    };
    if (!VALID_ROLES.has(role)) {
      failed.push({ ...row, reason: `Unknown role "${row.role || "(blank)"}"` });
      continue;
    }
    try {
      const result = await createAccount(actor, {
        name: row.name,
        email: row.email,
        role: role as Role,
        department: col(cells, "department") || undefined,
        program: col(cells, "program") || undefined,
        batch: col(cells, "batch") || undefined,
        semester: col(cells, "semester") ? Number.parseInt(col(cells, "semester"), 10) : undefined,
        section: col(cells, "section") || undefined,
        designation: col(cells, "designation") || undefined,
        office: col(cells, "office") || undefined,
        institutionalId: row.institutionalId || undefined,
      });
      created.push({ ...row, institutionalId: result.institutionalId });
    } catch (e) {
      failed.push({ ...row, reason: e instanceof ServiceError ? e.message : "Unexpected error" });
    }
  }

  await recordAudit({
    actorId: actor.id,
    action: "account.import",
    entity: "User",
    summary: `CSV import: ${created.length} created, ${failed.length} failed`,
    meta: { created: created.length, failed: failed.length },
  });

  return { created, failed };
}
