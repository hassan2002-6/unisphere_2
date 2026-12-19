import nodemailer from "nodemailer";

export { buildGmailComposeUrl } from "@/lib/gmail-compose";

/**
 * Credential delivery for provisioned accounts.
 *
 * SMTP is optional: when neither SMTP_USER/SMTP_PASS nor
 * GMAIL_USER/GMAIL_APP_PASSWORD are present the portal still creates the
 * account and shows the credentials + QR card in the UI; this function then
 * returns `smtp_not_configured` instead of throwing. Nothing here logs a
 * password.
 */

export type MailResult = {
  sent: boolean;
  reason?: "smtp_not_configured" | "send_failed" | "skipped" | "no_credentials";
};

export type WelcomeEmailInput = {
  to: string;
  name: string;
  role?: string;
  institutionalId: string;
  initialPassword?: string;
  loginUrl: string;
  activationUrl?: string;
  /** `activation` = account is pending and the holder must choose a password. */
  kind?: "welcome" | "activation";
  /** Fresh QR quick-login URL and its PNG attachment. */
  qrUrl?: string;
  qrPng?: Buffer;
};

type SmtpSettings = {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
};

function smtpSettings(): SmtpSettings | null {
  const gmailUser = process.env.GMAIL_USER?.trim();
  const gmailPass = process.env.GMAIL_APP_PASSWORD;
  if (gmailUser && gmailPass) {
    return {
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      user: gmailUser,
      pass: gmailPass,
      from: process.env.SMTP_FROM?.trim() || gmailUser,
    };
  }

  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPass = process.env.SMTP_PASS;
  if (!smtpUser || !smtpPass) return null;
  const parsedPort = Number.parseInt(process.env.SMTP_PORT ?? "465", 10);
  return {
    host: process.env.SMTP_HOST?.trim() || "smtp.gmail.com",
    port: Number.isFinite(parsedPort) ? parsedPort : 465,
    secure: (process.env.SMTP_SECURE ?? "true").toLowerCase() !== "false",
    user: smtpUser,
    pass: smtpPass,
    from: process.env.SMTP_FROM?.trim() || smtpUser,
  };
}

