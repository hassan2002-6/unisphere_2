import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCheck, Send } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { ROLE_LABELS } from "@/lib/rbac";
import { getConversation, markConversationRead } from "@/server/services/messages";
import { PageHeader } from "@/components/page-header";
import { SubmitButton } from "@/components/submit-button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "cn";
import { replyAction } from "../actions";

export const dynamic = "force-dynamic";

function formatTime(date: Date): string {
  return date.toLocaleString("en-GB", {
    timeZone: "Asia/Karachi",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function PersonBadge({ name, role }: { name: string; role: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-md border border-border bg-secondary px-2 py-0.5 text-xs">
      <span className="font-medium">{name}</span>
      <span className="text-muted-foreground">· {ROLE_LABELS[role as keyof typeof ROLE_LABELS] ?? role}</span>
    </span>
  );
}

/**
 * §9 conversation view — the whole thread for its participants (To + CC) and
 * anyone who has written in it. Opening the conversation marks it read for the
 * signed-in participant.
 */
export default async function ConversationPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ sent?: string; replied?: string; error?: string }>;
}) {
  const user = await requireUser();
  const [{ id }, sp] = await Promise.all([params, searchParams]);

  const conv = await getConversation(user, id);
  if (!conv) notFound();

  // Read receipt for participants (authors who never became participants have
  // nothing to update — the service returns false harmlessly).
  await markConversationRead(user, id);

  const to = conv.participants.filter((p) => p.audience === "TO");
  const cc = conv.participants.filter((p) => p.audience === "CC");
  const authors = new Set(conv.messages.map((m) => m.senderId));
  const canReply = to.some((p) => p.userId === user.id) || cc.some((p) => p.userId === user.id) || authors.has(user.id);

  return (
    <>
      <PageHeader
        icon={Send}
        title={conv.subject ?? "(No subject)"}
        description={`${conv.messages.length} message${conv.messages.length === 1 ? "" : "s"} · started ${formatTime(conv.createdAt)}`}
        actions={
          <Link href="/messages" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="h-4 w-4" /> Back to messages
          </Link>
        }
      />

      {typeof sp.sent === "string" && Number(sp.sent) > 0 ? (
        <Alert variant="success">
          <AlertTitle>Message sent to {sp.sent} recipient{sp.sent === "1" ? "" : "s"}</AlertTitle>
          <AlertDescription>All selected To and CC recipients received it in their inbox and got a notification.</AlertDescription>
        </Alert>
      ) : null}
      {sp.replied ? (
        <Alert variant="success">
          <AlertTitle>Reply sent</AlertTitle>
          <AlertDescription>Everyone in this conversation can see your reply.</AlertDescription>
        </Alert>
      ) : null}
      {sp.error ? (
        <Alert variant="destructive">
          <AlertTitle>Not sent</AlertTitle>
          <AlertDescription>{sp.error}</AlertDescription>
        </Alert>
      ) : null}

      <Card className="gap-0 overflow-hidden py-0">
        <CardHeader className="border-b px-5 py-3.5">
          <CardTitle className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm font-semibold">
            <span className="flex items-center gap-2">
              To:
              <span className="flex flex-wrap items-center gap-1.5 font-normal">
                {to.map((p) => (
                  <PersonBadge key={p.id} name={p.user.name} role={p.user.role} />
                ))}
                {to.length === 0 ? <span className="text-muted-foreground">—</span> : null}
              </span>
            </span>
            {cc.length > 0 ? (
              <span className="flex items-center gap-2">
                CC:
                <span className="flex flex-wrap items-center gap-1.5 font-normal">
                  {cc.map((p) => (
                    <PersonBadge key={p.id} name={p.user.name} role={p.user.role} />
                  ))}
                </span>
              </span>
            ) : (
              <span className="text-xs font-normal text-muted-foreground">No CC</span>
            )}
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-0 p-0">
          {conv.messages.map((m, index) => {
            const mine = m.senderId === user.id;
            return (
              <article
                key={m.id}
                className={cn("border-b px-5 py-4 last:border-b-0", mine ? "bg-secondary/30" : undefined)}
              >
                <header className="mb-1.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span className="font-semibold text-foreground">
                    {mine ? "You" : m.sender.name}
                  </span>
                  <span>· {ROLE_LABELS[m.sender.role]}</span>
                  <span>· {formatTime(m.createdAt)}</span>
                  {index === 0 ? <Badge variant="outline">Original message</Badge> : <Badge variant="secondary">Reply</Badge>}
                </header>
                <p className="max-w-3xl text-sm leading-6 whitespace-pre-wrap">{m.body}</p>
              </article>
            );
          })}
        </CardContent>
      </Card>

      {canReply ? (
        <Card>
          <CardHeader className="py-4">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <CheckCheck className="h-4 w-4 text-muted-foreground" />
              Reply to this conversation
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form action={replyAction} className="grid gap-3">
              <input type="hidden" name="conversationId" value={conv.id} />
              <Textarea
                name="body"
                placeholder={`Reply to ${to.length + cc.length} participant${to.length + cc.length === 1 ? "" : "s"}…`}
                required
                minLength={1}
                maxLength={4000}
                rows={4}
              />
              <SubmitButton className="w-fit" pendingLabel="Sending…">
                <Send className="h-4 w-4" />
                Send reply
              </SubmitButton>
            </form>
          </CardContent>
        </Card>
      ) : null}
    </>
  );
}
