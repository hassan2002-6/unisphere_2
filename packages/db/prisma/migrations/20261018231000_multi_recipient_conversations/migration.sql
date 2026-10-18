-- Multi-recipient conversations (§9): Conversation + ConversationParticipant,
-- Message moves under a conversation. Legacy 1:1 messages are migrated into
-- one conversation each (recipient = TO participant; sender kept as author, so
-- the existing "Sent" view loses nothing and senders retain access).

-- CreateEnum
CREATE TYPE "MessageAudience" AS ENUM ('TO', 'CC');

-- CreateTable
CREATE TABLE "Conversation" (
    "id" TEXT NOT NULL,
    "subject" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastMessageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Conversation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConversationParticipant" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "audience" "MessageAudience" NOT NULL DEFAULT 'TO',
    "lastReadAt" TIMESTAMP(3),

    CONSTRAINT "ConversationParticipant_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ConversationParticipant_conversationId_userId_key" ON "ConversationParticipant"("conversationId", "userId");
CREATE INDEX "ConversationParticipant_userId_idx" ON "ConversationParticipant"("userId");
CREATE INDEX "Conversation_lastMessageAt_idx" ON "Conversation"("lastMessageAt");

-- AddForeignKey
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ConversationParticipant" ADD CONSTRAINT "ConversationParticipant_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ConversationParticipant" ADD CONSTRAINT "ConversationParticipant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable: Message gains conversationId (temporarily nullable for the migration)
ALTER TABLE "Message" ADD COLUMN "conversationId" TEXT;

-- Data migration: one conversation per legacy message (deterministic ids).
UPDATE "Message" SET "conversationId" = 'legacy-' || "id";
INSERT INTO "Conversation" ("id", "subject", "createdById", "createdAt", "lastMessageAt")
    SELECT 'legacy-' || "id", "subject", "senderId", "createdAt", "createdAt" FROM "Message";
INSERT INTO "ConversationParticipant" ("id", "conversationId", "userId", "audience", "lastReadAt")
    SELECT 'legacy-part-' || "id", 'legacy-' || "id", "recipientId", 'TO', "readAt" FROM "Message";

-- Now enforce the new shape and drop the 1:1 columns.
ALTER TABLE "Message" ALTER COLUMN "conversationId" SET NOT NULL;
ALTER TABLE "Message" DROP COLUMN "recipientId", DROP COLUMN "readAt", DROP COLUMN "subject";
ALTER TABLE "Message" ADD CONSTRAINT "Message_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "Message_conversationId_createdAt_idx" ON "Message"("conversationId", "createdAt");
