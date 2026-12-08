"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, BookOpen, Check, Clock3, Search, Users } from "lucide-react";
import { submitEnrollmentAction } from "@/app/(portal)/enrollment/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { CatalogCourse } from "@/server/services/enrollment";

const DAY_ORDER = ["MON", "TUE", "WED", "THU", "FRI", "SAT"];

function hhmm(min: number) {
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
}

/** Client-side mirror of the server rule, for instant feedback only. */
function localIssues(course: CatalogCourse, chosen: CatalogCourse[]): string[] {
  const out: string[] = [];
  if (course.enrolled) out.push("Already enrolled");
  for (const other of chosen) {
    if (other.classId === course.classId) continue;
    for (const a of course.days) {
      for (const b of other.days) {
        if (a.day !== b.day) continue;
        if (!(a.startMin < b.endMin && b.startMin < a.endMin)) continue;
        out.push(`Clashes with ${other.courseCode} on ${a.day} ${hhmm(Math.max(a.startMin, b.startMin))}–${hhmm(Math.min(a.endMin, b.endMin))}`);
      }
    }
  }
  return [...new Set(out)];
}

export function EnrollmentPicker({
  courses,
  activeCredits,
  creditLimit,
}: {
  courses: CatalogCourse[];
  activeCredits: number;
  creditLimit: number;
}) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [note, setNote] = useState("");

  const chosen = useMemo(() => courses.filter((c) => selected.includes(c.classId)), [courses, selected]);
  const chosenCredits = chosen.reduce((n, c) => n + (c.credits ?? 0), 0);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return courses;
    return courses.filter(
      (c) =>
        c.courseCode.toLowerCase().includes(q) ||
        c.title.toLowerCase().includes(q) ||
        (c.facultyName ?? "").toLowerCase().includes(q) ||
        c.days.some((d) => d.day.toLowerCase().includes(q) || (d.room ?? "").toLowerCase().includes(q)),
    );
  }, [courses, query]);

  function toggle(course: CatalogCourse) {
    setSelected((prev) => (prev.includes(course.classId) ? prev.filter((id) => id !== course.classId) : [...prev, course.classId]));
  }

  // Limit applies to the request itself, not to the credits already on record.
  const overLimit = chosenCredits > creditLimit;
  const anyInvalid = chosen.some((c) => localIssues(c, chosen).length > 0);
  const canSubmit = chosen.length > 0 && !overLimit && !anyInvalid;

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border bg-card px-4 py-3">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Selected</p>
          <p className="mt-1 text-lg font-semibold tabular-nums">{chosen.length} course{chosen.length === 1 ? "" : "s"}</p>
        </div>
        <div className="rounded-xl border bg-card px-4 py-3">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Credit hours</p>
          <p className={`mt-1 text-lg font-semibold tabular-nums ${overLimit ? "text-destructive" : ""}`}>
            {chosenCredits} <span className="text-sm font-normal text-muted-foreground">of {creditLimit} available</span>
          </p>
        </div>
        <div className="rounded-xl border bg-card px-4 py-3">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Already enrolled</p>
          <p className="mt-1 text-lg font-semibold tabular-nums">{activeCredits} <span className="text-sm font-normal text-muted-foreground">credits active</span></p>
        </div>
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by course code, title, faculty, day or room…"
          className="pl-9"
          aria-label="Search the course catalogue"
        />
      </div>

      <form action={submitEnrollmentAction} className="space-y-4">
        {selected.map((id) => (
          <input key={id} type="hidden" name="classIds" value={id} />
        ))}
        <input type="hidden" name="note" value={note} />

        <div className="grid gap-3 md:grid-cols-2">
          {filtered.map((course) => {
            const issues = localIssues(course, chosen);
            const isChosen = selected.includes(course.classId);
            return (
              <Card
                key={course.classId}
                className={`transition ${isChosen ? "border-primary ring-1 ring-primary/30" : ""} ${course.enrolled ? "opacity-70" : ""}`}
              >
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <CardTitle className="text-sm">
                        <span className="font-mono">{course.courseCode}</span> {course.title}
                      </CardTitle>
                      <CardDescription className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                        <span>Section {course.section}</span>
                        <span>{course.credits ?? "—"} credit{course.credits === 1 ? "" : "s"}</span>
                        {course.planSemester ? <span>Plan semester {course.planSemester}</span> : null}
                        <span className="inline-flex items-center gap-1">
                          <Users className="h-3 w-3" /> {course.facultyName ?? "Faculty TBA"}
                        </span>
                      </CardDescription>
                    </div>
                    {course.enrolled ? (
                      <Badge variant="outline" className="shrink-0 border-emerald-300 bg-emerald-50 text-emerald-700">
                        Enrolled
                      </Badge>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant={isChosen ? "default" : "outline"}
                        onClick={() => toggle(course)}
                        aria-pressed={isChosen}
                      >
                        {isChosen ? <Check className="h-3.5 w-3.5" /> : null}
                        {isChosen ? "Selected" : "Select"}
                      </Button>
                    )}
                  </div>
                </CardHeader>
                <CardContent className="space-y-2 pt-0">
                  <div className="flex flex-wrap gap-1.5">
                    {course.days.length === 0 ? (
                      <span className="text-xs text-muted-foreground">No scheduled slot yet</span>
                    ) : (
                      course.days
                        .slice()
                        .sort((a, b) => DAY_ORDER.indexOf(a.day) - DAY_ORDER.indexOf(b.day) || a.startMin - b.startMin)
                        .map((d, i) => (
                          <Badge key={i} variant="outline" className="font-mono text-[11px]">
                            {d.day} {hhmm(d.startMin)}–{hhmm(d.endMin)}
                            {d.room ? ` · ${d.room}` : ""}
                          </Badge>
                        ))
                    )}
                  </div>
                  {course.prerequisites.length > 0 ? (
                    <p className="text-xs text-muted-foreground">
                      <BookOpen className="mr-1 inline h-3 w-3" />
                      Prerequisite: {course.prerequisites.join(", ")}
                    </p>
                  ) : null}
                  {issues.length > 0 ? (
                    <p className="flex items-start gap-1.5 text-xs text-destructive">
                      <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                      {issues.join("; ")}
                    </p>
                  ) : null}
                  {course.seats === null ? null : <p className="text-xs text-muted-foreground">Seats: {course.seats}</p>}
                </CardContent>
              </Card>
            );
          })}
        </div>

        {filtered.length === 0 ? (
          <p className="rounded-xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
            No course matches &ldquo;{query}&rdquo;.
          </p>
        ) : null}

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Submit for approval</CardTitle>
            <CardDescription className="text-xs">
              Your Course Coordinator reviews the request. Approved courses appear on your timetable immediately.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Optional note for the coordinator (e.g. why you need this course)"
              rows={2}
              maxLength={400}
            />
            {overLimit ? (
              <p className="text-xs text-destructive">
                {chosenCredits} credit hours exceeds the {creditLimit}-credit limit for a single request.
              </p>
            ) : null}
            {chosen.length > 0 ? (
              <p className="text-xs text-muted-foreground">
                Requesting: {chosen.map((c) => c.courseCode).join(", ")} ({chosenCredits} credits)
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">Select at least one course above.</p>
            )}
            <Button type="submit" disabled={!canSubmit}>
              <Clock3 className="h-4 w-4" />
              Submit enrollment request
            </Button>
            {!canSubmit && chosen.length > 0 ? (
              <p className="text-xs text-muted-foreground">Resolve the highlighted conflicts to continue.</p>
            ) : null}
          </CardContent>
        </Card>
      </form>
    </div>
  );
}
