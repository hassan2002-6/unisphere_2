-- CreateEnum
CREATE TYPE "AccountStatus" AS ENUM ('PENDING_ACTIVATION', 'ACTIVE', 'SUSPENDED');

-- DropIndex

-- AlterTable

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "accountStatus" "AccountStatus" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "activatedAt" TIMESTAMP(3),
ADD COLUMN     "qrVersion" INTEGER NOT NULL DEFAULT 0;

