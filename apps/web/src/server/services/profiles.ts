import { prisma } from "@/lib/db";
import type { User } from "@unisphere/db";
import { can } from "@/lib/rbac";
import { maySelfEdit, maySetAvatar, SELF_FIELD_LABELS, type SelfField } from "@/lib/profile-policy";
import { toBytes } from "@/server/bytes";
import { recordAudit } from "./audit";
import { ServiceError } from "./forms";

/**
 * Own-profile editing + profile photos (spec §5/§8). Photos are small images
 * kept in Postgres and served through an authorized route — no public buckets.
 *
 * Field-level permissions (§5): every write goes through `lib/profile-policy`,
 * so students can never touch official academic/financial fields even with a
 * crafted request, and only administrators change a student's official photo.
 */

export const MAX_AVATAR_BYTES = 400 * 1024; // 400 KB
export const AVATAR_MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

export function validateAvatar(file: { name: string; size: number }): { ok: true; ext: string } | { ok: false; error: string } {
  const idx = file.name.lastIndexOf(".");
  const ext = (idx === -1 ? "" : file.name.slice(idx + 1)).toLowerCase();
  if (!(ext in AVATAR_MIME)) return { ok: false, error: "Photos must be PNG, JPG or WebP" };
  if (file.size <= 0) return { ok: false, error: "The photo file is empty" };
  if (file.size > MAX_AVATAR_BYTES) return { ok: false, error: `Photos must be ${Math.round(MAX_AVATAR_BYTES / 1024)} KB or smaller` };
  return { ok: true, ext };
}

/** Magic-byte sniff so a renamed non-image cannot pass the extension check. */
export function looksLikeImage(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  const b = bytes;
  // PNG
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return true;
  // JPEG
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return true;
  // WebP: "RIFF" .... "WEBP"
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50)
    return true;
  return false;
}

/** Shared §5 photo-permission gate — used by set/remove. */
async function resolvePhotoTarget(userId: string, actor: User) {
  const target = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true, role: true } });
  if (!target) throw new ServiceError("not_found", "User not found", 404);
  const decision = maySetAvatar({ id: actor.id, role: actor.role }, { id: target.id, role: target.role }, can(actor.role, "profiles.manage"));
  if (!decision.ok) throw new ServiceError("forbidden", decision.message, 403);
  return target;
}

export async function setAvatar(userId: string, actor: User, input: { name: string; data: Buffer }) {
  const check = validateAvatar({ name: input.name, size: input.data.length });
  if (!check.ok) throw new ServiceError("validation_error", check.error, 422);
  const bytes = toBytes(input.data);
  if (!looksLikeImage(bytes)) throw new ServiceError("validation_error", "That file is not a valid image", 422);

  const target = await resolvePhotoTarget(userId, actor);

  await prisma.user.update({
    where: { id: userId },
    data: { avatarMime: AVATAR_MIME[check.ext], avatarData: bytes, avatarUpdatedAt: new Date() },
  });
  await recordAudit({
    actorId: actor.id,
    action: "profile.photo",
    entity: "User",
    entityId: userId,
    summary:
      userId === actor.id
        ? "Updated own profile photo"
        : `Updated the official photograph of ${target.name} (administrator)`,
  });
}

export async function removeAvatar(userId: string, actor: User) {
  const target = await resolvePhotoTarget(userId, actor);
  await prisma.user.update({ where: { id: userId }, data: { avatarMime: null, avatarData: null, avatarUpdatedAt: null } });
  await recordAudit({
    actorId: actor.id,
    action: "profile.photo_remove",
    entity: "User",
    entityId: userId,
    summary: userId === actor.id ? "Removed own profile photo" : `Removed the photograph of ${target.name} (administrator)`,
  });
}

export async function getAvatarImage(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { avatarMime: true, avatarData: true, avatarUpdatedAt: true },
  });
  if (!user?.avatarData || !user.avatarMime) return null;
  return { mime: user.avatarMime, data: user.avatarData, updatedAt: user.avatarUpdatedAt };
}

export type ProfileEdit = Partial<Record<SelfField, string>>;

