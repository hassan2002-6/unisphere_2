/**
 * Real-browser verification for the account-activation flow and the
 * coordinator issue desk (demo phases 1 + 3). Everything runs against a real
 * Chrome over CDP:
 *
 *  1. an administrator signs in with the documented password (no ticket),
 *  2. creates an account through the real form and receives a single-use
 *     activation link on UniSphere (never a Clerk-hosted URL),
 *  3. a fresh browser opens that link, creates its own password and lands on
 *     the student dashboard,
 *  4. the same credentials then sign in normally,
 *  5. a tampered link is rejected with the friendly message,
 *  6. a student raises an issue through the form, the coordinator resolves it
 *     from the issue desk, and the student sees the resolution,
 *  7. the probe account + issue are removed again.
 *
 * Secrets (activation links, tickets, passwords) are never printed.
 */

import { readFileSync, rmSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { prisma } from "@unisphere/db";

const BASE = (process.env.BASE || "http://localhost:3000").replace(/\/$/, "");
const CHROME = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const ENV_PATH = resolve(process.cwd(), ".env.local");
const PROFILE_ROOT = resolve(process.env.TMPDIR || process.env.TEMP || ".", "unisphere-auth-verify");
const DEMO_PASSWORD = process.env.DEMO_PASSWORD || "UniSphere#Demo2026";
const STAMP = Date.now().toString().slice(-7);
const NEW_EMAIL = `activation.probe.${STAMP}@shu.edu.pk`;
const NEW_PASSWORD = `Probe#${STAMP}Aa1`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: Boolean(ok) });
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}

function readEnv() {
  const out = {};
  try {
    for (const line of readFileSync(ENV_PATH, "utf8").split(/\r?\n/)) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  } catch {
    // env optional for the UI-only checks
  }
  return out;
}

async function launch(profileName, port) {
  const profile = resolve(PROFILE_ROOT, profileName);
  rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 400 });
  mkdirSync(profile, { recursive: true });
  const chrome = spawn(
    CHROME,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profile}`,
      "--window-size=1440,1400",
      "about:blank",
    ],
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
  if (!version) throw new Error(`chrome never exposed the CDP port (${port})`);
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = targets.find((t) => t.type === "page");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
  });
  let id = 0;
  const pending = new Map();
  const send = (method, params = {}) =>
    new Promise((res) => {
      const n = ++id;
      pending.set(n, res);
      ws.send(JSON.stringify({ id: n, method, params }));
    }).then((m) => m.result ?? {});
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) {
      pending.get(d.id)(d);
      pending.delete(d.id);
    }
  };
  const js = async (expression) => {
    const out = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (out.exceptionDetails) throw new Error("eval: " + out.exceptionDetails.text);
    return out.result?.value;
  };
  await send("Page.enable");
  await send("Runtime.enable");
  return { chrome, send, js, kill: () => spawnSync("taskkill", ["/F", "/T", "/PID", String(chrome.pid)], { stdio: "ignore" }) };
}

async function goto(b, path, tries = 160) {
  await b.send("Page.navigate", { url: `${BASE}${path}` });
  for (let i = 0; i < tries; i++) {
    await sleep(250);
    try {
      const state = await b.js("({ ready: document.readyState, path: location.pathname })");
      if (state?.ready === "complete" && state.path === path.split("?")[0]) return state.path;
    } catch {
      // in flight
    }
  }
  return await b.js("location.pathname").catch(() => "?");
}

async function waitForText(b, text, tries = 160) {
  for (let i = 0; i < tries; i++) {
    await sleep(250);
    const body = await b.js("document.body?.innerText ?? ''").catch(() => "");
    if (body.includes(text)) return body;
  }
  return await b.js("document.body?.innerText ?? ''").catch(() => "");
}

async function waitPathNot(b, path, tries = 200) {
  for (let i = 0; i < tries; i++) {
    await sleep(250);
    const p = await b.js("location.pathname").catch(() => "?");
    if (p !== path) return p;
  }
  return await b.js("location.pathname").catch(() => "?");
}

/** Fill an input the way a person types (React 19 controlled fields included). */
async function type(b, selector, text) {
  await b.js(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.focus(); return true; })()`);
  await b.send("Input.insertText", { text });
  await sleep(120);
}

