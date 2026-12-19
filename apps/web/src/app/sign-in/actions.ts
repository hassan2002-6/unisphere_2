"use server";

import { headers } from "next/headers";
import { loginBlockReason, resolveLoginIdentifier } from "@/server/services/accounts";
import { ServiceError } from "@/server/services/forms";

/**
 * Sign-in support (spec §4): the login form accepts a Student / University ID
 * (S22CSC003, FAC001, COORD001, …). Clerk authenticates by email, so an ID is
 * resolved to its linked account here — server-side. Students cannot use an
 * email address; staff email remains a quiet fallback.
 *
 * A tiny in-process limiter keeps the ID → email mapping from being enumerated.
 */

const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 25;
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

export type LoginResolution =
  | { ok: true; email: string; name: string }
  | { ok: false; error: string };

export async function resolveLoginIdentifierAction(identifier: string): Promise<LoginResolution> {
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "local").split(",")[0]?.trim() || "local";
  if (rateLimited(ip)) {
    return { ok: false, error: "Too many sign-in attempts — wait a minute and try again." };
  }
  if (typeof identifier !== "string" || identifier.length > 120) {
    return { ok: false, error: "Enter your Student / University ID." };
  }

  try {
    const user = await resolveLoginIdentifier(identifier, { rejectStudentEmail: true });
    if (!user) {
      const blocked = await loginBlockReason(identifier);
      if (blocked === "PENDING_ACTIVATION") {
        return {
          ok: false,
          error: "This account is pending activation. Open the single-use activation link sent by the administration office, or ask them to resend it.",
        };
      }
      if (blocked === "SUSPENDED") {
        return { ok: false, error: "This account is suspended. Contact the coordination office or administrator." };
      }
      return {
        ok: false,
        error: "We couldn't find that Student / University ID. Check it with the coordination office.",
      };
    }
    return { ok: true, email: user.email, name: user.name };
  } catch (error) {
    if (error instanceof ServiceError) return { ok: false, error: error.message };
    return { ok: false, error: "Sign-in could not be completed. Please try again." };
  }
}
