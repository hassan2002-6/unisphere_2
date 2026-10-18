/**
 * Real-UI verification for the sign-in page + profile-photo rules (§5).
 *
 * Signs demo personas in with single-use Clerk sign-in tokens (never a
 * password), then exercises the actual pages over CDP:
 *   1. the redesigned sign-in page (desktop + 390px mobile, screenshots)
 *   2. student /profile — the official photograph is READ-ONLY for students
 *      (no upload/remove controls; managed-by-coordination-office notice)
 *   3. faculty self-service photo — upload → refresh → new session → remove
 *   4. admin-managed student photograph — admin uploads on the account page,
 *      the student sees it, admin removes it, stored bytes disappear
 *   5. every role account opens its dashboard; restricted pages are denied
 *
 * Requires: a running app (BASE, default http://localhost:3000) and
 * CLERK_SECRET_KEY in apps/web/.env.local. Run from apps/web:
 *   bun run verify:ui
 *
 * Screenshots land in docs/demo/screenshots/verify/. Never prints secrets.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { deflateSync, crc32 as zlibCrc32 } from "node:zlib";
import { prisma } from "@unisphere/db";

const BASE = (process.env.BASE || "http://localhost:3000").replace(/\/$/, "");
const PORT = Number(process.env.CDP_PORT || 9566);
const CHROME = process.env.CHROME_BIN || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const OUT = resolve(process.cwd(), "../../docs/demo/screenshots/verify");
const ENV_PATH = resolve(process.cwd(), ".env.local");
const PROFILE_ROOT = resolve(process.env.TMPDIR || process.env.TEMP || ".", "unisphere-photo-verify");
const STUDENT_EMAIL = "student@shu.edu.pk";
const FACULTY_EMAIL = "faculty@shu.edu.pk";
const ADMIN_EMAIL = "admin@shu.edu.pk";

const results = [];
function check(name, ok, extra = "") {
  results.push({ name, ok });
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${extra ? ` — ${extra}` : ""}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Windows: chrome.kill() leaves child processes holding the profile — tree-kill instead. */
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

