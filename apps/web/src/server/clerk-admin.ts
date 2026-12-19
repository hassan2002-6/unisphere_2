/**
 * Clerk Backend helpers — server-side account provisioning (spec §4, §5).
 *
 * The project already talks to Clerk's REST API directly with the secret key
 * (see scripts/link-clerk-users.ts); the same thin wrapper is reused here so
 * there is no second authentication system. Secrets are never logged.
 */

const SECRET = process.env.CLERK_SECRET_KEY;

export class ClerkAdminError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ClerkAdminError";
  }
}

export function clerkConfigured(): boolean {
  return Boolean(SECRET);
}

async function clerk<T>(path: string, init?: RequestInit): Promise<T> {
  if (!SECRET) throw new ClerkAdminError(0, "CLERK_SECRET_KEY is not configured");
  const res = await fetch(`https://api.clerk.com/v1${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${SECRET}`,
      "content-type": "application/json",
      ...init?.headers,
    },
  });
  if (!res.ok) {
    throw new ClerkAdminError(res.status, `clerk ${path} → ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
  return res.json() as Promise<T>;
}

export type ClerkUserLite = {
  id: string;
  email_addresses?: { email_address: string }[];
  password_enabled?: boolean;
  external_accounts?: { provider?: string }[];
};

/** Clerk's `?email_address[]=` filter is unreliable (and paged) — scan all pages. */
export async function findClerkUserByEmail(email: string): Promise<ClerkUserLite | undefined> {
  const target = email.toLowerCase();
  let offset = 0;
  for (;;) {
    const page = await clerk<ClerkUserLite[]>(`/users?limit=100&offset=${offset}`);
    if (!Array.isArray(page) || page.length === 0) return undefined;
    const match = page.find((u) => u.email_addresses?.some((e) => e.email_address?.toLowerCase() === target));
    if (match) return match;
    if (page.length < 100) return undefined;
    offset += 100;
  }
}

/**
 * How does this account actually authenticate? Password-provisioned university
 * accounts use the password form; accounts created through Google have no
 * password at all and must use the Google button — the sign-in form tells the
 * user which one applies instead of leaving them with a raw Clerk error.
 */
export async function getClerkAuthSummary(
  email: string,
): Promise<{ passwordEnabled: boolean; googleLinked: boolean } | undefined> {
  const user = await findClerkUserByEmail(email);
  if (!user) return undefined;
  return {
    passwordEnabled: user.password_enabled === true,
    googleLinked: (user.external_accounts ?? []).some((a) => a.provider === "oauth_google"),
  };
}

/**
 * Secure account activation: the account holder receives Clerk's invitation
 * email and sets their own password (never a plaintext password set by us).
 *
 * NOTE: the invitation e-mail itself is delivered by Clerk (on a development
 * instance its link points at Clerk's hosted portal, not this site), so the
 * flow is always paired with our own `/activate` link — see `createAccount`.
 */
export async function inviteClerkUser(email: string, redirectUrl: string): Promise<{ id: string }> {
  return clerk<{ id: string }>("/invitations", {
    method: "POST",
    body: JSON.stringify({ email_address: email, redirect_url: redirectUrl }),
  });
}

/**
 * Create the Clerk user. When a password is supplied it is set immediately so
 * the holder can sign in as soon as the account row exists; without one the
 * user is passwordless and an activation ticket is the only way in.
 *
 * `bypass_client_trust` is a user-level setting applied afterwards (Clerk's
 * create endpoint does not take it); the password itself is still required.
 */
export async function createClerkUser(email: string, fullName: string, password?: string): Promise<{ id: string }> {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  const first = parts[0] ?? email.split("@")[0];
  const last = parts.slice(1).join(" ");
  const created = await clerk<{ id: string }>("/users", {
    method: "POST",
    body: JSON.stringify({
      email_address: [email],
      first_name: first,
      ...(last ? { last_name: last } : {}),
      ...(password ? { password, skip_password_checks: false } : { skip_password_requirement: true }),
    }),
  });
  try {
    await setClerkBypassClientTrust(created.id);
  } catch {
    // best-effort; the user.created webhook retries this
  }
  return created;
}

/** Single Clerk identity lookup (for activation/password state checks). */
export async function getClerkUserById(clerkId: string): Promise<ClerkUserLite | undefined> {
  if (!clerkId || clerkId.startsWith("pending:")) return undefined;
  try {
    return await clerk<ClerkUserLite>(`/users/${clerkId}`);
  } catch (error) {
    if (error instanceof ClerkAdminError && error.status === 404) return undefined;
    throw error;
  }
}

/** Set or replace a Clerk user's password (used when re-provisioning/recovering an identity). */
export async function setClerkPassword(
  clerkId: string,
  password: string,
  opts: { signOutOfOtherSessions?: boolean } = {},
): Promise<void> {
  await clerk(`/users/${clerkId}`, {
    method: "PATCH",
    body: JSON.stringify({
      password,
      ...(opts.signOutOfOtherSessions ? { sign_out_of_other_sessions: true } : {}),
    }),
  });
}

/** Server-side password verification for self-service password change. */
export async function verifyClerkPassword(clerkId: string, password: string): Promise<boolean> {
  if (!clerkId || clerkId.startsWith("pending:")) return false;
  try {
    await clerk(`/users/${clerkId}/verify_password`, {
      method: "POST",
      body: JSON.stringify({ password }),
    });
    return true;
  } catch (error) {
    if (error instanceof ClerkAdminError && (error.status === 400 || error.status === 422)) return false;
    throw error;
  }
}

export type ClerkInvitationLite = {
  id: string;
  email_address: string;
  status: "pending" | "accepted" | "revoked" | "expired" | string;
};

/** Truthful invitation state — Clerk returns pending even if the mail bounced. */
export async function findPendingInvitation(email: string): Promise<ClerkInvitationLite | undefined> {
  const page = await clerk<ClerkInvitationLite[]>("/invitations?limit=100&status=pending");
  const target = email.toLowerCase();
  return (Array.isArray(page) ? page : []).find((i) => i.email_address?.toLowerCase() === target);
}

/** Deactivating an account must actually block authentication, not just hide UI. */
export async function setClerkBanned(clerkId: string, banned: boolean): Promise<void> {
  await clerk(`/users/${clerkId}`, {
    method: "PATCH",
    body: JSON.stringify({ banned, ...(banned ? {} : {}) }),
  });
}

/**
 * Device Trust (formerly "Client trust") forces an email code on the first
 * password sign-in from a new device. University mailboxes in the demo
 * (@shu.edu.pk) can't receive that code, so provisioning dead-ends sign-in —
 * every provisioned account bypasses the check (the password is still
 * required). Kept per-account rather than instance-wide so the instance
 * setting stays at its default posture.
 */
export async function setClerkBypassClientTrust(clerkId: string): Promise<void> {
  await clerk(`/users/${clerkId}`, {
    method: "PATCH",
    body: JSON.stringify({ bypass_client_trust: true }),
  });
}

/**
 * Mirror the UniSphere role into Clerk `publicMetadata`.
 *
 * Convenience only: Clerk's dashboard then shows who is who. The database stays
 * authoritative — `src/` never reads this, so a tampered Clerk metadata value
 * cannot grant a permission (see docs/PERMISSIONS.md and tests/security.test.ts).
 */
export async function setClerkPublicMetadata(clerkId: string, metadata: Record<string, unknown>): Promise<void> {
  await clerk(`/users/${clerkId}/metadata`, {
    method: "PATCH",
    body: JSON.stringify({ public_metadata: metadata }),
  });
}

/**
 * Single-use sign-in ticket for admin-assisted account recovery (§5 "reset or
 * initiate password recovery"). Minted server-side, handed to the admin once,
 * consumable only by the target account, expires quickly.
 */
export async function createClerkSignInToken(clerkId: string, expiresInSeconds = 900): Promise<string> {
  const res = await clerk<{ token: string }>("/sign_in_tokens", {
    method: "POST",
    body: JSON.stringify({ user_id: clerkId, expires_in_seconds: expiresInSeconds }),
  });
  return res.token;
}

/** Alias used by the QR quick-login flow (fresh ticket on every scan). */
export async function createClerkSignInTicket(clerkId: string, expiresInSeconds = 900): Promise<string> {
  return createClerkSignInToken(clerkId, expiresInSeconds);
}

/** Remove a Clerk identity (E2E cleanup only; the portal never deletes accounts). */
export async function deleteClerkUser(clerkId: string): Promise<void> {
  if (!clerkId || clerkId.startsWith("pending:")) return;
  await clerk(`/users/${clerkId}`, { method: "DELETE" });
}
