"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { decideEnrollmentRequest, ServiceError } from "@/server/services/enrollment";

/**
 * Coordinator enrollment decisions. The service re-checks `enrollment.manage`,
 * refuses a second decision on the same request, and creates the real
 * Enrollment rows on approval (unique constraint prevents duplicates).
 */

export async function decideEnrollmentAction(formData: FormData): Promise<void> {
  const me = await requireUser();
  const requestId = String(formData.get("requestId") ?? "");
  const decision = String(formData.get("decision") ?? "");
  const reviewNote = String(formData.get("reviewNote") ?? "").trim();

  if (decision !== "APPROVED" && decision !== "REJECTED") {
    redirect("/coordinator/enrollment?error=Unknown%20decision");
  }

  try {
    await decideEnrollmentRequest(me, requestId, decision, reviewNote);
    revalidatePath("/coordinator/enrollment");
    revalidatePath("/enrollment");
    revalidatePath("/timetable");
    revalidatePath("/exams");
    redirect(`/coordinator/enrollment?decided=${decision.toLowerCase()}`);
  } catch (error) {
    if (error instanceof ServiceError) {
      redirect(`/coordinator/enrollment?error=${encodeURIComponent(error.message)}`);
    }
    throw error;
  }
}
