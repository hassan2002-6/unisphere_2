"use client";

import { useState } from "react";
import { CheckCircle2, Copy, Download, QrCode } from "lucide-react";
import { ShuLogo } from "@/components/shu-logo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

/**
 * Printable quick-login ID card. The PNG is generated server-side from the
 * same HMAC token printed in the QR, so downloading and uploading the card on
 * the sign-in page produces an identical instant sign-in.
 */
export function QrLoginCard({
  name,
  roleLabel,
  institutionalId,
  qrUrl,
  qrDataUrl,
}: {
  name: string;
  roleLabel: string;
  institutionalId: string;
  qrUrl: string;
  qrDataUrl: string;
}) {
  const [copied, setCopied] = useState(false);

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_3px_rgba(0,0,0,0.05)]">
      <div aria-hidden className="h-1 w-full bg-primary" />
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
        <div className="flex items-center gap-3">
          <ShuLogo maxHeight={40} maxWidth={180} />
          <div>
            <p className="text-sm font-semibold">UniSphere quick-login card</p>
            <p className="text-xs text-muted-foreground">Scan with a phone or upload the PNG on the sign-in page.</p>
          </div>
        </div>
        <Badge variant="outline" className="gap-1.5">
          <QrCode className="h-3.5 w-3.5" />
          {roleLabel}
        </Badge>
      </div>
      <div className="flex flex-col gap-5 px-5 py-4 sm:flex-row sm:items-center">
        <img
          src={qrDataUrl}
          alt={`Quick-login QR code for ${name}`}
          width={176}
          height={176}
          className="h-44 w-44 shrink-0 rounded-lg border border-border bg-white p-2"
        />
        <div className="min-w-0 space-y-2">
          <p className="text-base font-semibold">{name}</p>
          <p className="font-mono text-sm text-muted-foreground">{institutionalId}</p>
          <p className="text-xs text-muted-foreground">
            The card stays reusable: every scan mints a fresh single-use Clerk sign-in ticket (never a password). It
            expires after 7 days; regenerate it from Profile to revoke any older copies immediately.
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            <Button asChild size="sm" variant="secondary">
              <a href={qrDataUrl} download={`unisphere-qr-${institutionalId}.png`}>
                <Download className="mr-1 h-3.5 w-3.5" />
                Download QR Card (PNG)
              </a>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                void navigator.clipboard.writeText(qrUrl);
                setCopied(true);
                window.setTimeout(() => setCopied(false), 2000);
              }}
            >
              {copied ? <CheckCircle2 className="mr-1 h-3.5 w-3.5" /> : <Copy className="mr-1 h-3.5 w-3.5" />}
              {copied ? "Copied" : "Copy Quick-Login Link"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
