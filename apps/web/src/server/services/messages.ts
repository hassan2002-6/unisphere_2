import { cache } from "react";
import { prisma } from "@/lib/db";
import type { User } from "@unisphere/db";
import { resolveRecipientSelection } from "@/lib/message-policy";
import { recordAudit } from "./audit";
import { notifyUser } from "./notifications";
import { ServiceError } from "./forms";

/**
 * Internal messaging, To/CC conversation model (W3 §9).
 *
 * A Conversation holds all messages of one thread; every recipient (TO or CC)
 * is a participant and sees the whole thread — replies are visible only to
 * participants and the people who have written in the conversation. Recipient
 * eligibility is derived from the caller's role server-side (never trusted
 * from the client), and a send is one transaction: conversation + participants
 * + first message, followed by per-recipient notifications.
 */

export type DirectoryEntry = { id: string; name: string; role: string; email: string; department: string | null; label: string };

const userSelect = { id: true, name: true, role: true, email: true, department: true } as const;
const ROLE_LABEL: Record<string, string> = {
  STUDENT: "Student",
  FACULTY: "Faculty",
  COORDINATOR: "Coordinator",
  FYP_HEAD: "FYP Head",
  ADMIN: "Administrator",
};

/** Who this user may message — role-derived, capped for the picker. */
export async function getRecipients(user: User): Promise<DirectoryEntry[]> {
  const rows: { id: string; name: string; role: string; email: string; department: string | null }[] = [];

  if (user.role === "STUDENT") {
    const classes = await prisma.enrollment.findMany({
      where: { studentId: user.id, status: "ACTIVE" },
      include: { class: { include: { faculty: { select: userSelect } } } },
    });
    for (const e of classes) {
      const f = e.class.faculty;
      if (f && !rows.some((r) => r.id === f.id)) rows.push(f);
    }
    const staff = await prisma.user.findMany({
      where: { role: { in: ["COORDINATOR", "FYP_HEAD", "ADMIN"] }, isActive: true },
      select: userSelect,
    });
    rows.push(...staff.filter((s) => !rows.some((r) => r.id === s.id)));
  } else if (user.role === "ADMIN") {
    const everyone = await prisma.user.findMany({
      where: { id: { not: user.id }, isActive: true },
      select: userSelect,
      orderBy: { name: "asc" },
      take: 80,
    });
    rows.push(...everyone);
  } else {
    // FACULTY / COORDINATOR / FYP_HEAD
    if (user.role === "FACULTY") {
      const classes = await prisma.courseClass.findMany({
        where: { facultyId: user.id },
        include: { enrollments: { where: { status: "ACTIVE" }, include: { student: { select: userSelect } } } },
      });
      const seen = new Set<string>();
      for (const c of classes) {
        for (const e of c.enrollments) {
          if (!seen.has(e.student.id)) {
            seen.add(e.student.id);
            rows.push(e.student);
          }
        }
      }
    } else {
      const students = await prisma.user.findMany({
        where: { role: "STUDENT", isActive: true },
        select: userSelect,
        orderBy: { name: "asc" },
        take: 40,
      });
      rows.push(...students);
    }
    const staff = await prisma.user.findMany({
      where: { role: { in: ["FACULTY", "COORDINATOR", "FYP_HEAD", "ADMIN"] }, id: { not: user.id }, isActive: true },
      select: userSelect,
      orderBy: { name: "asc" },
      take: 40,
    });
    for (const s of staff) {
      if (!rows.some((r) => r.id === s.id)) rows.push(s);
    }
  }

  const unique = new Map<string, DirectoryEntry>();
  for (const r of rows) {
    if (unique.has(r.id) || r.id === user.id) continue;
    unique.set(r.id, {
      id: r.id,
      name: r.name,
      role: r.role,
      email: r.email,
      department: r.department,
      label: `${r.name} — ${ROLE_LABEL[r.role] ?? r.role}`,
    });
  }
  return [...unique.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export type ConversationSummary = Awaited<ReturnType<typeof listConversations>>[number];

/**
 * Every conversation this user is part of (participant or author) — newest
 * activity first, with the last message and the user's unread count.
 */
export async function listConversations(user: User, opts?: { take?: number }) {
  const rows = await prisma.conversation.findMany({
    where: { OR: [{ participants: { some: { userId: user.id } } }, { messages: { some: { senderId: user.id } } }] },
    orderBy: { lastMessageAt: "desc" },
    take: opts?.take ?? 40,
    include: {
      participants: { include: { user: { select: userSelect } }, orderBy: { audience: "asc" } },
      messages: { orderBy: { createdAt: "desc" }, take: 1, include: { sender: { select: userSelect } } },
    },
  });
  if (rows.length === 0) return [];

  const authoredRows = await prisma.message.groupBy({
    by: ["conversationId"],
    where: { senderId: user.id, conversationId: { in: rows.map((r) => r.id) } },
    _count: { _all: true },
  });
  const authoredSet = new Set(authoredRows.map((r) => r.conversationId));

  const unread = await prisma.$queryRawUnsafe<{ conversationId: string; count: number }[]>(
    `SELECT m."conversationId", count(*)::int AS count
       FROM "Message" m
       JOIN "ConversationParticipant" p ON p."conversationId" = m."conversationId" AND p."userId" = $1
      WHERE m."senderId" <> $1
        AND (p."lastReadAt" IS NULL OR m."createdAt" > p."lastReadAt")
        AND m."conversationId" = ANY($2::text[])
      GROUP BY m."conversationId"`,
    user.id,
    rows.map((r) => r.id),
  );
  const unreadMap = new Map(unread.map((u) => [u.conversationId, u.count]));

  return rows.map((r) => ({
    id: r.id,
    subject: r.subject,
    createdAt: r.createdAt,
    lastMessageAt: r.lastMessageAt,
    createdById: r.createdById,
    mine: r.createdById === user.id,
    participants: r.participants.map((p) => ({ id: p.user.id, name: p.user.name, role: p.user.role, audience: p.audience })),
    lastMessage: r.messages[0]
      ? {
          id: r.messages[0].id,
          body: r.messages[0].body,
          createdAt: r.messages[0].createdAt,
          senderId: r.messages[0].senderId,
          senderName: r.messages[0].sender.name,
        }
      : null,
    unreadCount: unreadMap.get(r.id) ?? 0,
    iAmParticipant: r.participants.some((p) => p.userId === user.id),
    iAmAuthor: authoredSet.has(r.id) || r.createdById === user.id,
  }));
}

/** Full conversation with every message — only for participants and authors. */
export async function getConversation(user: User, conversationId: string) {
  const conv = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: {
      participants: { include: { user: { select: userSelect } }, orderBy: { audience: "asc" } },
      messages: { orderBy: { createdAt: "asc" }, take: 300, include: { sender: { select: userSelect } } },
    },
  });
  if (!conv) return null;
  const isParty = conv.participants.some((p) => p.userId === user.id) || conv.messages.some((m) => m.senderId === user.id);
  if (!isParty) return null;
  return conv;
}

