"use client";

import { useActionState, useRef, useState } from "react";
import { CheckCircle2, Copy, ImageUp, KeyRound, Loader2, ShieldOff, ShieldCheck, Trash2 } from "lucide-react";
import {
  adminRemoveAvatarAction,
  adminSetAvatarAction,
  createAccountAction,
  importAccountsAction,
  recoveryLinkAction,
  resetUserPasswordAction,
  suggestInstitutionalIdAction,
  toggleActiveAction,
  updateAccountInfoAction,
  type AccountActionState,
} from "@/app/(portal)/admin/users/actions";
import type { Role } from "@/lib/rbac";
import { UserAvatar } from "@/components/user-avatar";
import { AccountCredentialsCard } from "@/components/account-credentials-card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/submit-button";

/**
 * Admin account-management forms (spec §5): create, CSV import, corrections,
 * activate/deactivate and admin-assisted recovery. Client components so each
 * action can report back per-submission results (including the one-time link).
 */

const ROLES = [
  ["STUDENT", "Student"],
  ["FACULTY", "Faculty"],
  ["COORDINATOR", "Course Coordinator"],
  ["FYP_HEAD", "FYP Head"],
  ["ADMIN", "Administrator"],
] as const;

const PROGRAMS = ["BSCS", "BSSE", "BSAI", "BSCY", "BBA", "PharmD"] as const;
const SECTIONS = ["A", "B", "C"] as const;

function makeStrongPassword(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  for (;;) {
    const bytes = new Uint8Array(12);
    window.crypto.getRandomValues(bytes);
    let tail = "";
    for (const byte of bytes) tail += alphabet[byte % alphabet.length];
    if (/[A-Za-z]/.test(tail) && /\d/.test(tail)) return `SHU@${tail}`;
  }
}

function Result({ state }: { state: AccountActionState | null }) {
  const [copied, setCopied] = useState(false);
  if (!state) return null;
  if (state.ok && state.credentials) {
    return (
      <div className="mt-2 space-y-2">
        <p className="text-sm text-muted-foreground">{state.message}</p>
        <AccountCredentialsCard credentials={state.credentials} />
      </div>
    );
  }
  return (
    <Alert variant={state.ok ? "success" : "destructive"} className="mt-2">
      <AlertTitle>{state.ok ? "Done" : "Not completed"}</AlertTitle>
      <AlertDescription className="space-y-2">
        <p>{state.message}</p>
        {state.link ? (
          <div className="flex items-center gap-2">
            <code className="max-w-[420px] truncate rounded bg-muted px-2 py-1 text-xs">{state.link}</code>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => {
                void navigator.clipboard.writeText(state.link ?? "");
                setCopied(true);
              }}
            >
              <Copy className="mr-1 h-3.5 w-3.5" />
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
        ) : null}
      </AlertDescription>
    </Alert>
  );
}

