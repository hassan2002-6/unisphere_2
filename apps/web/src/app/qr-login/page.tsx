import Link from "next/link";
import { redirect } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { prisma } from "@/lib/db";
import { verifyQrLoginToken } from "@/server/qr-auth";
import { createClerkSignInTicket } from "@/server/clerk-admin";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";

function ErrorCard({ message }: { message: string }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-muted/30 px-4 py-12">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <ShieldAlert className="h-5 w-5 text-destructive" />
            Quick login unavailable
          </CardTitle>
          <CardDescription>{message}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Sign in with your Student / University ID and password instead. If the QR card belongs to you, ask the
            administration office for a fresh one.
          </p>
          <Button asChild>
            <Link href="/sign-in">Go to sign-in</Link>
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}

export default async function QrLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ t?: string }>;
}) {
  const { t } = await searchParams;
  const verified = verifyQrLoginToken(t ?? "");
  if (!verified.ok) {
    const message =
      verified.reason === "expired"
        ? "This QR card has expired. Download a fresh card from your profile."
        : verified.reason === "bad_signature"
          ? "This QR code has been tampered with or is not a UniSphere card."
          : "This QR link is malformed. Scan the card again or use password sign-in.";
    return <ErrorCard message={message} />;
  }

  const user = await prisma.user.findUnique({
    where: { id: verified.userId },
    select: {
      id: true,
      clerkId: true,
      isActive: true,
      accountStatus: true,
      activatedAt: true,
      qrVersion: true,
      name: true,
      role: true,
      registrationNo: true,
      employeeId: true,
    },
  });
  if (!user) return <ErrorCard message="That account no longer exists." />;
  if (user.accountStatus !== "ACTIVE" || !user.isActive) {
    return (
      <ErrorCard
        message={
          user.accountStatus === "PENDING_ACTIVATION"
            ? "This account is still pending activation. Open the activation link from your email first."
            : "This account is suspended. Contact the coordination office."
        }
      />
    );
  }
  if (verified.version !== user.qrVersion) {
    return <ErrorCard message="This QR card has been revoked. Download a fresh card from My Profile after signing in with your password." />;
  }
  if (user.clerkId.startsWith("pending:")) {
    return <ErrorCard message="This account has not been linked to Clerk yet. Use the activation link first." />;
  }

  let ticket: string | null = null;
  try {
    ticket = await createClerkSignInTicket(user.clerkId, 15 * 60);
  } catch (error) {
    console.error("[qr-login] ticket mint failed:", error instanceof Error ? error.message : "unknown error");
  }
  if (!ticket) {
    return <ErrorCard message="The sign-in service could not issue a ticket. Try password sign-in." />;
  }

  redirect(`/sign-in?__clerk_ticket=${encodeURIComponent(ticket)}&qr=1`);
}
