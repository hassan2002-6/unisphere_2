"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useSignIn } from "@clerk/nextjs";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { resolveLoginIdentifierAction } from "@/app/sign-in/actions";
import { QrSignIn } from "@/components/qr-sign-in";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * One sign-in for every role (spec §4). Accepts a Student / University ID
 * (S22CSC003, FAC001, COORD001, FYP001, ADMIN001), shows/hides the password,
 * supports Forgot-password (Clerk email code) and single-use recovery tickets
 * minted by an administrator.
 *
 * Built on Clerk's custom-flow sign-in API: every call returns { error }, and
 * a completed attempt is turned into a session with signIn.finalize().
 */

type Mfa = { strategy: "email_code" | "totp" | "phone_code"; hint: string };

function codeOf(error: unknown): string {
  return (error as { code?: string } | null)?.code ?? "";
}

function textOf(error: unknown): string {
  const e = error as { longMessage?: string; message?: string } | null;
  return e?.longMessage || e?.message || "Sign-in failed. Please try again.";
}

function describeError(error: unknown): string {
  const code = codeOf(error);
  if (code.includes("identifier_not_found"))
    return "We couldn't find that Student / University ID. Check it with the coordination office.";
  if (code.includes("password_incorrect"))
    return "That password is incorrect. Use “Forgot password” if you need it reset.";
  if (code.includes("strategy_for_user_invalid") || code.includes("no_password"))
    return "This account has no password set. Contact the University Administration to have it reset.";
  if (code.includes("too_many_requests")) return "Too many attempts — wait a minute and try again.";
  if (code.includes("banned")) return "This account is deactivated. Contact the coordination office.";
  return textOf(error);
}

