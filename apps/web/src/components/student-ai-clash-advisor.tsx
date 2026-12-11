"use client";

import { useState } from "react";
import {
  CheckCircle2,
  ClipboardCopy,
  ClipboardPenLine,
  Loader2,
  Sparkles,
  TriangleAlert,
  Wand2,
} from "lucide-react";
import type { StudentClashSuggestions } from "@/server/services/ai-clash-resolver";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { getStudentClashSuggestionsAction } from "@/app/(portal)/clashes/actions";

export function StudentAiClashAdvisor() {
  const [suggestions, setSuggestions] = useState<StudentClashSuggestions | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [prefilled, setPrefilled] = useState(false);

  async function run() {
    setBusy(true);
    setMessage(null);
    setCopied(false);
    setPrefilled(false);
    try {
      const result = await getStudentClashSuggestionsAction();
      setSuggestions(result);
    } catch {
      setMessage({ tone: "error", text: "The clash advisor could not run. Please try again." });
    } finally {
      setBusy(false);
    }
  }

  async function copyDraft() {
    if (!suggestions) return;
    try {
      await navigator.clipboard.writeText(suggestions.reportDraft);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setMessage({ tone: "error", text: "Copy failed — select the draft text below and copy it manually." });
    }
  }

  function prefillReport() {
    if (!suggestions) return;
    const field = document.getElementById("description") as HTMLTextAreaElement | null;
    if (!field) {
      setMessage({ tone: "error", text: "The report form is not on this page — copy the draft instead." });
      return;
    }
    field.value = suggestions.reportDraft;
    field.dispatchEvent(new Event("input", { bubbles: true }));
    field.focus();
    field.scrollIntoView({ behavior: "smooth", block: "center" });
    setPrefilled(true);
  }

  return (
    <section aria-label="Student AI clash advisor" className="space-y-4">
      <div className="rounded-xl border border-border bg-card p-5 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="flex items-center gap-2 font-heading text-base font-semibold">
              <Sparkles className="size-4 text-primary" />
              AI Clash Advisor
            </h2>
            <p className="max-w-2xl text-sm text-muted-foreground">
              Checks your enrolled classes, exams and current-term electives, then suggests safe sections and a
              ready-to-submit clash report.
            </p>
          </div>
          {suggestions ? (
            <Badge variant={suggestions.mode === "live" ? "default" : "outline"}>
              {suggestions.mode === "live" ? `AI live · ${suggestions.provider}` : "Deterministic fallback"}
            </Badge>
          ) : null}
        </div>

        <div className="mt-4">
          <Button onClick={run} disabled={busy}>
            {busy ? <Loader2 className="animate-spin" /> : <Wand2 />}
            {busy ? "Checking your schedule…" : "Get AI Clash Suggestions"}
          </Button>
        </div>

        {message ? (
          <Alert variant={message.tone === "success" ? "success" : "destructive"} className="mt-4">
            <AlertTitle>{message.tone === "success" ? "Advisor update" : "Advisor could not finish"}</AlertTitle>
            <AlertDescription>{message.text}</AlertDescription>
          </Alert>
        ) : null}

        {suggestions ? (
          <div className="mt-4 space-y-4">
            <div className="rounded-lg border border-border bg-background p-4">
              <p className="text-sm">{suggestions.summary}</p>
            </div>

            {suggestions.conflicts.length > 0 ? (
              <div className="rounded-lg border border-destructive/25 bg-destructive/5 p-4">
                <h3 className="flex items-center gap-2 text-sm font-semibold">
                  <TriangleAlert className="size-4 text-destructive" />
                  Detected clashes
                </h3>
                <ul className="mt-2 space-y-1.5 text-sm">
                  {suggestions.conflicts.map((conflict) => (
                    <li key={conflict} className="flex gap-2">
                      <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-destructive" />
                      <span>{conflict}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {suggestions.blockedElectives.length > 0 ? (
              <div className="rounded-lg border border-warning/30 bg-warning/10 p-4">
                <h3 className="text-sm font-semibold">Blocked current-term courses</h3>
                <ul className="mt-2 space-y-1.5 text-sm">
                  {suggestions.blockedElectives.map((blocked) => (
                    <li key={blocked} className="flex gap-2">
                      <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-warning" />
                      <span>{blocked}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {suggestions.alternatives.length > 0 ? (
              <div className="rounded-lg border border-border bg-background p-4">
                <h3 className="text-sm font-semibold">Non-clashing alternatives</h3>
                <ul className="mt-2 space-y-2 text-sm">
                  {suggestions.alternatives.map((alternative) => (
                    <li key={alternative.label} className="flex gap-2">
                      <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
                      <span>
                        <span className="font-medium">{alternative.label}</span>
                        <span className="block text-xs text-muted-foreground">{alternative.detail}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {suggestions.suggestions.length > 0 ? (
              <div className="rounded-lg border border-border bg-muted/30 p-4">
                <h3 className="text-sm font-semibold">What to do next</h3>
                <ul className="mt-2 space-y-1.5 text-sm text-muted-foreground">
                  {suggestions.suggestions.map((suggestion) => (
                    <li key={suggestion} className="flex gap-2">
                      <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" />
                      <span>{suggestion}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div className="rounded-lg border border-border bg-background p-4">
              <h3 className="text-sm font-semibold">Ready-to-submit report</h3>
              <p className="mt-2 whitespace-pre-wrap rounded-md bg-muted/45 p-3 text-sm">
                {suggestions.reportDraft}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={copyDraft}>
                  {copied ? <CheckCircle2 /> : <ClipboardCopy />}
                  {copied ? "Copied" : "Copy draft"}
                </Button>
                <Button size="sm" onClick={prefillReport}>
                  {prefilled ? <CheckCircle2 /> : <ClipboardPenLine />}
                  {prefilled ? "Added to report form" : "Use in report"}
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <p className="mt-4 text-sm text-muted-foreground">
            Get a read-only check of your own timetable. If a clash is real, prefill the report below and send it
            to the coordination office.
          </p>
        )}
      </div>
    </section>
  );
}
