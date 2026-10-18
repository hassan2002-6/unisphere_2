import { IdCard, Lock } from "lucide-react";
import type { Role } from "@/lib/rbac";
import { PROTECTED_STUDENT_FIELDS, SELF_EDITABLE, SELF_FIELD_LABELS, type SelfField } from "@/lib/profile-policy";
import { updateProfileAction } from "@/app/(portal)/profile/actions";
import { SubmitButton } from "@/components/submit-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

/**
 * My Profile — the permitted personal fields for the signed-in role (§5).
 * Only the caller's role-permitted inputs are rendered; the server re-checks
 * every field against the same policy, so this form is presentation, not the
 * control.
 */

const FIELD_INPUT: Record<SelfField, { type: "text" | "tel" | "email"; placeholder?: string; hint?: string }> = {
  name: { type: "text" },
  phone: { type: "tel", placeholder: "+92 3xx xxx xxxx", hint: "Visible only to you and university staff with a reason to contact you." },
  personalEmail: { type: "email", placeholder: "you@example.com", hint: "Personal inbox — the official university email stays unchanged." },
  address: { type: "text", placeholder: "House, street, city" },
  officeHours: { type: "text", placeholder: "e.g. Mon–Thu, 11:00–13:00" },
};

export function ProfileDetailsCard({
  role,
  values,
}: {
  role: Role;
  values: Partial<Record<SelfField, string | null>>;
}) {
  const fields = SELF_EDITABLE[role];
  const managedNote =
    role === "STUDENT"
      ? "Official academic and administrative fields can't be edited here — request a change at the coordination office."
      : "Department, designation and office are official records — the coordination office maintains them.";

  return (
    <Card className="gap-0 overflow-hidden py-0">
      <CardHeader className="border-b px-5 py-3.5">
        <CardTitle className="flex items-center gap-2 text-sm font-semibold">
          <IdCard className="h-4 w-4 text-muted-foreground" />
          My details
        </CardTitle>
        <CardDescription className="pt-1 text-[13px]">
          Fields you can change yourself. Every save is recorded in the profile history below.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5 p-5 lg:grid-cols-2">
        <form action={updateProfileAction} className="space-y-3">
          {fields.map((field) => {
            const cfg = FIELD_INPUT[field];
            return (
              <label key={field} className="block space-y-1 text-[13px] font-medium">
                {SELF_FIELD_LABELS[field]}
                <Input
                  name={field}
                  type={cfg.type}
                  defaultValue={values[field] ?? ""}
                  placeholder={cfg.placeholder}
                  required={field === "name"}
                  maxLength={field === "address" ? 240 : undefined}
                  autoComplete={field === "name" ? "name" : field === "phone" ? "tel" : field === "personalEmail" ? "email" : "off"}
                />
                {cfg.hint ? <span className="block text-xs font-normal text-muted-foreground">{cfg.hint}</span> : null}
              </label>
            );
          })}
          <SubmitButton pendingLabel="Saving…" className="w-full sm:w-auto">Save details</SubmitButton>
        </form>

        <div className="rounded-md border border-border bg-secondary/40 p-4">
          <p className="flex items-center gap-2 text-[13px] font-semibold">
            <Lock className="h-3.5 w-3.5 text-muted-foreground" />
            Managed by the university
          </p>
          <p className="mt-1 text-xs text-muted-foreground">{managedNote}</p>
          <ul className="mt-3 space-y-1.5 text-[13px] text-muted-foreground">
            {(role === "STUDENT" ? PROTECTED_STUDENT_FIELDS : ["Department"]).map((label) => (
              <li key={label} className="flex items-start gap-2">
                <span aria-hidden className="mt-1.5 inline-block h-1 w-1 shrink-0 rounded-full bg-muted-foreground" />
                {label}
              </li>
            ))}
          </ul>
        </div>
      </CardContent>
    </Card>
  );
}
