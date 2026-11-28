import Link from "next/link";
import { redirect } from "next/navigation";
import { CheckCircle2, Clock3, LifeBuoy, Plus } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { listIssues, myIssueSummary } from "@/server/services/issues";
import { ISSUE_KIND_LABELS, ISSUE_STATUS_LABELS } from "@/lib/issue-policy";
import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { EmptyState } from "@/components/empty-state";
import { StatusBadge } from "@/components/status-badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

/**
 * My Issues (demo phase 3) — the student's academic/administrative requests and
 * their live status. Each one is routed to the student's own Course
 * Coordinator, who resolves it with a written outcome.
 */

export const dynamic = "force-dynamic";

export default async function MyIssuesPage() {
  const user = await requireUser();
  if (user.role !== "STUDENT") {
    redirect(user.role === "COORDINATOR" || user.role === "ADMIN" ? "/coordinator/issues" : "/dashboard");
  }

  const [{ rows }, summary] = await Promise.all([listIssues(user, { limit: 50 }), myIssueSummary(user)]);
  const resolved = rows.filter((r) => r.status === "RESOLVED").length;
  const open = rows.length - resolved - rows.filter((r) => r.status === "REJECTED").length;

  return (
    <>
      <PageHeader
        icon={LifeBuoy}
        breadcrumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "My Issues" }]}
        title="My issues & requests"
        description="Raise an academic or administrative problem and follow it to a resolution. Your Course Coordinator reviews it with your record in front of them."
        actions={
          <Button asChild>
            <Link href="/issues/new">
              <Plus className="h-4 w-4" /> Raise an issue
            </Link>
          </Button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="Open" value={open} hint="Waiting or in review" icon={Clock3} tone="warning" />
        <StatCard label="Resolved" value={resolved} hint="Closed by your coordinator" icon={CheckCircle2} tone="success" />
        <StatCard label="Total raised" value={rows.length} hint="All time" icon={LifeBuoy} />
      </div>

      <Card>
        <CardContent className="p-0">
          {rows.length === 0 ? (
            <EmptyState
              icon={LifeBuoy}
              title="No issues raised yet"
              description="Wrong section, timetable clash, a missing result — raise it here and your coordinator will see it with your record attached."
              action={
                <Button asChild>
                  <Link href="/issues/new">Raise your first issue</Link>
                </Button>
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Reference</TableHead>
                    <TableHead>Issue</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Updated</TableHead>
                    <TableHead className="text-right">Open</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((issue) => (
                    <TableRow key={issue.id}>
                      <TableCell className="font-mono text-xs">{issue.reference}</TableCell>
                      <TableCell className="max-w-[320px]">
                        <Link href={`/issues/${issue.id}`} className="font-medium text-primary hover:underline">
                          {issue.title}
                        </Link>
                        {issue.courseClass ? (
                          <span className="block text-xs text-muted-foreground">
                            {issue.courseClass.courseCode} · section {issue.courseClass.section}
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-xs">{ISSUE_KIND_LABELS[issue.kind]}</TableCell>
                      <TableCell>
                        <StatusBadge status={issue.status} />
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {issue.updatedAt.toLocaleDateString(undefined, { day: "numeric", month: "short" })}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button asChild size="sm" variant="ghost">
                          <Link href={`/issues/${issue.id}`}>View</Link>
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {summary.open > 0 ? (
        <Alert variant="info">
          <AlertTitle>{summary.open} issue{summary.open === 1 ? "" : "s"} still with your coordinator</AlertTitle>
          <AlertDescription>You get a notification the moment the status changes or a resolution is written.</AlertDescription>
        </Alert>
      ) : null}

      <p className="text-xs text-muted-foreground">
        Statuses: {Object.values(ISSUE_STATUS_LABELS).join(" · ")}. Official grades, GPA and fee status are never changed
        from an issue — those follow the audited correction workflow with the academic authority.
      </p>
    </>
  );
}
