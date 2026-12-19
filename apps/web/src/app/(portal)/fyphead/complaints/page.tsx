import { MessageSquareWarning } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { ComplaintOffice } from "@/components/complaint-office";
import { PageHeader } from "@/components/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

export const dynamic = "force-dynamic";

/** Recipient inbox for complaints explicitly addressed or forwarded to the FYP Head. */
export default async function FypHeadComplaintsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; view?: string }>;
}) {
  const user = await requireUser();
  const filters = await searchParams;

  if (user.role !== "FYP_HEAD" && user.role !== "ADMIN") {
    return (
      <>
        <PageHeader icon={MessageSquareWarning} title="Complaints (FYP Head)" />
        <Alert variant="warning">
          <AlertTitle>No access</AlertTitle>
          <AlertDescription>This inbox is for the FYP Head office.</AlertDescription>
        </Alert>
      </>
    );
  }

  return (
    <ComplaintOffice
      user={user}
      basePath="/fyphead/complaints"
      labels={{
        title: "Complaints (FYP Head)",
        description: "Complaints addressed or forwarded to the FYP Head office, with full read/act access for To recipients.",
      }}
      filters={filters}
    />
  );
}
