/**
 * To/CC recipient selection rules (W3 §9) — pure functions shared by the
 * service (authoritative) and unit tests.
 *
 * Rules:
 *  - at least one TO recipient;
 *  - the sender can never be a recipient of their own message;
 *  - duplicates inside TO (and inside CC) collapse to one entry;
 *  - a recipient present in both TO and CC stays TO only (no accidental dupes
 *    across fields);
 *  - every recipient must be on the sender's permitted directory — the client
 *    list is never trusted;
 *  - a sane cap keeps a single send from fanning out unboundedly.
 */

export const MAX_RECIPIENTS = 25;

export type RecipientSelection =
  | { ok: true; to: string[]; cc: string[] }
  | { ok: false; error: string };

const clean = (ids: readonly string[] | undefined): string[] =>
  [...new Set((ids ?? []).map((id) => id.trim()).filter(Boolean))];

export function resolveRecipientSelection(
  directoryIds: readonly string[],
  toIds: readonly string[] | undefined,
  ccIds: readonly string[] | undefined,
  senderId: string,
): RecipientSelection {
  const to = clean(toIds);
  const ccRaw = clean(ccIds);

  if (to.length === 0) return { ok: false, error: "Select at least one recipient in To." };
  if (to.includes(senderId)) return { ok: false, error: "You cannot send a message to yourself." };

  // CC keeps order; removes self and anything already in TO (TO wins).
  const cc = ccRaw.filter((id) => id !== senderId && !to.includes(id));

  if (to.length + cc.length > MAX_RECIPIENTS) {
    return { ok: false, error: `A single message can address up to ${MAX_RECIPIENTS} recipients.` };
  }

  const allowed = new Set(directoryIds);
  for (const id of [...to, ...cc]) {
    if (!allowed.has(id)) {
      return { ok: false, error: "One of the selected recipients is not on your permitted recipient list." };
    }
  }

  return { ok: true, to, cc };
}
