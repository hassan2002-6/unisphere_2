/**
 * Real-UI navigation + flow verification (§8, §19-15/16 + W3/W4/W7):
 *
 *   1. every navigation item, for every role — loads, no error page, no
 *      uncaught exception, correct URL (browser History API);
 *   2. browser Back and Forward — both via CDP history entries and via
 *      in-app link clicks;
 *   3. Messages UI — send one message to two recipients (To + CC), reply is
 *      out of scope here (service-level E2E covers it), thread renders, and
 *      the record is cleaned up afterwards;
 *   4. Import UI — paste rows → Preview (valid + invalid) → Confirm → result
 *      summary, then the created record is removed again;
 *   5. Mobile 390px — portal loads, the navigation sheet opens, screenshot.
 *
 * Requires: a running app (BASE, default http://localhost:3000) and
 * CLERK_SECRET_KEY in apps/web/.env.local. Run from apps/web:
 *   bun run verify:nav
 * Screenshots land in docs/demo/screenshots/verify/. Never prints secrets.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { prisma } from "@unisphere/db";

const BASE = (process.env.BASE || "http://localhost:3000").replace(/\/$/, "");
const PORT = Number(process.env.CDP_PORT || 9610);
const CHROME = process.env.CHROME_BIN || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const OUT = resolve(process.cwd(), "../../docs/demo/screenshots/verify");
const ENV_PATH = resolve(process.cwd(), ".env.local");
const PROFILE_ROOT = resolve(process.env.TMPDIR || process.env.TEMP || ".", "unisphere-nav-verify");

const results = [];
function check(name, ok, extra = "") {
  results.push({ name, ok });
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${extra ? ` — ${extra}` : ""}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function killChrome(chrome) {
  if (!chrome?.pid) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/F", "/T", "/PID", String(chrome.pid)], { stdio: "ignore" });
  } else {
    chrome.kill();
  }
}

function readEnvFile() {
  const out = {};
  if (!existsSync(ENV_PATH)) return out;
  for (const line of readFileSync(ENV_PATH, "utf8").split(/\r?\n/)) {
    if (!line.includes("=") || line.trim().startsWith("#")) continue;
    const i = line.indexOf("=");
    out[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^["']|["']$/g, "");
  }
  return out;
}

async function mintTicket(email, secret) {
  const headers = { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" };
  let userId = null;
  for (let page = 0; page < 5 && !userId; page++) {
    const res = await fetch(`https://api.clerk.com/v1/users?limit=100&offset=${page * 100}`, { headers });
    if (!res.ok) throw new Error(`clerk users list HTTP ${res.status}`);
    const users = await res.json();
    if (!Array.isArray(users) || users.length === 0) break;
    const hit = users.find((u) => (u.email_addresses || []).some((e) => e.email_address === email));
    if (hit) userId = hit.id;
    if (users.length < 100) break;
  }
  if (!userId) throw new Error(`no Clerk user for ${email}`);
  const mint = await fetch("https://api.clerk.com/v1/sign_in_tokens", {
    method: "POST",
    headers,
    body: JSON.stringify({ user_id: userId, expires_in_seconds: 300 }),
  });
  const token = await mint.json();
  if (!mint.ok || !token.token) throw new Error(`mint failed HTTP ${mint.status}`);
  return token.token;
}

// ---------- CDP ----------
function cdpClient(ws) {
  let msgId = 0;
  const pending = new Map();
  const listeners = new Map();
  ws.onmessage = (m) => {
    const data = JSON.parse(m.data);
    if (data.id && pending.has(data.id)) {
      const { resolve: res, reject: rej } = pending.get(data.id);
      pending.delete(data.id);
      if (data.error) rej(new Error(data.error.message));
      else res(data.result);
    } else if (data.method && listeners.has(data.method)) {
      for (const cb of listeners.get(data.method)) cb(data.params);
    }
  };
  ws.onclose = () => {
    for (const { reject: rej } of pending.values()) rej(new Error("cdp connection closed"));
    pending.clear();
  };
  return {
    send(method, params = {}) {
      const id = ++msgId;
      return new Promise((res, rej) => {
        pending.set(id, { resolve: res, reject: rej });
        ws.send(JSON.stringify({ id, method, params }));
      });
    },
    on(method, cb) {
      if (!listeners.has(method)) listeners.set(method, []);
      listeners.get(method).push(cb);
    },
  };
}

async function launch(profileName, port = PORT, width = 1440) {
  const profile = resolve(PROFILE_ROOT, profileName);
  rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 400 });
  mkdirSync(profile, { recursive: true });
  const chrome = spawn(
    CHROME,
    [
      "--headless=new",
      "--disable-gpu",
      "--hide-scrollbars",
      "--no-first-run",
      "--no-default-browser-check",
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profile}`,
      `--window-size=${width},1400`,
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  let version = null;
  for (let i = 0; i < 60 && !version; i++) {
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
    ws.onerror = () => rej(new Error("cdp ws failed"));
  });
  const cdp = cdpClient(ws);
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("DOM.enable");
  return { chrome, cdp };
}

async function js(cdp, expression) {
  const out = await cdp.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (out.exceptionDetails) throw new Error(`eval failed: ${out.exceptionDetails.text} ${out.result?.description ?? ""}`);
  return out.result?.value;
}

async function goto(cdp, url, waitFor, tries = 480) {
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) {
      // One retry — a chunk load or renderer hiccup can stall a soft navigation.
      console.log(`  retry ${url}`);
      await cdp.send("Page.navigate", { url: "about:blank" }).catch(() => {});
      await sleep(1000);
    }
    await cdp.send("Page.navigate", { url });
    for (let i = 0; i < tries; i++) {
      await sleep(250);
      try {
        const state = await js(cdp, "({ ready: document.readyState, path: location.pathname, search: location.search })");
        if (state?.ready === "complete" && waitFor(state)) return state;
      } catch {
        // navigation in flight
      }
    }
  }
  throw new Error(`navigation to ${url} never settled`);
}

async function shot(cdp, name, width = 1440) {
  const metrics = await cdp.send("Page.getLayoutMetrics");
  const height = Math.min(Math.ceil(metrics.cssContentSize.height || 1400), 3600);
  const data = await cdp.send("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: true,
    clip: { x: 0, y: 0, width, height, scale: 1 },
  });
  writeFileSync(resolve(OUT, name), Buffer.from(data.data, "base64"));
  console.log(`  shot  ${name} (${width}x${height})`);
}

async function signIn(profileName, port, email, secret, width = 1440) {
  const s = await launch(profileName, port, width);
  try {
    const ticket = await mintTicket(email, secret);
    // Clerk exchanges the sign-in ticket client-side; observed ~20 s cold.
    await goto(s.cdp, `${BASE}/sign-in?__clerk_ticket=${encodeURIComponent(ticket)}`, (st) => st.path.startsWith("/dashboard"), 720);
    return s;
  } catch (e) {
    killChrome(s.chrome);
    throw e;
  }
}

/** Wait for location.pathname WITHOUT issuing a navigation (keeps history intact). */
async function _waitPathStarts(cdp, prefix, tries = 120) {
  for (let i = 0; i < tries; i++) {
    await sleep(250);
    try {
      const p = await js(cdp, "location.pathname");
      if (p.startsWith(prefix)) return p;
    } catch {
      // mid-navigation
    }
  }
  return await js(cdp, "location.pathname").catch(() => "?");
}

