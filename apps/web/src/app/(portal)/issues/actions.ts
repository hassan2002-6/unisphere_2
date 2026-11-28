"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import type { IssueKind } from "@unisphere/db";
import { ISSUE_KINDS, createIssue, addIssueNote, ServiceError } from "@/server/services/issues";

/**
 * Student issue actions (demo phase 3). Identity always comes from the session;
 * the service re-checks role, validates the text and routes the issue to the
 * student's own Course Coordinator.
 */

function text(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

export async function createIssueAction(formData: FormData): Promise<void> {
  const me = await requireUser();
  const kindRaw = text(formData, "kind");
  const kind = (ISSUE_KINDS as readonly string[]).includes(kindRaw) ? (kindRaw as IssueKind) : "OTHER";
  try {
    const { id } = await createIssue(me, {
      kind,
      title: text(formData, "title"),
      details: text(formData, "details"),
    });
    revalidatePath("/issues");
    redirect(`/issues/${id}?created=1`);
  } catch (error) {
    if (error instanceof ServiceError) {
      redirect(`/issues/new?error=${encodeURIComponent(error.message)}`);
    }
    throw error;
  }
}

export async function studentNoteAction(formData: FormData): Promise<void> {
  const me = await requireUser();
  const id = text(formData, "issueId");
  if (!id) redirect("/issues");
  try {
    await addIssueNote(me, id, text(formData, "note"));
    revalidatePath(`/issues/${id}`);
    redirect(`/issues/${id}?noted=1`);
  } catch (error) {
    if (error instanceof ServiceError) {
      redirect(`/issues/${id}?error=${encodeURIComponent(error.message)}`);
    }
    throw error;
  }
}