export function SignInForm() {
  const { signIn, fetchStatus } = useSignIn();
  const router = useRouter();
  const params = useSearchParams();
  // Admin-issued recovery links use ?ticket=…; Clerk's hosted flows (and our
  // capture tooling) use the native ?__clerk_ticket=… — accept both.
  const ticket = params.get("ticket") ?? params.get("__clerk_ticket");
  const redirectTo = params.get("redirect_url");

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [pending, setPending] = useState(false);
  const [ticketPending, setTicketPending] = useState(Boolean(ticket));
  const [error, setError] = useState<string | null>(null);
  const [mfa, setMfa] = useState<Mfa | null>(null);
  const [code, setCode] = useState("");
  const ticketRan = useRef(false);

  async function finish() {
    await signIn.finalize({
      navigate: ({ decorateUrl }) => {
        // Honour ?redirect_url= (set by the middleware when a signed-out user
        // was bounced off a deep link) — local paths only, never off-site.
        const target = redirectTo?.startsWith("/") && !redirectTo.startsWith("//") ? redirectTo : "/dashboard";
        const url = decorateUrl(target);
        if (url.startsWith("http")) window.location.href = url;
        else router.push(url);
        router.refresh();
      },
    });
  }

  // Admin-issued single-use recovery ticket (?ticket=…): sign straight in.
  useEffect(() => {
    if (!ticket || !signIn || ticketRan.current) return;
    ticketRan.current = true;
    (async () => {
      const res = await signIn.ticket({ ticket });
      if (res.error) {
        setError("This recovery link is invalid or has expired — ask your administrator for a fresh one.");
      } else if (signIn.status === "complete") {
        await finish();
        return;
      } else {
        setError("This recovery link is no longer valid — ask your administrator for a fresh one.");
      }
      setTicketPending(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticket, signIn]);

  async function startMfaIfNeeded(): Promise<boolean> {
    if (signIn.status !== "needs_second_factor" && signIn.status !== "needs_client_trust") return false;
    const strategies = (signIn.supportedSecondFactors ?? []).map((f) => f.strategy);
    if (strategies.includes("email_code")) {
      const send = await signIn.mfa.sendEmailCode();
      if (!send.error) {
        setMfa({ strategy: "email_code", hint: "We emailed you a 6-digit verification code." });
        return true;
      }
    }
    if (strategies.includes("totp")) {
      setMfa({ strategy: "totp", hint: "Enter the code from your authenticator app." });
      return true;
    }
    if (strategies.includes("phone_code")) {
      const send = await signIn.mfa.sendPhoneCode();
      if (!send.error) {
        setMfa({ strategy: "phone_code", hint: "We sent a 6-digit code to your phone." });
        return true;
      }
    }
    setError("This account needs a second verification step that isn't available here. Contact the coordination office.");
    return true;
  }

  async function resolveIdentifier(value: string): Promise<{ email: string } | { error: string }> {
    const match = await resolveLoginIdentifierAction(value.trim());
    if (!match.ok) return { error: match.error };
    return { email: match.email };
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    // Before Clerk has initialised, `signIn` is null. Silently returning left the
    // button looking dead on a slow first load (no spinner, no message), so say
    // what is happening instead.
    if (!signIn) {
      setError("Still connecting to the sign-in service — give it a second, then press Sign In again.");
      return;
    }
    setPending(true);
    setError(null);
    try {
      const resolved = await resolveIdentifier(identifier.trim());
      if ("error" in resolved) {
        setError(resolved.error);
        return;
      }
      const res = await signIn.password({ identifier: resolved.email, password });
      if (res.error) {
        setError(describeError(res.error));
        return;
      }
      if (signIn.status === "complete") {
        await finish();
        return;
      }
      if (await startMfaIfNeeded()) return;
      if (signIn.status === "needs_first_factor") {
        setError("Additional verification is required — try signing in with your email address instead.");
        return;
      }
      setError("Sign-in couldn't be completed. Please try again.");
    } finally {
      setPending(false);
    }
  }

  async function onVerify(e: React.FormEvent) {
    e.preventDefault();
    if (!signIn || !mfa) return;
    setPending(true);
    setError(null);
    try {
      const res =
        mfa.strategy === "email_code"
          ? await signIn.mfa.verifyEmailCode({ code })
          : mfa.strategy === "totp"
            ? await signIn.mfa.verifyTOTP({ code })
            : await signIn.mfa.verifyPhoneCode({ code });
      if (res.error) {
        setError(describeError(res.error));
        return;
      }
      if (signIn.status === "complete") {
        await finish();
        return;
      }
      setError("That code didn't complete the sign-in — try again.");
    } finally {
      setPending(false);
    }
  }

  const busy = pending || fetchStatus === "fetching";

  if (ticketPending) {
    return (
      <div className="flex h-40 flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin text-primary" />
        Checking your recovery link…
      </div>
    );
  }

  return (
    <div>
      <div className="mb-5">
        <h2 className="text-lg font-semibold">Welcome back</h2>
        <p className="mt-1 text-[13px] text-muted-foreground">Sign in with your Student / University ID.</p>
      </div>

      {error && (
        <div
          role="alert"
          className="mb-4 rounded-lg border border-[#f5c2c7] bg-[#f8d7da] px-3 py-2 text-[13px] text-[#721c24]"
        >
          {error}
        </div>
      )}

      {mfa ? (
        <form onSubmit={onVerify} className="space-y-4">
          <p className="text-[13px] text-muted-foreground">{mfa.hint}</p>
          <div className="space-y-1.5">
            <label htmlFor="otp" className="text-[13px] font-medium text-[#444444]">
              Verification code
            </label>
            <Input
              id="otp"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="123456"
              required
            />
          </div>
          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Verify &amp; continue
          </Button>
          <button
            type="button"
            className="w-full text-center text-[13px] text-primary hover:underline"
            onClick={() => {
              setMfa(null);
              setCode("");
            }}
          >
            Back to sign-in
          </button>
        </form>
      ) : (
        <>
          <form onSubmit={onSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="identifier" className="text-[13px] font-medium text-[#444444]">
                Student / University ID
              </label>
              <Input
                id="identifier"
                name="identifier"
                autoComplete="username"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="e.g. S22CSC001"
                required
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="password" className="text-[13px] font-medium text-[#444444]">
                Password
              </label>
              <div className="relative">
                <Input
                  id="password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="pr-11"
                  required
                />
                <button
                  type="button"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-muted-foreground hover:text-foreground"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 text-[13px]">
              <a href="/forgot-password" className="font-medium text-primary hover:underline">
                Forgot password?
              </a>
              <a href="/sign-up" className="font-medium text-primary hover:underline">
                New student? Register
              </a>
            </div>

            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Sign In
            </Button>
          </form>

          <div className="mt-4 border-t border-border pt-4">
            <QrSignIn />
          </div>
        </>
      )}

      <p className="mt-6 text-center text-xs text-muted-foreground">
        One sign-in for every role — each lands on its own dashboard.
        <br />
        New student?{" "}
        <a href="/sign-up" className="font-medium text-primary hover:underline">
          Create your UniSphere account
        </a>
        <br />
        Trouble signing in? Contact the coordination office.
      </p>
    </div>
  );
}
