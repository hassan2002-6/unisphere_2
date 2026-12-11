"use client";

import { useActionState } from "react";
import { AlertTriangle } from "lucide-react";
import { createStudentAccountAction } from "@/app/(portal)/coordinator/students/actions";
import type { AccountActionState } from "@/lib/account-types";
import { AccountCredentialsCard } from "@/components/account-credentials-card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/submit-button";

/**
 * Coordinator-facing student provisioning. The action re-checks
 * `students.provision` and forces role STUDENT; the credentials card is the
 * delivery fallback when SMTP is not configured.
 */
export function CreateStudentAccountForm() {
  const [state, formAction] = useActionState<AccountActionState | null, FormData>(
    async (_prev, formData) => createStudentAccountAction(formData),
    null,
  );

  return (
    <form action={formAction} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-[13px] font-medium">
          Full name
          <Input name="name" required placeholder="Ayesha Khan" />
        </label>
        <label className="space-y-1 text-[13px] font-medium">
          Student ID
          <Input name="institutionalId" required placeholder="e.g. S23CSC045" />
        </label>
        <label className="space-y-1 text-[13px] font-medium">
          Email <span className="font-normal text-muted-foreground">(credentials are sent here)</span>
          <Input name="email" type="email" required placeholder="ayesha.khan@shu.edu.pk" />
        </label>
        <label className="space-y-1 text-[13px] font-medium">
          Department
          <Input name="department" placeholder="Computer Science" />
        </label>
        <label className="space-y-1 text-[13px] font-medium">
          Programme
          <Input name="program" placeholder="BSCS" />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1 text-[13px] font-medium">
            Semester
            <Input name="semester" inputMode="numeric" placeholder="1" />
          </label>
          <label className="space-y-1 text-[13px] font-medium">
            Section
            <Input name="section" placeholder="A" />
          </label>
        </div>
        <label className="space-y-1 text-[13px] font-medium sm:col-span-2">
          Initial password <span className="font-normal text-muted-foreground">(optional — blank generates SHU@ + 12 characters)</span>
          <Input name="initialPassword" autoComplete="new-password" placeholder="Leave blank to auto-generate" />
        </label>
      </div>

      <p className="text-xs text-muted-foreground">
        The account is active immediately. When SMTP is configured the credentials are emailed; otherwise copy the
        one-time card below (the activation link is a secondary reset option).
      </p>

      <SubmitButton pendingLabel="Creating…">Create student account</SubmitButton>

      {state && !state.ok ? (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Account not created</AlertTitle>
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      ) : null}

      {state?.ok && state.credentials ? (
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">{state.message}</p>
          <AccountCredentialsCard credentials={state.credentials} />
        </div>
      ) : null}
    </form>
  );
}
