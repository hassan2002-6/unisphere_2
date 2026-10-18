"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { ServiceError } from "@/server/services/forms";
import { analyzeImport, applyImport, type ImportEntity, type ImportPreview, type ImportReport } from "@/server/services/import-admin";

export type PreviewState = { preview?: ImportPreview; error?: string; fileName?: string };
export type ApplyState = { report?: ImportReport; error?: string; fileName?: string };

const MAX_FILE = 2_000_000;

async function readUpload(fd: FormData): Promise<{ entity: ImportEntity; fileName: string; data: ArrayBuffer } | { error: string }> {
  const entity = String(fd.get("entity") ?? "students") as ImportEntity;
  const file = fd.get("file");
  if (file instanceof File && file.size > 0) {
    if (file.size > MAX_FILE) return { error: "File is larger than 2 MB — split it into smaller parts." };
    return { entity, fileName: file.name, data: await file.arrayBuffer() };
  }
  const csv = String(fd.get("csv") ?? "");
  if (csv.trim()) {
    return { entity, fileName: `pasted-${entity}.csv`, data: new TextEncoder().encode(csv).buffer as ArrayBuffer };
  }
  return { error: "Choose a .csv / .xlsx file or paste CSV rows first." };
}

/** Phase 1 — validate and plan the whole file; nothing is written. */
export async function previewImportAction(_prev: PreviewState | undefined, fd: FormData): Promise<PreviewState> {
  const user = await requireUser();
  const upload = await readUpload(fd);
  if ("error" in upload) return upload;
  try {
    const preview = await analyzeImport(user, upload.entity, upload.fileName, upload.data);
    return { preview, fileName: upload.fileName };
  } catch (e) {
    return { error: e instanceof ServiceError ? e.message : "Could not read the file — check the format and try again." };
  }
}

/** Phase 2 — write every valid row in one transaction. */
export async function confirmImportAction(_prev: ApplyState | undefined, fd: FormData): Promise<ApplyState> {
  const user = await requireUser();
  const upload = await readUpload(fd);
  if ("error" in upload) return upload;
  try {
    const report = await applyImport(user, upload.entity, upload.fileName, upload.data);
    revalidatePath("/admin/data");
    revalidatePath("/admin/users");
    revalidatePath("/admin/departments");
    return { report, fileName: upload.fileName };
  } catch (e) {
    return { error: e instanceof ServiceError ? e.message : "Import failed — nothing was saved. Please try again." };
  }
}
