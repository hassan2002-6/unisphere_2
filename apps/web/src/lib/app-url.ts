import { headers } from "next/headers";

/**
 * Absolute base URL of the running deployment — used for links we hand out
 * (activation links, Clerk invitation redirects).
 *
 * `NEXT_PUBLIC_APP_URL` is the configured source of truth; when it is missing
 * (it was missing on the production deployment, which turned every invitation
 * redirect into a useless relative "/sign-in"), fall back to the request's own
 * forwarded host so links always point at the site the admin is actually on.
 */
export async function appBaseUrl(): Promise<string> {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, "");
  if (configured) return configured;

  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  if (!host) return "http://localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  return `${proto}://${host}`;
}

/** Our native account-activation route (ticket → set your own password). */
export function activationPath(ticket: string): string {
  return `/activate?__clerk_ticket=${encodeURIComponent(ticket)}`;
}
