"use client";

import { useState } from "react";
import { CheckCircle2, Copy, KeyRound, Mail, ShieldCheck } from "lucide-react";
import type { AccountCredentials } from "@/lib/account-types";
import { buildGmailComposeUrl } from "@/lib/gmail-compose";
import { ROLE_LABELS, type Role } from "@/lib/rbac";
import { QrLoginCard } from "@/components/qr-login-card";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/**
 * One-time credentials panel shown after an account is created or reset. It is
 * the fallback delivery path when SMTP is not configured, and the audit-friendly
 * confirmation when it is. Never renders a red error for a missing mailer.
 */
export function AccountCredentialsCard({ credentials }: { credentials: AccountCredentials }) {
  const [copied, setCopied] = useState(false);
  const roleLabel = credentials.role ? ROLE_LABELS[credentials.role as Role] ?? credentials.role : "Portal user";

  const credentialText = [
    credentials.name ? `Name: ${credentials.name}` : "",
    `Role: ${roleLabel}`,
    `University ID: ${credentials.institutionalId}`,
    credentials.initialPassword ? `Password: ${credentials.initialPassword}` : "",
    `Sign in: ${credentials.loginUrl}`,
    credentials.qrUrl ? `Quick-login QR: ${credentials.qrUrl}` : "",
    credentials.activationUrl ? `Set/change password: ${credentials.activationUrl}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const gmailUrl = buildGmailComposeUrl({
    to: credentials.email,
    name: credentials.name,
    role: roleLabel,
    institutionalId: credentials.institutionalId,
    initialPassword: credentials.initialPassword,
    loginUrl: credentials.loginUrl,
    qrUrl: credentials.qrUrl ?? credentials.loginUrl,
  });

  const deliveryText = credentials.emailSent
    ? `Emailed via Gmail SMTP to ${credentials.email}`
    : credentials.emailReason === "smtp_not_configured"
      ? "Account active — click Send via Gmail or copy credentials below"
      : credentials.emailReason === "send_failed"
        ? "Account active — Gmail SMTP could not send; click Send via Gmail or copy below"
        : credentials.emailReason === "skipped"
          ? "Account active — delivery skipped; click Send via Gmail or copy below"
          : "Account active — no initial password was set; use the activation link below";

  return (
    <div className="space-y-3">
      <Card className="gap-0 overflow-hidden border-primary/25 py-0">
        <div aria-hidden className="h-1 w-full bg-primary" />
        <CardHeader className="border-b px-5 py-4">
          <CardTitle className="flex items-center gap-2 text-sm font-semibold">
            <ShieldCheck className="h-4 w-4 text-primary" />
            Account credentials
          </CardTitle>
          <CardDescription>Shown once. Share them privately with the account holder.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 px-5 py-4">
          <p className={`flex items-start gap-1.5 text-xs ${credentials.emailSent ? "text-emerald-700" : "text-muted-foreground"}`}>
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {deliveryText}
          </p>

          <dl className="grid gap-2 text-sm">
            <div className="flex items-baseline justify-between gap-3 rounded-lg border border-border/70 bg-muted/20 px-3 py-2">
              <dt className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Role</dt>
              <dd className="font-medium">{roleLabel}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3 rounded-lg border border-border/70 bg-muted/20 px-3 py-2">
              <dt className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Student / University ID</dt>
              <dd className="font-mono font-semibold">{credentials.institutionalId}</dd>
            </div>
            {credentials.passwordSet && credentials.initialPassword ? (
              <div className="flex items-baseline justify-between gap-3 rounded-lg border border-border/70 bg-muted/20 px-3 py-2">
                <dt className="flex items-center gap-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  <KeyRound className="h-3 w-3" /> Initial password
                </dt>
                <dd className="font-mono font-semibold">{credentials.initialPassword}</dd>
              </div>
            ) : (
              <div className="rounded-lg border border-border/70 bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
                No initial password was set for this account — use the activation link to choose one.
              </div>
            )}
            <div className="flex items-baseline justify-between gap-3 rounded-lg border border-border/70 bg-muted/20 px-3 py-2">
              <dt className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Portal login</dt>
              <dd className="truncate font-mono text-xs">{credentials.loginUrl}</dd>
            </div>
          </dl>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => {
                void navigator.clipboard.writeText(credentialText);
                setCopied(true);
                window.setTimeout(() => setCopied(false), 2000);
              }}
            >
              <Copy className="mr-1 h-3.5 w-3.5" />
              {copied ? "Copied" : "Copy Credentials"}
            </Button>
            <Button asChild size="sm" variant="default">
              <a href={gmailUrl} target="_blank" rel="noreferrer">
                <Mail className="mr-1 h-3.5 w-3.5" />
                Send via Gmail
              </a>
            </Button>
            {credentials.activationUrl ? (
              <Button asChild size="sm" variant="ghost">
                <a href={credentials.activationUrl}>Open activation link</a>
              </Button>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {credentials.qrUrl && credentials.qrDataUrl ? (
        <QrLoginCard
          name={credentials.name ?? "Account holder"}
          roleLabel={roleLabel}
          institutionalId={credentials.institutionalId}
          qrUrl={credentials.qrUrl}
          qrDataUrl={credentials.qrDataUrl}
        />
      ) : null}
    </div>
  );
}