export function CreateAccountForm({
  departments,
  suggestions,
}: {
  departments: string[];
  suggestions: Partial<Record<Role, string>>;
}) {
  const [state, formAction] = useActionState<AccountActionState | null, FormData>(
    async (_prev, formData) => createAccountAction(formData),
    null,
  );
  const [role, setRole] = useState<Role>("STUDENT");
  const [institutionalId, setInstitutionalId] = useState(suggestions.STUDENT ?? "");
  const [autoId, setAutoId] = useState(true);
  const [program, setProgram] = useState("BSCS");
  const [batch, setBatch] = useState(String(new Date().getFullYear()));
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [refreshingId, setRefreshingId] = useState(false);
  const isStudent = role === "STUDENT";

  async function refreshSuggestedId(nextRole: Role = role, nextProgram = program, nextBatch = batch) {
    setRefreshingId(true);
    try {
      const fd = new FormData();
      fd.set("role", nextRole);
      fd.set("program", nextProgram);
      fd.set("batch", nextBatch);
      const nextId = await suggestInstitutionalIdAction(fd);
      setInstitutionalId(nextId);
      setAutoId(true);
    } finally {
      setRefreshingId(false);
    }
  }

  return (
    <form action={formAction} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-[13px] font-medium">
          Full name
          <Input name="name" required placeholder="Ayesha Khan" />
        </label>
        <label className="space-y-1 text-[13px] font-medium">
          Email (Gmail or @shu.edu.pk)
          <Input name="email" type="email" required placeholder="ayesha.khan@shu.edu.pk" />
        </label>
        <label className="space-y-1 text-[13px] font-medium">
          Role
          <select
            name="role"
            value={role}
            onChange={(event) => {
              const next = event.target.value as Role;
              setRole(next);
              if (autoId) setInstitutionalId(suggestions[next] ?? "");
            }}
            className="border-input h-9 w-full rounded-md border bg-transparent px-2 text-sm"
          >
            {ROLES.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-[13px] font-medium">
          Department
          <Input
            name="department"
            list="shu-department-options"
            placeholder="Computer Science"
            autoComplete="off"
          />
          <datalist id="shu-department-options">
            {departments.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </label>
        <label className="space-y-1 text-[13px] font-medium sm:col-span-2">
          University / Employee ID{" "}
          <span className="font-normal text-muted-foreground">(auto-suggested, editable)</span>
          <div className="flex gap-2">
            <Input
              name="institutionalId"
              value={institutionalId}
              onChange={(event) => {
                setInstitutionalId(event.target.value);
                setAutoId(false);
              }}
              placeholder={role === "STUDENT" ? "S26CSC001" : role === "FACULTY" ? "FAC005" : "COORD002"}
            />
            <Button
              type="button"
              variant="secondary"
              onClick={() => void refreshSuggestedId()}
              disabled={refreshingId}
            >
              {refreshingId ? <Loader2 className="h-4 w-4 animate-spin" /> : "Suggest next ID"}
            </Button>
          </div>
        </label>

        {isStudent ? (
          <>
            <label className="space-y-1 text-[13px] font-medium">
              Programme
              <select
                name="program"
                value={program}
                onChange={(event) => {
                  setProgram(event.target.value);
                  if (autoId) void refreshSuggestedId(role, event.target.value, batch);
                }}
                className="border-input h-9 w-full rounded-md border bg-transparent px-2 text-sm"
              >
                {PROGRAMS.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-[13px] font-medium">
              Batch
              <Input
                name="batch"
                value={batch}
                onChange={(event) => {
                  setBatch(event.target.value);
                  if (autoId) void refreshSuggestedId(role, program, event.target.value);
                }}
                placeholder="2026"
              />
            </label>
            <label className="space-y-1 text-[13px] font-medium">
              Semester
              <select
                name="semester"
                className="border-input h-9 w-full rounded-md border bg-transparent px-2 text-sm"
              >
                <option value="">—</option>
                {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-[13px] font-medium">
              Section
              <select
                name="section"
                className="border-input h-9 w-full rounded-md border bg-transparent px-2 text-sm"
              >
                <option value="">—</option>
                {SECTIONS.map((section) => (
                  <option key={section} value={section}>
                    {section}
                  </option>
                ))}
              </select>
            </label>
          </>
        ) : (
          <>
            <label className="space-y-1 text-[13px] font-medium">
              Designation / Specialization
              <Input name="designation" placeholder="Assistant Professor — AI/ML" />
            </label>
            <label className="space-y-1 text-[13px] font-medium">
              Office room
              <Input name="office" placeholder="F-210" />
            </label>
            <label className="space-y-1 text-[13px] font-medium">
              Office hours
              <Input name="officeHours" placeholder="Mon–Thu, 11:00–13:00" />
            </label>
          </>
        )}

        <label className="space-y-1 text-[13px] font-medium">
          Phone
          <Input name="phone" placeholder="+92 3xx xxx xxxx" />
        </label>
        <label className="space-y-1 text-[13px] font-medium">
          Personal email
          <Input name="personalEmail" type="email" placeholder="name@gmail.com" />
        </label>
        {isStudent ? (
          <label className="space-y-1 text-[13px] font-medium sm:col-span-2">
            Postal address
            <Input name="address" placeholder="House, street, city" />
          </label>
        ) : null}

        <label className="space-y-1 text-[13px] font-medium sm:col-span-2">
          Initial password{" "}
          <span className="font-normal text-muted-foreground">(blank generates a strong SHU@ password)</span>
          <div className="flex flex-wrap gap-2">
            <div className="relative min-w-[220px] flex-1">
              <Input
                name="initialPassword"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Leave blank to auto-generate"
                className="pr-10"
              />
              <button
                type="button"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword((value) => !value)}
                className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted-foreground hover:text-foreground"
              >
                {showPassword ? "Hide" : "Show"}
              </button>
            </div>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setPassword(makeStrongPassword());
                setShowPassword(true);
              }}
            >
              <KeyRound className="mr-1 h-4 w-4" />
              Generate Strong Password
            </Button>
          </div>
        </label>
      </div>
      <p className="text-xs text-muted-foreground">
        The account is active immediately with the initial password. The credentials card below includes the QR
        quick-login card and a Gmail compose button; a single-use activation link remains as a reset fallback.
      </p>
      <SubmitButton pendingLabel="Creating…">Create account</SubmitButton>
      <Result state={state} />
    </form>
  );
}

export function CsvImportForm() {
  const [state, formAction] = useActionState<AccountActionState | null, FormData>(
    async (_prev, formData) => importAccountsAction(formData),
    null,
  );

  return (
    <form action={formAction} className="space-y-3">
      <p className="text-xs text-muted-foreground">
        Header:{" "}
        <code className="rounded bg-muted px-1.5 py-0.5">
          name,email,role,department,program,batch,semester,section,id
        </code>{" "}
        — role is one of STUDENT, FACULTY, COORDINATOR, FYP_HEAD, ADMIN. Each row is validated on its own.
      </p>
      <textarea
        name="csv"
        rows={6}
        required
        placeholder={"name,email,role\nAyesha Khan,ayesha.khan@shu.edu.pk,STUDENT\nDr. Bilal Shah,bilal.shah@shu.edu.pk,FACULTY"}
        className="border-input w-full rounded-md border bg-transparent px-3 py-2 font-mono text-xs"
      />
      <SubmitButton variant="secondary" pendingLabel="Importing…">
        Import accounts
      </SubmitButton>
      <Result state={state} />
    </form>
  );
}

export function AccountStatusButton({
  userId,
  active,
  disabled,
}: {
  userId: string;
  active: boolean;
  disabled?: boolean;
}) {
  const [state, formAction, pending] = useActionState<AccountActionState | null, FormData>(
    async (_prev, formData) => toggleActiveAction(formData),
    null,
  );

  return (
    <div>
      <form action={formAction}>
        <input type="hidden" name="userId" value={userId} />
        <input type="hidden" name="active" value={active ? "false" : "true"} />
        <Button type="submit" variant={active ? "destructive" : "default"} disabled={pending || disabled}>
          {pending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : active ? <ShieldOff className="mr-2 h-4 w-4" /> : <ShieldCheck className="mr-2 h-4 w-4" />}
          {active ? "Deactivate account" : "Activate account"}
        </Button>
      </form>
      <Result state={state} />
    </div>
  );
}

export function RecoveryLinkButton({ userId, disabled }: { userId: string; disabled?: boolean }) {
  const [state, formAction, pending] = useActionState<AccountActionState | null, FormData>(
    async (_prev, formData) => recoveryLinkAction(formData),
    null,
  );

  return (
    <div>
      <form action={formAction}>
        <input type="hidden" name="userId" value={userId} />
        <Button type="submit" variant="secondary" disabled={pending || disabled}>
          {pending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <KeyRound className="mr-2 h-4 w-4" />}
          Create activation link
        </Button>
      </form>
      <Result state={state} />
    </div>
  );
}

export function ResetPasswordButton({ userId, disabled }: { userId: string; disabled?: boolean }) {
  const [state, formAction, pending] = useActionState<AccountActionState | null, FormData>(
    async (_prev, formData) => resetUserPasswordAction(formData),
    null,
  );

  return (
    <div>
      <form action={formAction}>
        <input type="hidden" name="userId" value={userId} />
        <Button type="submit" variant="secondary" disabled={pending || disabled}>
          {pending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <KeyRound className="mr-2 h-4 w-4" />}
          Reset Password &amp; Send via Gmail
        </Button>
      </form>
      <Result state={state} />
    </div>
  );
}

export type EditableAccount = {
  id: string;
  role: string;
  name: string;
  department: string;
  semester: string;
  section: string;
  batch: string;
  program: string;
  designation: string;
  office: string;
  phone: string;
  personalEmail: string;
  address: string;
  officeHours: string;
};

/**
 * §5: only administrators change a student's official photograph. Uploads go
 * through the same validated service as self-service photos; the university
 * database is the storage and every change lands in the audit trail.
 */
export function AdminPhotoCard({
  userId,
  name,
  hasAvatar,
  version,
}: {
  userId: string;
  name: string;
  hasAvatar: boolean;
  version?: number | null;
}) {
  const [uploadState, uploadAction] = useActionState<AccountActionState | null, FormData>(
    async (_prev, formData) => adminSetAvatarAction(formData),
    null,
  );
  const [removeState, removeAction] = useActionState<AccountActionState | null, FormData>(
    async (_prev, formData) => adminRemoveAvatarAction(formData),
    null,
  );
  const fileRef = useRef<HTMLInputElement>(null);

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-4">
        <UserAvatar name={name} userId={userId} hasAvatar={hasAvatar} version={version} size={64} />
        <p className="text-[13px] text-muted-foreground">
          {hasAvatar ? "Official photograph on file." : "No photograph — the default initials avatar is shown."} Only administrators
          can change a student&apos;s official photograph; every change is recorded in the account history.
        </p>
      </div>
      <form action={uploadAction} className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <input type="hidden" name="userId" value={userId} />
        <label className="flex-1 space-y-1 text-[13px] font-medium">
          {hasAvatar ? "Replace the photograph" : "Upload a photograph"}
          <input
            ref={fileRef}
            name="photo"
            type="file"
            accept="image/png,image/jpeg,image/webp"
            required
            className="block w-full text-[13px] text-muted-foreground file:mr-3 file:cursor-pointer file:rounded-md file:border file:border-border file:bg-secondary file:px-3 file:py-1.5 file:text-[13px] file:font-medium file:text-foreground hover:file:bg-accent"
          />
        </label>
        <SubmitButton variant="secondary" pendingLabel="Uploading…">
          <ImageUp className="mr-1.5 h-4 w-4" /> Save photo
        </SubmitButton>
      </form>
      {hasAvatar ? (
        <form action={removeAction}>
          <input type="hidden" name="userId" value={userId} />
          <Button type="submit" variant="outline" size="sm">
            <Trash2 className="mr-1.5 h-3.5 w-3.5" /> Remove photograph
          </Button>
        </form>
      ) : null}
      <Result state={uploadState ?? removeState} />
    </div>
  );
}

