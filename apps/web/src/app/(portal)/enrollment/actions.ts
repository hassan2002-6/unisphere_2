"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { ServiceError, deleteEnrollmentRequest, submitEnrollmentRequest } from "@/server/services/enrollment";

/**
 * Student course-enrollment actions.
 *
 * Identity always comes from the session. The service re-checks the role, the
 * department scope, timetable conflicts, duplicates and credit limits, so a
 * crafted form cannot enrol a student in something that does not validate.
 */

export async function submitEnrollmentAction(formData: FormData): Promise<void> {
  const me = await requireUser();
  const classIds = formData.getAll("classIds").map((v) => String(v));
  const note = String(formData.get("note") ?? "").trim();

  if (classIds.length === 0) {
    redirect("/enrollment?error=Select%20at%20least%20one%20course%20to%20request.");
  }

  try {
    const request = await submitEnrollmentRequest(me, classIds, note);
    revalidatePath("/enrollment");
    revalidatePath("/coordinator/enrollment");
    redirect(`/enrollment?submitted=${request.id}`);
  } catch (error) {
    if (error instanceof ServiceError) {
      redirect(`/enrollment?error=${encodeURIComponent(error.message)}`);
    }
    throw error;
  }
}

/** Student cancels their own PENDING request; items are deleted with it. */
export async function deleteEnrollmentRequestAction(formData: FormData): Promise<void> {
  const me = await requireUser();
  const id = String(formData.get("id") ?? "");
  if (!id) redirect("/enrollment");

  try {
    await deleteEnrollmentRequest(me, id);
  } catch (error) {
    if (error instanceof ServiceError) {
      redirect(`/enrollment?error=${encodeURIComponent(error.message)}`);
    }
    throw error;
  }

  revalidatePath("/enrollment");
  revalidatePath("/coordinator/enrollment");
  redirect("/enrollment?cancelled=1");
}
