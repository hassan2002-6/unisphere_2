import type { Role } from "@/lib/rbac";

/**
 * §5 field-level profile policy — the server-side source of truth for who may
 * change what on a profile. The UI mirrors these lists (showing only editable
 * inputs), but every write is re-checked against them in `services/profiles.ts`
 * and `services/accounts.ts`, so hiding buttons is never the control.
 */

export type SelfField = "name" | "phone" | "personalEmail" | "address" | "officeHours";

/** Fields a signed-in user may edit on their own record, per role. */
export const SELF_EDITABLE: Record<Role, readonly SelfField[]> = {
  STUDENT: ["name", "phone", "personalEmail", "address"],
  FACULTY: ["name", "phone", "personalEmail", "officeHours"],
  COORDINATOR: ["name", "phone", "personalEmail", "officeHours"],
  FYP_HEAD: ["name", "phone", "personalEmail", "officeHours"],
  ADMIN: ["name", "phone", "personalEmail", "officeHours"],
};

export const SELF_FIELD_LABELS: Record<SelfField, string> = {
  name: "Full name",
  phone: "Phone number",
  personalEmail: "Personal email",
  address: "Postal address",
  officeHours: "Office hours",
};

/** Every self-editable field name (form iteration + action pass-through). */
export const SELF_FIELDS: readonly SelfField[] = ["name", "phone", "personalEmail", "address", "officeHours"];

/**
 * Official student-record fields students may never change themselves (§5 —
 * "Students must not change their university ID, official email, department,
 * programme, batch, semester, section, GPA, fee status, or admit-card
 * eligibility"). Rendered read-only on My Profile; changes go through the
 * coordination office (admin) or an authorized import.
 */
export const PROTECTED_STUDENT_FIELDS: readonly string[] = [
  "University ID (registration number)",
  "Official university email",
  "Department",
  "Degree programme",
  "Batch",
  "Semester",
  "Section",
  "GPA / CGPA and academic record",
  "Fee status",
  "Admit-card eligibility",
];

/** True when `role` may edit `field` on their own record. */
export function maySelfEdit(role: Role, field: string): field is SelfField {
  return (SELF_EDITABLE[role] as readonly string[]).includes(field);
}

export type AvatarActor = { id: string; role: Role };
export type AvatarTarget = { id: string; role: Role };

/**
 * Who may change whose profile photograph (§5):
 *  - a student's official photograph is **administrator-managed only** —
 *    students cannot change it, and faculty cannot either;
 *  - staff may change their own photograph;
 *  - anyone else's photograph requires `profiles.manage` (administrators).
 *
 * `adminCapable` is `can(actor.role, "profiles.manage")` — passed in so the
 * rule stays a pure function and is unit-testable.
 */
export function maySetAvatar(
  actor: AvatarActor,
  target: AvatarTarget,
  adminCapable: boolean,
): { ok: true } | { ok: false; message: string } {
  if (target.role === "STUDENT" && !adminCapable) {
    return {
      ok: false,
      message:
        actor.id === target.id
          ? "Your official student photograph is managed by the coordination office."
          : "A student's official photograph can only be changed by an administrator.",
    };
  }
  if (actor.id === target.id || adminCapable) return { ok: true };
  return { ok: false, message: "You can only change your own photo." };
}
