import { AlertTriangle, CheckCircle2, ClipboardList, Clock3, XCircle } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { listEnrollmentRequests } from "@/server/services/enrollment";
import { decideEnrollmentAction } from "./actions";
import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { EmptyState } from "@/components/empty-state";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

/**
 * Enrollment Queue (Course Coordinator) — every student request with the
 * selection, submission date and decision controls. Approving writes the real
 * Enrollment rows, which is what makes the courses appear on the student's
 * timetable and exam pages.
 */

export const dynamic = "force-dynamic";

export default async function CoordinatorEnrollmentPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; decided?: string }>;
}) {
  const user = await requireUser();
  const { error, decided } = await searchParams;

  let requests: Awaited<ReturnType<typeof listEnrollmentRequests>> = [];
  let denied = false;
  try {
    requests = await listEnrollmentRequests(user);
  } catch {
    denied = true;
  }

  if (denied) {
    return (
      <>
        <PageHeader icon={ClipboardList} title="Enrollment Queue" description="Course enrollment requests." />
        <EmptyState
          icon={ClipboardList}
          title="Not available for your role"
          description="Only a Course Coordinator or Administrator can review enrollment requests."
        />
      </>
    );
  }

  const pending = requests.filter((r) => r.status === "PENDING");
  const approved = requests.filter((r) => r.status === "APPROVED");
  const rejected = requests.filter((r) => r.status === "REJECTED");

  return (
    <>
      <PageHeader
        icon={ClipboardList}
        title="Enrollment Queue"
        description="Review student course requests. Approving adds the courses to the student's timetable immediately."
      />

      {decided ? (
        <Alert className="mb-5 border-emerald-300 bg-emerald-50">
          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          <AlertTitle>Decision saved</AlertTitle>
          <AlertDescription>
            {decided === "approved"
              ? "The courses are now enrolled and the student has been notified."
              : "The student has been notified with your reason."}
          </AlertDescription>
        </Alert>
      ) : null}

      {error ? (
        <Alert variant="destructive" className="mb-5">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>That action was refused</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <StatCard label="Awaiting review" value={pending.length} hint="needs a decision" icon={Clock3} />
        <StatCard label="Approved" value={approved.length} hint="enrolled" icon={CheckCircle2} />
        <StatCard label="Rejected" value={rejected.length} hint="with a reason" icon={XCircle} />
      </div>

      {requests.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title="No enrollment requests yet"
          description="When a student submits a course request it appears here with their selection and submission date."
        />
      ) : (
        <Card>
          <CardContent className="pt-6">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Student</TableHead>
                  <TableHead>Requested courses</TableHead>
                  <TableHead>Submitted</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Decision</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {requests.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell>
                      <p className="text-sm font-medium">{r.student.name}</p>
                      <p className="font-mono text-xs text-muted-foreground">{r.student.registrationNo ?? r.student.email}</p>
                      <p className="text-xs text-muted-foreground">
                        {r.student.studentProfile?.program ?? r.student.department ?? "—"}
                        {r.student.studentProfile?.semester ? ` · Sem ${r.student.studentProfile.semester}` : ""}
                        {r.student.studentProfile?.section ? ` · Sec ${r.student.studentProfile.section}` : ""}
                      </p>
                    </TableCell>
                    <TableCell>
                      <ul className="space-y-0.5">
                        {r.items.map((i) => (
                          <li key={i.id} className="text-xs">
                            <span className="font-mono">{i.class.courseCode}</span> {i.class.title}
                            {i.credits ? <span className="text-muted-foreground"> · {i.credits} cr</span> : null}
                          </li>
                        ))}
                      </ul>
                      {r.note ? <p className="mt-1 text-xs text-muted-foreground">&ldquo;{r.note}&rdquo;</p> : null}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs tabular-nums">
                      {r.createdAt.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant="outline"
                        className={
                          r.status === "APPROVED"
                            ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                            : r.status === "REJECTED"
                              ? "border-destructive/30 bg-destructive/10 text-destructive"
                              : "border-amber-300 bg-amber-50 text-amber-800"
                        }
                      >
                        {r.status}
                      </Badge>
                      {r.decidedBy ? (
                        <p className="mt-1 text-xs text-muted-foreground">by {r.decidedBy.name}</p>
                      ) : null}
                      {r.reviewNote ? (
                        <p className="mt-1 max-w-[200px] text-xs text-muted-foreground">Reason: {r.reviewNote}</p>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-right align-top">
                      {r.status === "PENDING" ? (
                        <div className="flex flex-col items-end gap-2">
                          <form action={decideEnrollmentAction}>
                            <input type="hidden" name="requestId" value={r.id} />
                            <input type="hidden" name="decision" value="APPROVED" />
                            <Button type="submit" size="sm">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Approve
                            </Button>
                          </form>
                          <form action={decideEnrollmentAction} className="flex flex-col items-end gap-1">
                            <input type="hidden" name="requestId" value={r.id} />
                            <input type="hidden" name="decision" value="REJECTED" />
                            <Input
                              name="reviewNote"
                              required
                              placeholder="Reason (required)"
                              className="h-8 w-[190px] text-xs"
                              aria-label="Rejection reason"
                            />
                            <Button type="submit" size="sm" variant="outline">
                              <XCircle className="h-3.5 w-3.5" />
                              Reject
                            </Button>
                          </form>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </>
  );
}
