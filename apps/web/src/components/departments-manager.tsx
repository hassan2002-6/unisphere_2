"use client";

import { useActionState } from "react";
import { Building2, Check, Plus } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SubmitButton } from "@/components/submit-button";
import { createDepartmentAction, updateDepartmentAction, type DeptState } from "@/app/(portal)/admin/departments/actions";

export type DepartmentView = {
  id: string;
  name: string;
  programmes: string[];
  isActive: boolean;
  users: number;
};

function Feedback({ state }: { state: DeptState | undefined }) {
  if (!state || (!state.ok && !state.error)) return null;
  if (state.error) {
    return (
      <Alert variant="warning" className="py-2">
        <AlertDescription className="text-sm">{state.error}</AlertDescription>
      </Alert>
    );
  }
  return <p className="text-xs text-success">{state.ok}</p>;
}

function AddForm() {
  const [state, action] = useActionState<DeptState | undefined, FormData>(createDepartmentAction, undefined);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Plus className="h-4 w-4 text-primary" />
          Add a department
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form action={action} className="grid gap-4 sm:grid-cols-[1fr_1fr_auto]">
          <div className="space-y-1.5">
            <Label htmlFor="name">Department name</Label>
            <Input id="name" name="name" placeholder="e.g. Computer Science" required minLength={3} maxLength={120} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="programmes">Programmes (comma-separated)</Label>
            <Input id="programmes" name="programmes" placeholder="e.g. BSCS, BSSE" />
          </div>
          <div className="flex items-end">
            <SubmitButton pendingLabel="Adding…">
              <Plus className="h-4 w-4" />
              Add
            </SubmitButton>
          </div>
        </form>
        <div className="mt-3">
          <Feedback state={state} />
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          Only add departments that the university actually runs — the import validator accepts exactly what is configured here.
        </p>
      </CardContent>
    </Card>
  );
}

function RowForm({ department }: { department: DepartmentView }) {
  const [state, action] = useActionState<DeptState | undefined, FormData>(updateDepartmentAction, undefined);
  return (
    <form action={action} className="grid items-end gap-3 border-t px-4 py-3 sm:grid-cols-[1fr_1fr_auto_auto] first:border-t-0">
      <input type="hidden" name="id" value={department.id} />
      <div className="space-y-1">
        <Label htmlFor={`name-${department.id}`} className="text-xs text-muted-foreground">
          Name
        </Label>
        <Input id={`name-${department.id}`} name="name" defaultValue={department.name} />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`programmes-${department.id}`} className="text-xs text-muted-foreground">
          Programmes
        </Label>
        <Input id={`programmes-${department.id}`} name="programmes" defaultValue={department.programmes.join(", ")} placeholder="BSCS, BSSE" />
      </div>
      <div className="flex items-center gap-2 pb-1.5">
        <label className="flex items-center gap-1.5 text-sm">
          <input type="checkbox" name="isActive" defaultChecked={department.isActive} className="h-3.5 w-3.5 accent-[var(--primary)]" />
          Active
        </label>
      </div>
      <div className="flex items-center gap-2 pb-1">
        <SubmitButton pendingLabel="Saving…" variant="outline" size="sm">
          <Check className="h-4 w-4" />
          Save
        </SubmitButton>
        <Feedback state={state} />
      </div>
    </form>
  );
}

export function DepartmentsManager({ departments, usage }: { departments: DepartmentView[]; usage: Record<string, number> }) {
  return (
    <div className="space-y-4">
      <AddForm />
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Building2 className="h-4 w-4 text-primary" />
            Configured departments ({departments.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {departments.length === 0 ? (
            <p className="px-4 pb-4 text-sm text-muted-foreground">No departments configured yet — add the first one above.</p>
          ) : (
            <div>
              {departments.map((d) => (
                <div key={d.id}>
                  <div className="flex items-center gap-2 px-4 pt-3 text-xs text-muted-foreground">
                    <span>
                      {usage[d.name] ?? 0} account{(usage[d.name] ?? 0) === 1 ? "" : "s"} in this department
                    </span>
                    {!d.isActive && <Badge className="border-0 bg-[#f8d7da] text-[#721c24]">Inactive</Badge>}
                  </div>
                  <RowForm department={d} />
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