export function smtpConfigured(): boolean {
  return smtpSettings() !== null;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * Send the welcome email. Returns a result object for every outcome; callers
 * must never surface a red error banner when SMTP is simply not configured.
 */
export async function sendWelcomeEmail(input: WelcomeEmailInput): Promise<MailResult> {
  const smtp = smtpSettings();
  if (!smtp) return { sent: false, reason: "smtp_not_configured" };
  if (!input.initialPassword && !input.activationUrl && !input.qrUrl) {
    return { sent: false, reason: "no_credentials" };
  }

  const role = escapeHtml(input.role ?? "Portal user");
  const institutionalId = escapeHtml(input.institutionalId);
  const loginUrl = escapeHtml(input.loginUrl);
  const activationUrl = input.activationUrl ? escapeHtml(input.activationUrl) : "";
  const qrUrl = input.qrUrl ? escapeHtml(input.qrUrl) : "";
  const password = input.initialPassword ? escapeHtml(input.initialPassword) : "";

  const passwordBlock = password
    ? `<tr><td style="padding:6px 0;color:#555">Initial password</td><td style="padding:6px 0;font-family:monospace;font-weight:700">${password}</td></tr>`
    : "";
  const isActivation = input.kind === "activation";
  const heading = isActivation ? "Activate your UniSphere account" : "Welcome to UniSphere";
  const intro = isActivation
    ? `Hello ${escapeHtml(input.name)}, your Salim Habib University portal account has been created. Set your own password using the single-use activation link below.`
    : `Hello ${escapeHtml(input.name)}, your Salim Habib University portal account is ready.`;
  const activationBlock = activationUrl
    ? `<p style="margin:18px 0 0"><a href="${activationUrl}" style="background:#c8102e;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">${isActivation ? "Activate your account" : "Set or change your password"}</a></p>
       <p style="color:#777;font-size:12px;margin-top:10px">The link is single-use and expires in 24 hours.</p>`
    : "";
  const qrBlock = qrUrl
    ? `<div style="margin-top:18px;padding:14px;border:1px solid #eee;border-radius:8px;background:#fafafa">
         <p style="margin:0 0 8px;font-weight:600">Quick login with your QR card</p>
         <img src="cid:unisphere-qr" alt="UniSphere quick-login QR" width="190" height="190" style="display:block;background:#fff;padding:6px;border-radius:6px" />
         <p style="margin:8px 0 0;font-size:12px;color:#666">Upload this card on the sign-in page or open <a href="${qrUrl}" style="color:#c8102e">${qrUrl}</a>.</p>
       </div>`
    : "";

  const html = `<!doctype html>
<html><body style="margin:0;background:#f5f5f5;font-family:'Segoe UI',Tahoma,Arial,sans-serif;color:#222">
  <div style="max-width:560px;margin:0 auto;padding:24px">
    <div style="background:#fff;border:1px solid #e5e5e5;border-radius:10px;overflow:hidden">
      <div style="height:5px;background:#c8102e"></div>
      <div style="padding:24px">
        <h1 style="font-size:19px;margin:0 0 6px">${heading}</h1>
        <p style="color:#555;margin:0 0 18px">${intro}</p>
        <table style="width:100%;font-size:14px;border-collapse:collapse">
          <tr><td style="padding:6px 0;color:#555">Role</td><td style="padding:6px 0;font-weight:600">${role}</td></tr>
          <tr><td style="padding:6px 0;color:#555">Student / University ID</td><td style="padding:6px 0;font-family:monospace;font-weight:700">${institutionalId}</td></tr>
          ${passwordBlock}
        </table>
        <p style="margin:18px 0 0">Sign in at <a href="${loginUrl}" style="color:#c8102e">${loginUrl}</a>.</p>
        ${activationBlock}
        ${qrBlock}
        <p style="color:#777;font-size:12px;margin-top:24px">If you were not expecting this account, contact the Course Coordinator or University Administration.</p>
      </div>
    </div>
    <p style="color:#999;font-size:11px;text-align:center;margin-top:14px">UniSphere — Salim Habib University</p>
  </div>
</body></html>`;

  const textLines = [
    `Hello ${input.name},`,
    "",
    input.kind === "activation"
      ? "Your UniSphere account has been created. Activate it and set your own password using the single-use link below."
      : "Your UniSphere account is ready.",
    `Role: ${input.role ?? "Portal user"}`,
    `Student / University ID: ${input.institutionalId}`,
    input.initialPassword ? `Initial password: ${input.initialPassword}` : "",
    input.kind === "activation" ? "" : `Sign in: ${input.loginUrl}`,
    input.activationUrl ? `Activate / set your password: ${input.activationUrl}` : "",
    input.qrUrl ? `Quick-login QR link: ${input.qrUrl}` : "",
    "",
    "If you were not expecting this account, contact the Course Coordinator or University Administration.",
    "",
    "UniSphere — Salim Habib University",
  ].filter(Boolean);

  try {
    const transporter = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      auth: { user: smtp.user, pass: smtp.pass },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
    await transporter.sendMail({
      from: smtp.from,
      to: input.to,
      subject: isActivation
        ? `Activate your UniSphere account (${input.institutionalId})`
        : `Your UniSphere account (${input.institutionalId})`,
      text: textLines.join("\n"),
      html,
      attachments: input.qrPng
        ? [{ filename: "unisphere-qr-login.png", content: input.qrPng, cid: "unisphere-qr" }]
        : undefined,
    });
    return { sent: true };
  } catch (error) {
    console.warn("[mailer] credential email failed:", error instanceof Error ? error.message : "unknown error");
    return { sent: false, reason: "send_failed" };
  }
}
