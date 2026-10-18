"use client";

import { useMemo, useState } from "react";
import { Search, UserRound, X } from "lucide-react";
import type { DirectoryEntry } from "@/server/services/messages";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * §9 recipient picker — searchable multi-select with To and CC fields, chips
 * for the chosen people, and duplicate prevention (a person already in To
 * cannot be added to CC and vice versa). The server re-validates the whole
 * selection, so this component is convenience, not control.
 */

function Chip({ entry, onRemove }: { entry: DirectoryEntry; onRemove: () => void }) {
  return (
    <span className="inline-flex max-w-full items-center gap-1 rounded-md border border-border bg-secondary px-2 py-1 text-xs">
      <span className="truncate font-medium">{entry.name}</span>
      <span className="shrink-0 text-muted-foreground">· {entry.role === "FYP_HEAD" ? "FYP Head" : entry.role.charAt(0) + entry.role.slice(1).toLowerCase()}</span>
      <button
        type="button"
        aria-label={`Remove ${entry.name}`}
        onClick={onRemove}
        className="ml-0.5 shrink-0 rounded text-muted-foreground hover:text-foreground"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </span>
  );
}

export function RecipientPicker({ recipients }: { recipients: DirectoryEntry[] }) {
  const [to, setTo] = useState<string[]>([]);
  const [cc, setCc] = useState<string[]>([]);
  const [query, setQuery] = useState("");

  const byId = useMemo(() => new Map(recipients.map((r) => [r.id, r])), [recipients]);
  const chosen = useMemo(() => new Set([...to, ...cc]), [to, cc]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return recipients.slice(0, 60);
    return recipients.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.label.toLowerCase().includes(q) ||
        r.role.toLowerCase().includes(q) ||
        (r.department ?? "").toLowerCase().includes(q),
    );
  }, [recipients, query]);

  function add(id: string, field: "TO" | "CC") {
    if (chosen.has(id)) return;
    if (field === "TO") setTo((prev) => [...prev, id]);
    else setCc((prev) => [...prev, id]);
  }

  return (
    <div className="grid gap-3">
      {/* Selection summary */}
      <div className="grid gap-2 rounded-md border border-border bg-secondary/30 p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">To *</span>
          {to.length === 0 ? <span className="text-xs text-muted-foreground">No primary recipients yet</span> : null}
          {to.map((id) => (
            <Chip key={id} entry={byId.get(id)!} onRemove={() => setTo((prev) => prev.filter((x) => x !== id))} />
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">CC</span>
          {cc.length === 0 ? <span className="text-xs text-muted-foreground">Optional — recipients who receive a copy</span> : null}
          {cc.map((id) => (
            <Chip key={id} entry={byId.get(id)!} onRemove={() => setCc((prev) => prev.filter((x) => x !== id))} />
          ))}
        </div>
        <p className="text-xs text-muted-foreground" aria-live="polite">
          {to.length + cc.length === 0
            ? "Search below and add people to To (and optionally CC)."
            : `${to.length + cc.length} recipient${to.length + cc.length === 1 ? "" : "s"} selected — the message goes to all of them in one send.`}
        </p>
      </div>

      {/* Directory */}
      <div className="grid gap-2">
        <label className="relative block">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name, role or department…"
            className="pl-8"
            aria-label="Search recipients"
          />
        </label>
        <div className="max-h-72 divide-y overflow-y-auto rounded-md border border-border">
          {filtered.length === 0 ? (
            <p className="p-3 text-sm text-muted-foreground">No contacts match “{query}”.</p>
          ) : (
            filtered.map((r) => {
              const picked = chosen.has(r.id);
              return (
                <div key={r.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <UserRound className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">
                        {r.name}{" "}
                        <Badge variant="outline" className="ml-1 align-middle text-[10px]">
                          {r.role === "FYP_HEAD" ? "FYP Head" : r.role.charAt(0) + r.role.slice(1).toLowerCase()}
                        </Badge>
                      </p>
                      <p className="truncate text-xs text-muted-foreground">{[r.department, r.email].filter(Boolean).join(" · ")}</p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {to.includes(r.id) ? (
                      <Badge variant="secondary">In To</Badge>
                    ) : cc.includes(r.id) ? (
                      <Badge variant="secondary">In CC</Badge>
                    ) : (
                      <>
                        <Button type="button" size="sm" variant="outline" onClick={() => add(r.id, "TO")} disabled={picked}>
                          To
                        </Button>
                        <Button type="button" size="sm" variant="ghost" onClick={() => add(r.id, "CC")} disabled={picked}>
                          CC
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Submitted values — the server re-validates every id */}
      {to.map((id) => (
        <input key={`to-${id}`} type="hidden" name="to" value={id} />
      ))}
      {cc.map((id) => (
        <input key={`cc-${id}`} type="hidden" name="cc" value={id} />
      ))}
    </div>
  );
}
