import Link from "next/link";
import { CheckCircle2, Clock3, LifeBuoy, Search, UserRound, CircleAlert } from "lucide-react";
import { requireCapability } from "@/lib/auth";
import { issueOverview, listIssues } from "@/server/services/issues";
import { ISSUE_KIND_LABELS, ISSUE_STATUSES, ISSUE_STATUS_LABELS, type IssueStatus } from "@/lib/issue-policy";
import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { EmptyState } from "@/components/empty-state";
import { StatusBadge } from "@/components/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

/**
 * Coordinator issue desk (demo phase 3) — the live list of student issues with
 * the counts that matter during a demo: assigned students, pending, in review
 * and resolved. Filter by status; open one to review the record and resolve it.
 */

export const dynamic = "force-dynamic";

export default async function CoordinatorIssuesPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const user = await requireCapability("issues.manage");
  const { status } = await searchParams;
  const filter = (ISSUE_STATUSES as readonly string[]).includes(status ?? "") ? (status as IssueStatus) : undefined;

  const [overview, list] = await Promise.all([issueOverview(user), listIssues(user, { status: filter, limit: 100 })]);
  const counts = overview.byStatus;

  return (
    <>
      <PageHeader
        icon={LifeBuoy}
        breadcrumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Student Issues" }]}
        title="Student issues"
        description="Every academic or administrative problem raised by students in your scope — review it with the record in front of you, correct what is permitted, and close it with a written outcome."
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Assigned students" value={overview.studentCount} hint="In your scope" icon={UserRound} />
        <StatCard label="Pending" value={overview.pending} hint="Submitted · reviewing · waiting" icon={Clock3} tone="warning" />
        <StatCard label="Under review" value={counts.UNDER_REVIEW ?? 0} hint="Being handled now" icon={Search} tone="info" />
        <StatCard label="Resolved" value={counts.RESOLVED ?? 0} hint="Closed with an outcome" icon={CheckCircle2} tone="success" />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button asChild size="sm" variant={filter ? "ghost" : "secondary"}>
          <Link href="/coordinator/issues">All ({overview.total})</Link>
        </Button>
        {ISSUE_STATUSES.map((s) => (
          <Button key={s} asChild size="sm" variant={filter === s ? "secondary" : "ghost"}>
            <Link href={`/coordinator/issues?status=${s}`}>
              {ISSUE_STATUS_LABELS[s]} ({counts[s] ?? 0})
            </Link>
          </Button>
        ))}
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">
            {filter ? `${ISSUE_STATUS_LABELS[filter]} issues` : "All issues"} · {list.rows.length}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {list.rows.length === 0 ? (
            <EmptyState
              icon={CircleAlert}
              title={filter ? "Nothing in this state" : "No issues raised yet"}
              description="When a student raises an issue it appears here immediately, with a notification."
            />
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Reference</TableHead>
                    <TableHead>Student</TableHead>
                    <TableHead>Issue</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Updated</TableHead>
                    <TableHead className="text-right">Open</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {list.rows.map((issue) => (
                    <TableRow key={issue.id}>
                      <TableCell className="font-mono text-xs">{issue.reference}</TableCell>
                      <TableCell>
                        <span className="font-medium">{issue.student.name}</span>
                        <span className="block text-xs text-muted-foreground">
                          {issue.student.registrationNo ?? "—"} · {issue.student.department ?? "—"}
                        </span>
                      </TableCell>
                      <TableCell className="max-w-[300px]">
                        <Link href={`/coordinator/issues/${issue.id}`} className="font-medium text-primary hover:underline">
                          {issue.title}
                        </Link>
                        {issue.courseClass ? (
                          <span className="block text-xs text-muted-foreground">
                            {issue.courseClass.courseCode} · {issue.courseClass.section}
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-xs">
                        <Badge variant="outline">{ISSUE_KIND_LABELS[issue.kind]}</Badge>
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={issue.status} />
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {issue.updatedAt.toLocaleDateString(undefined, { day: "numeric", month: "short" })}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button asChild size="sm" variant="ghost">
                          <Link href={`/coordinator/issues/${issue.id}`}>Review</Link>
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

      <p className="text-xs text-muted-foreground">
        Grades, GPA, fee status and university identity cannot be changed from an issue — those follow the audited
        correction workflow with the academic authority. Section and semester corrections are permitted here.
      </p>
    </>
  );
}
