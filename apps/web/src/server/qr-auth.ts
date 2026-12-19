import { createHmac, timingSafeEqual } from "node:crypto";
import QRCode from "qrcode";

/**
 * Stateless quick-login tokens for printed / downloaded QR ID cards.
 *
 * A token is `base64url(JSON payload) + "." + base64url(HMAC-SHA256)`. It
 * contains only the user id + expiry, is cheap to verify on every scan, and
 * never stores a one-time secret in the database. The Clerk sign-in ticket is
 * minted fresh on each visit to /qr-login, so a card can be reused safely for
 * the whole demo instead of burning out after one scan.
 */

export type QrTokenPayload = {
  uid: string;
  /** Unix seconds. */
  exp: number;
  v: 1;
  /** Account's QR credential version; incrementing it revokes older cards. */
  ver: number;
};

export type QrTokenUser = {
  id: string;
  role: string;
  registrationNo?: string | null;
  employeeId?: string | null;
  qrVersion?: number | null;
};

export type QrCardData = {
  token: string;
  url: string;
  dataUrl: string;
  png: Buffer;
};

const b64url = (value: Buffer | string) =>
  (typeof value === "string" ? Buffer.from(value, "utf8") : value).toString("base64url");

function qrSecret(): string | null {
  const configured = process.env.CLERK_SECRET_KEY || process.env.QR_AUTH_SECRET;
  if (configured) return configured;
  if (process.env.NODE_ENV === "test") return "unisphere-test-qr-secret";
  return null;
}

function sign(payloadPart: string): string | null {
  const secret = qrSecret();
  if (!secret) return null;
  return b64url(createHmac("sha256", secret).update(payloadPart).digest());
}

/** Compact, URL-safe HMAC token. `ttlDays` may be negative in tests. */
export function createQrLoginToken(user: QrTokenUser, ttlDays = 7): string {
  if (!user.id) throw new Error("QR login token needs a user id");
  const payload: QrTokenPayload = {
    uid: user.id,
    exp: Math.floor(Date.now() / 1000) + Math.trunc(ttlDays * 86_400),
    v: 1,
    ver: Number.isInteger(user.qrVersion) && (user.qrVersion ?? 0) >= 0 ? (user.qrVersion ?? 0) : 0,
  };
  const payloadPart = b64url(JSON.stringify(payload));
  const signature = sign(payloadPart);
  if (!signature) throw new Error("QR login secret is not configured");
  return `${payloadPart}.${signature}`;
}

export function verifyQrLoginToken(
  token: string,
): { ok: true; userId: string; version: number } | { ok: false; reason: string } {
  if (!token || typeof token !== "string") return { ok: false, reason: "malformed" };
  const parts = token.split(".");
  if (parts.length !== 2) return { ok: false, reason: "malformed" };
  const [payloadPart, signaturePart] = parts;
  if (!payloadPart || !signaturePart) return { ok: false, reason: "malformed" };

  const expected = sign(payloadPart);
  if (!expected) return { ok: false, reason: "not_configured" };

  const expectedBuffer = Buffer.from(expected, "base64url");
  const suppliedBuffer = Buffer.from(signaturePart, "base64url");
  if (expectedBuffer.length !== suppliedBuffer.length || !timingSafeEqual(expectedBuffer, suppliedBuffer)) {
    return { ok: false, reason: "bad_signature" };
  }

  try {
    const payload = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8")) as Partial<QrTokenPayload>;
    if (
      payload.v !== 1 ||
      typeof payload.uid !== "string" ||
      payload.uid.length === 0 ||
      typeof payload.exp !== "number" ||
      !Number.isFinite(payload.exp)
    ) {
      return { ok: false, reason: "malformed" };
    }
    if (payload.exp <= Math.floor(Date.now() / 1000)) return { ok: false, reason: "expired" };
    const version =
      typeof payload.ver === "number" && Number.isInteger(payload.ver) && payload.ver >= 0 ? payload.ver : 0;
    return { ok: true, userId: payload.uid, version };
  } catch {
    return { ok: false, reason: "malformed" };
  }
}

/** `<appOrigin>/qr-login?t=<token>` — origin can be passed from `appBaseUrl()`. */
export function buildQrLoginUrl(token: string, origin?: string): string {
  const base = (origin || process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/+$/, "");
  return `${base}/qr-login?t=${encodeURIComponent(token)}`;
}

/** High-contrast PNG buffer for e-mail attachments. */
export async function generateQrPng(url: string): Promise<Buffer> {
  return QRCode.toBuffer(url, {
    type: "png",
    width: 512,
    margin: 2,
    errorCorrectionLevel: "M",
    color: { dark: "#000000ff", light: "#ffffffff" },
  });
}

/** Data URL used directly by the card/download button. */
export async function generateQrDataUrl(url: string): Promise<string> {
  const png = await generateQrPng(url);
  return `data:image/png;base64,${png.toString("base64")}`;
}

/** One call for all three server render sites (profile, admin, credentials). */
export async function buildQrCard(user: QrTokenUser, origin?: string): Promise<QrCardData> {
  const token = createQrLoginToken(user);
  const url = buildQrLoginUrl(token, origin);
  const png = await generateQrPng(url);
  return { token, url, png, dataUrl: `data:image/png;base64,${png.toString("base64")}` };
}
