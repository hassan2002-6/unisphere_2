/**
 * Pure Gmail Web Compose URL builder (client-safe — no nodemailer import).
 *
 * Gmail's compose URL has a practical length limit, so the body stays compact:
 * role, institutional ID, initial password (when present), portal link and the
 * QR quick-login link. Everything is URL-encoded once.
 */

export type GmailComposeInput = {
  to: string;
  name?: string;
  role: string;
  institutionalId: string;
  initialPassword?: string;
  loginUrl: string;
  qrUrl: string;
};

export function buildGmailComposeUrl(input: GmailComposeInput): string {
  const greeting = input.name ? `Hello ${input.name},` : "Hello,";
  const body = [
    greeting,
    "",
    "Your UniSphere account is ready.",
    `Role: ${input.role}`,
    `University / Student ID: ${input.institutionalId}`,
    input.initialPassword ? `Initial password: ${input.initialPassword}` : "",
    `Portal login: ${input.loginUrl}`,
    `Quick-login QR link: ${input.qrUrl}`,
    "",
    "Open the QR link on your phone to sign in instantly, or upload the attached QR card on the sign-in page.",
    "",
    "UniSphere — Salim Habib University",
  ]
    .filter(Boolean)
    .join("\n");

  const params = new URLSearchParams({
    view: "cm",
    fs: "1",
    to: input.to,
    su: `Your UniSphere account (${input.institutionalId})`,
    body,
  });
  return `https://mail.google.com/mail/?${params.toString()}`;
}
