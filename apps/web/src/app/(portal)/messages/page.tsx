import Link from "next/link";
import { Inbox, Mail, MailPlus, PenSquare, Send, Users } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getUnreadMessageCount, listConversations } from "@/server/services/messages";
import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { EmptyState } from "@/components/empty-state";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const dynamic = "force-dynamic";

type View = "inbox" | "sent";

function snippet(body: string): string {
  const flat = body.replace(/\s+/g, " ").trim();
  return flat.length > 96 ? `${flat.slice(0, 96)}…` : flat;
}

function formatTime(date: Date): string {
  return date.toLocaleString("en-GB", {
    timeZone: "Asia/Karachi",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function participantSummary(names: string[], ccCount: number): string {
  const shown = names.slice(0, 3).join(", ");
  const extra = names.length - 3;
  return `${shown}${extra > 0 ? ` +${extra} more` : ""}${ccCount > 0 ? ` · ${ccCount} CC` : ""}`;
}

/**
 * §9 messages — conversation list. Inbox = conversations delivered to me (TO
 * or CC); Sent = conversations I have written in. Each row shows the whole
 * recipient set, the latest message and my unread count.
 */
export default async function MessagesPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; q?: string }>;
}) {
  const user = await requireUser();
  const { view, q } = await searchParams;
  const activeView: View = view === "sent" ? "sent" : "inbox";
  const query = (q ?? "").trim().toLowerCase();

  let unreadCount = 0;
  let conversations: Awaited<ReturnType<typeof listConversations>> = [];
  let dbError = false;

  try {
    [unreadCount, conversations] = await Promise.all([getUnreadMessageCount(user), listConversations(user, { take: 60 })]);
  } catch (loadError) {
    console.error("messages load failed:", loadError);
    dbError = true;
  }

  const visible = conversations
    .filter((c) => (activeView === "inbox" ? c.iAmParticipant : c.iAmAuthor))
    .filter((c) => {
      if (!query) return true;
      const haystack = [
        c.subject ?? "",
        ...c.participants.map((p) => p.name),
        c.lastMessage?.body ?? "",
        c.lastMessage?.senderName ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(query);
    });

  return (
    <>
      <PageHeader
        icon={Mail}
        title="Messages"
        description="Private conversations with your permitted contacts — send one message to several recipients (To/CC); everyone in the conversation sees the replies."
        actions={
          <Button asChild>
            <Link href="/messages/new">
              <PenSquare className="h-4 w-4" />
              New message
            </Link>
          </Button>
        }
      />

      {dbError ? (
        <Alert variant="destructive">
          <AlertTitle>Messages unavailable</AlertTitle>
          <AlertDescription>The database did not answer — check the Neon project and DATABASE_URL.</AlertDescription>
        </Alert>
      ) : (
        <>
          <nav aria-label="Message views" className="flex flex-wrap items-center gap-2">
            <Button asChild variant={activeView === "inbox" ? "default" : "outline"} size="sm">
              <Link href="/messages?view=inbox">
                <Inbox className="h-4 w-4" />
                Inbox
                {unreadCount > 0 ? (
                  <Badge variant="secondary" className="ml-1 tabular-nums">
                    {unreadCount}
                  </Badge>
                ) : null}
              </Link>
            </Button>
            <Button asChild variant={activeView === "sent" ? "default" : "outline"} size="sm">
              <Link href="/messages?view=sent">
                <Send className="h-4 w-4" />
                Sent
              </Link>
            </Button>
            <form action="/messages" method="get" className="ml-auto flex w-full max-w-xs items-center gap-2">
              <input type="hidden" name="view" value={activeView} />
              <Input name="q" defaultValue={q ?? ""} placeholder="Search conversations…" aria-label="Search conversations" />
              <Button type="submit" variant="outline" size="sm">
                Search
              </Button>
            </form>
          </nav>

          <div className="grid max-w-3xl gap-4 sm:grid-cols-2">
            <StatCard
              label="Unread messages"
              value={unreadCount}
              hint={unreadCount > 0 ? "Open a conversation to mark it read" : "You're all caught up"}
              icon={Inbox}
              tone={unreadCount > 0 ? "primary" : "success"}
            />
            <StatCard
              label="Conversations"
              value={conversations.length}
              hint="Threads you take part in or started"
              icon={Users}
              tone="default"
            />
          </div>

          {visible.length === 0 ? (
            <EmptyState
              icon={activeView === "inbox" ? Inbox : Send}
              title={query ? `No conversations match “${q}”` : activeView === "inbox" ? "Inbox empty" : "Nothing sent yet"}
              description={
                activeView === "inbox"
                  ? "Messages from faculty, coordinators and other portal users land here — with CC copies clearly marked."
                  : "Conversations you start or reply in are listed here with every recipient."
              }
              action={
                <Button asChild>
                  <Link href="/messages/new">
                    <MailPlus className="h-4 w-4" />
                    Compose a message
                  </Link>
                </Button>
              }
            />
          ) : (
            <Card className="gap-0 overflow-hidden py-0">
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/50 hover:bg-muted/50">
                      <TableHead className="pl-5">{activeView === "inbox" ? "Conversation" : "You wrote to"}</TableHead>
                      <TableHead>Latest message</TableHead>
                      <TableHead className="pr-5 text-right">Activity</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {visible.map((c) => {
                      const unread = c.unreadCount > 0;
                      const others = c.participants.filter((p) => p.id !== user.id);
                      const ccCount = c.participants.filter((p) => p.audience === "CC").length;
                      return (
                        <TableRow key={c.id}>
                          <TableCell className="max-w-sm pl-5 whitespace-normal">
                            <div className="flex items-start gap-2.5">
                              {unread ? (
                                <span aria-label="Unread" className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary" />
                              ) : (
                                <span aria-hidden className="mt-1.5 h-2 w-2 shrink-0" />
                              )}
                              <div className="min-w-0">
                                <Link href={`/messages/${c.id}`} className="font-medium hover:underline">
                                  {c.subject ?? "(No subject)"}
                                </Link>
                                <p className="mt-0.5 text-xs text-muted-foreground">
                                  {participantSummary(
                                    others.map((p) => p.name),
                                    ccCount,
                                  )}
                                </p>
                                {c.mine ? (
                                  <Badge variant="outline" className="mt-1 text-[10px]">
                                    Started by you
                                  </Badge>
                                ) : null}
                              </div>
                            </div>
                          </TableCell>
                          <TableCell className="max-w-md whitespace-normal">
                            <p className="text-[13px]">
                              <span className="font-medium">{c.lastMessage?.senderId === user.id ? "You" : c.lastMessage?.senderName}</span>
                              <span className="text-muted-foreground"> · {snippet(c.lastMessage?.body ?? "")}</span>
                            </p>
                            {unread ? (
                              <Badge variant="secondary" className="mt-1 tabular-nums">
                                {c.unreadCount} unread
                              </Badge>
                            ) : null}
                          </TableCell>
                          <TableCell className="pr-5 text-right text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                            {formatTime(c.lastMessageAt)}
                            <div className="mt-1">
                              <Button asChild variant="ghost" size="sm">
                                <Link href={`/messages/${c.id}`}>Open</Link>
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </>
  );
}