const FIELD_LIMITS: Record<SelfField, number> = {
  name: 120,
  phone: 32,
  personalEmail: 160,
  address: 240,
  officeHours: 120,
};
const PHONE_RE = /^[+0-9()\-.\s]{7,32}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Self-service profile edit (§5). Rejects fields outside the caller's role
 * policy outright (never silently drops them), validates the permitted ones,
 * writes User + the role profile atomically, and audits each changed field
 * with its old and new value.
 */
export async function updateOwnProfile(user: User, patch: ProfileEdit) {
  // 1. Field-level policy — refuse anything the role may not self-edit.
  for (const key of Object.keys(patch)) {
    if (!maySelfEdit(user.role, key)) {
      const label = (SELF_FIELD_LABELS as Record<string, string>)[key] ?? key;
      throw new ServiceError(
        "forbidden",
        `“${label}” is official university information and is managed by the coordination office.`,
        403,
      );
    }
  }

  const changes: Record<string, { from: string | null; to: string | null }> = {};
  const userData: { name?: string } = {};
  const contact: { phone?: string | null; personalEmail?: string | null; address?: string | null; officeHours?: string | null } = {};

  for (const key of Object.keys(patch) as SelfField[]) {
    const raw = (patch[key] ?? "").trim();
    if (raw.length > FIELD_LIMITS[key]) {
      throw new ServiceError("validation_error", `${SELF_FIELD_LABELS[key]} is too long (max ${FIELD_LIMITS[key]} characters)`, 422);
    }
    if (key === "name") {
      if (raw.length < 2) throw new ServiceError("validation_error", "Name is too short", 422);
      if (raw !== user.name) {
        userData.name = raw;
        changes.name = { from: user.name, to: raw };
      }
      continue;
    }
    if (key === "phone" && raw.length > 0 && !PHONE_RE.test(raw)) {
      throw new ServiceError("validation_error", "That phone number doesn’t look right — digits, spaces, +, ( ) and - only", 422);
    }
    if (key === "personalEmail" && raw.length > 0 && !EMAIL_RE.test(raw)) {
      throw new ServiceError("validation_error", "That personal email address doesn’t look right", 422);
    }
    contact[key] = raw || null;
    changes[key] = { from: null, to: raw || null };
  }

  if (Object.keys(changes).length === 0) return user;

  // 2. Read the existing contact values so the audit records real from→to pairs.
  const profileRow =
    user.role === "STUDENT"
      ? await prisma.studentProfile.findUnique({ where: { userId: user.id } })
      : await prisma.facultyProfile.findUnique({ where: { userId: user.id } });
  for (const key of Object.keys(contact) as Array<keyof typeof contact>) {
    const current = (profileRow as Record<string, unknown> | null)?.[key];
    const currentStr = typeof current === "string" && current.length > 0 ? current : null;
    if (currentStr === contact[key]) {
      delete contact[key];
      delete changes[key as string];
      continue;
    }
    changes[key as string] = { from: currentStr, to: contact[key] ?? null };
  }
  if (Object.keys(userData).length === 0 && Object.keys(contact).length === 0) return user;

  // 3. Atomic write: identity row + the role's profile row.
  await prisma.$transaction(async (tx) => {
    if (Object.keys(userData).length > 0) {
      await tx.user.update({ where: { id: user.id }, data: userData });
    }
    if (Object.keys(contact).length > 0) {
      if (user.role === "STUDENT") {
        await tx.studentProfile.upsert({
          where: { userId: user.id },
          update: contact,
          create: { userId: user.id, ...contact },
        });
      } else {
        await tx.facultyProfile.upsert({
          where: { userId: user.id },
          update: contact,
          create: { userId: user.id, ...contact },
        });
      }
    }
  });

  const changedLabels = Object.keys(changes).map((k) => (SELF_FIELD_LABELS as Record<string, string>)[k] ?? k);
  await recordAudit({
    actorId: user.id,
    action: "profile.update",
    entity: "User",
    entityId: user.id,
    summary: `Updated own profile (${changedLabels.join(", ")})`,
    meta: { changes },
  });

  const updated = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  return updated;
}
