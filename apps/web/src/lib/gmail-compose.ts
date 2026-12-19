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
  qrUrl?: string;
  activationUrl?: string;
  pendingActivation?: boolean;
};

export function buildGmailComposeUrl(input: GmailComposeInput): string {
  const greeting = input.name ? `Hello ${input.name},` : "Hello,";
  const body = [
    greeting,
    "",
    input.pendingActivation
      ? "Your UniSphere account has been created. Activate it and choose your own password using the single-use link below."
      : "Your UniSphere account is ready.",
    `Role: ${input.role}`,
    `University / Student ID: ${input.institutionalId}`,
    input.initialPassword ? `Initial password: ${input.initialPassword}` : "",
    input.activationUrl ? `Activation link (single-use, 24 hours): ${input.activationUrl}` : "",
    input.pendingActivation ? "" : `Portal login: ${input.loginUrl}`,
    input.qrUrl ? `Quick-login QR link: ${input.qrUrl}` : "",
    "",
    input.pendingActivation
      ? "After activation, sign in with your Student / University ID and the password you chose."
      : "Open the QR link on your phone to sign in instantly, or upload the attached QR card on the sign-in page.",
    "",
    "UniSphere — Salim Habib University",
  ]
    .filter(Boolean)
    .join("\n");

  const params = new URLSearchParams({
    view: "cm",
    fs: "1",
    to: input.to,
    su: input.pendingActivation
      ? `Activate your UniSphere account (${input.institutionalId})`
      : `Your UniSphere account (${input.institutionalId})`,
    body,
  });
  return `https://mail.google.com/mail/?${params.toString()}`;
}