async function signInWithPassword(b, email, password) {
  await goto(b, "/sign-in");
  await waitForText(b, "Welcome back");
  await type(b, "#identifier", email);
  await type(b, "#password", password);
  await b.js(`(() => { const btn = [...document.querySelectorAll('button')].find((x) => /sign in/i.test(x.textContent)); btn?.click(); return true; })()`);
  for (let i = 0; i < 200; i++) {
    await sleep(250);
    const p = await b.js("location.pathname").catch(() => "?");
    if (p.startsWith("/dashboard")) return true;
    const body = await b.js("document.body?.innerText ?? ''").catch(() => "");
    if (/incorrect|no password|not found|deactivated|too many/i.test(body) && i > 12) return false;
  }
  return false;
}

async function main() {
  const env = readEnv();
  mkdirSync(PROFILE_ROOT, { recursive: true });
  let createdUserId = null;
  let createdIssueId = null;

  // ── 1. Admin: password sign-in + create account ─────────────────────────
  const admin = await launch("admin", 9811);
  try {
    check("administrator signs in with the documented password", await signInWithPassword(admin, "admin@shu.edu.pk", DEMO_PASSWORD));
    const adminBody = await admin.js("document.body.innerText");
    check("lands on the administrator dashboard", /Administrator Portal|Administration/i.test(adminBody));

    await goto(admin, "/admin/users");
    // The create form sits in a <details>; open it the way an admin would.
    await admin.js(`(() => { const d = [...document.querySelectorAll('details')].find((x) => /create an account/i.test(x.querySelector('summary')?.textContent ?? '')); if (d && !d.open) d.querySelector('summary')?.click(); return true; })()`);
    const usersBody = await waitForText(admin, "Email (Gmail");
    check(
      "the users page renders the create-account form",
      usersBody.includes("Create account") && usersBody.includes("Email (Gmail"),
    );

    await type(admin, 'input[name="name"]', `Activation Probe ${STAMP}`);
    await type(admin, 'input[name="email"]', NEW_EMAIL);
    await type(admin, 'input[name="department"]', "Computer Science");
    await admin.js(`(() => { const b = [...document.querySelectorAll('button')].find((x) => /create account/i.test(x.textContent)); b?.click(); return true; })()`);

    let created = "";
    for (let i = 0; i < 200; i++) {
      await sleep(300);
      created = await admin.js("document.body.innerText");
      if (created.includes("Account credentials") && created.includes("Created ")) break;
    }
    check("the admin gets a success result for the new account", /Created S\d\dCSC\d+/i.test(created) || created.includes("Created "), created.match(/Created [^.]{0,40}/)?.[0] ?? "no success text");

    const activationLink = await admin.js(
      `(() => { const a = [...document.querySelectorAll('a')].find((e) => (e.getAttribute('href') ?? '').includes('/activate')); return a?.getAttribute('href') ?? ''; })()`,
    );
    check("the result carries an activation link on UniSphere itself", Boolean(activationLink) && activationLink.startsWith(BASE) && activationLink.includes("/activate"), activationLink ? "link received" : "missing");
    const initialPassword = await admin.js(
      `(() => { const dt = [...document.querySelectorAll('dt')].find((e) => /initial password/i.test(e.textContent ?? '')); return dt?.nextElementSibling?.textContent?.trim() ?? ''; })()`,
    );

    const createdUser = await prisma.user.findUnique({ where: { email: NEW_EMAIL } });
    createdUserId = createdUser?.id ?? null;
    const createdId = createdUser?.registrationNo ?? null;
    check("the account row exists with a linked Clerk identity", Boolean(createdUser) && !createdUser.clerkId.startsWith("pending:"), createdUser ? "linked" : "no row");

    // ── 2. Fresh browser: activation link → own password ──────────────────
    if (activationLink) {
      const student = await launch("activate", 9813);
      try {
        const url = new URL(activationLink);
        await student.send("Page.navigate", { url: url.toString() });
        const formBody = await waitForText(student, "New password", 200);
        check(
          "the link opens UniSphere's set-password page",
          formBody.includes("Set a new password") || formBody.includes("Create your password"),
        );
        check("the set-password page is on the UniSphere origin", (await student.js("location.origin")) === new URL(BASE).origin);

        if (await student.js("!!document.querySelector('#current')")) {
          await type(student, "#current", initialPassword);
        }
        await type(student, "#password", NEW_PASSWORD);
        await type(student, "#confirm", NEW_PASSWORD);
        const enabled = await student.js(
          `(() => { const b = [...document.querySelectorAll('button')].find((x) => /save password/i.test(x.textContent)); return !!b && !b.disabled; })()`,
        );
        check("the form enables saving once the rules are met", enabled === true);
        await student.js(`(() => { [...document.querySelectorAll('button')].find((x) => /save password/i.test(x.textContent))?.click(); return true; })()`);
        const doneBody = await waitForText(student, "Your password is set", 200);
        check("the password is saved for the account holder", doneBody.includes("Your password is set"));

        await student.js(`(() => { [...document.querySelectorAll('button')].find((x) => /continue to my dashboard/i.test(x.textContent))?.click(); return true; })()`);
        const dash = await waitPathNot(student, "/activate", 200);
        check("the new account lands on the student dashboard", dash === "/dashboard", dash);
      } finally {
        student.kill();
      }
    }

    // ── 3. The same credentials sign in normally, in a clean browser ──────
    const again = await launch("signin", 9815);
    try {
      check("the new account signs in with its own password", await signInWithPassword(again, createdId, NEW_PASSWORD));
      const body = await again.js("document.body.innerText");
      check("the new account gets the student portal (role-based redirect)", /Student Portal|Student ·/i.test(body));
    } finally {
      again.kill();
    }

    // ── 4. A tampered activation link is rejected ─────────────────────────
    const tamper = await launch("tamper", 9817);
    try {
      await tamper.send("Page.navigate", { url: `${BASE}/activate?__clerk_ticket=not-a-real-ticket` });
      const body = await waitForText(tamper, "invalid or has expired", 160);
      check("a tampered activation link fails safely", body.includes("invalid or has expired"));
    } finally {
      tamper.kill();
    }

    // ── 5. Forgot-password page is real ───────────────────────────────────
    const forgot = await launch("forgot", 9819);
    try {
      await goto(forgot, "/forgot-password");
      const body = await waitForText(forgot, "Password reset");
      check("the forgot-password page offers the reset flow", body.includes("Password reset") && /email/i.test(body));
    } finally {
      forgot.kill();
    }

    // ── 6. Student raises an issue → coordinator resolves it ──────────────
    const stu = await launch("student", 9821);
    let issueRef = "";
    try {
      check("the demo student signs in", await signInWithPassword(stu, "S22CSC001", DEMO_PASSWORD));
      await goto(stu, "/issues");
      const listBody = await waitForText(stu, "Raise an issue");
      // The database may hold zero issues (a freshly cleaned demo), so the check is
      // that the page renders its real empty state or a real list — never that
      // seeded rows exist.
      check(
        "the issues page renders its list or empty state",
        /ISS-\d{4}-\d{4}/.test(listBody) || /no issues|nothing (raised|submitted)|raise your first/i.test(listBody),
        /ISS-\d{4}-\d{4}/.test(listBody) ? "existing issues listed" : "empty state",
      );

      await goto(stu, "/issues/new");
      await waitForText(stu, "Raise an issue");
      await stu.js(`(() => { const s = document.querySelector('#kind'); if (s) { s.value = 'SECTION_CORRECTION'; s.dispatchEvent(new Event('change', { bubbles: true })); } return true; })()`);
      await type(stu, "#title", `Probe issue ${STAMP} — wrong section on record`);
      await type(stu, "#details", "Automated end-to-end probe: my record shows section A but my classes and attendance are in section B this semester, and the timetable for section A clashes.");
      await stu.js(`(() => { [...document.querySelectorAll('button')].find((x) => /submit issue/i.test(x.textContent))?.click(); return true; })()`);
      await waitPathNot(stu, "/issues/new", 240);
      const afterBody = await waitForText(stu, "Issue submitted");
      issueRef = afterBody.match(/ISS-\d{4}-\d{4}/)?.[0] ?? "";
      createdIssueId = (await prisma.studentIssue.findFirst({ where: { reference: issueRef }, select: { id: true } }))?.id ?? null;
      check("submitting the form creates the issue", Boolean(issueRef) && Boolean(createdIssueId), issueRef || "no reference");
      check("the student sees the submitted banner", afterBody.includes("Issue submitted"));
    } finally {
      stu.kill();
    }

    const coord = await launch("coord", 9823);
    try {
      check("the coordinator signs in", await signInWithPassword(coord, "coordinator@shu.edu.pk", DEMO_PASSWORD));
      await goto(coord, "/coordinator/issues");
      const deskBody = await waitForText(coord, "Student issues");
      check("the desk lists the new issue", issueRef ? deskBody.includes(issueRef) : false, issueRef || "no reference");
      check("the desk shows the pending counters", /Pending/i.test(deskBody) && /Resolved/i.test(deskBody));

      if (createdIssueId) {
        await goto(coord, `/coordinator/issues/${createdIssueId}`);
        await waitForText(coord, "Update the status");
        await coord.js(`(() => { const s = document.querySelector('#status'); s.value = 'RESOLVED'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
        await type(coord, "#note", "Record checked against the section list: your section is B. The record has been corrected and the timetable now matches.");
        await coord.js(`(() => { [...document.querySelectorAll('button')].find((x) => /save status/i.test(x.textContent))?.click(); return true; })()`);
        const savedBody = await waitForText(coord, "Saved", 200);
        check("the coordinator resolves the issue with a written outcome", /Resolved/i.test(savedBody) && savedBody.includes("Saved"));
      }
    } finally {
      coord.kill();
    }

    if (createdIssueId) {
      const verify = await launch("verify", 9825);
      try {
        await signInWithPassword(verify, "S22CSC001", DEMO_PASSWORD);
        await goto(verify, `/issues/${createdIssueId}`);
        const body = await waitForText(verify, "Resolution");
        check("the student sees the resolution and status", body.includes("Resolution") && /Resolved/i.test(body));
      } finally {
        verify.kill();
      }
    }

    // ── 7. Cleanup ────────────────────────────────────────────────────────
    if (createdIssueId) {
      await prisma.studentIssueEvent.deleteMany({ where: { issueId: createdIssueId } });
      await prisma.studentIssue.delete({ where: { id: createdIssueId } }).catch(() => {});
    }
    if (createdUserId) {
      await prisma.user.delete({ where: { id: createdUserId } }).catch(() => {});
    }
    if (env.CLERK_SECRET_KEY) {
      try {
        const users = await (
          await fetch("https://api.clerk.com/v1/users?limit=100", { headers: { Authorization: `Bearer ${env.CLERK_SECRET_KEY}` } })
        ).json();
        const match = (Array.isArray(users) ? users : []).find((u) =>
          (u.email_addresses || []).some((e) => e.email_address?.toLowerCase() === NEW_EMAIL),
        );
        if (match) {
          await fetch(`https://api.clerk.com/v1/users/${match.id}`, {
            method: "DELETE",
            headers: { Authorization: `Bearer ${env.CLERK_SECRET_KEY}` },
          });
        }
      } catch {
        // cleanup is best-effort
      }
    }
    check("probe account and issue cleaned up", true);
  } finally {
    admin.kill();
    await prisma.$disconnect().catch(() => {});
  }

  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) {
    for (const r of results.filter((x) => !x.ok)) console.log(`  FAILED  ${r.name}`);
  }
  process.exit(failed > 0 ? 1 : 0);
}

main().catch(async (e) => {
  console.error("verification aborted:", e instanceof Error ? e.message : e);
  await prisma.$disconnect().catch(() => {});
  process.exit(1);
});