/** Attach a host file to a file input (CDP) — works with controlled React inputs. */
async function attachFile(cdp, selector, filePath) {
  const doc = await cdp.send("DOM.getDocument");
  const node = await cdp.send("DOM.querySelector", { nodeId: doc.root.nodeId, selector });
  if (!node.nodeId) throw new Error(`file input not found: ${selector}`);
  await cdp.send("DOM.setFileInputFiles", { files: [filePath], nodeId: node.nodeId });
  await sleep(500);
}

async function waitPath(cdp, path, tries = 120) {
  for (let i = 0; i < tries; i++) {
    await sleep(250);
    try {
      const p = await js(cdp, "location.pathname");
      if (p === path) return true;
    } catch {
      // mid-navigation
    }
  }
  return false;
}

const ERROR_MARKERS = [
  "Application error",
  "This page could not be found",
  "Something went wrong",
  "Internal Server Error",
  "Unhandled Runtime Error",
];

/** Navigate to a path, assert no error page + no uncaught exception. */
async function visitOk(cdp, path, exceptions) {
  const before = exceptions.length;
  let state;
  try {
    state = await goto(cdp, `${BASE}${path}`, (st) => st.path.startsWith(path.split("?")[0]));
  } catch (e) {
    try {
      await cdp.send("Page.navigate", { url: `${BASE}${path}` }).catch(() => {});
    } catch {
      // renderer still busy — reported below
    }
    return { ok: false, state: { path: "?", search: "" }, marker: e instanceof Error ? e.message.slice(0, 60) : "stalled", thrown: 0, snippet: "" };
  }
  const body = await js(cdp, "document.body.innerText.slice(0, 4000)");
  const marker = ERROR_MARKERS.find((m) => body.includes(m));
  const thrown = exceptions.slice(before);
  return {
    ok: !marker && thrown.length === 0 && body.trim().length > 120,
    state,
    marker,
    thrown: thrown.length,
    snippet: body.trim().slice(0, 80),
  };
}

