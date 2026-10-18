# W3: Conversation/To-CC schema — model edits + hand-authored migration.
import io

p = "packages/db/prisma/schema.prisma"
s = io.open(p, encoding="utf8").read()

# 1. User relations
old = "  messagesReceived       Message[]              @relation(\"MessageRecipient\")"
new = (
    "  conversationsCreated      Conversation[]            @relation(\"ConversationCreator\")\n"
    "  conversationParticipations ConversationParticipant[] @relation(\"ConversationParticipant\")"
)
assert old in s, "User messagesReceived"
s = s.replace(old, new, 1)

# 2. Message model rewrite + new models
old = """model Message {
  id          String   @id @default(cuid())
  senderId    String
  recipientId String
  subject     String?
  body        String
  readAt      DateTime?
  createdAt   DateTime @default(now())
  sender      User     @relation("MessageSender", fields: [senderId], references: [id], onDelete: Cascade)
  recipient   User     @relation("MessageRecipient", fields: [recipientId], references: [id], onDelete: Cascade)

  @@index([recipientId, readAt])
  @@index([senderId])
}"""
new = """// ── Messaging: To/CC conversations (§9) ──────────────────────────────────
enum MessageAudience {
  TO
  CC
}

model Conversation {
  id            String    @id @default(cuid())
  subject       String?
  createdById   String
  createdAt     DateTime  @default(now())
  lastMessageAt DateTime  @default(now())
  createdBy     User      @relation("ConversationCreator", fields: [createdById], references: [id], onDelete: Cascade)
  participants  ConversationParticipant[]
  messages      Message[]

  @@index([lastMessageAt])
}

model ConversationParticipant {
  id             String          @id @default(cuid())
  conversationId String
  userId         String
  audience       MessageAudience @default(TO)
  lastReadAt     DateTime?
  conversation   Conversation    @relation(fields: [conversationId], references: [id], onDelete: Cascade)
  user           User            @relation("ConversationParticipant", fields: [userId], references: [id], onDelete: Cascade)

  @@unique([conversationId, userId])
  @@index([userId])
}

model Message {
  id             String       @id @default(cuid())
  conversationId String
  senderId       String
  body           String
  createdAt      DateTime     @default(now())
  conversation   Conversation @relation(fields: [conversationId], references: [id], onDelete: Cascade)
  sender         User         @relation("MessageSender", fields: [senderId], references: [id], onDelete: Cascade)

  @@index([conversationId, createdAt])
  @@index([senderId])
}"""
assert old in s, "Message model"
s = s.replace(old, new, 1)
io.open(p, "w", encoding="utf8", newline="").write(s)
print("schema patched")
