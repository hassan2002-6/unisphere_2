import { describe, expect, it } from "vitest";
import { MAX_RECIPIENTS, resolveRecipientSelection } from "@/lib/message-policy";

/**
 * W3 — §9 To/CC recipient rules (unit level; the E2E suite exercises the same
 * rules against the database and the services).
 */

const DIRECTORY = ["a", "b", "c", "d", "e"];
const SENDER = "me";

describe("resolveRecipientSelection()", () => {
  it("accepts a plain To list and keeps order", () => {
    const res = resolveRecipientSelection(DIRECTORY, ["b", "a"], [], SENDER);
    expect(res).toEqual({ ok: true, to: ["b", "a"], cc: [] });
  });

  it("splits To and CC without touching either set", () => {
    const res = resolveRecipientSelection(DIRECTORY, ["a"], ["c", "d"], SENDER);
    expect(res).toEqual({ ok: true, to: ["a"], cc: ["c", "d"] });
  });

  it("requires at least one To recipient", () => {
    const res = resolveRecipientSelection(DIRECTORY, [], ["a"], SENDER);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.toLowerCase()).toContain("at least one recipient");
  });

  it("never allows the sender to be a recipient", () => {
    const res = resolveRecipientSelection(DIRECTORY, [SENDER], [], SENDER);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.toLowerCase()).toContain("yourself");
  });

  it("collapses duplicates inside To and inside CC", () => {
    const res = resolveRecipientSelection(DIRECTORY, ["a", "a", "a"], ["c", "c"], SENDER);
    expect(res).toEqual({ ok: true, to: ["a"], cc: ["c"] });
  });

  it("prevents accidental duplicates across To and CC — To wins", () => {
    const res = resolveRecipientSelection(DIRECTORY, ["a"], ["a", "b"], SENDER);
    expect(res).toEqual({ ok: true, to: ["a"], cc: ["b"] });
  });

  it("silently drops the sender from CC (never a self-copy)", () => {
    const res = resolveRecipientSelection(DIRECTORY, ["a"], [SENDER, "b"], SENDER);
    expect(res).toEqual({ ok: true, to: ["a"], cc: ["b"] });
  });

  it("rejects anyone outside the permitted directory", () => {
    const res = resolveRecipientSelection(DIRECTORY, ["a", "outsider"], [], SENDER);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.toLowerCase()).toContain("permitted recipient list");
  });

  it("rejects a CC-only outsider too", () => {
    const res = resolveRecipientSelection(DIRECTORY, ["a"], ["outsider"], SENDER);
    expect(res.ok).toBe(false);
  });

  it("ignores blank/whitespace ids", () => {
    const res = resolveRecipientSelection(DIRECTORY, ["a", "  ", ""], ["  "], SENDER);
    expect(res).toEqual({ ok: true, to: ["a"], cc: [] });
  });

  it("caps fan-out at MAX_RECIPIENTS", () => {
    const directory = Array.from({ length: MAX_RECIPIENTS + 5 }, (_, i) => `u${i}`);
    const res = resolveRecipientSelection(directory, directory, [], SENDER);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain(String(MAX_RECIPIENTS));
  });

  it("accepts exactly MAX_RECIPIENTS", () => {
    const directory = Array.from({ length: MAX_RECIPIENTS }, (_, i) => `u${i}`);
    const res = resolveRecipientSelection(directory, directory, [], SENDER);
    expect(res.ok).toBe(true);
  });
});
