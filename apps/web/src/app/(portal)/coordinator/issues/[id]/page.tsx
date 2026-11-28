import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, CheckCircle2, ClipboardEdit, LifeBuoy, MessageSquare, ShieldAlert, UserRound } from "lucide-react";
import { requireCapability } from "@/lib/auth";
import { getIssue, ServiceError } from "@/server/services/issues";
import {
  CORRECTABLE_FIELDS,
  CORRECTABLE_FIELD_LABELS,
  ISSUE_KIND_LABELS,
  ISSUE_STATUSES,
  ISSUE_STATUS_LABELS,
  isTerminal,
  suggestedField,
} from "@/lib/issue-policy";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SubmitButton } from "@/components/submit-button";
import { Textarea } from "@/components/ui/textarea";
import { coordinatorNoteAction, correctRecordAction, decideIssueAction } from "../actions";

/**
 * Issue review (demo phase 3) — the coordinator's desk for one issue: the
 * student's record, a permitted correction, the status machine and the full
 * conversation. Every action is audited and notifies the student.
 */

export const dynamic = "force-dynamic";

export default async function CoordinatorIssueDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const user = await requireCapability("issues.manage");
  const { id } = await params;
  const { ok, error } = await searchParams;

  let issue: Awaited<ReturnType<typeof getIssue>>;
  try {
    issue = await getIssue(user, id);
  } catch (e) {
    if (e instanceof ServiceError && e.status === 404) notFound();
    redirect("/coordinator/issues");
  }

  const profile = issue.student.studentProfile;
  const closed = isTerminal(issue.status as never);
  const prefill = suggestedField(issue.kind);

  return (
    <>
      <PageHeader
        icon={LifeBuoy}
        breadcrumbs={[
          { label: "Dashboard", href: "/dashboard" },
          { label: "Student Issues", href: "/coordinator/issues" },
          { label: issue.reference },
        ]}
        title={issue.title}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs">{issue.reference}</span>
            <span aria-hidden>·</span>
            <span>{ISSUE_KIND_LABELS[issue.kind]}</span>
            <StatusBadge status={issue.status} />
            {issue.courseClass ? (
              <span className="text-xs text-muted-foreground">
                {issue.courseClass.courseCode} {issue.courseClass.title} · section {issue.courseClass.section}
              </span>
            ) : null}
          </span>
        }
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link href="/coordinator/issues">
              <ArrowLeft className="h-4 w-4" /> Desk
            </Link>
          </Button>
        }
      />

      {ok ? (
        <Alert variant="success">
          <AlertTitle>Saved</AlertTitle>
          <AlertDescription>{ok}. The student has been notified.</AlertDescription>
        </Alert>
      ) : null}
      {error ? (
        <Alert variant="destructive">
          <AlertTitle>Not saved</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[320px_minmax(0,1fr)]">
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <UserRound className="h-4 w-4" /> Student record
              </CardTitle>
              <CardDescription>Attached to this issue</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <Row label="Name" value={issue.student.name} />
              <Row label="University ID" value={issue.student.registrationNo ?? "—"} />
              <Row label="Department" value={issue.student.department ?? "—"} />
              <Row label="Programme" value={profile?.program ?? "—"} />
              <Row label="Batch" value={profile?.batch ?? "—"} />
              <Row label="Semester" value={profile?.semester ? String(profile.semester) : "—"} />
              <Row label="Section" value={profile?.section ?? "—"} />
              <Row label="Email" value={issue.student.email} />
              <div className="pt-2">
                <Button asChild size="sm" variant="outline" className="w-full">
                  <Link href={`/coordinator/students/${issue.student.id}`}>Open full student file</Link>
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldAlert className="h-4 w-4 text-muted-foreground" /> Not permitted here
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs leading-5 text-muted-foreground">
              Official grades, GPA, fee status and identity are never edited from an issue. Use the audited correction
              workflow (faculty request → academic authority decision) for those.
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">The issue</CardTitle>
              <CardDescription>
                Raised {issue.createdAt.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })} by{" "}
                {issue.student.name}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-sm leading-6 whitespace-pre-wrap">{issue.details}</p>
            </CardContent>
          </Card>

          {closed ? (
            <Card className="border-l-4 border-l-[#155724]">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <CheckCircle2 className="h-4 w-4 text-[#155724]" /> Closed
                </CardTitle>
              </CardHeader>
              <CardContent className="text-sm">
                <p className="whitespace-pre-wrap">{issue.resolution ?? "No resolution note was recorded."}</p>
                <p className="mt-2 text-xs text-muted-foreground">
                  {issue.decidedAt ? issue.decidedAt.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : ""}
                </p>
              </CardContent>
            </Card>
          ) : (
            <>
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Update the status</CardTitle>
                  <CardDescription>Resolving or rejecting requires a short message for the student.</CardDescription>
                </CardHeader>
                <CardContent>
                  <form action={decideIssueAction} className="space-y-3">
                    <input type="hidden" name="issueId" value={issue.id} />
                    <div className="grid gap-3 sm:grid-cols-[220px_minmax(0,1fr)]">
                      <div className="space-y-1.5">
                        <Label htmlFor="status">New status</Label>
                        <select
                          id="status"
                          name="status"
                          defaultValue={issue.status === "SUBMITTED" ? "UNDER_REVIEW" : "RESOLVED"}
                          className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                        >
                          {ISSUE_STATUSES.filter((s) => s !== issue.status).map((s) => (
                            <option key={s} value={s}>
                              {ISSUE_STATUS_LABELS[s]}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="note">Message to the student</Label>
                        <Textarea id="note" name="note" rows={3} maxLength={1000} placeholder="What you found and what you did…" />
                      </div>
                    </div>
                    <SubmitButton pendingLabel="Saving…">Save status</SubmitButton>
                  </form>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <ClipboardEdit className="h-4 w-4" /> Correct the record
                  </CardTitle>
                  <CardDescription>
                    Correcting a field also resolves the issue and notifies the student. Section and semester only.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <form action={correctRecordAction} className="flex flex-wrap items-end gap-3">
                    <input type="hidden" name="issueId" value={issue.id} />
                    <div className="space-y-1.5">
                      <Label htmlFor="field">Field</Label>
                      <select
                        id="field"
                        name="field"
                        defaultValue={prefill ?? "section"}
                        className="h-9 rounded-md border border-input bg-transparent px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                      >
                        {CORRECTABLE_FIELDS.map((f) => (
                          <option key={f} value={f}>
                            {CORRECTABLE_FIELD_LABELS[f]}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="value">New value</Label>
                      <Input
                        id="value"
                        name="value"
                        required
                        defaultValue={prefill === "section" ? (profile?.section ?? "") : prefill === "semester" ? (profile?.semester ? String(profile.semester) : "") : ""}
                        placeholder={prefill === "semester" ? "3" : "B"}
                        className="w-40"
                      />
                    </div>
                    <SubmitButton pendingLabel="Applying…" variant="secondary">
                      Apply correction
                    </SubmitButton>
                  </form>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Add an internal note</CardTitle>
                  <CardDescription>The student sees it in the issue history.</CardDescription>
                </CardHeader>
                <CardContent>
                  <form action={coordinatorNoteAction} className="space-y-3">
                    <input type="hidden" name="issueId" value={issue.id} />
                    <Textarea name="note" rows={3} required maxLength={1000} placeholder="Checked the timetable — the section was indeed wrong." />
                    <SubmitButton pendingLabel="Saving…" variant="outline">
                      Add note
                    </SubmitButton>
                  </form>
                </CardContent>
              </Card>
            </>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <MessageSquare className="h-4 w-4" /> History
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="space-y-3">
                {issue.events.map((event) => (
                  <li key={event.id} className="border-l-2 border-border pl-3">
                    <p className="text-[13px] font-medium">
                      {event.toStatus ? `${event.fromStatus ?? "—"} → ${event.toStatus}` : event.kind === "CORRECTION" ? "Correction" : "Note"}
                      <span className="ml-2 text-xs font-normal text-muted-foreground">
                        {event.actor ? `${event.actor.name} (${event.actor.role.toLowerCase()})` : "system"} ·{" "}
                        {event.createdAt.toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" })}
                      </span>
                    </p>
                    {event.note ? <p className="mt-0.5 text-sm whitespace-pre-wrap text-muted-foreground">{event.note}</p> : null}
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="truncate text-right font-medium" title={value}>
        {value}
      </span>
    </div>
  );
}
