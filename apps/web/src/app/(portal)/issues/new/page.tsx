import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, LifeBuoy } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ISSUE_KINDS, ISSUE_KIND_LABELS, MAX_DETAILS, MIN_DETAILS } from "@/lib/issue-policy";
import { PageHeader } from "@/components/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SubmitButton } from "@/components/submit-button";
import { Textarea } from "@/components/ui/textarea";
import { createIssueAction } from "../actions";

/** Raise an issue (demo phase 3) — routed to the student's Course Coordinator. */

export const dynamic = "force-dynamic";

export default async function NewIssuePage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser();
  if (user.role !== "STUDENT") redirect("/dashboard");
  const { error } = await searchParams;

  const profile = await prisma.studentProfile.findUnique({
    where: { userId: user.id },
    select: { program: true, semester: true, section: true, batch: true },
  });

  return (
    <>
      <PageHeader
        icon={LifeBuoy}
        breadcrumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "My Issues", href: "/issues" }, { label: "Raise an issue" }]}
        title="Raise an issue"
        description="Describe the problem once — it goes to the Course Coordinator responsible for your section with your record attached."
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link href="/issues">
              <ArrowLeft className="h-4 w-4" /> Back
            </Link>
          </Button>
        }
      />

      {error ? (
        <Alert variant="warning">
          <AlertTitle>Could not submit</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">What is the problem?</CardTitle>
            <CardDescription>Be specific — a reference number, a course code or a time slot helps resolve it faster.</CardDescription>
          </CardHeader>
          <CardContent>
            <form action={createIssueAction} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="kind">Issue type</Label>
                <select
                  id="kind"
                  name="kind"
                  defaultValue="SECTION_CORRECTION"
                  className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  {ISSUE_KINDS.map((kind) => (
                    <option key={kind} value={kind}>
                      {ISSUE_KIND_LABELS[kind]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="title">Title</Label>
                <Input id="title" name="title" required minLength={5} maxLength={120} placeholder="Wrong section on my timetable" />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="details">Details</Label>
                <Textarea
                  id="details"
                  name="details"
                  required
                  minLength={MIN_DETAILS}
                  maxLength={MAX_DETAILS}
                  rows={7}
                  placeholder="My record shows section A, but I attend section B. The timetable for section A clashes with my math class."
                />
                <p className="text-xs text-muted-foreground">
                  At least {MIN_DETAILS} characters. Do not include passwords or private documents.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <SubmitButton pendingLabel="Submitting…">
                  <LifeBuoy className="h-4 w-4" /> Submit issue
                </SubmitButton>
                <Button asChild variant="outline">
                  <Link href="/issues">Cancel</Link>
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        <Card className="h-fit">
          <CardHeader>
            <CardTitle className="text-base">Your record</CardTitle>
            <CardDescription>Attached automatically — you don&apos;t need to repeat it.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <Row label="Name" value={user.name} />
            <Row label="University ID" value={user.registrationNo ?? "—"} />
            <Row label="Department" value={user.department ?? "—"} />
            <Row label="Programme" value={profile?.program ?? "—"} />
            <Row label="Batch" value={profile?.batch ?? "—"} />
            <Row label="Semester" value={profile?.semester ? String(profile.semester) : "—"} />
            <Row label="Section" value={profile?.section ?? "—"} />
          </CardContent>
        </Card>
      </div>
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="text-right font-medium">{value}</span>
    </div>
  );
}
