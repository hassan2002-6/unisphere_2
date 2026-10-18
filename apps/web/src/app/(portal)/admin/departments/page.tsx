import Link from "next/link";
import { ArrowLeft, Building2 } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { listDepartments } from "@/server/services/departments";
import { PageHeader } from "@/components/page-header";
import { DepartmentsManager } from "@/components/departments-manager";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

export const dynamic = "force-dynamic";

/**
 * University structure (§6) — configurable departments + programmes. The
 * import pipeline validates every department/programme value against this
 * table, so nothing is ever invented by an import.
 */
export default async function AdminDepartmentsPage() {
  const user = await requireUser();
  if (!can(user.role, "users.manage")) {
    return (
      <>
        <PageHeader icon={Building2} title="University structure" />
        <Alert variant="warning">
          <AlertTitle>No access</AlertTitle>
          <AlertDescription>University structure is limited to administrators.</AlertDescription>
        </Alert>
      </>
    );
  }

  const departments = await listDepartments();
  const usageRows = await prisma.user.groupBy({ by: ["department"], where: { department: { not: null } }, _count: { _all: true } });
  const usage: Record<string, number> = {};
  for (const row of usageRows) if (row.department) usage[row.department] = row._count._all;

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: "Data management", href: "/admin/data" }, { label: "University structure" }]}
        icon={Building2}
        title="University structure"
        description="Departments and the degree programmes they offer. Data imports validate against this list, and accounts are grouped by it."
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link href="/admin/data">
              <ArrowLeft className="h-4 w-4" />
              Back
            </Link>
          </Button>
        }
      />
      <DepartmentsManager
        departments={departments.map((d) => ({ id: d.id, name: d.name, programmes: d.programmes, isActive: d.isActive, users: usage[d.name] ?? 0 }))}
        usage={usage}
      />
    </>
  );
}