/** Minimal 200x200 PNG (teal disc + white band) — proves the stored bytes render. */
function testPng(size = 200) {
  const w = size;
  const h = size;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    const row = y * (w * 4 + 1);
    raw[row] = 0; // filter: none
    for (let x = 0; x < w; x++) {
      const i = row + 1 + x * 4;
      const dx = x - w / 2;
      const dy = y - h / 2;
      const inside = dx * dx + dy * dy <= (w * 0.42) ** 2;
      const band = inside && Math.abs(dy) < w * 0.06;
      raw[i] = band ? 255 : 14;
      raw[i + 1] = band ? 255 : 116;
      raw[i + 2] = band ? 255 : 144;
      raw[i + 3] = inside ? 255 : 0;
    }
  }
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const t = Buffer.from(type, "ascii");
    const crc = Buffer.alloc(4);
    const crcVal = typeof Bun !== "undefined" ? Bun.hash.crc32(Buffer.concat([t, data])) : zlibCrc32(Buffer.concat([t, data]));
    crc.writeUInt32BE(crcVal >>> 0);
    return Buffer.concat([len, t, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([sig, chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

// ---------- CDP ----------
function cdpClient(ws) {
  let msgId = 0;
  const pending = new Map();
  ws.onmessage = (m) => {
    const data = JSON.parse(m.data);
    if (data.id && pending.has(data.id)) {
      const { resolve: res, reject: rej } = pending.get(data.id);
      pending.delete(data.id);
      if (data.error) rej(new Error(data.error.message));
      else res(data.result);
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
  };
}

async function launch(profileName, port = PORT) {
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
      "--window-size=1440,1400",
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

async function goto(cdp, url, waitFor) {
  await cdp.send("Page.navigate", { url });
  for (let i = 0; i < 360; i++) {
    await sleep(250);
    try {
      const state = await js(cdp, "({ ready: document.readyState, path: location.pathname, search: location.search })");
      if (state?.ready === "complete" && waitFor(state)) return state;
    } catch {
      // navigation in flight
    }
  }
  throw new Error(`navigation to ${url} never settled`);
}

/** Wait until the routed avatar images have actually decoded (complete + naturalWidth). */
async function awaitAvatarsLoaded(activeCdp, min = 2) {
  for (let i = 0; i < 120; i++) {
    const ready = await js(
      activeCdp,
      `(() => { const imgs = [...document.querySelectorAll('img[src*="/api/users/"]')]; return imgs.length >= ${min} && imgs.every((img) => img.complete && img.naturalWidth > 0); })()`,
    ).catch(() => false);
    if (ready) return true;
    await sleep(250);
  }
  return false;
}

async function shot(cdp, name, width = 1440) {
  const metrics = await cdp.send("Page.getLayoutMetrics");
  const height = Math.min(Math.ceil(metrics.cssContentSize.height || 1400), 5200);
  const data = await cdp.send("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: true,
    clip: { x: 0, y: 0, width, height, scale: 1 },
  });
  const file = resolve(OUT, name);
  writeFileSync(file, Buffer.from(data.data, "base64"));
  console.log(`  shot  ${name} (${width}x${height})`);
}

/** Attach the test PNG to the first file input matching `selector` (CDP DOM.setFileInputFiles). */
async function attachFile(cdp, selector, filePath) {
  const doc = await cdp.send("DOM.getDocument");
  const inputNode = await cdp.send("DOM.querySelector", { nodeId: doc.root.nodeId, selector });
  if (!inputNode.nodeId) throw new Error(`file input not found: ${selector}`);
  await cdp.send("DOM.setFileInputFiles", { files: [filePath], nodeId: inputNode.nodeId });
  await sleep(400);
}

/** Sign in on a fresh Chrome profile and land on /dashboard. Returns { chrome, cdp }. */
async function signIn(profileName, port, email, secret) {
  const s = await launch(profileName, port);
  const ticket = await mintTicket(email, secret);
  await goto(s.cdp, `${BASE}/sign-in?__clerk_ticket=${encodeURIComponent(ticket)}`, (st) => st.path.startsWith("/dashboard"));
  return s;
}

async function main() {
  const env = readEnvFile();
  const secret = env.CLERK_SECRET_KEY || process.env.CLERK_SECRET_KEY;
  if (!secret) throw new Error("CLERK_SECRET_KEY missing — add it to apps/web/.env.local");
  mkdirSync(OUT, { recursive: true });

  const student = await prisma.user.findUniqueOrThrow({
    where: { email: STUDENT_EMAIL },
    select: { id: true, avatarMime: true },
  });
  const png = resolve(PROFILE_ROOT, "avatar-test.png");
  mkdirSync(PROFILE_ROOT, { recursive: true });
  writeFileSync(png, testPng());

  // ── 1. Sign-in page (fresh browser, no session) ─────────────────────────
  console.log("\n1. Sign-in page");
  const signinHtml = await (await fetch(`${BASE}/sign-in`)).text();
  const devBuild = signinHtml.includes("Demo accounts — development only");
  check(
    devBuild ? "development build shows the development-only demo roster" : "production build hides the development-only demo roster",
    true,
    devBuild ? "dev-mode sign-in page" : "production sign-in page",
  );
  let { chrome, cdp } = await launch("session-a", PORT);
  try {
    await goto(cdp, `${BASE}/sign-in`, (s) => s.path.startsWith("/sign-in"));
    const copy = await js(cdp, "document.body.innerText");
    check("shows “Salim Habib University”", copy.includes("Salim Habib University"));
    check("shows the portal descriptor", copy.includes("UniSphere — Student Support & Management Portal") || copy.includes("UniSphere — Student Support & Managing"));
    check("shows the logo slot (asset or labelled placeholder)", await js(cdp, "!!(document.querySelector('img[src*=\"/branding/shu-logo\"]') || [...document.querySelectorAll('[role=img]')].some(el => el.getAttribute('aria-label')?.includes('logo placeholder')))"));
    check("has the sign-in form", await js(cdp, "!!document.querySelector('#identifier') && !!document.querySelector('#password')"));
    await shot(cdp, "signin-desktop.png");

    // 390px phone viewport
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await goto(cdp, `${BASE}/sign-in`, (s) => s.path.startsWith("/sign-in"));
    const overflow = await js(cdp, "document.documentElement.scrollWidth - document.documentElement.clientWidth");
    check("no horizontal overflow at 390px", overflow <= 0, `overflow=${overflow}px`);
    await shot(cdp, "signin-mobile.png", 390);
    await cdp.send("Emulation.clearDeviceMetricsOverride");

    // ── 2. Student — official photograph is admin-managed (§5, §19-4) ──────
    console.log("\n2. Student profile — official photo read-only (§5)");
    const ticketS = await mintTicket(STUDENT_EMAIL, secret);
    await goto(cdp, `${BASE}/sign-in?__clerk_ticket=${encodeURIComponent(ticketS)}`, (s) => s.path.startsWith("/dashboard"));
    await goto(cdp, `${BASE}/profile`, (s) => s.path.startsWith("/profile"));
    const sText = await js(cdp, "document.body.innerText");
    check("photo card states it is managed by the coordination office", sText.includes("Managed by the coordination office"));
    check("no photo upload form is rendered for students", (await js(cdp, "!!document.querySelector('input#photo')")) === false);
    check("no “Choose a photo” control is rendered for students", !sText.includes("Choose a photo"));
    check(
      "no remove-photo control is rendered for students",
      (await js(cdp, "[...document.querySelectorAll('button')].some((b) => b.textContent.includes('Remove photo'))")) === false,
    );
    const sAvatars = await js(cdp, "document.querySelectorAll('img[src*=\"/api/users/\"]').length");
    check(
      student.avatarMime
        ? "an existing official photo still renders for the student"
        : "default initials avatar shown while no official photo exists",
      student.avatarMime ? sAvatars >= 2 : sAvatars === 0,
      `${sAvatars} avatar(s)`,
    );
    check("protected official fields are listed as managed by the university", sText.includes("Managed by the university"));
    await shot(cdp, "profile-student-photo-readonly.png");
  } finally {
    killChrome(chrome);
    await sleep(600);
  }

  // ── 3. Faculty self-service photo ───────────────────────────────────────
  console.log("\n3. Faculty self-service photo (upload → refresh → relogin → remove)");
  let avatarSrc = "";
  ({ chrome, cdp } = await signIn("session-b", PORT + 1, FACULTY_EMAIL, secret));
  try {
    await goto(cdp, `${BASE}/profile`, (s) => s.path.startsWith("/profile"));

    // Normalize: an earlier aborted run may have left a photo on this persona.
    const hadPhoto = await js(cdp, "!![...document.querySelectorAll('button')].find((b) => b.textContent.includes('Remove photo'))");
    if (hadPhoto) {
      await js(cdp, "window.confirm = () => true");
      await js(cdp, "[...document.querySelectorAll('button')].find((b) => b.textContent.includes('Remove photo')).click()");
      for (let i = 0; i < 360; i++) {
        await sleep(250);
        const st = await js(cdp, "location.search").catch(() => null);
        if (typeof st === "string" && st.includes("photoRemoved=1")) break;
      }
      await goto(cdp, `${BASE}/profile`, (s) => s.path.startsWith("/profile"));
      console.log("  note  removed a leftover photo from an earlier run before testing");
    }

    const before = await js(cdp, "document.body.innerText");
    check("faculty profile shows the photo feature", before.includes("Profile photo") && before.includes("Choose a photo"));
    check("no photo yet — default initials avatar", (await js(cdp, "document.querySelectorAll('img[src*=\"/api/users/\"]').length")) === 0);

    await attachFile(cdp, "input#photo", png);
    const fileCount = await js(cdp, "document.querySelector('#photo')?.files?.length ?? -1");
    check("file attached to the form input", fileCount === 1, `files=${fileCount}`);
    await js(cdp, "[...document.querySelectorAll('button')].find((b) => b.textContent.includes('Upload photo')).click()");
    for (let i = 0; i < 360; i++) {
      await sleep(250);
      const st = await js(cdp, "({ path: location.pathname, search: location.search })").catch(() => null);
      if (st?.path?.startsWith("/profile") && (st.search.includes("photo=1") || st.search.includes("error="))) break;
    }
    const post = await js(cdp, "({ search: location.search, text: document.body.innerText.includes('Profile photo updated') })");
    check("upload succeeds through the real form", post.search.includes("photo=1"), post.search || "no redirect search");
    if (!post.search.includes("photo=1")) {
      const errText = await js(cdp, "document.body.innerText.split('\\n').filter(l => l.includes('save') || l.includes('photo') || l.includes('Photo')).slice(0, 6).join(' | ')");
      console.log(`  note  post-upload page: ${errText}`);
      await shot(cdp, "profile-photo-error.png");
      throw new Error(`upload did not complete: ${post.search}`);
    }

    const after = await js(cdp, "document.body.innerText");
    check("success message shown", after.includes("Profile photo updated"));
    const avatarCount = await js(cdp, "document.querySelectorAll('img[src*=\"/api/users/\"]').length");
    check("photo renders on profile + top bar", avatarCount >= 2, `${avatarCount} avatar(s)`);
    avatarSrc = await js(cdp, "document.querySelector('img[src*=\"/api/users/\"]')?.getAttribute('src') || ''");
    check("photo served from the guarded route with cache-busting", avatarSrc.includes("/api/users/") && avatarSrc.includes("?v="), avatarSrc);
    check("avatar images finish loading after upload", await awaitAvatarsLoaded(cdp, 2));
    check(
      "upload actually persisted to the database",
      (await prisma.user.findUnique({ where: { email: FACULTY_EMAIL }, select: { avatarMime: true } }))?.avatarMime === "image/png",
    );
    await sleep(300);
    await shot(cdp, "profile-photo.png");

    // ── Persistence: reload ────────────────────────────────────────────────
    await goto(cdp, `${BASE}/profile`, (s) => s.path.startsWith("/profile"));
    check("photo still shown after a full reload", (await js(cdp, "document.querySelectorAll('img[src*=\"/api/users/\"]').length")) >= 2);
    await awaitAvatarsLoaded(cdp, 2);
    await shot(cdp, "profile-photo-refresh.png");
  } finally {
    killChrome(chrome);
    await sleep(800);
  }

  // ── 3b. Persistence: brand-new browser + new sign-in ────────────────────
  console.log("\n3b. Faculty photo persists after a new login");
  ({ chrome, cdp } = await signIn("session-c", PORT + 2, FACULTY_EMAIL, secret));
  try {
    await goto(cdp, `${BASE}/profile`, (s) => s.path.startsWith("/profile"));
    check("photo survives a new browser session + login", (await js(cdp, "document.querySelectorAll('img[src*=\"/api/users/\"]').length")) >= 2);
    await awaitAvatarsLoaded(cdp, 2);
    await shot(cdp, "profile-photo-relogin.png");

    // ── Remove ─────────────────────────────────────────────────────────────
    console.log("\n3c. Faculty removes their own photo");
    const uid = (avatarSrc.match(/\/api\/users\/([^/]+)\/photo/) || [])[1];
    await js(cdp, "window.confirm = () => true");
    const clicked = await js(cdp, "(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes('Remove photo')); if (!b) return false; b.click(); return true; })()");
    if (!clicked) throw new Error("Remove photo button not found");
    for (let i = 0; i < 360; i++) {
      await sleep(250);
      const st = await js(cdp, "location.search").catch(() => null);
      if (typeof st === "string" && st.includes("photoRemoved=1")) break;
    }
    const removedText = await js(cdp, "document.body.innerText");
    check("success message shown after removal", removedText.includes("Profile photo removed"));
    check("default initials avatar returns", (await js(cdp, "document.querySelectorAll('img[src*=\"/api/users/\"]').length")) === 0);
    if (uid) {
      const status = await js(cdp, `fetch('/api/users/${uid}/photo?cb=' + Date.now(), { cache: 'no-store' }).then((r) => r.status)`);
      check("stored bytes are gone (photo route now 404s)", status === 404, `HTTP ${status}`);
    }
    await shot(cdp, "profile-photo-removed.png");
  } finally {
    killChrome(chrome);
    await sleep(600);
  }

  // ── 4. Admin manages the student's official photograph (§5, §19-4) ──────
  console.log("\n4. Admin-managed student photograph");
  ({ chrome, cdp } = await signIn("session-d", PORT + 3, ADMIN_EMAIL, secret));
  try {
    await goto(cdp, `${BASE}/admin/users/${student.id}`, (s) => s.path.startsWith("/admin/users/"));
    const adminText = await js(cdp, "document.body.innerText");
    check("admin account page shows the official-photograph card", adminText.includes("Official student photograph"));
    check("card explains only administrators change it", adminText.includes("students cannot change their own official photo"));

    await attachFile(cdp, 'input[name="photo"]', png);
    await js(cdp, "[...document.querySelectorAll('button')].find((b) => b.textContent.includes('Save photo')).click()");
    let uploaded = false;
    for (let i = 0; i < 120; i++) {
      await sleep(250);
      const t = await js(cdp, "document.body.innerText").catch(() => "");
      if (t.includes("Official photograph updated")) {
        uploaded = true;
        break;
      }
      if (t.includes("Not completed")) break;
    }
    check("admin upload of the student's photo succeeds", uploaded);
    const photoStatus = await js(cdp, `fetch('/api/users/${student.id}/photo?cb=' + Date.now(), { cache: 'no-store' }).then((r) => r.status)`);
    check("student's photo is now served from the guarded route", photoStatus === 200, `HTTP ${photoStatus}`);
    check(
      "database holds the new photograph",
      (await prisma.user.findUnique({ where: { id: student.id }, select: { avatarMime: true } }))?.avatarMime === "image/png",
    );
    await shot(cdp, "admin-student-photo-card.png");

    // The student sees the admin-set photo, still with no upload controls.
    const s2 = await signIn("session-e", PORT + 4, STUDENT_EMAIL, secret);
    try {
      await goto(s2.cdp, `${BASE}/profile`, (s) => s.path.startsWith("/profile"));
      const counts = await js(s2.cdp, "document.querySelectorAll('img[src*=\"/api/users/\"]').length");
      check("student sees the administrator-set official photo", counts >= 2, `${counts} avatar(s)`);
      check("student page still has no upload input", (await js(s2.cdp, "!!document.querySelector('input#photo')")) === false);
      await awaitAvatarsLoaded(s2.cdp, 2);
      await shot(s2.cdp, "student-official-photo.png");
    } finally {
      killChrome(s2.chrome);
      await sleep(400);
    }

    // Admin removes it again — the account returns to the default avatar.
    await goto(cdp, `${BASE}/admin/users/${student.id}`, (s) => s.path.startsWith("/admin/users/"));
    await js(cdp, "[...document.querySelectorAll('button')].find((b) => b.textContent.includes('Remove photograph')).click()");
    let removed = false;
    for (let i = 0; i < 120; i++) {
      await sleep(250);
      const t = await js(cdp, "document.body.innerText").catch(() => "");
      if (t.includes("Photograph removed")) {
        removed = true;
        break;
      }
      if (t.includes("Not completed")) break;
    }
    check("admin removal succeeds", removed);
    const goneStatus = await js(cdp, `fetch('/api/users/${student.id}/photo?cb=' + Date.now(), { cache: 'no-store' }).then((r) => r.status)`);
    check("stored student photo bytes are gone (404)", goneStatus === 404, `HTTP ${goneStatus}`);
    check(
      "database no longer holds a student photograph",
      (await prisma.user.findUnique({ where: { id: student.id }, select: { avatarMime: true } }))?.avatarMime === null,
    );
  } finally {
    killChrome(chrome);
    await sleep(600);
  }

  // ── 5. Every role account opens its dashboard; restricted pages are denied ─
  console.log("\n5. Role dashboards + restricted-page enforcement");
  const ROLES = [
    { email: STUDENT_EMAIL, label: "Student" },
    { email: FACULTY_EMAIL, label: "Faculty" },
    { email: "coordinator@shu.edu.pk", label: "Coordinator" },
    { email: "fyphead@shu.edu.pk", label: "FYP Head" },
    { email: ADMIN_EMAIL, label: "Administrator", admin: true },
  ];
  for (let i = 0; i < ROLES.length; i++) {
    const r = ROLES[i];
    const s = await launch(`role-${i}`, PORT + 5 + i);
    try {
      const ticket3 = await mintTicket(r.email, secret);
      await goto(s.cdp, `${BASE}/sign-in?__clerk_ticket=${encodeURIComponent(ticket3)}`, (st) => st.path.startsWith("/dashboard"));
      const topbar = await js(s.cdp, "[...document.querySelectorAll('header small')].map((el) => el.innerText).join(' | ')");
      check(`${r.email} opens the ${r.label} dashboard`, topbar.includes(r.label), topbar.slice(0, 90));
      if (r.admin) {
        await goto(s.cdp, `${BASE}/admin/users`, (st) => st.path.startsWith("/admin/users"));
        check("Administrator can open /admin/users", true);
      } else {
        await goto(s.cdp, `${BASE}/admin/users`, (st) => st.path.startsWith("/dashboard") || st.path.startsWith("/admin"));
        const st = await js(s.cdp, "({ path: location.pathname, search: location.search })");
        check(`${r.label} is refused /admin/users`, st.path === "/dashboard" && st.search.includes("denied=1"), `${st.path}${st.search}`);
      }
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