/** Unread messages for the badge: messages in my conversations I haven't seen. */
export const getUnreadMessageCount = cache(async (user: User): Promise<number> => {
  const rows = await prisma.$queryRawUnsafe<{ count: number }[]>(
    `SELECT count(*)::int AS count
       FROM "Message" m
       JOIN "ConversationParticipant" p ON p."conversationId" = m."conversationId" AND p."userId" = $1
      WHERE m."senderId" <> $1
        AND (p."lastReadAt" IS NULL OR m."createdAt" > p."lastReadAt")`,
    user.id,
  );
  return rows[0]?.count ?? 0;
});

/** Mark every message in a conversation as read for me (read receipt). */
export async function markConversationRead(user: User, conversationId: string): Promise<boolean> {
  const res = await prisma.conversationParticipant.updateMany({
    where: { conversationId, userId: user.id },
    data: { lastReadAt: new Date() },
  });
  return res.count > 0;
}

async function notifyParties(
  conversationId: string,
  actor: User,
  subject: string | null,
  body: string,
  audienceIds: string[],
): Promise<number> {
  const targets = audienceIds.filter((id) => id !== actor.id);
  const results = await Promise.allSettled(
    targets.map((id) =>
      notifyUser(id, {
        type: "MESSAGE",
        title: `New message from ${actor.name}`,
        body: subject?.trim() || body.slice(0, 120),
        link: `/messages/${conversationId}`,
      }),
    ),
  );
  return results.filter((r) => r.status === "fulfilled").length;
}

