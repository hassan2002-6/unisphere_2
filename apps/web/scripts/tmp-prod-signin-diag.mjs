/** Diagnose prod sign-in: button state, any error text, longer wait, screenshot. */
import { rmSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";

const BASE = process.env.BASE || "https://unisphere-hazel.vercel.app";
const PASSWORD = process.env.DEMO_PASSWORD || "UniSphere#Demo2026";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const profile = resolve(process.env.TMPDIR || ".", "prod-signin-diag");
rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 400 });
mkdirSync(profile, { recursive: true });
const chrome = spawn(
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  ["--headless=new", "--disable-gpu", "--no-first-run", "--remote-debugging-port=9971", `--user-data-dir=${profile}`, "--window-size=1440,1600", "about:blank"],
  { stdio: "ignore" },
);
let up = null;
for (let i = 0; i < 140 && !up; i++) {
  try {
    up = await (await fetch("http://127.0.0.1:9971/json/version")).json();
  } catch {
    await sleep(200);
  }
}
const list = await (await fetch("http://127.0.0.1:9971/json/list")).json();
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
await send("Network.enable");

await send("Page.navigate", { url: `${BASE}/sign-in` });
for (let i = 0; i < 200; i++) {
  await sleep(300);
  if (await js("!!document.querySelector('#identifier')")) break;
}
console.log("form ready. inputs:", await js("document.querySelectorAll('input').length"));
await type("#identifier", "student@shu.edu.pk");
await type("#password", PASSWORD);
await sleep(600);
console.log("values:", await js(`({ id: document.querySelector('#identifier')?.value, pwLen: (document.querySelector('#password')?.value ?? '').length })`));
console.log("buttons:", await js(`[...document.querySelectorAll('button')].map(b => ({ t: b.textContent.trim().slice(0,24), type: b.type, disabled: b.disabled }))`));

await js(`(() => { const b = [...document.querySelectorAll('button')].find((x) => /^sign in$/i.test(x.textContent.trim())); b?.click(); return b?.textContent; })()`);
for (let i = 0; i < 30; i++) {
  await sleep(2000);
  const state = await js(`({ path: location.pathname, body: document.body.innerText.replace(/\\s+/g,' ').slice(-320) })`);
  console.log(i, JSON.stringify(state).slice(0, 420));
  if (state.path === "/dashboard" || /disabled/i.test(state.path)) break;
}
const shot = await send("Page.captureScreenshot", { format: "png" });
if (shot?.data) {
  const out = resolve(process.env.TMPDIR || ".", "prod-signin.png");
  writeFileSync(out, Buffer.from(shot.data, "base64"));
  console.log("screenshot:", out);
}
spawnSync("taskkill", ["/F", "/T", "/PID", String(chrome.pid)], { stdio: "ignore" });
process.exit(0);
