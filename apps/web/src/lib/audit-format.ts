/**
 * Shared rendering for audit-log change details (W2 §5 audit history).
 * Audit rows written by the profile/account services store a `changes` map of
 * `field → { from, to }`; both the My Profile history and the admin account
 * history render it with this helper.
 */
export function renderChangeDetail(meta: unknown): string | null {
  if (!meta || typeof meta !== "object" || !("changes" in meta)) return null;
  const changes = (meta as { changes?: Record<string, { from?: string | null; to?: string | null }> }).changes;
  if (!changes || typeof changes !== "object") return null;
  const parts = Object.entries(changes).map(([field, pair]) => `${field}: ${pair?.from ?? "none"} -> ${pair?.to ?? "none"}`);
  return parts.length > 0 ? parts.join(" | ") : null;
}