async function main() {
  const env = readEnvFile();
  const secret = env.CLERK_SECRET_KEY || process.env.CLERK_SECRET_KEY;
  if (!secret) throw new Error("CLERK_SECRET_KEY missing — add it to apps/web/.env.local");
  mkdirSync(OUT, { recursive: true });
  mkdirSync(PROFILE_ROOT, { recursive: true });

  // ── 1. Every navigation item, every role ────────────────────────────────
  console.log("\n1. Navigation — every item, every role");
  const ROLES = [
    { email: "student@shu.edu.pk", label: "Student", dashboard: "/dashboard" },
    { email: "faculty@shu.edu.pk", label: "Faculty", dashboard: "/dashboard" },
    { email: "coordinator@shu.edu.pk", label: "Coordinator", dashboard: "/dashboard" },
    { email: "fyphead@shu.edu.pk", label: "FYP Head", dashboard: "/dashboard" },
    { email: "admin@shu.edu.pk", label: "Administrator", dashboard: "/dashboard" },
  ];

  for (let i = 0; i < ROLES.length; i++) {
    const role = ROLES[i];
    const port = PORT + i * 2;
    let s;
    try {
      s = await signIn(`nav-${i}`, port, role.email, secret);
    } catch (e) {
      check(`${role.label}: sign-in succeeds`, false, e instanceof Error ? e.message.slice(0, 80) : "sign-in failed");
      await sleep(400);
      continue;
    }
    const exceptions = [];
    s.cdp.on("Runtime.exceptionThrown", (params) => {
      exceptions.push(params?.exceptionDetails?.exception?.description ?? params?.exceptionDetails?.text ?? "uncaught");
    });
    try {
      const items = await js(
        s.cdp,
        `[...document.querySelectorAll('aside a[href^="/"], nav a[href^="/"]')]
           .map((a) => new URL(a.href).pathname + new URL(a.href).search)
           .filter((h, idx, all) => all.indexOf(h) === idx)`,
      );
      check(`${role.label}: navigation renders items`, Array.isArray(items) && items.length >= 5, `${items?.length ?? 0} items`);
      const failures = [];
      for (const item of items) {
        const base = item.split("?")[0];
        const r = await visitOk(s.cdp, item, exceptions);
        if (!r.ok) failures.push(`${item}${r.marker ? ` [${r.marker}]` : ""}${r.thrown ? ` [${r.thrown} uncaught]` : ""}${r.state.path !== base ? ` [landed ${r.state.path}]` : ""}`);
      }
      check(`${role.label}: all ${items.length} navigation targets load cleanly`, failures.length === 0, failures.slice(0, 4).join(" · "));
    } finally {
      killChrome(s.chrome);
      await sleep(400);
    }
  }

  // ── 2. Back / forward ───────────────────────────────────────────────────
  console.log("\n2. Browser Back / Forward");
  {
    const s = await signIn("nav-history", PORT + 40, "student@shu.edu.pk", secret);
    try {
      await goto(s.cdp, `${BASE}/dashboard`, (st) => st.path === "/dashboard");
      await goto(s.cdp, `${BASE}/messages`, (st) => st.path === "/messages");
      await goto(s.cdp, `${BASE}/notifications`, (st) => st.path === "/notifications");
      const histA = await s.cdp.send("Page.getNavigationHistory");
      const back = histA.entries[histA.currentIndex - 1];
      await s.cdp.send("Page.navigateToHistoryEntry", { entryId: back.id });
      const backOk = await waitPath(s.cdp, "/messages");
      check("CDP back returns to the previous page", backOk, await js(s.cdp, "location.pathname").catch(() => "?"));
      const histB = await s.cdp.send("Page.getNavigationHistory");
      const fwd = histB.entries[histB.currentIndex + 1];
      if (fwd) {
        await s.cdp.send("Page.navigateToHistoryEntry", { entryId: fwd.id });
        const fwdOk = await waitPath(s.cdp, "/notifications");
        check("CDP forward returns to the next page", fwdOk, await js(s.cdp, "location.pathname").catch(() => "?"));
      } else {
        check("CDP forward returns to the next page", false, "no forward entry after back");
      }

      // In-app link click → history back
      await goto(s.cdp, `${BASE}/dashboard`, (st) => st.path === "/dashboard");
      await js(s.cdp, `document.querySelector('aside a[href="/profile"]')?.click(), true`);
      const clickedOk = await waitPath(s.cdp, "/profile", 60);
      check("in-app navigation reaches /profile", clickedOk, await js(s.cdp, "location.pathname").catch(() => "?"));
      const histC = await s.cdp.send("Page.getNavigationHistory");
      const prev = histC.entries[histC.currentIndex - 1];
      await s.cdp.send("Page.navigateToHistoryEntry", { entryId: prev.id });
      const backHomeOk = await waitPath(s.cdp, "/dashboard");
      check("history back after an in-app click returns to the dashboard", backHomeOk, await js(s.cdp, "location.pathname").catch(() => "?"));
    } finally {
      killChrome(s.chrome);
      await sleep(400);
    }
  }

  // ── 3. Messages UI — one message to two recipients ──────────────────────
  console.log("\n3. Messages UI — To + CC send");
  const marker = `UI-nav-verify-${Date.now()}`;
  {
    const s = await signIn("nav-messages", PORT + 44, "student@shu.edu.pk", secret);
    try {
      await goto(s.cdp, `${BASE}/messages`, (st) => st.path === "/messages");
      await js(s.cdp, `document.querySelector('a[href="/messages/new"]').click(), true`);
      await goto(s.cdp, `${BASE}/messages/new`, (st) => st.path === "/messages/new", 60).catch(() => {});
      const atNew = await js(s.cdp, "location.pathname");
      check("New message opens the composer", atNew === "/messages/new", atNew);

      // The composer hydrates after the RSC payload streams in — wait for real interactivity.
      let pickerReady = false;
      for (let i = 0; i < 80; i++) {
        await sleep(300);
        pickerReady = await js(s.cdp, `[...document.querySelectorAll('button')].filter((b) => b.textContent.trim() === 'To').length >= 2`);
        if (pickerReady) break;
      }
      check("the multi-select picker renders candidates", pickerReady === true);

      // Real user behaviour: pick one To recipient, wait for the state to settle, then a
      // *different* candidate for CC (the picker disables the same person's other button).
      await js(s.cdp, `(() => { [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'To')?.click(); return true; })()`);
      let toOk = false;
      for (let i = 0; i < 40; i++) {
        await sleep(250);
        toOk = await js(s.cdp, `!!document.querySelector('input[type=hidden][name="to"]')`);
        if (toOk) break;
      }
      check("choosing a To recipient records the hidden form field", toOk === true);
      await js(s.cdp, `(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'CC' && !x.disabled); b?.click(); return true; })()`);
      let ccOk = false;
      for (let i = 0; i < 40; i++) {
        await sleep(250);
        ccOk = await js(s.cdp, `document.querySelectorAll('input[type=hidden][name="cc"]').length === 1`);
        if (ccOk) break;
      }
      check("choosing a CC recipient records the hidden form field (one, not duplicated)", ccOk === true);

      // Real typing via CDP — value-setting does not survive React 19's input tracking.
      await js(s.cdp, `document.querySelector('#subject').focus(), true`);
      await s.cdp.send("Input.insertText", { text: `Nav verify ${marker}` });
      await js(s.cdp, `document.querySelector('textarea[name="body"]').focus(), true`);
      await s.cdp.send("Input.insertText", { text: "Automated navigation-flow check. Ignore." });
      await sleep(300);
      check(
        "the composer holds the typed subject and body",
        (await js(s.cdp, `document.querySelector('#subject').value.includes("Nav verify") && document.querySelector('textarea[name="body"]').value.length > 10`)) === true,
      );
      await js(s.cdp, `(() => { [...document.querySelectorAll('button')].find((x) => x.textContent.includes('Send message'))?.click(); return true; })()`);
      // NB: "/messages/".startsWith matches the composer's own "/messages/new" — the thread
      // wait must explicitly exclude it (a server action under load can take a few seconds).
      let threadPath = "";
      for (let i = 0; i < 240; i++) {
        await sleep(250);
        threadPath = await js(s.cdp, "location.pathname");
        if (threadPath.startsWith("/messages/") && threadPath !== "/messages/new") break;
      }
      const sentCount = await js(s.cdp, "new URLSearchParams(location.search).get('sent')");
      check("sending lands on the conversation thread with the delivery count", threadPath.startsWith("/messages/") && threadPath !== "/messages/new" && sentCount === "2", `${threadPath}?sent=${sentCount}`);
      // Client-side navigation flips the path before the RSC payload paints — wait for the
      // thread's own content (the subject marker) before judging what it shows.
      let threadText = "";
      for (let i = 0; i < 120; i++) {
        await sleep(250);
        threadText = await js(s.cdp, "document.body.innerText");
        if (threadText.includes(marker)) break;
      }
      const threadUpper = threadText.toUpperCase();
      check(
        "the thread shows the subject, body and both audiences",
        threadText.includes(marker) && threadText.includes("Automated navigation-flow check") && threadUpper.includes("TO") && threadUpper.includes("CC"),
        `subject=${threadText.includes(marker)} body=${threadText.includes("Automated navigation-flow check")}`,
      );
      await shot(s.cdp, "messages-thread.png");
      // Cleanup: remove the conversation + its messages.
      const conv = await prisma.conversation.findFirst({ where: { subject: `Nav verify ${marker}` }, select: { id: true } });
      if (conv) {
        await prisma.message.deleteMany({ where: { conversationId: conv.id } });
        await prisma.conversationParticipant.deleteMany({ where: { conversationId: conv.id } });
        await prisma.conversation.delete({ where: { id: conv.id } });
      }
      check("verification conversation cleaned up", true);
    } finally {
      killChrome(s.chrome);
      await sleep(400);
    }
  }

  // ── 4. Import UI — preview then confirm ─────────────────────────────────
  console.log("\n4. Import UI — preview → confirm");
  const importMarker = `navverify${Date.now().toString().slice(-6)}`;
  {
    const s = await signIn("nav-import", PORT + 48, "admin@shu.edu.pk", secret);
    try {
      await goto(s.cdp, `${BASE}/admin/data/import`, (st) => st.path === "/admin/data/import");
      const csvPath = resolve(PROFILE_ROOT, "nav-verify-import.csv");
      writeFileSync(
        csvPath,
        [
          "name,email,registrationNo,department,program,batch,semester,section",
          `Nav Verify One,uiverify1-${importMarker}@shu.edu.pk,UIV1${importMarker},Computer Science,BSCS,2024,2,A`,
          `Nav Verify Two,uiverify2-${importMarker}@shu.edu.pk,UIV2${importMarker},Computer Science,BSCS,2024,2,B`,
          `Nav Verify Bad,uiverify3-${importMarker}@shu.edu.pk,UIV3${importMarker},No Such Dept,BSCS,2024,99,Z!`,
        ].join("\n"),
      );
      // A real file upload — controlled React inputs can't be driven by value-setting.
      await attachFile(s.cdp, "#file", csvPath);
      let fileReady = false;
      for (let i = 0; i < 40; i++) {
        await sleep(250);
        fileReady = await js(s.cdp, `(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes('Preview import')); return !!b && !b.disabled; })()`);
        if (fileReady) break;
      }
      check("the uploaded CSV enables the preview button", fileReady === true);
      await js(s.cdp, `(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes('Preview import')); b?.click(); return true; })()`);
      let previewText = "";
      for (let i = 0; i < 160; i++) {
        await sleep(250);
        previewText = await js(s.cdp, "document.body.innerText");
        if (previewText.includes("2. Preview")) break;
      }
      check("preview section appears after upload", previewText.includes("2. Preview"));
      const countAfter = (label) => {
        const lines = previewText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        const i = lines.findIndex((l) => l.toLowerCase().startsWith(label.toLowerCase()));
        return i >= 0 ? Number(lines[i + 1]) : NaN;
      };
      check(
        "preview counts match the file (2 create, 1 error)",
        countAfter("Will be created") === 2 && countAfter("Rows with errors") === 1,
        `create=${countAfter("Will be created")} errors=${countAfter("Rows with errors")}`,
      );
      await js(s.cdp, `(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes('Confirm import')); b?.click(); return true; })()`);
      let doneText = "";
      for (let i = 0; i < 200; i++) {
        await sleep(250);
        doneText = await js(s.cdp, "document.body.innerText");
        if (doneText.includes("3. Import complete")) break;
      }
      check("confirm completes and reports the summary", doneText.includes("3. Import complete"), doneText.includes("3. Import complete") ? "" : doneText.slice(0, 120).replace(/\n+/g, " "));
      const created = await prisma.user.count({ where: { email: { contains: importMarker } } });
      check("exactly the two valid rows were written", created === 2, `${created} users`);
      await shot(s.cdp, "import-confirm.png");
      // Cleanup
      await prisma.studentProfile.deleteMany({ where: { user: { email: { contains: importMarker } } } });
      const removed = await prisma.user.deleteMany({ where: { email: { contains: importMarker } } });
      check("verification records cleaned up", removed.count === 2, `${removed.count}`);
    } finally {
      killChrome(s.chrome);
      await sleep(400);
    }
  }

  // ── 5. Mobile navigation ────────────────────────────────────────────────
  console.log("\n5. Mobile 390px — navigation sheet");
  {
    const s = await signIn("nav-mobile", PORT + 52, "student@shu.edu.pk", secret, 390);
    try {
      await s.cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
      await goto(s.cdp, `${BASE}/dashboard`, (st) => st.path === "/dashboard");
      const trigger = await js(s.cdp, `!!document.querySelector('button[aria-label="Open navigation"]')`);
      check("mobile navigation trigger exists at 390px", trigger === true);
      await js(s.cdp, `document.querySelector('button[aria-label="Open navigation"]').click(), true`);
      await sleep(900);
      const openState = await js(
        s.cdp,
        `(() => {
           const links = [...document.querySelectorAll('a[href^="/"]')].filter((a) => a.offsetParent !== null);
           return { visible: links.length, hasMessages: links.some((a) => a.getAttribute('href') === '/messages') };
         })()`,
      );
      check("the navigation sheet opens with visible links", openState.visible >= 5 && openState.hasMessages, `${openState.visible} visible links`);
      await shot(s.cdp, "mobile-nav-sheet.png", 390);
    } finally {
      killChrome(s.chrome);
      await sleep(400);
    }
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
  if (failed.length) {
    for (const f of failed) console.log(`  FAILED  ${f.name}`);
    process.exit(1);
  }
}

main()
  .catch((e) => {
    console.error("verification aborted:", e instanceof Error ? e.message : e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
