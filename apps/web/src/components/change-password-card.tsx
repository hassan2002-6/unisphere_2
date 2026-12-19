"use client";

import { useState } from "react";
import { useReverification, useUser } from "@clerk/nextjs";
import { CheckCircle2, Eye, EyeOff, KeyRound, Loader2, ShieldCheck } from "lucide-react";
import { recordPasswordChangeAction } from "@/app/(portal)/profile/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

function clerkError(error: unknown): string {
  const e = error as {
    code?: string;
    message?: string;
    longMessage?: string;
    errors?: { code?: string; message?: string; longMessage?: string; meta?: { remainingAttempts?: number } }[];
  } | null;
  const first = e?.errors?.[0];
  const code = first?.code ?? e?.code ?? "";
  if (code.includes("session_reverification_required")) {
    return "Please verify your identity in the Clerk prompt, then try again.";
  }
  if (code.includes("password_incorrect") || code.includes("current_password") || code.includes("form_password_incorrect")) {
    const left = first?.meta?.remainingAttempts;
    return typeof left === "number"
      ? `Your current password is incorrect. ${left} attempt${left === 1 ? "" : "s"} remaining before you are signed out.`
      : "Your current password is incorrect.";
  }
  if (code.includes("pwned") || code.includes("compromis")) return "That password appeared in a data breach — choose a different one.";
  if (code.includes("length")) return "Use at least 15 characters for the new password.";
  if (code.includes("too_many")) return "Too many attempts — wait a minute and try again.";
  return first?.longMessage ?? first?.message ?? e?.longMessage ?? e?.message ?? "Could not change your password — try again.";
}

const MIN_LEN = 15;

/**
 * Self-service password change for every role. Clerk receives the current and
 * new password directly from the browser (never through this app's server or
 * logs) and revokes other sessions; the portal only records an audit entry.
 */
export function ChangePasswordCard() {
  const { user, isLoaded } = useUser();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const updatePassword = useReverification(
    async (params: { currentPassword?: string; newPassword: string }) => {
      if (!user) throw new Error("Not signed in");
      return user.updatePassword({ ...params, signOutOfOtherSessions: true });
    },
  );

  const hasPassword = user?.passwordEnabled !== false;
  const rulesOk =
    next.length >= MIN_LEN && /[A-Z]/.test(next) && /[a-z]/.test(next) && /\d/.test(next);
  const matches = next.length > 0 && next === confirm;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setDone(false);
    if (!isLoaded || !user) {
      setError("Still loading your account — try again in a moment.");
      return;
    }
    if (hasPassword && current.length === 0) {
      setError("Enter your current password.");
      return;
    }
    if (!rulesOk) {
      setError(`Use at least ${MIN_LEN} characters with one uppercase letter, one lowercase letter and a number.`);
      return;
    }
    if (!matches) {
      setError("The new password and confirmation do not match.");
      return;
    }
    if (hasPassword && current === next) {
      setError("Choose a new password that is different from your current password.");
      return;
    }
    setPending(true);
    try {
      await updatePassword({ ...(hasPassword ? { currentPassword: current } : {}), newPassword: next });
      try {
        await recordPasswordChangeAction();
      } catch {
        // The Clerk password change already succeeded; audit failure must not
        // tell the user the password was not changed.
      }
      setCurrent("");
      setNext("");
      setConfirm("");
      setDone(true);
    } catch (err) {
      setError(clerkError(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <Card className="gap-0 overflow-hidden py-0">
      <CardHeader className="border-b px-5 py-3.5">
        <CardTitle className="flex items-center gap-2 text-sm font-semibold">
          <KeyRound className="h-4 w-4 text-muted-foreground" />
          Change password
        </CardTitle>
        <CardDescription>
          Update your own UniSphere password. Other devices are signed out after a successful change; this browser
          stays signed in. University staff cannot see your password.
        </CardDescription>
      </CardHeader>
      <CardContent className="p-5">
        {done ? (
          <div className="mb-4 flex items-start gap-2 rounded-lg border border-[#c3e6cb] bg-[#d4edda] px-3 py-2 text-[13px] text-[#155724]">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-semibold">Password changed.</p>
              <p>Use your Student / University ID and the new password the next time you sign in.</p>
            </div>
          </div>
        ) : null}
        {error ? (
          <div role="alert" className="mb-4 rounded-lg border border-[#f5c2c7] bg-[#f8d7da] px-3 py-2 text-[13px] text-[#721c24]">
            {error}
          </div>
        ) : null}

        <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
          {hasPassword ? (
            <div className="space-y-1.5 sm:col-span-2">
              <label htmlFor="current-password" className="text-[13px] font-medium">
                Current password
              </label>
              <div className="relative">
                <Input
                  id="current-password"
                  type={show ? "text" : "password"}
                  autoComplete="current-password"
                  value={current}
                  onChange={(e) => setCurrent(e.target.value)}
                  className="pr-11"
                  required
                />
                <button
                  type="button"
                  aria-label={show ? "Hide passwords" : "Show passwords"}
                  onClick={() => setShow((v) => !v)}
                  className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-muted-foreground hover:text-foreground"
                >
                  {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
          ) : null}
          <div className="space-y-1.5">
            <label htmlFor="new-password" className="text-[13px] font-medium">
              New password
            </label>
            <Input
              id="new-password"
              type={show ? "text" : "password"}
              autoComplete="new-password"
              value={next}
              onChange={(e) => setNext(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="confirm-password" className="text-[13px] font-medium">
              Confirm new password
            </label>
            <Input
              id="confirm-password"
              type={show ? "text" : "password"}
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <li className={next.length >= MIN_LEN ? "text-[#155724]" : undefined}>
                {next.length >= MIN_LEN ? "✓" : "•"} At least {MIN_LEN} characters
              </li>
              <li className={/[A-Z]/.test(next) && /[a-z]/.test(next) && /\d/.test(next) ? "text-[#155724]" : undefined}>
                {/[A-Z]/.test(next) && /[a-z]/.test(next) && /\d/.test(next) ? "✓" : "•"} Uppercase, lowercase and a number
              </li>
            </ul>
            {confirm.length > 0 && !matches ? <p className="text-xs text-[#721c24]">The two passwords don&apos;t match yet.</p> : null}
          </div>
          <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
            <Button type="submit" disabled={pending || !isLoaded || !rulesOk || !matches}>
              {pending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <KeyRound className="mr-2 h-4 w-4" />}
              {pending ? "Changing…" : "Change password"}
            </Button>
            <a href="/forgot-password" className="text-[13px] font-medium text-primary hover:underline">
              Forgot your current password?
            </a>
          </div>
        </form>
        <p className="mt-4 flex items-start gap-1.5 text-xs text-muted-foreground">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Passwords are verified and updated by Clerk; UniSphere never stores or logs your password.
        </p>
      </CardContent>
    </Card>
  );
}
