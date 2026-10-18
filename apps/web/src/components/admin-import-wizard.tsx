"use client";

import { useActionState, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, CircleAlert, Download, FileSpreadsheet, Loader2, Upload } from "lucide-react";
import type { ImportEntity, ImportReport } from "@/server/services/import-admin";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { StatCard } from "@/components/stat-card";
import { confirmImportAction, previewImportAction, type ApplyState, type PreviewState } from "@/app/(portal)/admin/data/import/actions";

const ENTITIES: { value: ImportEntity; label: string }[] = [
  { value: "students", label: "Students" },
  { value: "faculty", label: "Faculty" },
  { value: "courses", label: "Course sections" },
];

const ACTION_BADGE = {
  create: { label: "Create", className: "bg-[#d4edda] text-[#155724]" },
  update: { label: "Update", className: "bg-[#d1ecf1] text-[#0c5460]" },
  error: { label: "Error", className: "bg-[#f8d7da] text-[#721c24]" },
} as const;

function errorReportCsv(report: ImportReport): string {
  const lines = ["line,problem"];
  for (const e of report.errors) lines.push(`${e.line},"${e.message.replace(/"/g, '""')}"`);
  return lines.join("\n");
}

export function ImportWizard() {
  const [entity, setEntity] = useState<ImportEntity>("students");
  const [file, setFile] = useState<File | null>(null);
  const [pasted, setPasted] = useState("");
  const [previewState, previewAction, previewing] = useActionState<PreviewState | undefined, FormData>(previewImportAction, undefined);
  const [applyState, setApplyState] = useState<ApplyState | undefined>(undefined);
  const [applying, startApply] = useTransition();
  // True once the form is edited after a preview — the shown preview no longer matches the input.
  const [stalePreview, setStalePreview] = useState(false);
  const preview = previewState?.preview;
  const fileInput = useRef<HTMLInputElement | null>(null);

  /**
   * Editing the form invalidates the *results* of a previous preview/import, but it must
   * never touch the inputs themselves: a form-level onChange also fires for the very
   * file/textarea the user is filling in, and clearing state there wiped each keystroke.
   */
  const handleFormEdit = () => {
    setApplyState(undefined);
    setStalePreview(true);
  };

  /** Deliberate "start over" — only an explicit action clears the inputs. */
  const startOver = () => {
    setApplyState(undefined);
    setStalePreview(false);
    if (fileInput.current) fileInput.current.value = "";
    setFile(null);
    setPasted("");
  };

  const confirm = () => {
    const fd = new FormData();
    fd.set("entity", entity);
    if (file) fd.set("file", file);
    else fd.set("csv", pasted);
    startApply(async () => {
      const result = await confirmImportAction(undefined, fd);
      setApplyState(result);
    });
  };

  const report = applyState?.report;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <FileSpreadsheet className="h-4 w-4 text-primary" />
            1. Choose what to import
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <form action={previewAction} className="space-y-4" onChange={handleFormEdit} onSubmit={() => setStalePreview(false)}>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="entity">Record type</Label>
                <Select name="entity" value={entity} onValueChange={(v) => setEntity(v as ImportEntity)}>
                  <SelectTrigger id="entity" className="w-full">
                    <SelectValue placeholder="Pick a record type" />
                  </SelectTrigger>
                  <SelectContent>
                    {ENTITIES.map((e) => (
                      <SelectItem key={e.value} value={e.value}>
                        {e.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="file">CSV or Excel file (.csv, .xlsx)</Label>
                <Input
                  id="file"
                  name="file"
                  ref={fileInput}
                  type="file"
                  accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="csv">…or paste CSV rows</Label>
              <Textarea
                id="csv"
                name="csv"
                rows={3}
                placeholder="name,email,registrationNo,department,program,batch,semester,section"
                value={pasted}
                onChange={(e) => setPasted(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" disabled={previewing || (!file && !pasted.trim())}>
                {previewing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                Preview import
              </Button>
              <Button asChild variant="outline" size="sm">
                <a href={`/api/admin/import-template?entity=${entity}`}>
                  <Download className="h-4 w-4" />
                  CSV template
                </a>
              </Button>
              <Button asChild variant="outline" size="sm">
                <a href={`/api/admin/import-template?entity=${entity}&format=xlsx`}>
                  <Download className="h-4 w-4" />
                  Excel template
                </a>
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Importing creates records only — it never creates login accounts. Provision accounts separately under{" "}
              <Link href="/admin/users" className="text-primary underline-offset-2 hover:underline">
                Users &amp; Roles
              </Link>
              . Departments must exist under{" "}
              <Link href="/admin/departments" className="text-primary underline-offset-2 hover:underline">
                University structure
              </Link>{" "}
              first.
            </p>
          </form>

          {previewState?.error && (
            <Alert variant="warning">
              <AlertTriangle className="h-4 w-4" />
              <AlertTitle>Could not preview</AlertTitle>
              <AlertDescription>{previewState.error}</AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      {preview && !stalePreview && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <CheckCircle2 className="h-4 w-4 text-primary" />
              2. Preview — nothing has been saved yet
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">
              {preview.fileName} · {preview.totalRows} data row{preview.totalRows === 1 ? "" : "s"} checked. Confirm to write the valid rows in a
              single transaction; rows with errors are listed and skipped.
            </p>
            <div className="grid gap-3 sm:grid-cols-3">
              <StatCard label="Will be created" value={preview.createCount} icon={CheckCircle2} tone="primary" />
              <StatCard label="Will be updated" value={preview.updateCount} icon={Upload} tone="default" />
              <StatCard label="Rows with errors" value={preview.errorCount} icon={CircleAlert} tone="danger" />
            </div>
            <div className="max-h-80 overflow-auto rounded-md border">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-muted/80 backdrop-blur">
                  <tr>
                    <th className="px-3 py-2 text-left">Line</th>
                    <th className="px-3 py-2 text-left">Action</th>
                    <th className="px-3 py-2 text-left">Record</th>
                    <th className="px-3 py-2 text-left">Problem</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.map((r) => (
                    <tr key={r.line} className="border-t">
                      <td className="px-3 py-1.5 text-muted-foreground">{r.line}</td>
                      <td className="px-3 py-1.5">
                        <Badge className={cn("border-0", ACTION_BADGE[r.action].className)}>{ACTION_BADGE[r.action].label}</Badge>
                      </td>
                      <td className="px-3 py-1.5">{r.subject}</td>
                      <td className="px-3 py-1.5 text-muted-foreground">{r.message ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" onClick={confirm} disabled={applying || preview.createCount + preview.updateCount === 0}>
                {applying ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                Confirm import ({preview.createCount + preview.updateCount} rows)
              </Button>
              <Button type="button" variant="ghost" onClick={startOver}>
                Start over
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {applyState?.error && (
        <Alert variant="warning">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Import aborted</AlertTitle>
          <AlertDescription>{applyState.error}</AlertDescription>
        </Alert>
      )}

      {report && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <CheckCircle2 className="h-4 w-4 text-primary" />
              3. Import complete
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">
              {applyState?.fileName} · {report.created} created, {report.updated} updated, {report.skipped} skipped.
            </p>
            <div className="grid gap-3 sm:grid-cols-3">
              <StatCard label="Created" value={report.created} icon={CheckCircle2} tone="primary" />
              <StatCard label="Updated" value={report.updated} icon={Upload} tone="default" />
              <StatCard label="Skipped (errors)" value={report.skipped} icon={CircleAlert} tone="danger" />
            </div>
            {report.errors.length > 0 && (
              <>
                <div className="overflow-auto rounded-md border">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/60">
                      <tr>
                        <th className="px-3 py-2 text-left">Line</th>
                        <th className="px-3 py-2 text-left">Problem</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.errors.map((e, i) => (
                        <tr key={`${e.line}-${i}`} className="border-t">
                          <td className="px-3 py-1.5 text-muted-foreground">{e.line}</td>
                          <td className="px-3 py-1.5">{e.message}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const blob = new Blob([errorReportCsv(report)], { type: "text/csv;charset=utf-8" });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = `unisphere-import-errors-${report.entity}.csv`;
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                >
                  <Download className="h-4 w-4" />
                  Download error report
                </Button>
              </>
            )}
            <p className="text-xs text-muted-foreground">
              Records are not accounts yet — provision logins from{" "}
              <Link href="/admin/users" className="text-primary underline-offset-2 hover:underline">
                Users &amp; Roles → Import accounts
              </Link>
              . Every import is recorded in the{" "}
              <Link href="/admin/audit" className="text-primary underline-offset-2 hover:underline">
                audit log
              </Link>
              .
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
