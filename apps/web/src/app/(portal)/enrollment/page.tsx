import Link from "next/link";
import { AlertTriangle, CheckCircle2, ClipboardList, Clock3, Trash2, XCircle } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getEnrollmentCatalog, listMyEnrollmentRequests, MAX_CREDITS_PER_REQUEST } from "@/server/services/enrollment";
import { EnrollmentPicker } from "@/components/enrollment-picker";
import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { EmptyState } from "@/components/empty-state";
import { ConfirmAction } from "@/components/confirm-action";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { deleteEnrollmentRequestAction } from "./actions";

/**
 * Course Enrollment (student) — the catalogue, the selection, and the status of
 * every request already submitted. Validation and authorisation live in the
 * service; this page only renders and collects the selection.
 */

export const dynamic = "force-dynamic";

const STATUS_META: Record<string, { label: string; className: string; Icon: typeof Clock3 }> = {
  PENDING: { label: "Pending review", className: "border-amber-300 bg-amber-50 text-amber-800", Icon: Clock3 },
  APPROVED: { label: "Approved", className: "border-emerald-300 bg-emerald-50 text-emerald-700", Icon: CheckCircle2 },
  REJECTED: { label: "Rejected", className: "border-destructive/30 bg-destructive/10 text-destructive", Icon: XCircle },
};

export default async function EnrollmentPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; submitted?: string; cancelled?: string }>;
}) {
  const user = await requireUser();
  const { error, submitted, cancelled } = await searchParams;

  if (user.role !== "STUDENT") {
    return (
      <>
        <PageHeader icon={ClipboardList} title="Course Enrollment" description="Student course enrollment." />
        <EmptyState
          icon={ClipboardList}
          title="This page is for students"
          description="Course enrollment requests are raised by students and reviewed by the Course Coordinator."
        />
      </>
    );
  }

  const [catalog, requests] = await Promise.all([getEnrollmentCatalog(user), listMyEnrollmentRequests(user)]);
  const pending = requests.find((r) => r.status === "PENDING");

  return (
    <>
      <PageHeader
        icon={ClipboardList}
        title="Course Enrollment"
        description={`Request courses for ${catalog.student.program ?? "your programme"}${catalog.term ? ` · ${catalog.term}` : ""} — your coordinator approves them before they appear on your timetable.`}
      />

      {submitted ? (
        <Alert className="mb-5 border-emerald-300 bg-emerald-50">
          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          <AlertTitle>Request submitted</AlertTitle>
          <AlertDescription>
            Your Course Coordinator has been notified. You can follow the decision below or on this page.
          </AlertDescription>
        </Alert>
      ) : null}

      {cancelled ? (
        <Alert className="mb-5 border-emerald-300 bg-emerald-50">
          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          <AlertTitle>Request cancelled</AlertTitle>
          <AlertDescription>The pending request and its course selections were removed.</AlertDescription>
        </Alert>
      ) : null}

      {error ? (
        <Alert variant="destructive" className="mb-5">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>That action could not be completed</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <div className="mb-5 grid gap-3 sm:grid-cols-4">
        <StatCard label="Enrolled courses" value={catalog.enrolledCount} hint="on your record" icon={ClipboardList} />
        <StatCard label="Active credits" value={catalog.activeCredits} hint={`limit ${MAX_CREDITS_PER_REQUEST} per request`} icon={Clock3} />
        <StatCard label="Available courses" value={catalog.courses.length} hint="in your department" icon={ClipboardList} />
        <StatCard label="Pending request" value={pending ? pending.items.length : 0} hint={pending ? "awaiting decision" : "none"} icon={Clock3} />
      </div>

      {pending ? (
        <Alert className="mb-5 border-amber-300 bg-amber-50">
          <Clock3 className="h-4 w-4 text-amber-700" />
          <AlertTitle>You already have a request under review</AlertTitle>
          <AlertDescription>
            {pending.items.map((i) => i.class.courseCode).join(", ")} — submitted{" "}
            {pending.createdAt.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}. Wait for the
            coordinator&apos;s decision before submitting another.
          </AlertDescription>
        </Alert>
      ) : null}

      <EnrollmentPicker
        courses={catalog.courses}
        activeCredits={catalog.activeCredits}
        creditLimit={MAX_CREDITS_PER_REQUEST}
      />

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-sm">My requests</CardTitle>
          <CardDescription className="text-xs">Every request you have submitted and its decision.</CardDescription>
        </CardHeader>
        <CardContent>
          {requests.length === 0 ? (
            <p className="text-sm text-muted-foreground">No requests yet — select courses above to raise your first one.</p>
          ) : (
            <ul className="space-y-3">
              {requests.map((r) => {
                const meta = STATUS_META[r.status] ?? STATUS_META.PENDING;
                const Icon = meta.Icon;
                return (
                  <li key={r.id} className="rounded-xl border px-4 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-sm">
                        <Icon className="h-4 w-4 text-muted-foreground" />
                        <span className="font-medium">{r.items.map((i) => `${i.class.courseCode} ${i.class.title}`).join(", ")}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline" className={meta.className}>
                          {meta.label}
                        </Badge>
                        {r.status === "PENDING" ? (
                          <ConfirmAction
                            action={deleteEnrollmentRequestAction}
                            values={{ id: r.id }}
                            title="Cancel this enrollment request?"
                            description="The pending request and its course selections are removed permanently. You can submit a new request afterwards."
                            confirmLabel="Cancel request"
                            variant="destructive"
                            trigger={
                              <Button variant="ghost" size="sm" className="h-7 text-destructive hover:text-destructive">
                                <Trash2 className="h-3.5 w-3.5" />
                                Cancel
                              </Button>
                            }
                          />
                        ) : null}
                      </div>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Submitted {r.createdAt.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
                      {r.decidedAt ? ` · decided ${r.decidedAt.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}` : ""}
                      {r.decidedBy ? ` by ${r.decidedBy.name}` : ""}
                    </p>
                    {r.note ? <p className="mt-1 text-xs text-muted-foreground">Your note: {r.note}</p> : null}
                    {r.reviewNote ? (
                      <p className="mt-1 text-xs">
                        <span className="font-medium">Coordinator:</span> {r.reviewNote}
                      </p>
                    ) : null}
                    {r.status === "APPROVED" ? (
                      <p className="mt-1 text-xs">
                        Now on your{" "}
                        <Link href="/timetable" className="text-primary hover:underline">
                          timetable
                        </Link>
                        .{" "}
                      </p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </>
  );
}
