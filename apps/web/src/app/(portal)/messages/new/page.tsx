import Link from "next/link";
import { ArrowLeft, MailPlus, Send } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getRecipients } from "@/server/services/messages";
import { PageHeader } from "@/components/page-header";
import { RecipientPicker } from "@/components/recipient-picker";
import { SubmitButton } from "@/components/submit-button";
import { EmptyState } from "@/components/empty-state";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { sendMessageAction } from "../actions";

export const dynamic = "force-dynamic";

/**
 * §9 compose — one message, many recipients in a single send. The picker
 * builds the To/CC selection; the service re-validates every recipient and
 * delivers once per person.
 */
export default async function NewMessagePage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const user = await requireUser();
  const { error } = await searchParams;

  let recipients: Awaited<ReturnType<typeof getRecipients>> = [];
  try {
    recipients = await getRecipients(user);
  } catch (loadError) {
    console.error("recipient load failed:", loadError);
  }

  return (
    <>
      <PageHeader
        icon={MailPlus}
        title="New message"
        description="Select one or more recipients (To), optionally copy others (CC), and send once — everyone gets it in their inbox."
        actions={
          <Link href="/messages" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="h-4 w-4" /> Back to messages
          </Link>
        }
      />

      {error ? (
        <Alert variant="destructive">
          <AlertTitle>Message not sent</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      {recipients.length === 0 ? (
        <EmptyState
          icon={MailPlus}
          title="No contacts to message yet"
          description="Your recipient list is derived from your role, courses and department — once that setup exists, contacts appear here."
        />
      ) : (
        <Card className="max-w-3xl">
          <CardHeader className="py-4">
            <CardTitle className="text-sm font-semibold">Compose</CardTitle>
          </CardHeader>
          <CardContent>
            <form action={sendMessageAction} className="grid gap-4">
              <RecipientPicker recipients={recipients} />

              <div className="grid gap-2">
                <Label htmlFor="subject">
                  Subject <span className="text-xs font-normal text-muted-foreground">(optional)</span>
                </Label>
                <Input id="subject" name="subject" placeholder="What is this about?" maxLength={140} />
              </div>

              <div className="grid gap-2">
                <Label htmlFor="body">
                  Message <span className="text-destructive" aria-hidden>*</span>
                </Label>
                <Textarea
                  id="body"
                  name="body"
                  placeholder="Write your message…"
                  required
                  minLength={2}
                  maxLength={4000}
                  rows={6}
                />
              </div>

              <SubmitButton className="w-fit" pendingLabel="Sending…">
                <Send className="h-4 w-4" />
                Send message
              </SubmitButton>
            </form>
          </CardContent>
        </Card>
      )}
    </>
  );
}
