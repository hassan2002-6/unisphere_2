"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { SELF_FIELDS } from "@/lib/profile-policy";
import { MAX_AVATAR_BYTES, removeAvatar, setAvatar, updateOwnProfile, type ProfileEdit } from "@/server/services/profiles";
import { regenerateOwnQrCard } from "@/server/services/accounts";
import { recordAudit } from "@/server/services/audit";
import { ServiceError } from "@/server/services/forms";

function backToProfile(params: string): never {
  revalidatePath("/profile");
  redirect(`/profile?${params}`);
}

export async function updateProfileAction(formData: FormData) {
  const user = await requireUser();
  // Only fields actually present in the submitted form are forwarded; the
  // service re-checks each against the §5 field policy and refuses the rest.
  const patch: ProfileEdit = {};
  for (const field of SELF_FIELDS) {
    if (formData.has(field)) patch[field] = String(formData.get(field) ?? "");
  }
  try {
    await updateOwnProfile(user, patch);
  } catch (e) {
    backToProfile(`error=${encodeURIComponent(e instanceof ServiceError ? e.message : "Could not save your profile — try again.")}`);
  }
  backToProfile("saved=1");
}

export async function uploadAvatarAction(formData: FormData) {
  const user = await requireUser();
  const file = formData.get("photo");
  try {
    if (!(file instanceof File) || file.size === 0) throw new ServiceError("validation_error", "Choose a photo file first", 422);
    if (file.size > MAX_AVATAR_BYTES) {
      throw new ServiceError("validation_error", `Photos must be ${Math.round(MAX_AVATAR_BYTES / 1024)} KB or smaller`, 422);
    }
    await setAvatar(user.id, user, { name: file.name, data: Buffer.from(await file.arrayBuffer()) });
  } catch (e) {
    backToProfile(`error=${encodeURIComponent(e instanceof ServiceError ? e.message : "Could not update your photo — try again.")}`);
  }
  backToProfile("photo=1");
}

export async function removeAvatarAction() {
  const user = await requireUser();
  try {
    await removeAvatar(user.id, user);
  } catch {
    backToProfile("error=Could not remove the photo — try again.");
  }
  backToProfile("photoRemoved=1");
}

/**
 * Audit trail hook for the Clerk-managed self-service password change. The
 * password itself is sent directly from the browser to Clerk, never to this
 * server action; identity is taken from the verified session.
 */
export async function recordPasswordChangeAction(): Promise<{ ok: boolean }> {
  const user = await requireUser();
  await recordAudit({
    actorId: user.id,
    action: "account.password_change",
    entity: "User",
    entityId: user.id,
    summary: `${user.name} changed their own password through Clerk`,
  });
  return { ok: true };
}

export async function regenerateQrAction() {
  const user = await requireUser();
  try {
    await regenerateOwnQrCard(user);
  } catch (e) {
    backToProfile(`error=${encodeURIComponent(e instanceof ServiceError ? e.message : "Could not regenerate the QR card — try again.")}`);
  }
  backToProfile("qr=1");
}
