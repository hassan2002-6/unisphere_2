#!/usr/bin/env bun
/**
 * Real-browser verification that a QR quick-login card works for every role and
 * lands on the correct role dashboard. Run against `next start` with .env.local:
 *   bun --env-file=.env.local scripts/verify-qr-login-roles.mjs
 *
 * Uses the five primary demonstration accounts; it never changes the database.
 * QR tokens/tickets are never printed.
 */
import { mkdirSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { prisma } from "@unisphere/db";
import { buildQrCard } from "../src/server/qr-auth";

const BASE = (process.env.BASE || "http://localhost:3000").replace(/\/$/, "");
const CHROME = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PROFILE_ROOT = resolve(process.env.TMPDIR || process.env.TEMP || ".", "unisphere-qr-roles");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PERSONAS = [
  { id: "S22CSC001", lookup: { registrationNo: "S22CSC001" }, role: "STUDENT", expected: "Student portal" },
  { id: "FAC001", lookup: { employeeId: "FAC001" }, role: "FACULTY", expected: "Faculty portal" },
  { id: "COORD001", lookup: { employeeId: "COORD001" }, role: "COORDINATOR", expected: "Coordinator portal" },
  { id: "FYP001", lookup: { employeeId: "FYP001" }, role: "FYP_HEAD", expected: "FYP Head portal" },
  { id: "ADMIN001", lookup: { employeeId: "ADMIN001" }, role: "ADMIN", expected: "Administrator portal" },
];

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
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
      "--window-size=1440,1200",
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
  if (!version) throw new Error(`chrome never exposed CDP port ${port}`);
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
  return {
    send,
    js,
    kill: () => {
      try {
        ws.close();
      } catch {
        // ignore
      }
      spawnSync("taskkill", ["/F", "/T", "/PID", String(chrome.pid)], { stdio: "ignore" });
    },
  };
}

async function main() {
  mkdirSync(PROFILE_ROOT, { recursive: true });
  for (let i = 0; i < PERSONAS.length; i++) {
    const persona = PERSONAS[i];
    const user = await prisma.user.findFirst({
      where: persona.lookup,
      select: { id: true, role: true, registrationNo: true, employeeId: true, accountStatus: true, isActive: true, qrVersion: true },
    });
    if (!user) {
      check(`${persona.role} primary account exists`, false, persona.id);
      continue;
    }
    check(
      `${persona.role} primary account is active`,
      user.role === persona.role && user.accountStatus === "ACTIVE" && user.isActive === true,
    );
    const card = await buildQrCard(
      { id: user.id, role: user.role, registrationNo: user.registrationNo, employeeId: user.employeeId, qrVersion: user.qrVersion },
      BASE,
    );
    const browser = await launch(`qr-${persona.role.toLowerCase()}`, 9850 + i * 2);
    try {
      await browser.send("Page.navigate", { url: card.url });
      let path = "";
      let body = "";
      for (let attempt = 0; attempt < 160; attempt++) {
        await sleep(250);
        try {
          path = await browser.js("location.pathname");
          body = await browser.js("document.body?.innerText ?? ''");
        } catch {
          continue;
        }
        if (path.startsWith("/dashboard") && body.toLowerCase().includes(persona.expected.toLowerCase())) break;
      }
      check(`${persona.role} QR login opens /dashboard`, path.startsWith("/dashboard"), path || "no navigation");
      check(
        `${persona.role} QR login lands on the correct role dashboard`,
        body.toLowerCase().includes(persona.expected.toLowerCase()),
        persona.expected,
      );
      await browser.send("Page.navigate", { url: `${BASE}/profile` });
      for (let attempt = 0; attempt < 120; attempt++) {
        await sleep(250);
        try {
          if ((await browser.js("location.pathname")) === "/profile") {
            body = await browser.js("document.body?.innerText ?? ''");
            if (body.includes("Change password") && body.includes("UniSphere quick-login card")) break;
          }
        } catch {
          // still navigating
        }
      }
      check(
        `${persona.role} has own QR card and Change password option in My Profile`,
        body.includes("UniSphere quick-login card") && body.includes("Change password") && body.includes(persona.id),
      );
    } catch (error) {
      check(`${persona.role} QR browser login`, false, error instanceof Error ? error.message : String(error));
    } finally {
      browser.kill();
      await sleep(300);
    }
  }
}

try {
  await main();
} catch (error) {
  check("QR role suite", false, error instanceof Error ? error.message : String(error));
} finally {
  await prisma.$disconnect().catch(() => {});
  const failed = results.filter((r) => !r.ok);
  console.log(`\nQR role summary: ${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length > 0) process.exitCode = 1;
}
