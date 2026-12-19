"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireCapability } from "@/lib/auth";
import { correctStudentRecord } from "@/server/services/students";
import { createAccount } from "@/server/services/accounts";
import { ServiceError } from "@/server/services/forms";
import type { AccountActionState } from "@/lib/account-types";

/**
 * Authorized record corrections (spec §8). Coordinators (and admins) may fix a
 * student's academic placement with a recorded reason — everything is audited
 * and the student is notified.
 */
export async function correctStudentRecordAction(formData: FormData) {
  const me = await requireCapability("students.search");
  const studentId = String(formData.get("studentId") ?? "");
  const semesterRaw = String(formData.get("semester") ?? "").trim();
  const destination = `/coordinator/students/${studentId}`;

  if (!studentId) redirect("/coordinator/students");

  let note = "Record updated.";
  try {
    const { changed } = await correctStudentRecord(me, studentId, {
      section: String(formData.get("section") ?? ""),
      semester: semesterRaw ? Number.parseInt(semesterRaw, 10) : null,
      batch: String(formData.get("batch") ?? ""),
      program: String(formData.get("program") ?? ""),
      reason: String(formData.get("reason") ?? ""),
    });
    note = `Saved: ${changed.join("; ")}.`;
  } catch (e) {
    const message = e instanceof ServiceError ? e.message : "Could not update the record.";
    redirect(`${destination}?error=${encodeURIComponent(message)}`);
  }

  revalidatePath(destination);
  revalidatePath("/coordinator/students");
  redirect(`${destination}?saved=${encodeURIComponent(note)}`);
}

/**
 * Create a student account (Coordinator or Administrator). The service
 * re-checks `students.provision`, forces a STUDENT profile, and creates the
 * account in Pending Activation with a single-use activation link.
 */
export async function createStudentAccountAction(formData: FormData): Promise<AccountActionState> {
  const me = await requireCapability("students.provision");

  const value = (key: string) => String(formData.get(key) ?? "").trim();
  const name = value("name");
  const email = value("email").toLowerCase();
  const institutionalId = value("institutionalId");
  const semesterRaw = value("semester");
  const semester = semesterRaw ? Number.parseInt(semesterRaw, 10) : undefined;

  try {
    const result = await createAccount(me, {
      name,
      email,
      role: "STUDENT",
      institutionalId: institutionalId || undefined,
      department: value("department") || undefined,
      program: value("program") || undefined,
      semester: semester !== undefined && Number.isFinite(semester) ? semester : undefined,
      section: value("section") || undefined,
    });

    revalidatePath("/coordinator/students");
    revalidatePath("/admin/users");
    const emailHonest = result.emailDelivery.sent
      ? `Activation email sent to ${email}.`
      : result.emailDelivery.reason === "smtp_not_configured"
        ? "Email was NOT sent: SMTP is not configured on this deployment."
        : `Email was NOT sent (${result.emailDelivery.reason ?? "delivery failed"}).`;
    const message = `Created ${result.institutionalId} for ${name} — Pending Activation. ${emailHonest} Copy the single-use activation link below and share it privately.`;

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
      message: error instanceof ServiceError ? error.message : "Could not create the student account — try again.",
    };
  }
}
