"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireCapability } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ROLE_LABELS, type Role } from "@/lib/rbac";
import { recordAudit } from "@/server/services/audit";
import { notifyUser } from "@/server/services/notifications";
import {
  createAccount,
  importAccountsFromCsv,
  initiateAccountRecovery,
  nextInstitutionalId,
  resendActivationEmail,
  resetUserPassword,
  setAccountActive,
  updateAccountInfo,
} from "@/server/services/accounts";
import { removeAvatar, setAvatar } from "@/server/services/profiles";
import { ServiceError } from "@/server/services/forms";
import type { AccountActionState } from "@/lib/account-types";

export type { AccountActionState } from "@/lib/account-types";

const ROLES: Role[] = ["STUDENT", "FACULTY", "COORDINATOR", "FYP_HEAD", "ADMIN"];

/**
 * Role changes are admin-only (users.manage). The new role is validated
 * against the six real values, self-changes are refused, and every accepted
 * change is audited and announced to the affected user.
 */
export async function roleChangeAction(formData: FormData) {
  const me = await requireCapability("users.manage");

  const userId = String(formData.get("userId") ?? "").trim();
  const newRole = String(formData.get("role") ?? "").trim() as Role;

  if (!userId || !ROLES.includes(newRole)) {
    redirect(`/admin/users?error=${encodeURIComponent("Pick a valid role.")}`);
  }

  if (userId === me.id) {
    redirect(`/admin/users?error=${encodeURIComponent("You cannot change your own role.")}`);
  }

  const target = await prisma.user.findUnique({ where: { id: userId } });
  if (!target) {
    redirect(`/admin/users?error=${encodeURIComponent("That account no longer exists.")}`);
  }

  if (target.role === newRole) {
    redirect("/admin/users");
  }

  try {
    await prisma.user.update({ where: { id: target.id }, data: { role: newRole } });
  } catch (error) {
    console.error("role change failed:", error);
    redirect(`/admin/users?error=${encodeURIComponent("Could not update the role — try again.")}`);
  }

  await recordAudit({
    actorId: me.id,
    action: "user.role",
    entity: "User",
    entityId: target.id,
    summary: `Changed role of ${target.name} to ${newRole}`,
  });

  // Best-effort: the role is already changed even if the notification write fails.
  try {
    await notifyUser(target.id, {
      type: "SYSTEM",
      title: "Your portal role changed",
      body: `Your role was changed from ${ROLE_LABELS[target.role]} to ${ROLE_LABELS[newRole]}. Your navigation and permissions update automatically.`,
      link: "/dashboard",
    });
  } catch (notifyError) {
    console.error("role change notify failed:", notifyError);
  }

  revalidatePath("/admin/users");
  redirect(`/admin/users?changed=${encodeURIComponent(target.name)}`);
}

/**
 * Account lifecycle (spec §5) — create, bulk import, activate/deactivate,
 * recovery links and permitted corrections. Each action is admin-only
 * (users.manage), validates input, and is recorded in the audit trail.
 */

