"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSignIn, useUser } from "@clerk/nextjs";
import { CheckCircle2, Eye, EyeOff, KeyRound, Loader2, ShieldCheck } from "lucide-react";
import { completeActivationAction } from "@/app/activate/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * Account activation (spec §4/§5): opens from a single-use link minted by the
 * administration (`/activate?__clerk_ticket=…`). The ticket signs the holder in
 * without a password, then they set their own — the administrator never sees
 * or chooses it.
 *
 * If the account already has a password (recovery re-use), Clerk requires the
 * current password to replace it; that path is offered too.
 */

function textOf(error: unknown): string {
  const e = error as { longMessage?: string; message?: string; errors?: { longMessage?: string; message?: string }[] } | null;
  return e?.errors?.[0]?.longMessage || e?.errors?.[0]?.message || e?.longMessage || e?.message || "";
}

function describePasswordError(error: unknown): string {
  const code = (error as { errors?: { code?: string }[]; code?: string } | null);
  const c = code?.errors?.[0]?.code ?? code?.code ?? "";
  if (c.includes("length")) return "Use at least 15 characters.";
  if (c.includes("password_incorrect") || c.includes("current_password")) return "Your current password is incorrect.";
  if (c.includes("pwned") || c.includes("compromis")) return "That password has appeared in a data breach — choose a different one.";
  if (c.includes("validation")) return "Choose a stronger password: at least 15 characters with uppercase, lowercase and a number.";
  if (c.includes("too_many")) return "Too many attempts — wait a minute and try again.";
  return textOf(error) || "The password could not be saved. Try again.";
}

type Stage = "checking" | "form" | "done" | "invalid";
type Mode = "set" | "replace" | "already";

const MIN_LEN = 15;

