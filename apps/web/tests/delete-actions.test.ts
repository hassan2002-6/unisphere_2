import { beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "@unisphere/db";

/**
 * Delete flows are DB-mutating, so these tests mock the Prisma client at the
 * module boundary and assert both the authorization decision and the exact
 * transaction writes. The service still runs its real role checks.
 */
const db = vi.hoisted(() => {
  const tx = {
    formEvent: { deleteMany: vi.fn() },
    formSubmission: { delete: vi.fn() },
    enrollmentRequestItem: { deleteMany: vi.fn() },
    enrollmentRequest: { delete: vi.fn() },
  };
  return {
    tx,
    prisma: {
      formSubmission: { findUnique: vi.fn() },
      enrollmentRequest: { findFirst: vi.fn() },
      auditLog: { create: vi.fn() },
      $transaction: vi.fn(),
    },
  };
});

vi.mock("@/lib/db", () => ({ prisma: db.prisma }));

import { deleteSubmission } from "@/server/services/forms";
import { deleteEnrollmentRequest } from "@/server/services/enrollment";

const user = (id: string, role: User["role"]): User => ({ id, role } as User);

beforeEach(() => {
  vi.clearAllMocks();
  db.prisma.$transaction.mockImplementation(async (fn: (tx: typeof db.tx) => unknown) => fn(db.tx));
  db.prisma.auditLog.create.mockResolvedValue({});
});

describe("deleteSubmission", () => {
  it("lets the submitter delete their own submission and its events", async () => {
    db.prisma.formSubmission.findUnique.mockResolvedValue({
      id: "sub-1",
      submittedById: "student-1",
      status: "SUBMITTED",
      template: { title: "Leave Application" },
    });

    await deleteSubmission(user("student-1", "STUDENT"), "sub-1");

    expect(db.tx.formEvent.deleteMany).toHaveBeenCalledWith({ where: { submissionId: "sub-1" } });
    expect(db.tx.formSubmission.delete).toHaveBeenCalledWith({ where: { id: "sub-1" } });
    expect(db.prisma.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: "form.delete", entityId: "sub-1" }),
      }),
    );
  });

  it("rejects a different student before touching the transaction", async () => {
    db.prisma.formSubmission.findUnique.mockResolvedValue({
      id: "sub-1",
      submittedById: "student-1",
      status: "SUBMITTED",
      template: { title: "Leave Application" },
    });

    await expect(deleteSubmission(user("student-2", "STUDENT"), "sub-1")).rejects.toMatchObject({
      status: 403,
    });
    expect(db.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("returns 404 for a missing submission", async () => {
    db.prisma.formSubmission.findUnique.mockResolvedValue(null);

    await expect(deleteSubmission(user("student-1", "STUDENT"), "missing")).rejects.toMatchObject({
      status: 404,
    });
  });

  it("lets an administrator delete any submission", async () => {
    db.prisma.formSubmission.findUnique.mockResolvedValue({
      id: "sub-1",
      submittedById: "student-1",
      status: "APPROVED",
      template: { title: "Leave Application" },
    });

    await deleteSubmission(user("admin-1", "ADMIN"), "sub-1");

    expect(db.tx.formSubmission.delete).toHaveBeenCalledWith({ where: { id: "sub-1" } });
  });
});

describe("deleteEnrollmentRequest", () => {
  it("lets the owner cancel a pending request and removes its items", async () => {
    db.prisma.enrollmentRequest.findFirst.mockResolvedValue({
      id: "req-1",
      status: "PENDING",
      items: [{ class: { courseCode: "CS-803" } }],
    });

    await deleteEnrollmentRequest(user("student-1", "STUDENT"), "req-1");

    expect(db.tx.enrollmentRequestItem.deleteMany).toHaveBeenCalledWith({ where: { requestId: "req-1" } });
    expect(db.tx.enrollmentRequest.delete).toHaveBeenCalledWith({ where: { id: "req-1" } });
    expect(db.prisma.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: "enrollment.cancel", entityId: "req-1" }),
      }),
    );
  });

  it("refuses to delete a request that has already been decided", async () => {
    db.prisma.enrollmentRequest.findFirst.mockResolvedValue({
      id: "req-1",
      status: "APPROVED",
      items: [{ class: { courseCode: "CS-803" } }],
    });

    await expect(deleteEnrollmentRequest(user("student-1", "STUDENT"), "req-1")).rejects.toMatchObject({
      status: 409,
    });
    expect(db.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("returns 404 when the request belongs to another student", async () => {
    db.prisma.enrollmentRequest.findFirst.mockResolvedValue(null);

    await expect(deleteEnrollmentRequest(user("student-2", "STUDENT"), "req-1")).rejects.toMatchObject({
      status: 404,
    });
  });
});
