"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireCapability } from "@/lib/auth";
import { deleteFormTemplate, setFormTemplateActive, upsertFormTemplate } from "@/server/services/forms-admin";
import { ServiceError, deleteSubmission } from "@/server/services/forms";

/** Activate / deactivate a form template (spec §11: admin configures forms). */
export async function toggleTemplateAction(formData: FormData) {
  const me = await requireCapability("users.manage");
  const id = String(formData.get("id") ?? "");
  const next = String(formData.get("next") ?? "") === "true";
  if (!id) redirect("/admin/forms");
  try {
    await setFormTemplateActive(me, id, next);
  } catch (e) {
    const msg = e instanceof ServiceError ? e.message : "Could not update the form.";
    redirect(`/admin/forms?error=${encodeURIComponent(msg)}`);
  }
  revalidatePath("/admin/forms");
  revalidatePath("/forms");
  redirect(`/admin/forms?saved=${encodeURIComponent(next ? "Form activated." : "Form deactivated — students no longer see it.")}`);
}

/** Delete a form template that has no submissions; clears admit-card links. */
export async function deleteTemplateAction(formData: FormData) {
  const me = await requireCapability("forms.manage");
  const id = String(formData.get("id") ?? "");
  if (!id) redirect("/admin/forms");
  try {
    await deleteFormTemplate(me, id);
  } catch (e) {
    const msg = e instanceof ServiceError ? e.message : "Could not delete the form.";
    redirect(`/admin/forms?error=${encodeURIComponent(msg)}`);
  }
  revalidatePath("/admin/forms");
  revalidatePath("/forms");
  revalidatePath("/admin/admit-cards");
  redirect(`/admin/forms?saved=${encodeURIComponent("Form template deleted.")}`);
}

/** Admin removes any submission from the central browser. */
export async function deleteSubmissionAdminAction(formData: FormData) {
  const me = await requireCapability("forms.manage");
  const id = String(formData.get("id") ?? "");
  if (!id) redirect("/admin/forms");
  try {
    await deleteSubmission(me, id);
  } catch (e) {
    const msg = e instanceof ServiceError ? e.message : "Could not delete the submission.";
    redirect(`/admin/forms?error=${encodeURIComponent(msg)}`);
  }
  revalidatePath("/admin/forms");
  revalidatePath("/submissions");
  revalidatePath("/reviews");
  revalidatePath("/faculty/reviews");
  revalidatePath("/dashboard");
  redirect(`/admin/forms?saved=${encodeURIComponent("Submission deleted.")}`);
}

/** Create (or update) a form template with the compact field description. */
export async function saveTemplateAction(formData: FormData) {
  const me = await requireCapability("users.manage");
  const id = String(formData.get("id") ?? "") || undefined;
  try {
    await upsertFormTemplate(me, {
      id,
      key: String(formData.get("key") ?? ""),
      title: String(formData.get("title") ?? ""),
      description: String(formData.get("description") ?? ""),
      audienceRole: String(formData.get("audienceRole") ?? "STUDENT"),
      reviewerRole: String(formData.get("reviewerRole") ?? "COORDINATOR"),
      recipientLabel: String(formData.get("recipientLabel") ?? "Coordination Office"),
      slaDays: String(formData.get("slaDays") ?? "") || null,
      fieldsText: String(formData.get("fieldsText") ?? ""),
      attachmentLabel: String(formData.get("attachmentLabel") ?? ""),
      requiresAttachment: String(formData.get("requiresAttachment") ?? "") === "on",
    });
  } catch (e) {
    const msg = e instanceof ServiceError ? e.message : "Could not save the form.";
    redirect(`/admin/forms?error=${encodeURIComponent(msg)}`);
  }
  revalidatePath("/admin/forms");
  revalidatePath("/forms");
  redirect(`/admin/forms?saved=${encodeURIComponent("Form template saved.")}`);
}
