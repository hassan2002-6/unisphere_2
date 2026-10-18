import { prisma } from "@/lib/db";
import type { User } from "@unisphere/db";
import { can } from "@/lib/rbac";
import { recordAudit } from "./audit";
import { ServiceError } from "./forms";

/**
 * Configurable university structure (§6/§7): the departments the portal knows
 * about, each with the degree programmes it offers. The import pipeline
 * validates department/programme values against this table instead of
 * hard-coding Computer Science — administrators configure it here.
 * Nothing is invented: the seed contains only the department already verified
 * in the project's data (Computer Science / BSCS).
 */

export type DepartmentRow = Awaited<ReturnType<typeof listDepartments>>[number];

function assertAdmin(user: User) {
  if (!can(user.role, "users.manage")) throw new ServiceError("forbidden", "Only administrators manage the university structure", 403);
}

export async function listDepartments(opts?: { activeOnly?: boolean }) {
  return prisma.department.findMany({
    where: opts?.activeOnly ? { isActive: true } : undefined,
    orderBy: { name: "asc" },
  });
}

/** Case-insensitive name lookup used by the import validators. */
export async function departmentIndex(): Promise<Map<string, { name: string; programmes: string[]; isActive: boolean }>> {
  const rows = await prisma.department.findMany();
  const map = new Map<string, { name: string; programmes: string[]; isActive: boolean }>();
  for (const d of rows) map.set(d.name.trim().toLowerCase(), { name: d.name, programmes: d.programmes, isActive: d.isActive });
  return map;
}

const cleanProgrammes = (programmes: string[] | undefined): string[] =>
  [...new Set((programmes ?? []).map((p) => p.trim().toUpperCase()).filter(Boolean))];

export async function createDepartment(user: User, input: { name: string; programmes?: string[] }) {
  assertAdmin(user);
  const name = input.name.trim().slice(0, 120);
  if (name.length < 3) throw new ServiceError("validation_error", "Department name is too short", 422);
  const existing = await prisma.department.findFirst({ where: { name: { equals: name, mode: "insensitive" } } });
  if (existing) throw new ServiceError("conflict", `“${existing.name}” already exists`, 409);

  const created = await prisma.department.create({ data: { name, programmes: cleanProgrammes(input.programmes) } });
  await recordAudit({
    actorId: user.id,
    action: "department.create",
    entity: "Department",
    entityId: created.id,
    summary: `Added department “${name}”${created.programmes.length ? ` (${created.programmes.join(", ")})` : ""}`,
  });
  return created;
}

export async function updateDepartment(user: User, id: string, input: { name?: string; programmes?: string[]; isActive?: boolean }) {
  assertAdmin(user);
  const target = await prisma.department.findUnique({ where: { id } });
  if (!target) throw new ServiceError("not_found", "Department not found", 404);

  const data: { name?: string; programmes?: string[]; isActive?: boolean } = {};
  const changed: string[] = [];
  if (input.name !== undefined && input.name.trim() && input.name.trim() !== target.name) {
    data.name = input.name.trim().slice(0, 120);
    const clash = await prisma.department.findFirst({ where: { name: { equals: data.name, mode: "insensitive" }, NOT: { id } } });
    if (clash) throw new ServiceError("conflict", `“${clash.name}” already exists`, 409);
    changed.push("name");
  }
  if (input.programmes !== undefined) {
    const programmes = cleanProgrammes(input.programmes);
    if (programmes.join(",") !== target.programmes.join(",")) {
      data.programmes = programmes;
      changed.push("programmes");
    }
  }
  if (input.isActive !== undefined && input.isActive !== target.isActive) {
    data.isActive = input.isActive;
    changed.push("isActive");
  }
  if (changed.length === 0) throw new ServiceError("no_changes", "Nothing changed", 400);

  const updated = await prisma.department.update({ where: { id }, data });
  await recordAudit({
    actorId: user.id,
    action: "department.update",
    entity: "Department",
    entityId: id,
    summary: `Updated department “${updated.name}” (${changed.join(", ")})`,
    meta: { changed },
  });
  return updated;
}
