import { beforeAll, describe, expect, it } from "vitest";
import {
  buildQrLoginUrl,
  createQrLoginToken,
  generateQrDataUrl,
  verifyQrLoginToken,
} from "@/server/qr-auth";
import { buildGmailComposeUrl } from "@/lib/gmail-compose";
import { buildAccountProfileData, generateInitialPassword, validateCreateAccountInput } from "@/server/services/accounts";
import type { Role } from "@unisphere/db";

const user = {
  id: "user-123",
  role: "STUDENT",
  registrationNo: "S26CSC001",
  employeeId: null,
};

beforeAll(() => {
  process.env.QR_AUTH_SECRET = "admin-qr-gmail-test-secret";
});

describe("QR login tokens", () => {
  it("round-trips a valid token", () => {
    const token = createQrLoginToken(user);
    expect(verifyQrLoginToken(token)).toEqual({ ok: true, userId: "user-123" });
  });

  it("rejects an expired token", () => {
    const token = createQrLoginToken(user, -1);
    expect(verifyQrLoginToken(token)).toMatchObject({ ok: false, reason: "expired" });
  });

  it("rejects a tampered signature", () => {
    const token = createQrLoginToken(user);
    const [payload, signature] = token.split(".");
    const tampered = `${payload}.${signature.slice(0, -1)}${signature.endsWith("A") ? "B" : "A"}`;
    expect(verifyQrLoginToken(tampered)).toMatchObject({ ok: false, reason: "bad_signature" });
  });

  it("rejects malformed input", () => {
    expect(verifyQrLoginToken("not-a-token")).toMatchObject({ ok: false });
    expect(verifyQrLoginToken("")).toMatchObject({ ok: false, reason: "malformed" });
  });

  it("builds an absolute /qr-login URL and a PNG data URL", async () => {
    const token = createQrLoginToken(user);
    const url = buildQrLoginUrl(token, "https://portal.example.edu");
    expect(url.startsWith("https://portal.example.edu/qr-login?t=")).toBe(true);

    const dataUrl = await generateQrDataUrl(url);
    expect(dataUrl.startsWith("data:image/png;base64,")).toBe(true);
    expect(dataUrl.length).toBeGreaterThan(500);
  });
});

describe("Gmail compose URL", () => {
  it("includes the recipient, role, ID, password and QR link encoded", () => {
    const url = buildGmailComposeUrl({
      to: "new.user@gmail.com",
      name: "New User",
      role: "Faculty",
      institutionalId: "FAC005",
      initialPassword: "SHU@Ab12cd",
      loginUrl: "https://portal.example.edu/sign-in",
      qrUrl: "https://portal.example.edu/qr-login?t=abc.def",
    });
    expect(url.startsWith("https://mail.google.com/mail/?")).toBe(true);
    const params = new URL(url).searchParams;
    expect(params.get("to")).toBe("new.user@gmail.com");
    expect(params.get("body")).toContain("Role: Faculty");
    expect(params.get("body")).toContain("FAC005");
    expect(params.get("body")).toContain("SHU@Ab12cd");
    expect(params.get("body")).toContain("qr-login?t=abc.def");
  });
});

describe("createAccount validation & profile payloads", () => {
  it("rejects short names and invalid emails", () => {
    expect(validateCreateAccountInput("A", "a@b.com")).toBeTruthy();
    expect(validateCreateAccountInput("Ayesha Khan", "not-an-email")).toBeTruthy();
    expect(validateCreateAccountInput("Ayesha Khan", "ayesha@shu.edu.pk")).toBeNull();
  });

  it("generates a Clerk-safe strong password", () => {
    const password = generateInitialPassword();
    expect(password.startsWith("SHU@")).toBe(true);
    expect(password.length).toBeGreaterThanOrEqual(15);
    expect(/[A-Za-z]/.test(password)).toBe(true);
    expect(/\d/.test(password)).toBe(true);
  });

  it("writes a complete StudentProfile for students", () => {
    const payload = buildAccountProfileData({
      name: "Ayesha Khan",
      email: "ayesha@shu.edu.pk",
      role: "STUDENT",
      program: "BSCS",
      batch: "2026",
      semester: 1,
      section: "A",
      phone: "+92 300 1234567",
      personalEmail: "ayesha@gmail.com",
      address: "Karachi",
    });
    expect(payload.studentProfile?.create).toMatchObject({
      program: "BSCS",
      batch: "2026",
      semester: 1,
      section: "A",
      phone: "+92 300 1234567",
      personalEmail: "ayesha@gmail.com",
      address: "Karachi",
    });
    expect(payload.facultyProfile).toBeUndefined();
  });

  it("writes a complete FacultyProfile for every staff role", () => {
    const roles: Role[] = ["FACULTY", "COORDINATOR", "FYP_HEAD", "ADMIN"];
    for (const role of roles) {
      const payload = buildAccountProfileData({
        name: `${role} User`,
        email: `${role.toLowerCase()}@shu.edu.pk`,
        role,
        designation: "Assistant Professor — AI/ML",
        office: "F-210",
        officeHours: "Mon–Thu, 11:00–13:00",
        phone: "+92 300 7654321",
        personalEmail: "staff@gmail.com",
      });
      expect(payload.studentProfile).toBeUndefined();
      expect(payload.facultyProfile?.create).toMatchObject({
        designation: "Assistant Professor — AI/ML",
        office: "F-210",
        officeHours: "Mon–Thu, 11:00–13:00",
        phone: "+92 300 7654321",
        personalEmail: "staff@gmail.com",
      });
    }
  });
});