function text(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function optional(formData: FormData, key: string): string | undefined {
  const value = text(formData, key);
  return value === "" ? undefined : value;
}

export async function createAccountAction(formData: FormData): Promise<AccountActionState> {
  const me = await requireCapability("users.manage");
  const role = text(formData, "role") as Role;
  const semesterRaw = text(formData, "semester");
  const email = text(formData, "email").toLowerCase();

  try {
    const result = await createAccount(me, {
      name: text(formData, "name"),
      email,
      role: ROLES.includes(role) ? role : "STUDENT",
      department: optional(formData, "department"),
      institutionalId: optional(formData, "institutionalId"),
      program: optional(formData, "program"),
      batch: optional(formData, "batch"),
      semester: semesterRaw ? Number.parseInt(semesterRaw, 10) : undefined,
      section: optional(formData, "section"),
      designation: optional(formData, "designation"),
      office: optional(formData, "office"),
      officeHours: optional(formData, "officeHours"),
      phone: optional(formData, "phone"),
      personalEmail: optional(formData, "personalEmail"),
      address: optional(formData, "address"),
    });

    revalidatePath("/admin/users");
    revalidatePath("/coordinator/students");
    const emailHonest = result.emailDelivery.sent
      ? `Activation email sent to ${email}.`
      : result.emailDelivery.reason === "smtp_not_configured"
        ? `Email was NOT sent: SMTP is not configured on this deployment (${result.emailDelivery.reason}).`
        : `Email was NOT sent (${result.emailDelivery.reason ?? "delivery failed"}).`;
    const message =
      result.accountStatus === "ACTIVE"
        ? `Created ${result.institutionalId} for ${text(formData, "name")} — Active. ${result.emailDelivery.sent ? `Credentials emailed to ${email}.` : "Copy the credentials below."}`
        : `Created ${result.institutionalId} for ${text(formData, "name")} — Pending Activation. ${emailHonest} Copy the single-use activation link below and share it privately.`;
    return {
      ok: true,
      message,
      credentials: {
        institutionalId: result.institutionalId,
        email,
        name: result.name,
        role: result.role,
        passwordSet: result.passwordWasSet,
        initialPassword: result.initialPassword,
        accountStatus: result.accountStatus,
        loginUrl: result.loginUrl,
        activationUrl: result.activationUrl,
        emailSent: result.emailDelivery.sent,
        emailReason: result.emailDelivery.reason,
        qrUrl: result.qrUrl,
        qrDataUrl: result.qrDataUrl,
      },
    };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof ServiceError ? error.message : "Could not create the account — try again.",
    };
  }
}

export async function toggleActiveAction(formData: FormData): Promise<AccountActionState> {
  const me = await requireCapability("users.manage");
  const userId = text(formData, "userId");
  const active = text(formData, "active") === "true";
  try {
    const result = await setAccountActive(me, userId, active);
    revalidatePath("/admin/users");
    revalidatePath(`/admin/users/${userId}`);
    return { ok: true, message: result.message };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof ServiceError ? error.message : "Could not change the account status.",
    };
  }
}

export async function resendActivationAction(formData: FormData): Promise<AccountActionState> {
  const me = await requireCapability("users.manage");
  const userId = text(formData, "userId");
  try {
    const result = await resendActivationEmail(me, userId);
    revalidatePath(`/admin/users/${userId}`);
    revalidatePath("/admin/users");
    const emailHonest = result.emailDelivery.sent
      ? "Activation email sent through the configured mail server."
      : result.emailDelivery.reason === "smtp_not_configured"
        ? "Activation email was NOT sent: SMTP is not configured on this deployment. Copy the single-use link below and share it privately."
        : `Activation email was NOT sent (${result.emailDelivery.reason ?? "delivery failed"}). Copy the single-use link below.`;
    return {
      ok: true,
      message: `Fresh single-use activation link issued (expires in 24 hours). ${emailHonest}`,
      link: result.url,
    };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof ServiceError ? error.message : "Could not resend the activation link.",
    };
  }
}

export async function recoveryLinkAction(formData: FormData): Promise<AccountActionState> {
  const me = await requireCapability("users.manage");
  const userId = text(formData, "userId");
  try {
    const { url } = await initiateAccountRecovery(me, userId);
    revalidatePath(`/admin/users/${userId}`);
    return {
      ok: true,
      message:
        "Single-use activation link (expires in 24 hours). Share it privately — it opens UniSphere, signs the holder in once and asks them to set their own password.",
      link: url,
    };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof ServiceError ? error.message : "Could not create a recovery link.",
    };
  }
}

export async function updateAccountInfoAction(formData: FormData): Promise<AccountActionState> {
  const me = await requireCapability("users.manage");
  const userId = text(formData, "userId");
  const semesterRaw = text(formData, "semester");
  try {
    await updateAccountInfo(me, userId, {
      name: optional(formData, "name"),
      department: optional(formData, "department"),
      semester: semesterRaw === "" ? undefined : semesterRaw === "none" ? null : Number.parseInt(semesterRaw, 10),
      section: formData.has("section") ? text(formData, "section") : undefined,
      batch: formData.has("batch") ? text(formData, "batch") : undefined,
      program: optional(formData, "program"),
      designation: formData.has("designation") ? text(formData, "designation") : undefined,
      office: formData.has("office") ? text(formData, "office") : undefined,
      phone: formData.has("phone") ? text(formData, "phone") : undefined,
      personalEmail: formData.has("personalEmail") ? text(formData, "personalEmail") : undefined,
      address: formData.has("address") ? text(formData, "address") : undefined,
      officeHours: formData.has("officeHours") ? text(formData, "officeHours") : undefined,
    });
    revalidatePath("/admin/users");
    revalidatePath(`/admin/users/${userId}`);
    return { ok: true, message: "Account information updated and recorded in the audit trail." };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof ServiceError ? error.message : "Could not update the account.",
    };
  }
}

