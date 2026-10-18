"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { markConversationRead, replyToConversation, sendMessage } from "@/server/services/messages";

/**
 * Messaging server actions (W3 §9) — available to every signed-in role.
 * Identity always comes from the session; recipient eligibility, To/CC rules
 * and conversation access are re-validated inside the services.
 */

export async function sendMessageAction(formData: FormData) {
  const user = await requireUser();

  const toIds = formData.getAll("to").map((v) => String(v));
  const ccIds = formData.getAll("cc").map((v) => String(v));
  const subject = String(formData.get("subject") ?? "").trim();
  const body = String(formData.get("body") ?? "").trim();

  let result: Awaited<ReturnType<typeof sendMessage>>;
  try {
    result = await sendMessage(user, {
      toIds,
      ccIds,
      ...(subject ? { subject } : {}),
      body,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Something went wrong";
    redirect(`/messages/new?error=${encodeURIComponent(message)}`);
  }

  revalidatePath("/messages");
  redirect(`/messages/${result.conversationId}?sent=${result.delivered}`);
}

export async function replyAction(formData: FormData) {
  const user = await requireUser();
  const conversationId = String(formData.get("conversationId") ?? "").trim();
  if (!conversationId) redirect("/messages");

  try {
    await replyToConversation(user, conversationId, String(formData.get("body") ?? ""));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Something went wrong";
    redirect(`/messages/${conversationId}?error=${encodeURIComponent(message)}`);
  }

  revalidatePath("/messages");
  revalidatePath(`/messages/${conversationId}`);
  redirect(`/messages/${conversationId}?replied=1`);
}

export async function markReadAction(formData: FormData) {
  const user = await requireUser();
  const id = String(formData.get("id") ?? "").trim();
  if (!id) return;

  // Ownership is enforced inside markConversationRead (participant row must match).
  await markConversationRead(user, id);
  revalidatePath("/messages");
  revalidatePath(`/messages/${id}`);
}