/**
 * §9: one message, many recipients, single action. Delivers to every TO and CC
 * recipient in a single transaction; returns the true delivered count.
 */
export async function sendMessage(
  user: User,
  input: { toIds: string[]; ccIds?: string[]; subject?: string; body: string },
) {
  const body = input.body.trim();
  if (!body) throw new ServiceError("validation_error", "Message body is required", 422);
  if (body.length > 4000) throw new ServiceError("validation_error", "Message is too long (4000 characters max)", 422);
  const subject = input.subject?.trim() ? input.subject.trim().slice(0, 140) : null;

  const directory = await getRecipients(user);
  const selection = resolveRecipientSelection(directory.map((d) => d.id), input.toIds, input.ccIds, user.id);
  if (!selection.ok) throw new ServiceError("forbidden", selection.error, 403);

  const conversationId = await prisma.$transaction(async (tx) => {
    const conv = await tx.conversation.create({ data: { subject, createdById: user.id } });
    await tx.conversationParticipant.createMany({
      data: [
        ...selection.to.map((userId) => ({ conversationId: conv.id, userId, audience: "TO" as const })),
        ...selection.cc.map((userId) => ({ conversationId: conv.id, userId, audience: "CC" as const })),
      ],
    });
    await tx.message.create({ data: { conversationId: conv.id, senderId: user.id, body } });
    return conv.id;
  });

  const delivered = await notifyParties(conversationId, user, subject, body, [...selection.to, ...selection.cc]);
  await recordAudit({
    actorId: user.id,
    action: "message.send",
    entity: "Conversation",
    entityId: conversationId,
    summary: `Message to ${selection.to.length} recipient${selection.to.length === 1 ? "" : "s"}${selection.cc.length ? ` (+${selection.cc.length} CC)` : ""}${subject ? ` · "${subject}"` : ""}`,
    meta: { to: selection.to.length, cc: selection.cc.length, notified: delivered },
  });

  return { conversationId, to: selection.to.length, cc: selection.cc.length, delivered };
}

/** Reply inside an existing conversation — participants/authors only. */
export async function replyToConversation(user: User, conversationId: string, rawBody: string) {
  const body = rawBody.trim();
  if (!body) throw new ServiceError("validation_error", "Reply body is required", 422);
  if (body.length > 4000) throw new ServiceError("validation_error", "Reply is too long (4000 characters max)", 422);

  const conv = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: {
      participants: { select: { userId: true } },
      messages: { distinct: ["senderId"], select: { senderId: true } },
    },
  });
  if (!conv) throw new ServiceError("not_found", "Conversation not found", 404);
  const parties = new Set<string>([...conv.participants.map((p) => p.userId), ...conv.messages.map((m) => m.senderId)]);
  if (!parties.has(user.id)) throw new ServiceError("forbidden", "This conversation is not yours", 403);

  const message = await prisma.$transaction(async (tx) => {
    const created = await tx.message.create({ data: { conversationId, senderId: user.id, body } });
    await tx.conversation.update({ where: { id: conversationId }, data: { lastMessageAt: new Date() } });
    // Authors who are not participants still get read-state parity on their own send.
    await tx.conversationParticipant.updateMany({ where: { conversationId, userId: user.id }, data: { lastReadAt: new Date() } });
    return created;
  });

  await notifyParties(conversationId, user, conv.subject, body, [...parties]);
  await recordAudit({
    actorId: user.id,
    action: "message.reply",
    entity: "Conversation",
    entityId: conversationId,
    summary: `Replied in conversation${conv.subject ? ` "${conv.subject}"` : ""}`,
  });

  return message;
}