/**
 * §5: a student's official photograph is administrator-managed. Admins set or
 * clear it from the account page; the service re-checks the rule server-side.
 * The image itself is never echoed anywhere by this action.
 */
export async function adminSetAvatarAction(formData: FormData): Promise<AccountActionState> {
  const me = await requireCapability("users.manage");
  const userId = text(formData, "userId");
  const file = formData.get("photo");
  try {
    if (!(file instanceof File) || file.size === 0) {
      throw new ServiceError("validation_error", "Choose a photo file first", 422);
    }
    await setAvatar(userId, me, { name: file.name, data: Buffer.from(await file.arrayBuffer()) });
    revalidatePath(`/admin/users/${userId}`);
    revalidatePath("/admin/users");
    return { ok: true, message: "Official photograph updated, stored in the database and recorded in the audit trail." };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof ServiceError ? error.message : "Could not update the photograph.",
    };
  }
}

export async function adminRemoveAvatarAction(formData: FormData): Promise<AccountActionState> {
  const me = await requireCapability("users.manage");
  const userId = text(formData, "userId");
  try {
    await removeAvatar(userId, me);
    revalidatePath(`/admin/users/${userId}`);
    revalidatePath("/admin/users");
    return { ok: true, message: "Photograph removed — the default initials avatar is used again." };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof ServiceError ? error.message : "Could not remove the photograph.",
    };
  }
}

export async function importAccountsAction(formData: FormData): Promise<AccountActionState> {
  const me = await requireCapability("users.manage");
  try {
    const result = await importAccountsFromCsv(me, text(formData, "csv"));
    revalidatePath("/admin/users");
    const failureNote =
      result.failed.length > 0
        ? ` Failed: ${result.failed
            .slice(0, 6)
            .map((f) => `line ${f.line} (${f.email || "no email"}) — ${f.reason}`)
            .join("; ")}${result.failed.length > 6 ? ` …and ${result.failed.length - 6} more` : ""}`
        : "";
    return {
      ok: result.failed.length === 0,
      message: `Imported ${result.created.length} account${result.created.length === 1 ? "" : "s"} in Pending Activation state. Activation emails are only sent when SMTP is configured; open each account to copy its activation link.${failureNote}`,
    };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof ServiceError ? error.message : "Could not import the CSV — check the format.",
    };
  }
}

/** Auto-suggest the next free institutional ID for the chosen role. */
export async function suggestInstitutionalIdAction(formData: FormData): Promise<string> {
  await requireCapability("users.manage");
  const role = text(formData, "role") as Role;
  const program = text(formData, "program") || "BSCS";
  const batch = text(formData, "batch") || String(new Date().getFullYear());
  return nextInstitutionalId(ROLES.includes(role) ? role : "STUDENT", program, batch);
}

/** Reset a user's Clerk password, e-mail the new credentials + QR card. */
export async function resetUserPasswordAction(formData: FormData): Promise<AccountActionState> {
  const me = await requireCapability("users.manage");
  const userId = text(formData, "userId");
  try {
    const result = await resetUserPassword(me, userId);
    revalidatePath(`/admin/users/${userId}`);
    return {
      ok: true,
      message: result.emailDelivery.sent
        ? `New password set and emailed via Gmail SMTP to ${result.name}.`
        : "New password set — account active. Send it via Gmail or copy the credentials below.",
      credentials: {
        institutionalId: result.institutionalId,
        email: result.email ?? "",
        name: result.name,
        role: result.role,
        passwordSet: result.passwordWasSet,
        initialPassword: result.initialPassword,
        loginUrl: result.loginUrl,
        emailSent: result.emailDelivery.sent,
        emailReason: result.emailDelivery.reason,
        qrUrl: result.qrUrl,
        qrDataUrl: result.qrDataUrl,
      },
    };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof ServiceError ? error.message : "Could not reset the password.",
    };
  }
}
