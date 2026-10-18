// TEMP probe 6: instrument focus + events on the import page.
import { readFileSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawn, spawnSync } from "node:child_process";

const BASE = "http://localhost:3000";
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const ENV_PATH = resolve(process.cwd(), ".env.local");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function env(k) {
  for (const line of readFileSync(ENV_PATH, "utf8").split(/\r?\n/)) if (line.startsWith(k + "=")) return line.slice(k.length + 1).trim().replace(/^["']|["']$/g, "");
  return null;
}
const headers = { Authorization: `Bearer ${env("CLERK_SECRET_KEY")}`, "Content-Type": "application/json" };
async function mint(email) {
  const users = await (await fetch("https://api.clerk.com/v1/users?limit=100", { headers })).json();
  const hit = users.find((u) => (u.email_addresses || []).some((e) => e.email_address === email));
  const res = await fetch("https://api.clerk.com/v1/sign_in_tokens", { method: "POST", headers, body: JSON.stringify({ user_id: hit.id, expires_in_seconds: 300 }) });
  return (await res.json()).token;
}

const profile = resolve(process.env.TMPDIR || ".", "probe-import6");
rmSync(profile, { recursive: true, force: true, maxRetries: 6, retryDelay: 300 });
mkdirSync(profile, { recursive: true });
const port = 9755;
const chrome = spawn(CHROME, ["--headless=new", "--disable-gpu", "--no-first-run", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--window-size=1440,1400", "about:blank"], { stdio: "ignore" });
let version = null;
for (let i = 0; i < 60 && !version; i++) { try { version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); } catch { await sleep(250); } }
const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
const send = (method, params = {}) => new Promise((res) => { const n = ++id; pending.set(n, res); ws.send(JSON.stringify({ id: n, method, params })); }).then((m) => m.result ?? {});
const js = async (expr) => {
  const out = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (out.exceptionDetails) throw new Error("eval: " + out.exceptionDetails.text);
  return out.result?.value;
};
await send("Page.enable"); await send("Runtime.enable"); await send("DOM.enable");

const ticket = await mint("admin@shu.edu.pk");
await send("Page.navigate", { url: `${BASE}/sign-in?__clerk_ticket=${encodeURIComponent(ticket)}` });
for (let i = 0; i < 300; i++) { await sleep(500); if ((await js("location.pathname")) === "/dashboard") break; }
await send("Page.navigate", { url: `${BASE}/admin/data/import` });
for (let i = 0; i < 120; i++) { await sleep(300); if ((await js("document.readyState")) === "complete" && (await js("!!document.querySelector('#csv')"))) break; }
await sleep(2500); // give hydration plenty of time

// instrument
await js(`(() => {
  window.__ev = [];
  for (const t of ['input', 'change', 'beforeinput', 'keydown']) {
    document.addEventListener(t, (e) => window.__ev.push(t + ":" + (e.target?.id || e.target?.tagName)), true);
  }
  return true;
})()`);
console.log("hasFocus:", await js("document.hasFocus()"), "| activeElement:", await js("document.activeElement?.tagName"));
console.log("hydrated? (React marker):", await js("!!document.querySelector('#csv') && Object.keys(document.querySelector('#csv')).some(k => k.startsWith('__react'))"));

// does the app respond to a REAL click on the Preview button with an error message?
await js(`document.querySelector('#csv').focus(), true`);
let r = await send("Input.insertText", { text: "name,email" });
console.log("insertText result:", JSON.stringify(r.error ?? "ok"));
await sleep(400);
console.log("events seen:", await js("JSON.stringify(window.__ev)"), "| value:", JSON.stringify(await js("document.querySelector('#csv').value")));
console.log("hasFocus after:", await js("document.hasFocus()"));

// file input: fresh query right before set, verify node identity via a JS-side marker
const csvPath = resolve(process.env.TMPDIR || ".", "probe6.csv");
writeFileSync(csvPath, "name,email,registrationNo,department,program,batch,semester,section\nProbe Z,probe-z@shu.edu.pk,PROBEZ1,Computer Science,BSCS,2024,2,A");
await js(`document.querySelector('#file').setAttribute('data-probe', '1'), true`);
const doc = await send("DOM.getDocument", { depth: 1 });
const node = await send("DOM.querySelector", { nodeId: doc.root.nodeId, selector: "#file[data-probe='1']" });
console.log("file nodeId:", node.nodeId);
r = await send("DOM.setFileInputFiles", { files: [csvPath], nodeId: node.nodeId });
console.log("setFileInputFiles:", JSON.stringify(r.error ?? "ok"));
await sleep(600);
console.log("files.length:", await js("document.querySelector('#file').files.length"), "| events:", await js("JSON.stringify(window.__ev)"));
console.log("button disabled:", await js(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.includes('Preview import')); return b.disabled; })()`));
chrome.kill();
spawnSync("taskkill", ["/F", "/T", "/PID", String(chrome.pid)], { stdio: "ignore" });
process.exit(0);
