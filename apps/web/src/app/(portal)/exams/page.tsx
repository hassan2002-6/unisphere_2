import { AlertTriangle, CalendarClock, CircleAlert, CircleCheck, Download, Flag, IdCard } from "lucide-react";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getScheduleData, minToLabel } from "@/server/services/schedule";
import { getEligibility, missingPrerequisites } from "@/server/services/admit-cards";
import { ClashBadge } from "@/components/clash-badge";
import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import type { ClashKind } from "@/server/clash";

export const dynamic = "force-dynamic";

const EXAM_CLASH_KINDS: ClashKind[] = ["exam-vs-class", "exam-hall", "exam-cohort"];

function daysUntil(date: Date): number {
  const ms = date.getTime() - Date.now();
  return Math.ceil(ms / (1000 * 60 * 60 * 24));
}

export default async function ExamsPage() {
  const user = await requireUser();

  let data: Awaited<ReturnType<typeof getScheduleData>> | null = null;
  try {
    data = await getScheduleData(user);
  } catch (error) {
    console.error("exams load failed:", error);
    data = null;
  }

  const scope = user.role === "STUDENT" ? "your section" : "your scope";
  if (!data) {
    return (
      <>
        <PageHeader icon={CalendarClock} title="Exam Schedule" description={`Final examination dates for ${scope}.`} />
        <Alert variant="destructive">
          <AlertTitle>Exams unavailable</AlertTitle>
          <AlertDescription>The database did not answer — check the Neon project and DATABASE_URL.</AlertDescription>
        </Alert>
      </>
    );
  }

  // Admit-card eligibility for the signed-in student (spec §10). Loaded in
  // isolation so a failure there can never take down the exam schedule.
  let admitCard: Awaited<ReturnType<typeof getEligibility>> | null = null;
  if (user.role === "STUDENT") {
    try {
      admitCard = await getEligibility(user, user.id);
    } catch (error) {
      console.error("admit-card check failed:", error);
    }
  }
  const admitMissing = admitCard ? missingPrerequisites(admitCard.checks) : [];
  const admitNotes = admitCard ? admitCard.checks.filter((c) => c.soft) : [];

  const examRows = data.classes
    .flatMap((c) => c.exams.map((e) => ({ exam: e, cls: c })))
    .sort((a, b) => a.exam.date.getTime() - b.exam.date.getTime() || a.exam.startMin - b.exam.startMin);

  // Map exam id → the clashes themselves (not just their kind), so the table can
  // explain "CS-301 exam on 15 Dec 09:00–11:00 overlaps CS-302 (A) TUE 09:00–11:00"
  // instead of showing a bare "Exam vs class" badge.
  const examIds = new Set(data.exams.map((e) => e.id));
  const examClashes = new Map<string, { kind: ClashKind; detail: string; other: string }[]>();
  for (const c of data.clashes) {
    if (!EXAM_CLASH_KINDS.includes(c.kind)) continue;
    const examId = examIds.has(c.a.id) ? c.a.id : c.b.id;
    const other = examId === c.a.id ? c.b.label : c.a.label;
    const list = examClashes.get(examId) ?? [];
    // One conflict can fire on several weekdays (an exam day catches every class
    // taught that weekday). Keep the first explanation per conflicting class so
    // the table reads as a list of classes, not a wall of repeated badges.
    if (!list.some((x) => x.other === other && x.kind === c.kind)) {
      list.push({ kind: c.kind, detail: c.detail, other });
      examClashes.set(examId, list);
    }
  }
  const upcoming = examRows.filter(({ exam }) => exam.date.getTime() >= Date.now() - 12 * 60 * 60 * 1000);
  const next = upcoming[0];
  const flagged = examRows.filter(({ exam }) => (examClashes.get(exam.id) ?? []).length > 0).length;

  return (
    <>
      <PageHeader
        icon={CalendarClock}
        title="Exam Schedule"
        description={`Final examination dates for ${scope}, ordered by date. Clash flags resolve from the live timetable.`}
        actions={
          user.role === "STUDENT" ? (
            <Button asChild variant="ghost" size="sm">
              <Link href="/clashes">
                <Flag className="h-4 w-4" />
                Report a clash
              </Link>
            </Button>
          ) : undefined
        }
      />

      {examRows.length > 0 ? (
        <section className="grid gap-4 sm:grid-cols-3">
          <StatCard
            label="Exams scheduled"
            value={examRows.length}
            hint={upcoming.length !== examRows.length ? `${examRows.length - upcoming.length} completed` : "All upcoming"}
            icon={CalendarClock}
            tone="primary"
          />
          <StatCard
            label="Next exam"
            value={next ? `${daysUntil(next.exam.date) <= 0 ? "today" : `in ${daysUntil(next.exam.date)}d`}` : "—"}
            hint={
              next
                ? `${next.cls.courseCode} · ${next.exam.date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" })}`
                : "Nothing scheduled"
            }
            icon={AlertTriangle}
            tone={next && daysUntil(next.exam.date) <= 7 ? "warning" : "info"}
          />
          <StatCard
            label="Exams clashing"
            value={flagged}
            hint={flagged ? "Needs the exam cell to adjust" : "Date sheet is clean"}
            icon={AlertTriangle}
            tone={flagged ? "danger" : "success"}
          />
        </section>
      ) : null}

      {admitCard ? (
        <Card className={admitCard.eligible ? "border-success/40" : "border-warning/40"}>
          <CardHeader className="py-3.5">
            <CardTitle className="flex flex-wrap items-center gap-2 text-sm font-semibold">
              <IdCard className="h-4 w-4 text-muted-foreground" />
              Admit card — {admitCard.rule.examLabel}
              {admitCard.eligible ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-success">
                  <CircleCheck className="h-3.5 w-3.5" /> Eligible
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-destructive">
                  <CircleAlert className="h-3.5 w-3.5" /> Not eligible yet
                </span>
              )}
            </CardTitle>
            <CardDescription>
              {admitCard.eligible
                ? "Your prerequisites are complete. The download is a watermarked internal preview — not an official university-issued admit card."
                : "Resolve the outstanding prerequisites below; the download becomes available as soon as they clear."}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3">
            {admitMissing.length > 0 ? (
              <ul className="grid gap-2">
                {admitMissing.map((c) => (
                  <li key={c.key} className="rounded-lg border border-border/70 bg-muted/20 px-3.5 py-2.5">
                    <p className="text-sm font-medium text-destructive">{c.label}</p>
                    <p className="text-xs text-muted-foreground">{c.detail}</p>
                    {c.key === "required_form" &&
                    admitCard?.requiredTemplate &&
                    admitCard.requiredTemplate.active &&
                    admitCard.requiredTemplate.audienceRole === user.role ? (
                      <Button asChild variant="outline" size="sm" className="mt-2">
                        <Link href={`/forms/new/${admitCard.requiredTemplate.key}`}>Open the form</Link>
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : null}
            {admitNotes.map((c) => (
              <p key={c.key} className="text-xs text-muted-foreground">
                Note: {c.detail}
              </p>
            ))}
            {admitCard.eligible ? (
              <Button asChild size="sm" className="w-fit">
                <Link href={`/api/admit-card/${user.id}`} prefetch={false}>
                  <Download className="h-4 w-4" />
                  Download admit card (preview)
                </Link>
              </Button>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {flagged > 0 ? (
        <Alert variant="warning">
          <AlertTitle>{flagged} exam{flagged === 1 ? "" : "s"} clash with other events</AlertTitle>
          <AlertDescription>
            Seats or timing overlap with a class or another exam. The examination cell resolves these before
            the date sheet is finalised.
          </AlertDescription>
        </Alert>
      ) : null}

      {examRows.length === 0 ? (
        <EmptyState
          icon={CalendarClock}
          title="No exams scheduled yet"
          description="The date sheet is published a few weeks before the exam period. Check back after the coordinator releases it."
        />
      ) : (
        <Card className="gap-0 overflow-hidden py-0">
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/50 hover:bg-muted/50">
                  <TableHead className="pl-5">Date</TableHead>
                  <TableHead>Course</TableHead>
                  <TableHead>Time</TableHead>
                  <TableHead>Hall</TableHead>
                  <TableHead className="pr-5">Flags</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {examRows.map(({ exam, cls }) => {
                  const flags = examClashes.get(exam.id) ?? [];
                  const d = daysUntil(exam.date);
                  return (
                    <TableRow key={exam.id} className={flags.length ? "clash" : undefined}>
                      <TableCell className="pl-5">
                        <div className="flex flex-col gap-1">
                          <span className="font-medium">
                            {exam.date.toLocaleDateString("en-GB", {
                              weekday: "short",
                              day: "2-digit",
                              month: "short",
                              year: "numeric",
                              timeZone: "UTC",
                            })}
                          </span>
                          <Badge
                            variant="outline"
                            className={
                              d < 0
                                ? "w-fit border-border bg-muted text-muted-foreground"
                                : d <= 7
                                  ? "w-fit border-warning/30 bg-warning/10 text-warning"
                                  : "w-fit border-border bg-muted/60 text-muted-foreground"
                            }
                          >
                            {d < 0 ? "done" : d === 0 ? "today" : `in ${d} days`}
                          </Badge>
                        </div>
                      </TableCell>
                      <TableCell>
                        <span className="font-mono text-xs text-muted-foreground">{cls.courseCode}</span>
                        {/* The exam's own title may repeat the code after the seed
                            correction ("CS-301 Data Structures…"), so it is stripped. */}
                        <span className="ml-2">{exam.courseTitle.replace(new RegExp(`^${cls.courseCode}\\s*`), "")}</span>
                        <p className="text-xs text-muted-foreground">Section {cls.section}</p>
                      </TableCell>
                      <TableCell className="font-mono text-xs tabular-nums">
                        {minToLabel(exam.startMin)}–{minToLabel(exam.endMin)}
                      </TableCell>
                      <TableCell>{exam.hall ?? "TBA"}</TableCell>
                      <TableCell className="min-w-[260px] space-y-1 pr-5">
                        {flags.length === 0 ? (
                          <span className="text-xs text-muted-foreground">—</span>
                        ) : (
                          flags.map((f, i) => (
                            <div key={i} className="space-y-0.5">
                              <ClashBadge kind={f.kind} />
                              <p className="max-w-[300px] whitespace-normal break-words text-[11px] leading-snug text-muted-foreground">
                                {f.detail}
                              </p>
                            </div>
                          ))
                        )}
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
  );
}