export function ActivateForm() {
  const { signIn, fetchStatus } = useSignIn();
  const { user, isLoaded, isSignedIn } = useUser();
  const router = useRouter();

  const [stage, setStage] = useState<Stage>("checking");
  const [mode, setMode] = useState<Mode>("set");
  const [message, setMessage] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [current, setCurrent] = useState("");
  const [show, setShow] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ticketRan = useRef(false);

  // Exchange the activation ticket for a session, then stay on this page.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const ticket = params.get("__clerk_ticket") ?? params.get("ticket");
    if (!ticket) return;
    if (!signIn || ticketRan.current) return;
    ticketRan.current = true;
    (async () => {
      const res = await signIn.ticket({ ticket });
      if (res.error || signIn.status !== "complete") {
        setStage("invalid");
        return;
      }
      await signIn.finalize({
        navigate: ({ decorateUrl }) => {
          const url = decorateUrl("/activate");
          // Drop the consumed ticket from the address bar, keep the session.
          window.location.replace(url);
          return;
        },
      });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signIn]);

  // Once Clerk knows who is signed in, decide what this page should offer.
  useEffect(() => {
    if (!isLoaded) return;
    const params = new URLSearchParams(window.location.search);
    const hasTicket = params.has("__clerk_ticket") || params.has("ticket");
    if (hasTicket && !isSignedIn) return; // still exchanging
    if (!isSignedIn) {
      setStage((s) => (s === "invalid" ? s : "invalid"));
      return;
    }
    setMessage(user?.primaryEmailAddress?.emailAddress ?? "");
    if (user?.passwordEnabled) {
      setMode("replace");
    } else {
      setMode("set");
    }
    setStage("form");
  }, [isLoaded, isSignedIn, user]);

  const meetsRules =
    password.length >= MIN_LEN &&
    /[A-Z]/.test(password) &&
    /[a-z]/.test(password) &&
    /\d/.test(password);
  const matches = password.length > 0 && password === confirm;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    if (!meetsRules) {
      setError(`Use at least ${MIN_LEN} characters with uppercase, lowercase and a number.`);
      return;
    }
    if (!matches) {
      setError("The two passwords don't match.");
      return;
    }
    if (mode === "replace" && current.length === 0) {
      setError("Enter your current password to replace it — or use “Forgot password” instead.");
      return;
    }
    setPending(true);
    setError(null);
    try {
      await user.updatePassword({
        newPassword: password,
        signOutOfOtherSessions: true,
        ...(mode === "replace" ? { currentPassword: current } : {}),
      });
      const activation = await completeActivationAction();
      if (!activation.ok) {
        setError(activation.message);
        return;
      }
      setStage("done");
      router.refresh();
    } catch (err) {
      setError(describePasswordError(err));
    } finally {
      setPending(false);
    }
  }

  if (stage === "checking") {
    return (
      <div className="flex h-48 flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin text-primary" />
        {fetchStatus === "fetching" ? "Checking your activation link…" : "Loading your account…"}
      </div>
    );
  }

  if (stage === "invalid") {
    return (
      <div className="space-y-4">
        <div className="rounded-lg border border-[#f5c2c7] bg-[#f8d7da] px-4 py-3 text-[13px] text-[#721c24]">
          <p className="font-semibold">This activation link is invalid or has expired.</p>
          <p className="mt-1">
            Links are single-use and expire after 24 hours. Ask the coordination office for a fresh activation link, or
            sign in if you already set a password.
          </p>
        </div>
        <Button asChild className="w-full">
          <Link href="/sign-in">Go to sign in</Link>
        </Button>
        <p className="text-center text-xs text-muted-foreground">
          Already have a password? <Link href="/forgot-password" className="text-primary hover:underline">Reset it</Link>.
        </p>
      </div>
    );
  }

  if (stage === "done") {
    return (
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-lg border border-[#c3e6cb] bg-[#d4edda] px-4 py-3 text-[13px] text-[#155724]">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">Your password is set and your account is active.</p>
            <p className="mt-1">
              Use your Student / University ID and this password from now on. Your QR quick-login card is now
              available from My Profile.
            </p>
          </div>
        </div>
        <Button className="w-full" onClick={() => router.push("/dashboard")}>
          Continue to my dashboard
        </Button>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-5">
        <h2 className="text-lg font-semibold">{mode === "replace" ? "Set a new password" : "Create your password"}</h2>
        <p className="mt-1 text-[13px] text-muted-foreground">
          {mode === "replace"
            ? "This account already has a password. Enter it below to choose a new one."
            : `You're signed in as ${message || "your new account"}. Choose a password only you will know.`}
        </p>
      </div>

      {errBox(error)}

      <form onSubmit={submit} className="space-y-4">
        {mode === "replace" ? (
          <div className="space-y-1.5">
            <label htmlFor="current" className="text-[13px] font-medium text-[#444444]">
              Current password
            </label>
            <div className="relative">
              <Input
                id="current"
                type={show ? "text" : "password"}
                autoComplete="current-password"
                value={current}
                onChange={(e) => setCurrent(e.target.value)}
                className="pr-11"
                required
              />
              <button
                type="button"
                aria-label={show ? "Hide password" : "Show password"}
                onClick={() => setShow((v) => !v)}
                className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-muted-foreground hover:text-foreground"
              >
                {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <p className="text-xs text-muted-foreground">
              Forgot it? <Link href="/forgot-password" className="text-primary hover:underline">Use the reset flow</Link>.
            </p>
          </div>
        ) : null}

        <div className="space-y-1.5">
          <label htmlFor="password" className="text-[13px] font-medium text-[#444444]">
            New password
          </label>
          <div className="relative">
            <Input
              id="password"
              type={show ? "text" : "password"}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="pr-11"
              minLength={MIN_LEN}
              required
            />
            <button
              type="button"
              aria-label={show ? "Hide password" : "Show password"}
              onClick={() => setShow((v) => !v)}
              className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-muted-foreground hover:text-foreground"
            >
              {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
            <li className={password.length >= MIN_LEN ? "text-[#155724]" : undefined}>
              {password.length >= MIN_LEN ? "✓" : "•"} At least {MIN_LEN} characters
            </li>
            <li
              className={
                /[A-Z]/.test(password) && /[a-z]/.test(password) && /\d/.test(password)
                  ? "text-[#155724]"
                  : undefined
              }
            >
              {/[A-Z]/.test(password) && /[a-z]/.test(password) && /\d/.test(password) ? "✓" : "•"} Contains uppercase,
              lowercase and a number
            </li>
          </ul>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="confirm" className="text-[13px] font-medium text-[#444444]">
            Confirm new password
          </label>
          <Input
            id="confirm"
            type={show ? "text" : "password"}
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            required
          />
          {confirm.length > 0 && !matches ? <p className="text-xs text-[#721c24]">The two passwords don&apos;t match yet.</p> : null}
        </div>

        <Button type="submit" className="w-full" disabled={pending || !meetsRules || !matches}>
          {pending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <KeyRound className="mr-2 h-4 w-4" />}
          {pending ? "Saving…" : "Save password"}
        </Button>
      </form>

      <p className="mt-5 flex items-center justify-center gap-1.5 text-center text-xs text-muted-foreground">
        <ShieldCheck className="h-3.5 w-3.5" /> The university never sees your password — only you create it.
      </p>
    </div>
  );
}

function errBox(error: string | null) {
  if (!error) return null;
  return (
    <div role="alert" className="mb-4 rounded-lg border border-[#f5c2c7] bg-[#f8d7da] px-3 py-2 text-[13px] text-[#721c24]">
      {error}
    </div>
  );
}
