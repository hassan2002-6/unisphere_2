"use server";

import { revalidatePath } from "next/cache";
import { requireCapability } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { resolveClashReport } from "@/server/services/clash-reports";
import {
  analyzeCoordinatorClashes,
  applyAiClashResolution,
  autoResolveAllClashes,
  type AiApplyResult,
  type AiClashAction,
  type AiClashAnalysis,
  type AutoResolveResult,
} from "@/server/services/ai-clash-resolver";

/** Coordinator marks a computed clash as handled (records a note). */
export async function resolveClash(formData: FormData) {
  const user = await requireCapability("clashes.view");

  const key = String(formData.get("key") ?? "").trim();
  const note = String(formData.get("note") ?? "").trim().slice(0, 500);
  if (!key || key.length > 300) return;

  await prisma.clashResolution.upsert({
    where: { key },
    update: { note: note || null, resolvedById: user.id, resolvedAt: new Date() },
    create: { key, note: note || null, resolvedById: user.id },
  });

  revalidatePath("/coordinator/clashes");
}

/** Coordinator resolves or dismisses a student-reported clash. */
export async function resolveClashReportAction(formData: FormData) {
  const user = await requireCapability("clashes.manage");

  const id = String(formData.get("id") ?? "").trim();
  if (!id) return;
  const status = String(formData.get("status") ?? "");
  if (status !== "RESOLVED" && status !== "DISMISSED") return;
  const note = String(formData.get("note") ?? "").trim();

  try {
    await resolveClashReport(user, id, { status, note });
  } catch {
    // Short notes and already-closed reports re-render the page's truthful state.
  }

  revalidatePath("/coordinator/clashes");
}

/** Coordinator asks the hybrid resolver for verified options + AI narrative. */
export async function analyzeClashesAiAction(): Promise<AiClashAnalysis> {
  const user = await requireCapability("clashes.view");
  return analyzeCoordinatorClashes(user);
}

/** Coordinator applies one verified option; schedule/report side effects follow. */
export async function applyAiResolutionAction(action: AiClashAction): Promise<AiApplyResult> {
  const user = await requireCapability("clashes.manage");
  const result = await applyAiClashResolution(user, action);
  if (result.ok) revalidatePath("/coordinator/clashes");
  return result;
}

/** Coordinator asks the resolver to work the whole queue, one verified move at a time. */
export async function autoResolveAllClashesAction(): Promise<AutoResolveResult> {
  const user = await requireCapability("clashes.manage");
  const result = await autoResolveAllClashes(user);
  revalidatePath("/coordinator/clashes");
  return result;
}
