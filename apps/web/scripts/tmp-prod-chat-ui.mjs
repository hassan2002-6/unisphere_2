/** One prod sign-in: chat answer vs the student's Exams page. */
import { prisma } from "@unisphere/db";
import { getScheduleData, minToLabel } from "../src/server/services/schedule";
import { formatExamDate } from "../src/server/ai/records";
import { rmSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { spawn, spawnSync } from "node:child_process";

const BASE = process.env.BASE || "https://unisphere-hazel.vercel.app";
const PASSWORD = process.env.DEMO_PASSWORD || "UniSphere#Demo2026";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const student = await prisma.user.findFirstOrThrow({ where: { email: "student@shu.edu.pk" } });
const data = await getScheduleData(student);
const today = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate());
const next = data.classes
  .flatMap((c) => c.exams.map((e) => ({ ...e, code: c.courseCode })))
  .filter((e) => e.date.getTime() >= today)
  .sort((a, b) => a.date.getTime() - b.date.getTime() || a.startMin - b.startMin)[0];
const expectedDate = formatExamDate(next.date);
console.log("expected:", next.code, expectedDate, `${minToLabel(next.startMin)}–${minToLabel(next.endMin)}`, next.hall);

const profile = resolve(process.env.TMPDIR || ".", "prod-chat-ui");
rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 400 });
mkdirSync(profile, { recursive: true });
const chrome = spawn(
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  ["--headless=new", "--disable-gpu", "--no-first-run", "--remote-debugging-port=9961", `--user-data-dir=${profile}`, "--window-size=1440,2200", "about:blank"],
  { stdio: "ignore" },
);
let up = null;
for (let i = 0; i < 140 && !up; i++) {
  try {
    up = await (await fetch("http://127.0.0.1:9961/json/version")).json();
  } catch {
    await sleep(200);
  }
}
const list = await (await fetch("http://127.0.0.1:9961/json/list")).json();
const ws = new WebSocket(list.find((t) => t.type === "page").webSocketDebuggerUrl);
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
const js = async (expr) => (await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true })).result?.value;
const type = async (sel, text) => {
  await js(`(() => { const el = document.querySelector('${sel}'); el?.focus(); return !!el; })()`);
  await send("Input.insertText", { text });
};
await send("Page.enable");
await send("Runtime.enable");

    await send("Page.navigate", { url: `${BASE}/sign-in` });
    for (let i = 0; i < 200; i++) {
      await sleep(300);
      if (await js("!!document.querySelector('#identifier')")) break;
    }
    // The inputs are server-rendered; Clerk's client must be loaded before a
    // click can do anything (a pre-hydration click is silently swallowed).
    for (let i = 0; i < 120; i++) {
      const ready = await js("Boolean(window.Clerk && (window.Clerk.loaded || window.Clerk.client))");
      if (ready) break;
      await sleep(250);
    }
    await sleep(600);
    await type("#identifier", "student@shu.edu.pk");
    await type("#password", PASSWORD);
    await sleep(600);
    let signedIn = false;
    for (let attempt = 0; attempt < 3 && !signedIn; attempt++) {
      await js(`(() => { const b = [...document.querySelectorAll('button')].find((x) => /^sign in$/i.test(x.textContent.trim())); b?.click(); return true; })()`);
      for (let i = 0; i < 120; i++) {
        await sleep(400);
        if ((await js("location.pathname")) === "/dashboard") {
          signedIn = true;
          break;
        }
      }
    }
console.log("signed in:", signedIn, "| path:", await js("location.pathname"));
if (!signedIn) {
  const body = (await js("document.body.innerText")) || "";
  console.log("sign-in page note:", body.replace(/\s+/g, " ").slice(0, 220));
  spawnSync("taskkill", ["/F", "/T", "/PID", String(chrome.pid)], { stdio: "ignore" });
  await prisma.$disconnect();
  process.exit(1);
}

await send("Page.navigate", { url: `${BASE}/chat` });
for (let i = 0; i < 160; i++) {
  await sleep(300);
  if (await js("!!document.querySelector('textarea[name=\"question\"]')")) break;
}
await sleep(2500);
let answer = "";
for (let attempt = 0; attempt < 3 && !answer; attempt++) {
  await type('textarea[name="question"]', "When is my next exam?");
  await sleep(800);
  await js(`(() => { const f = document.querySelector('textarea[name="question"]')?.closest('form'); (f?.querySelector('button[type="submit"]') ?? { click() {} }).click(); return true; })()`);
  for (let i = 0; i < 40; i++) {
    await sleep(500);
    const text = (await js("document.body.innerText")) || "";
    if (text.includes(next.code) || /no upcoming examination/i.test(text)) {
      answer = text;
      break;
    }
  }
}
console.log("chat answered:", Boolean(answer), "| has code:", answer.includes(next.code), "| date:", answer.includes(expectedDate), "| hall:", answer.includes(next.hall ?? ""));
const bubble = answer.slice(Math.max(0, answer.indexOf("Your next examination")) - 40, answer.indexOf("Your next examination") + 420);
console.log("answer excerpt:", bubble.replace(/\s+/g, " ").slice(0, 420));

await send("Page.navigate", { url: `${BASE}/exams` });
await sleep(5000);
const page = (await js("document.body.innerText")) || "";
console.log("exams page:", page.includes(expectedDate), page.includes(next.hall ?? ""), "| code:", page.includes(next.code));

spawnSync("taskkill", ["/F", "/T", "/PID", String(chrome.pid)], { stdio: "ignore" });
await prisma.$disconnect();
process.exit(answer.includes(next.code) && page.includes(expectedDate) ? 0 : 1);
