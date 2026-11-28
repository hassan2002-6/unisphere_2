"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireCapability } from "@/lib/auth";
import { ISSUE_STATUSES, ServiceError, addIssueNote, applyIssueCorrection, decideIssue } from "@/server/services/issues";
import type { IssueStatus } from "@unisphere/db";

/**
 * Coordinator issue desk actions (demo phase 3). Every action requires the
 * `issues.manage` capability; the service re-checks the role, the issue scope
 * and the status machine, and writes an audit entry plus a student notification.
 */

function text(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function back(id: string, params: Record<string, string>): never {
  const q = new URLSearchParams(params).toString();
  redirect(`/coordinator/issues/${id}${q ? `?${q}` : ""}`);
}

export async function decideIssueAction(formData: FormData): Promise<void> {
  const me = await requireCapability("issues.manage");
  const id = text(formData, "issueId");
  const statusRaw = text(formData, "status");
  const status = (ISSUE_STATUSES as readonly string[]).includes(statusRaw) ? (statusRaw as IssueStatus) : null;
  if (!id || !status) redirect("/coordinator/issues");
  try {
    await decideIssue(me, id, status, text(formData, "note"));
    revalidatePath("/coordinator/issues");
    revalidatePath(`/coordinator/issues/${id}`);
    revalidatePath("/issues");
    back(id, { ok: `Status set to ${status.toLowerCase().replaceAll("_", " ")}` });
  } catch (error) {
    if (error instanceof ServiceError) back(id, { error: error.message });
    throw error;
  }
}

export async function coordinatorNoteAction(formData: FormData): Promise<void> {
  const me = await requireCapability("issues.manage");
  const id = text(formData, "issueId");
  if (!id) redirect("/coordinator/issues");
  try {
    await addIssueNote(me, id, text(formData, "note"));
    revalidatePath(`/coordinator/issues/${id}`);
    back(id, { ok: "Note added" });
  } catch (error) {
    if (error instanceof ServiceError) back(id, { error: error.message });
    throw error;
  }
}

export async function correctRecordAction(formData: FormData): Promise<void> {
  const me = await requireCapability("issues.manage");
  const id = text(formData, "issueId");
  if (!id) redirect("/coordinator/issues");
  try {
    await applyIssueCorrection(me, id, text(formData, "field"), text(formData, "value"));
    revalidatePath("/coordinator/issues");
    revalidatePath(`/coordinator/issues/${id}`);
    back(id, { ok: "Record corrected and the issue resolved" });
  } catch (error) {
    if (error instanceof ServiceError) back(id, { error: error.message });
    throw error;
  }
}
