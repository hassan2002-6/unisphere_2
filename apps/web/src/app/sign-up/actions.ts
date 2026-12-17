"use server";

import { headers } from "next/headers";
import { registerStudentAccount } from "@/server/services/accounts";
import { ServiceError } from "@/server/services/forms";

/**
 * Public student self-registration action. The role is fixed server-side to
 * STUDENT; the form's academic fields are validated against SHU departments
 * and programmes in the service. A light in-process limiter slows scripted
 * abuse without adding a new persistence dependency.
 */

export type RegistrationState = {
  ok: boolean;
  message: string;
  studentId?: string;
  email?: string;
  loginUrl?: string;
  emailSent?: boolean;
} | null;

const WINDOW_MS = 10 * 60_000;
const MAX_PER_WINDOW = 8;
const hits = new Map<string, { count: number; resetAt: number }>();

function rateLimited(key: string): boolean {
  const now = Date.now();
  const entry = hits.get(key);
  if (!entry || entry.resetAt < now) {
    hits.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return false;
  }
  entry.count += 1;
  return entry.count > MAX_PER_WINDOW;
}

function text(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

export async function registerStudentAction(
  _prevState: RegistrationState,
  formData: FormData,
): Promise<RegistrationState> {
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "local").split(",")[0]?.trim() || "local";
  if (rateLimited(ip)) {
    return { ok: false, message: "Too many registration attempts — wait a few minutes and try again." };
  }

  const password = String(formData.get("password") ?? "");
  const confirmPassword = String(formData.get("confirmPassword") ?? "");
  const semesterValue = text(formData, "semester");
  const semester = Number.parseInt(semesterValue, 10);

  try {
    const result = await registerStudentAccount({
      name: text(formData, "name"),
      email: text(formData, "email"),
      registrationNo: text(formData, "registrationNo"),
      department: text(formData, "department"),
      program: text(formData, "program"),
      batch: text(formData, "batch"),
      semester,
      section: text(formData, "section"),
      password,
      confirmPassword,
      phone: text(formData, "phone") || undefined,
      personalEmail: text(formData, "personalEmail") || undefined,
      address: text(formData, "address") || undefined,
    });
    const emailSent = result.emailDelivery.sent;
    return {
      ok: true,
      message: emailSent
        ? "Your account is ready. A welcome email with your QR card and login details was sent to your university address."
        : "Your account is ready. Email delivery is not configured on this deployment, so sign in now with your Student ID and the password you chose.",
      studentId: result.institutionalId,
      email: result.email,
      loginUrl: result.loginUrl,
      emailSent,
    };
  } catch (error) {
    if (error instanceof ServiceError) {
      return { ok: false, message: error.message };
    }
    console.error("student registration failed:", error instanceof Error ? error.message : "unknown error");
    return { ok: false, message: "Registration could not be completed. Please try again." };
  }
}
