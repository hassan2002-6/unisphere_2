"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { createDepartment, updateDepartment } from "@/server/services/departments";
import { ServiceError } from "@/server/services/forms";

export type DeptState = { ok?: string; error?: string };

const list = (raw: FormDataEntryValue | null) =>
  String(raw ?? "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);

export async function createDepartmentAction(_prev: DeptState | undefined, fd: FormData): Promise<DeptState> {
  const user = await requireUser();
  try {
    const created = await createDepartment(user, { name: String(fd.get("name") ?? ""), programmes: list(fd.get("programmes")) });
    revalidatePath("/admin/departments");
    return { ok: `Added “${created.name}”.` };
  } catch (e) {
    return { error: e instanceof ServiceError ? e.message : "Could not add the department." };
  }
}

export async function updateDepartmentAction(_prev: DeptState | undefined, fd: FormData): Promise<DeptState> {
  const user = await requireUser();
  const id = String(fd.get("id") ?? "");
  try {
    const updated = await updateDepartment(user, id, {
      name: String(fd.get("name") ?? ""),
      programmes: list(fd.get("programmes")),
      isActive: fd.get("isActive") === "on",
    });
    revalidatePath("/admin/departments");
    return { ok: `Saved “${updated.name}”.` };
  } catch (e) {
    if (e instanceof ServiceError && e.code === "no_changes") return { ok: "Nothing to change." };
    return { error: e instanceof ServiceError ? e.message : "Could not save the department." };
  }
}
