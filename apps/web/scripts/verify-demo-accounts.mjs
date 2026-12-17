/**
 * Demo-account login verification (demo phase 2).
 *
 * Signs every demo persona in through the real sign-in form with the
 * documented demo password — no tickets, no shortcuts — and records the
 * outcome. Accounts that are deactivated on purpose (isActive=false) are
 * expected to be refused and are reported as such.
 *
 *   bun scripts/verify-demo-accounts.mjs            # all personas
 *   DEMO_PASSWORD=… bun scripts/verify-demo-accounts.mjs
 */

import { readFileSync, rmSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { prisma } from "@unisphere/db";

const BASE = (process.env.BASE || "http://localhost:3000").replace(/\/$/, "");
const CHROME = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const ENV_PATH = resolve(process.cwd(), ".env.local");
const PROFILE_ROOT = resolve(process.env.TMPDIR || process.env.TEMP || ".", "unisphere-demo-logins");
const PASSWORD = process.env.DEMO_PASSWORD || "UniSphere#Demo2026";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function launch(name, port) {
  const profile = resolve(PROFILE_ROOT, name);
  rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 400 });
  mkdirSync(profile, { recursive: true });
  const chrome = spawn(
    CHROME,
    ["--headless=new", "--disable-gpu", "--no-first-run", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--window-size=1280,1200", "about:blank"],
    { stdio: "ignore" },
  );
  let version = null;
  for (let i = 0; i < 80 && !version; i++) {
    try {
      version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
    } catch {
      await sleep(250);
    }
  }
  if (!version) throw new Error("chrome never exposed the CDP port");
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
  });
  let id = 0;
  const pending = new Map();
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) {
      pending.get(d.id)(d);
      pending.delete(d.id);
    }
  };
  const send = (method, params = {}) =>
    new Promise((res) => {
      const n = ++id;
      pending.set(n, res);
      ws.send(JSON.stringify({ id: n, method, params }));
    }).then((m) => m.result ?? {});
  const js = async (expr) => {
    const out = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
    if (out.exceptionDetails) throw new Error("eval: " + out.exceptionDetails.text);
    return out.result?.value;
  };
  await send("Page.enable");
  await send("Runtime.enable");
  return { chrome, send, js, kill: () => spawnSync("taskkill", ["/F", "/T", "/PID", String(chrome.pid)], { stdio: "ignore" }) };
}

async function type(b, selector, text) {
  await b.js(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.focus(); return true; })()`);
  await b.send("Input.insertText", { text });
  await sleep(100);
}

async function tryLogin(email, index) {
  const b = await launch(`acct-${index}`, 9900 + index * 2);
  try {
    await b.send("Page.navigate", { url: `${BASE}/sign-in` });
    for (let i = 0; i < 80; i++) {
      await sleep(250);
      if ((await b.js(`!!document.querySelector('#identifier')`)) === true) break;
    }
    for (let i = 0; i < 60; i++) {
      await sleep(250);
      const ready = await b.js(`(() => { const i = document.querySelector('#identifier'); return !!i && Object.keys(i).some((k) => k.startsWith('__react')); })()`);
      if (ready) break;
    }
    await type(b, "#identifier", email);
    await type(b, "#password", PASSWORD);
    await sleep(300);
    await b.js(`(() => { [...document.querySelectorAll('button')].find((x) => /sign in/i.test(x.textContent))?.click(); return true; })()`);
    for (let i = 0; i < 120; i++) {
      await sleep(250);
      const path = await b.js("location.pathname").catch(() => "?");
      if (path.startsWith("/dashboard")) {
        const role = await b.js("document.body.innerText.slice(0, 400)");
        return { result: "PASS", detail: path, role };
      }
      if (path === "/account-disabled") return { result: "BLOCKED", detail: "/account-disabled" };
      const body = await b.js("document.body?.innerText ?? ''").catch(() => "");
      if (i > 20 && /incorrect|no password|not found|deactivated|too many|verification/i.test(body)) {
        return { result: "FAIL", detail: (body.match(/(incorrect|no password|not found|deactivated|too many|verification)[^\n]{0,60}/i) ?? ["error"])[0] };
      }
    }
    return { result: "FAIL", detail: "no redirect" };
  } finally {
    b.kill();
  }
}

async function main() {
  let env = {};
  try {
    for (const line of readFileSync(ENV_PATH, "utf8").split(/\r?\n/)) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (m) env[m[1]] = m[2];
    }
  } catch {
    env = {};
  }
  const only = (process.env.EMAILS || "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
  const users = await prisma.user.findMany({
    where: { email: only.length ? { in: only } : { endsWith: "@shu.edu.pk" } },
    orderBy: [{ role: "asc" }, { registrationNo: "asc" }],
    include: { studentProfile: true },
  });
  mkdirSync(PROFILE_ROOT, { recursive: true });
  const rows = [];
  let i = 0;
  for (const u of users) {
    // A row that never got a Clerk identity cannot sign in — say so instead of
    // pretending the password failed.
    // Students must sign in with their assigned Student ID, not their email;
    // staff can use either their University ID or email.
    const loginAs = u.registrationNo ?? u.employeeId ?? u.email;
    const outcome = u.clerkId.startsWith("pending:")
      ? { result: "BLOCKED", detail: "no authentication account" }
      : await tryLogin(loginAs, i++);
    const expected = !u.isActive || u.clerkId.startsWith("pending:") ? "BLOCKED" : "PASS";
    const verdict = outcome.result === expected ? "ok" : "mismatch";
    rows.push({
      role: u.role,
      id: u.registrationNo ?? u.employeeId ?? "—",
      email: u.email,
      active: u.isActive,
      result: outcome.result,
      detail: outcome.detail,
      verdict,
    });
    console.log(`${outcome.result.padEnd(8)} ${u.role.padEnd(11)} ${(u.registrationNo ?? u.employeeId ?? "—").padEnd(10)} ${u.email.padEnd(30)} ${outcome.detail}`);
  }
  const ok = rows.filter((r) => r.verdict === "ok").length;
  console.log(`\n${ok}/${rows.length} demo accounts behave as expected (password sign-in)`);
  console.log("RESULTS_JSON=" + JSON.stringify(rows));
  await prisma.$disconnect();
  process.exit(ok === rows.length ? 0 : 1);
}

main().catch(async (e) => {
  console.error("aborted:", e instanceof Error ? e.message : e);
  await prisma.$disconnect().catch(() => {});
  process.exit(1);
});