export function EditAccountForm({ account }: { account: EditableAccount }) {
  const [state, formAction] = useActionState<AccountActionState | null, FormData>(
    async (_prev, formData) => updateAccountInfoAction(formData),
    null,
  );
  const isStudent = account.role === "STUDENT";
  const isStaff = account.role !== "STUDENT";

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="userId" value={account.id} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-[13px] font-medium">
          Name
          <Input name="name" defaultValue={account.name} />
        </label>
        <label className="space-y-1 text-[13px] font-medium">
          Department
          <Input name="department" defaultValue={account.department} />
        </label>
        {isStudent ? (
          <>
            <label className="space-y-1 text-[13px] font-medium">
              Programme
              <Input name="program" defaultValue={account.program} />
            </label>
            <label className="space-y-1 text-[13px] font-medium">
              Batch
              <Input name="batch" defaultValue={account.batch} />
            </label>
            <label className="space-y-1 text-[13px] font-medium">
              Semester
              <Input name="semester" inputMode="numeric" defaultValue={account.semester} placeholder="e.g. 7" />
            </label>
            <label className="space-y-1 text-[13px] font-medium">
              Section
              <Input name="section" defaultValue={account.section} />
            </label>
          </>
        ) : null}
        {isStaff ? (
          <>
            <label className="space-y-1 text-[13px] font-medium">
              Designation / Specialization
              <Input name="designation" defaultValue={account.designation} />
            </label>
            <label className="space-y-1 text-[13px] font-medium">
              Office
              <Input name="office" defaultValue={account.office} />
            </label>
          </>
        ) : null}
        <label className="space-y-1 text-[13px] font-medium">
          Phone
          <Input name="phone" defaultValue={account.phone} placeholder="+92 3xx xxx xxxx" />
        </label>
        <label className="space-y-1 text-[13px] font-medium">
          Personal email
          <Input name="personalEmail" type="email" defaultValue={account.personalEmail} placeholder="name@example.com" />
        </label>
        {isStudent ? (
          <label className="space-y-1 text-[13px] font-medium">
            Postal address
            <Input name="address" defaultValue={account.address} />
          </label>
        ) : (
          <label className="space-y-1 text-[13px] font-medium">
            Office hours
            <Input name="officeHours" defaultValue={account.officeHours} placeholder="e.g. Mon–Thu, 11:00–13:00" />
          </label>
        )}
      </div>
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <CheckCircle2 className="h-3.5 w-3.5" /> Changes are recorded in the account history with your name.
      </p>
      <SubmitButton variant="secondary" pendingLabel="Saving…">
        Save corrections
      </SubmitButton>
      <Result state={state} />
    </form>
  );
}
