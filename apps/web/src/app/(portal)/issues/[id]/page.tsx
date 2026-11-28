import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, CheckCircle2, Clock3, LifeBuoy, MessageSquare, UserRound } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getIssue, ServiceError } from "@/server/services/issues";
import { studentNoteAction } from "../actions";
import { ISSUE_KIND_LABELS, isTerminal } from "@/lib/issue-policy";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SubmitButton } from "@/components/submit-button";
import { Textarea } from "@/components/ui/textarea";

/** One issue from the student's side: status, resolution and the conversation. */

export const dynamic = "force-dynamic";

export default async function IssueDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ created?: string; noted?: string; error?: string }>;
}) {
  const user = await requireUser();
  const { id } = await params;
  const { created, noted, error } = await searchParams;

  let issue: Awaited<ReturnType<typeof getIssue>>;
  try {
    issue = await getIssue(user, id);
  } catch (e) {
    if (e instanceof ServiceError && e.status === 404) notFound();
    redirect("/dashboard");
  }
  if (issue.studentId !== user.id) redirect(`/coordinator/issues/${issue.id}`);

  const events = issue.events;
  const open = !isTerminal(issue.status as never);

  return (
    <>
      <PageHeader
        icon={LifeBuoy}
        breadcrumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "My Issues", href: "/issues" }, { label: issue.reference }]}
        title={issue.title}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs">{issue.reference}</span>
            <span aria-hidden>·</span>
            <span>{ISSUE_KIND_LABELS[issue.kind]}</span>
            <StatusBadge status={issue.status} />
          </span>
        }
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link href="/issues">
              <ArrowLeft className="h-4 w-4" /> All issues
            </Link>
          </Button>
        }
      />

      {created ? (
        <Alert variant="success">
          <AlertTitle>Issue submitted</AlertTitle>
          <AlertDescription>Your Course Coordinator has been notified and will review it with your record attached.</AlertDescription>
        </Alert>
      ) : null}
      {noted ? (
        <Alert variant="success">
          <AlertTitle>Reply sent</AlertTitle>
          <AlertDescription>Your coordinator has been notified.</AlertDescription>
        </Alert>
      ) : null}
      {error ? (
        <Alert variant="destructive">
          <AlertTitle>Not saved</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">What you reported</CardTitle>
              <CardDescription>
                Submitted {issue.createdAt.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
                {issue.courseClass ? (
                  <>
                    {" "}· {issue.courseClass.courseCode} {issue.courseClass.title} (section {issue.courseClass.section})
                  </>
                ) : null}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-sm leading-6 whitespace-pre-wrap">{issue.details}</p>
            </CardContent>
          </Card>

          {issue.resolution ? (
            <Card className="border-l-4 border-l-[#155724]">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <CheckCircle2 className="h-4 w-4 text-[#155724]" /> Resolution
                </CardTitle>
                <CardDescription>
                  {issue.decidedAt ? issue.decidedAt.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : ""}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-sm leading-6 whitespace-pre-wrap">{issue.resolution}</p>
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <MessageSquare className="h-4 w-4" /> History
              </CardTitle>
              <CardDescription>Every status change and message, oldest first.</CardDescription>
            </CardHeader>
            <CardContent>
              <ol className="space-y-4">
                {events.map((event) => (
                  <li key={event.id} className="flex gap-3">
                    <span className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-secondary text-muted-foreground">
                      {event.kind === "STATUS" ? <Clock3 className="h-3.5 w-3.5" /> : <MessageSquare className="h-3.5 w-3.5" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-medium">
                        {event.toStatus ? `Status → ${event.toStatus.replaceAll("_", " ").toLowerCase()}` : event.kind === "CORRECTION" ? "Record corrected" : "Message"}
                        <span className="ml-2 text-xs font-normal text-muted-foreground">
                          {event.actor ? `${event.actor.name} · ${event.actor.role.toLowerCase()}` : "system"}
                        </span>
                      </p>
                      {event.note ? <p className="mt-1 text-sm whitespace-pre-wrap text-muted-foreground">{event.note}</p> : null}
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        {event.createdAt.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <UserRound className="h-4 w-4" /> Your coordinator
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              {issue.coordinator ? (
                <>
                  <p className="font-medium">{issue.coordinator.name}</p>
                  <p className="text-xs text-muted-foreground">{issue.coordinator.email}</p>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">
                  The coordination office reviews issues for your department.
                </p>
              )}
            </CardContent>
          </Card>

          {open ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Add information</CardTitle>
                <CardDescription>
                  {issue.status === "WAITING_INFO"
                    ? "Your coordinator asked for more detail — replying moves the issue back into review."
                    : "Anything else that helps resolve it."}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form action={studentNoteAction} className="space-y-3">
                  <input type="hidden" name="issueId" value={issue.id} />
                  <Textarea name="note" rows={4} required maxLength={1000} placeholder="Add the missing detail…" />
                  <SubmitButton pendingLabel="Sending…" className="w-full">
                    Send reply
                  </SubmitButton>
                </form>
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardContent className="pt-6 text-sm text-muted-foreground">
                This issue is closed. Raise a new issue if the problem returns.
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
