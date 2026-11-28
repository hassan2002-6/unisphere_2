-- CreateEnum
CREATE TYPE "IssueKind" AS ENUM ('TIMETABLE_CONFLICT', 'SECTION_CORRECTION', 'SEMESTER_CORRECTION', 'MISSING_RESULT', 'COURSE_REGISTRATION', 'ENROLLMENT_CORRECTION', 'OTHER');

-- CreateEnum
CREATE TYPE "IssueStatus" AS ENUM ('SUBMITTED', 'UNDER_REVIEW', 'WAITING_INFO', 'RESOLVED', 'REJECTED');

-- DropIndex

-- AlterTable

-- CreateTable
CREATE TABLE "StudentIssue" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "coordinatorId" TEXT,
    "courseClassId" TEXT,
    "kind" "IssueKind" NOT NULL,
    "status" "IssueStatus" NOT NULL DEFAULT 'SUBMITTED',
    "title" TEXT NOT NULL,
    "details" TEXT NOT NULL,
    "resolution" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StudentIssue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudentIssueEvent" (
    "id" TEXT NOT NULL,
    "issueId" TEXT NOT NULL,
    "actorId" TEXT,
    "kind" TEXT NOT NULL,
    "fromStatus" "IssueStatus",
    "toStatus" "IssueStatus",
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudentIssueEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StudentIssue_reference_key" ON "StudentIssue"("reference");

-- CreateIndex
CREATE INDEX "StudentIssue_status_idx" ON "StudentIssue"("status");

-- CreateIndex
CREATE INDEX "StudentIssue_studentId_idx" ON "StudentIssue"("studentId");

-- CreateIndex
CREATE INDEX "StudentIssue_coordinatorId_idx" ON "StudentIssue"("coordinatorId");

-- CreateIndex
CREATE INDEX "StudentIssueEvent_issueId_idx" ON "StudentIssueEvent"("issueId");

-- AddForeignKey
ALTER TABLE "StudentIssue" ADD CONSTRAINT "StudentIssue_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentIssue" ADD CONSTRAINT "StudentIssue_coordinatorId_fkey" FOREIGN KEY ("coordinatorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentIssue" ADD CONSTRAINT "StudentIssue_courseClassId_fkey" FOREIGN KEY ("courseClassId") REFERENCES "CourseClass"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentIssueEvent" ADD CONSTRAINT "StudentIssueEvent_issueId_fkey" FOREIGN KEY ("issueId") REFERENCES "StudentIssue"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentIssueEvent" ADD CONSTRAINT "StudentIssueEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

