-- ── Data cleanup: remove the Mentor role + mentorship module entirely ────
-- Order matters: mentorship rows reference mentor users (default RESTRICT),
-- so clear them before deleting the users; enum narrowing comes after.
DELETE FROM "MentorshipSession";
DELETE FROM "MentorshipRequest";
DELETE FROM "MentorProfile";
DELETE FROM "User" WHERE "role"::text = 'MENTOR';
DELETE FROM "Notification" WHERE "type"::text = 'MENTORSHIP';
DELETE FROM "KnowledgeDoc" WHERE "title" = 'Mentorship Programme Overview';

-- AlterEnum
BEGIN;
CREATE TYPE "NotificationType_new" AS ENUM ('FORM', 'COMPLAINT', 'FYP', 'RESOURCE', 'INTERNSHIP', 'ANNOUNCEMENT', 'SYSTEM', 'MESSAGE', 'CLASH', 'ASSIGNMENT');
ALTER TABLE "Notification" ALTER COLUMN "type" TYPE "NotificationType_new" USING ("type"::text::"NotificationType_new");
ALTER TYPE "NotificationType" RENAME TO "NotificationType_old";
ALTER TYPE "NotificationType_new" RENAME TO "NotificationType";
DROP TYPE "public"."NotificationType_old";
COMMIT;

-- AlterEnum
BEGIN;
CREATE TYPE "Role_new" AS ENUM ('STUDENT', 'FACULTY', 'COORDINATOR', 'FYP_HEAD', 'ADMIN');
ALTER TABLE "public"."User" ALTER COLUMN "role" DROP DEFAULT;
ALTER TABLE "User" ALTER COLUMN "role" TYPE "Role_new" USING ("role"::text::"Role_new");
ALTER TABLE "FormTemplate" ALTER COLUMN "audienceRole" TYPE "Role_new" USING ("audienceRole"::text::"Role_new");
ALTER TABLE "FormTemplate" ALTER COLUMN "reviewerRole" TYPE "Role_new" USING ("reviewerRole"::text::"Role_new");
ALTER TABLE "ComplaintRoute" ALTER COLUMN "targetRole" TYPE "Role_new" USING ("targetRole"::text::"Role_new");
ALTER TABLE "ComplaintRoute" ALTER COLUMN "escalateToRole" TYPE "Role_new" USING ("escalateToRole"::text::"Role_new");
ALTER TABLE "UnansweredQuestion" ALTER COLUMN "role" TYPE "Role_new" USING ("role"::text::"Role_new");
ALTER TABLE "AiUnanswered" ALTER COLUMN "role" TYPE "Role_new" USING ("role"::text::"Role_new");
ALTER TYPE "Role" RENAME TO "Role_old";
ALTER TYPE "Role_new" RENAME TO "Role";
DROP TYPE "public"."Role_old";
ALTER TABLE "User" ALTER COLUMN "role" SET DEFAULT 'STUDENT';
COMMIT;

-- DropForeignKey
ALTER TABLE "MentorProfile" DROP CONSTRAINT "MentorProfile_userId_fkey";

-- DropForeignKey
ALTER TABLE "MentorshipRequest" DROP CONSTRAINT "MentorshipRequest_mentorId_fkey";

-- DropForeignKey
ALTER TABLE "MentorshipRequest" DROP CONSTRAINT "MentorshipRequest_studentId_fkey";

-- DropForeignKey
ALTER TABLE "MentorshipSession" DROP CONSTRAINT "MentorshipSession_proposedById_fkey";

-- DropForeignKey
ALTER TABLE "MentorshipSession" DROP CONSTRAINT "MentorshipSession_requestId_fkey";

-- DropIndex

-- AlterTable

-- DropTable
DROP TABLE "MentorProfile";

-- DropTable
DROP TABLE "MentorshipRequest";

-- DropTable
DROP TABLE "MentorshipSession";

-- DropEnum
DROP TYPE "MentorshipRequestStatus";

-- DropEnum
DROP TYPE "MentorshipSessionStatus";

