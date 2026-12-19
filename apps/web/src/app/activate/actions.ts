"use server";

import { auth } from "@clerk/nextjs/server";
import { getCurrentUser } from "@/lib/auth";
import { confirmAccountActivation } from "@/server/services/accounts";
import { ServiceError } from "@/server/services/forms";

export type ActivationResult = { ok: boolean; message: string; status?: string };

/**
 * Public activation page server action. Identity comes only from the Clerk
 * session created by the single-use ticket; the caller cannot pass a userId.
 * The service verifies Clerk now reports a password before activating the row.
 */
export async function completeActivationAction(): Promise<ActivationResult> {
  const { userId } = await auth();
  if (!userId) return { ok: false, message: "Your session expired. Open the activation link again." };
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: "No portal account is linked to this session." };
  try {
    const result = await confirmAccountActivation(user.id);
    return { ok: true, message: result.message, status: result.status };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof ServiceError ? error.message : "Could not activate the account — try again.",
    };
  }
}
