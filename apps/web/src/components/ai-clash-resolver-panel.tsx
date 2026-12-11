"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Route,
  Sparkles,
  TriangleAlert,
  Wand2,
} from "lucide-react";
import type { AiClashAnalysis, AiClashOption, AutoResolveResult } from "@/server/services/ai-clash-resolver";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { cn } from "cn";
import {
  analyzeClashesAiAction,
  applyAiResolutionAction,
  autoResolveAllClashesAction,
} from "@/app/(portal)/coordinator/clashes/actions";

const ACTION_LABEL: Record<AiClashOption["type"], string> = {
  RESCHEDULE_SLOT: "Timetable Change",
  RESCHEDULE_EXAM: "Exam Change",
  REASSIGN_STUDENT_COURSE: "Reassign Student Course",
};

const ACTION_ICON = {
  RESCHEDULE_SLOT: CalendarClock,
  RESCHEDULE_EXAM: CalendarClock,
  REASSIGN_STUDENT_COURSE: Route,
} as const;

type Busy = "analyze" | "auto" | null;

export function AiClashResolverPanel() {
  const router = useRouter();
  const [analysis, setAnalysis] = useState<AiClashAnalysis | null>(null);
  const [autoResult, setAutoResult] = useState<AutoResolveResult | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [applying, setApplying] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  async function runAnalysis() {
    setBusy("analyze");
    setMessage(null);
    try {
      const result = await analyzeClashesAiAction();
      setAnalysis(result);
    } catch {
      setMessage({ tone: "error", text: "The AI analysis could not run. Please try again." });
    } finally {
      setBusy(null);
    }
  }

  async function runAutoResolve() {
    setBusy("auto");
    setMessage(null);
    try {
      const result = await autoResolveAllClashesAction();
      setAutoResult(result);
      setMessage({ tone: "success", text: result.aiSummary });
      router.refresh();
      // The queue changed underneath the last analysis; refresh it.
      if (analysis) {
        const refreshed = await analyzeClashesAiAction();
        setAnalysis(refreshed);
      }
    } catch {
      setMessage({ tone: "error", text: "Automatic resolution could not run. Please try again." });
    } finally {
      setBusy(null);
    }
  }

  async function applyFix(option: AiClashOption) {
    setApplying(option.id);
    setMessage(null);
    try {
      const result = await applyAiResolutionAction(option);
      if (!result.ok) {
        setMessage({ tone: "error", text: result.error });
        return;
      }
      setMessage({ tone: "success", text: result.message });
      setAnalysis((current) =>
        current
          ? {
              ...current,
              options: current.options.filter((o) => o.id !== option.id),
              activeClashCount: Math.max(0, current.activeClashCount - result.affectedCount),
            }
          : current,
      );
      router.refresh();
    } catch {
      setMessage({ tone: "error", text: "That fix could not be applied. Please try again." });
    } finally {
      setApplying(null);
    }
  }

  return (
    <section aria-label="AI clash resolver" className="space-y-4">
      <div className="rounded-xl border border-border bg-card p-5 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="flex items-center gap-2 font-heading text-base font-semibold">
              <Sparkles className="size-4 text-primary" />
              AI Clash Resolver
            </h2>
            <p className="max-w-2xl text-sm text-muted-foreground">
              Every fix is simulated against the full timetable before it is offered, so the AI can only
              recommend moves that remove a clash and introduce none.
            </p>
          </div>
          {analysis ? (
            <Badge variant={analysis.mode === "live" ? "default" : "outline"}>
              {analysis.mode === "live"
                ? `AI live · ${analysis.provider}`
                : "Deterministic fallback"}
            </Badge>
          ) : null}
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <Button onClick={runAnalysis} disabled={busy !== null}>
            {busy === "analyze" ? <Loader2 className="animate-spin" /> : <Sparkles />}
            {busy === "analyze" ? "Analysing…" : "Analyze Clashes with AI"}
          </Button>
          <Button variant="outline-primary" onClick={runAutoResolve} disabled={busy !== null}>
            {busy === "auto" ? <Loader2 className="animate-spin" /> : <Wand2 />}
            {busy === "auto" ? "Resolving…" : "AI Auto-Resolve All"}
          </Button>
          {analysis ? (
            <Button variant="ghost" onClick={runAnalysis} disabled={busy !== null}>
              <RefreshCw />
              Re-analyze
            </Button>
          ) : null}
        </div>

        {message ? (
          <Alert variant={message.tone === "success" ? "success" : "destructive"} className="mt-4">
            <AlertTitle>{message.tone === "success" ? "Resolver update" : "Resolver could not finish"}</AlertTitle>
            <AlertDescription>{message.text}</AlertDescription>
          </Alert>
        ) : null}

        {autoResult ? (
          <div className="mt-4 rounded-lg border border-border bg-muted/30 p-4">
            <p className="text-sm font-medium">
              Auto-resolve finished · {autoResult.resolved.length} change
              {autoResult.resolved.length === 1 ? "" : "s"} applied · {autoResult.remainingCount} remaining
            </p>
            {autoResult.resolved.length > 0 ? (
              <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
                {autoResult.resolved.map((entry, index) => (
                  <li key={`${entry.clashLabel}-${index}`} className="flex gap-2">
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
                    <span>
                      <span className="font-medium text-foreground">{entry.actionSummary}</span>
                      <span className="block text-xs">{entry.clashLabel}</span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}

        {analysis ? (
          <div className="mt-4 grid gap-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <div className="rounded-lg border border-border bg-background p-4">
              <h3 className="text-sm font-semibold">What the resolver sees</h3>
              <p className="mt-1 text-sm text-muted-foreground">{analysis.summary}</p>
              <dl className="mt-3 grid grid-cols-2 gap-2 text-xs text-muted-foreground">
                <div className="rounded-md bg-muted/50 px-3 py-2">
                  <dt>Active clashes</dt>
                  <dd className="mt-0.5 text-base font-semibold text-foreground">{analysis.activeClashCount}</dd>
                </div>
                <div className="rounded-md bg-muted/50 px-3 py-2">
                  <dt>Open reports</dt>
                  <dd className="mt-0.5 text-base font-semibold text-foreground">{analysis.openReportCount}</dd>
                </div>
              </dl>
              {analysis.rootCauses.length > 0 ? (
                <div className="mt-3">
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Root causes</h4>
                  <ul className="mt-1.5 space-y-1 text-sm">
                    {analysis.rootCauses.map((cause) => (
                      <li key={cause} className="flex gap-2">
                        <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" />
                        <span>{cause}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>

            <div className="rounded-lg border border-border bg-background p-4">
              <h3 className="text-sm font-semibold">Proactive schedule risks</h3>
              {analysis.proactiveRisks.length === 0 ? (
                <p className="mt-2 text-sm text-muted-foreground">
                  No elective-vs-enrolled overlaps or tight gaps were found.
                </p>
              ) : (
                <ul className="mt-2 space-y-1.5 text-sm text-muted-foreground">
                  {analysis.proactiveRisks.map((risk) => (
                    <li key={risk} className="flex gap-2">
                      <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-warning" />
                      <span>{risk}</span>
                    </li>
                  ))}
                </ul>
              )}
              {analysis.suggestions.length > 0 ? (
                <div className="mt-4 border-t border-border pt-3">
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Recommendations
                  </h4>
                  <ul className="mt-1.5 space-y-1 text-sm">
                    {analysis.suggestions.map((suggestion) => (
                      <li key={suggestion} className="flex gap-2">
                        <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
                        <span>{suggestion}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          </div>
        ) : (
          <p className="mt-4 text-sm text-muted-foreground">
            Run an analysis to see verified fixes for room, lab, faculty, cohort, exam and student-reported
            clashes. The deterministic checks run even if the AI provider is offline.
          </p>
        )}
      </div>

      {analysis ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">
              Proposed fixes{" "}
              <span className="font-normal text-muted-foreground">({analysis.options.length})</span>
            </h3>
            <p className="text-xs text-muted-foreground">
              Apply one at a time; the schedule is re-checked on every click.
            </p>
          </div>

          {analysis.options.length === 0 ? (
            <div className="rounded-xl border border-success/30 bg-success/10 p-5">
              <p className="flex items-center gap-2 text-sm font-medium">
                <CheckCircle2 className="size-4 text-success" />
                No verified fix is needed right now.
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                Either the timetable is clean, or the remaining reports need a manual decision.
              </p>
            </div>
          ) : (
            <div className="grid gap-3 xl:grid-cols-2">
              {analysis.options.map((option) => {
                const Icon = ACTION_ICON[option.type];
                const recommended = analysis.recommendedOptionId === option.id;
                return (
                  <article
                    key={option.id}
                    className={cn(
                      "rounded-xl border border-border bg-card p-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)]",
                      recommended && "ring-2 ring-primary/35",
                    )}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="secondary">
                        <Icon />
                        {ACTION_LABEL[option.type]}
                      </Badge>
                      {recommended ? <Badge variant="outline">Recommended</Badge> : null}
                      {option.studentName ? (
                        <span className="text-xs text-muted-foreground">{option.studentName}</span>
                      ) : null}
                    </div>

                    <div className="mt-3 grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-lg bg-muted/45 p-3 text-sm">
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Before</p>
                        <p className="mt-0.5 font-medium text-muted-foreground line-through">{option.before}</p>
                      </div>
                      <ArrowRight className="size-4 text-muted-foreground" />
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">After</p>
                        <p className="mt-0.5 font-medium">{option.after}</p>
                      </div>
                    </div>

                    <p className="mt-3 text-sm text-muted-foreground">{option.rationale}</p>
                    {option.clashLabel ? (
                      <p className="mt-1 text-xs text-muted-foreground">Resolves: {option.clashLabel}</p>
                    ) : null}

                    <div className="mt-3 flex items-center justify-between gap-3">
                      <span className="text-xs text-muted-foreground">
                        {option.type === "REASSIGN_STUDENT_COURSE"
                          ? "Drops the source enrollment and activates the target section."
                          : "Saves the slot/exam, revision history, audit and notifications."}
                      </span>
                      <Button size="sm" onClick={() => applyFix(option)} disabled={applying !== null || busy !== null}>
                        {applying === option.id ? <Loader2 className="animate-spin" /> : <CheckCircle2 />}
                        {applying === option.id ? "Applying…" : "Apply Fix"}
                      </Button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}
