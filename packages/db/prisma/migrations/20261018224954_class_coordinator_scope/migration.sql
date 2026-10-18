-- DropIndex

-- AlterTable
ALTER TABLE "CourseClass" ADD COLUMN     "coordinatorId" TEXT;

-- AlterTable

-- AddForeignKey
ALTER TABLE "CourseClass" ADD CONSTRAINT "CourseClass_coordinatorId_fkey" FOREIGN KEY ("coordinatorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

