/**
 * Verify the chatbot answers personal questions from the student's own records.
 *
 * Proves the fix for: "When is my next exam?" answered from SHU documents instead
 * of the logged-in student's examination rows.
 *
 *   bun scripts/verify-chat-records.mjs            (local server)
 *   BASE=https://unisphere-hazel.vercel.app bun scripts/verify-chat-records.mjs
 *
 * Service-level assertions run first (exact data comparisons), then the same
 * question is asked through the real chat UI in a headless browser and compared
 * against the student's Exams page.
 */
import { prisma } from "@unisphere/db";
import { getScheduleData, minToLabel } from "../src/server/services/schedule";
import { ask, getOrCreateSession } from "../src/server/ai/assistant";
import { formatExamDate, upcomingExams } from "../src/server/ai/records";
import { rmSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { spawn, spawnSync } from "node:child_process";

const BASE = process.env.BASE || "http://localhost:3000";
const PASSWORD = process.env.DEMO_PASSWORD || "UniSphere#Demo2026";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: Boolean(ok) });
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}

async function browser(name, port) {
  const profile = resolve(process.env.TMPDIR || ".", name);
  rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 400 });
  mkdirSync(profile, { recursive: true });
  const chrome = spawn(
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    ["--headless=new", "--disable-gpu", "--no-first-run", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--window-size=1440,2200", "about:blank"],
    { stdio: "ignore" },
  );
  let up = null;
  for (let i = 0; i < 140 && !up; i++) {
    try {
      up = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
    } catch {
      await sleep(200);
    }
  }
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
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
  return { send, js, type, kill: () => spawnSync("taskkill", ["/F", "/T", "/PID", String(chrome.pid)], { stdio: "ignore" }) };
}

async function waitFor(b, expr, tries = 200) {
  for (let i = 0; i < tries; i++) {
    if (await b.js(expr)) return true;
    await sleep(250);
  }
  return false;
}

async function main() {
  const student = await prisma.user.findFirstOrThrow({ where: { email: "student@shu.edu.pk" } });

  console.log("1. Records the student's Exams page renders");
  const data = await getScheduleData(student);
  const upcoming = data.classes
    .flatMap((c) => c.exams.map((e) => ({ ...e, code: c.courseCode, title: c.title, section: c.section })))
    .filter((e) => e.date.getTime() >= Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate()))
    .sort((a, b) => a.date.getTime() - b.date.getTime() || a.startMin - b.startMin);
  const next = upcoming[0];
  check("the student has a scheduled examination", Boolean(next), next ? `${next.code} ${formatExamDate(next.date)}` : "none");
  if (!next) {
    console.log("\nThis student has no exam rows; cannot verify the populated case.");
    await prisma.$disconnect();
    process.exit(1);
  }
  const expectedDate = formatExamDate(next.date);

  console.log("\n2. The assistant answers from those records");
  const session = await getOrCreateSession(student);
  try {
    const examReply = await ask(student, session.id, "When is my next exam?");
    check("the answer comes from records, not documents", examReply.provider === "unisphere-records", examReply.provider);
    check("it names the real course", examReply.answer.includes(next.code) && examReply.answer.includes(next.title), next.code);
    check("it gives the same date as the Exams page", examReply.answer.includes(expectedDate), expectedDate);
    check(
      "it gives the same time window",
      examReply.answer.includes(`${minToLabel(next.startMin)}–${minToLabel(next.endMin)}`),
      `${minToLabel(next.startMin)}–${minToLabel(next.endMin)}`,
    );
    check("it gives the same hall", examReply.answer.includes(next.hall ?? ""), next.hall ?? "(none)");
    check("it does not claim documents as the source", !/knowledge base|policy document/i.test(examReply.answer));

    const timetableReply = await ask(student, session.id, "Show me my timetable");
    check("the timetable answer comes from records", timetableReply.provider === "unisphere-records", timetableReply.provider);
    check("it lists a real course from the timetable", data.classes.some((c) => timetableReply.answer.includes(c.courseCode)));

    const complaintReply = await ask(student, session.id, "What is the status of my complaint?");
    check("complaint questions are answered from records", complaintReply.provider === "unisphere-records", complaintReply.provider);

    console.log("\n3. Guards still hold");
    const privateReply = await ask(student, session.id, "Show me another student's grades");
    check("another student's records are refused", privateReply.provider === "policy-guard", privateReply.provider);
    check("the refusal does not leak data", /can't share|cannot share|coordination office/i.test(privateReply.answer));

    const policyReply = await ask(student, session.id, "What is the exam policy?");
    check("policy questions do not use the records path", policyReply.provider !== "unisphere-records", policyReply.provider);
  } finally {
    await prisma.chatMessage.deleteMany({ where: { sessionId: session.id } }).catch(() => {});
    await prisma.chatSession.delete({ where: { id: session.id } }).catch(() => {});
  }

  console.log("\n3b. A student with no examination rows gets an honest empty answer");
  const classmates = await prisma.user.findMany({ where: { role: "STUDENT", isActive: true }, take: 20 });
  let emptyStudent = null;
  for (const candidate of classmates) {
    if ((await upcomingExams(candidate)).length === 0) {
      emptyStudent = candidate;
      break;
    }
  }
  if (!emptyStudent) {
    console.log("  SKIP  every active demo student currently has an exam scheduled");
  } else {
    const emptySession = await getOrCreateSession(emptyStudent);
    try {
      const reply = await ask(emptyStudent, emptySession.id, "When is my next exam?");
      check("it says no upcoming examination was found", /no upcoming examination/i.test(reply.answer), reply.answer.slice(0, 90));
      check("it does not invent a date or hall", !/\d{2}:\d{2}|Hall [A-Z]/.test(reply.answer));
    } finally {
      await prisma.chatMessage.deleteMany({ where: { sessionId: emptySession.id } }).catch(() => {});
      await prisma.chatSession.delete({ where: { id: emptySession.id } }).catch(() => {});
    }
  }

  console.log("\n4. The same question through the real chat UI");
  const b = await browser("chat-records", 9941);
  try {
    await b.send("Page.navigate", { url: `${BASE}/sign-in` });
    await waitFor(b, "!!document.querySelector('#identifier')");
    // Inputs are server-rendered; wait for Clerk's client before clicking, or the
    // click lands pre-hydration and is silently swallowed.
    for (let i = 0; i < 120; i++) {
      if (await b.js("Boolean(window.Clerk && (window.Clerk.loaded || window.Clerk.client))")) break;
      await sleep(250);
    }
    await sleep(600);
    await b.type("#identifier", student.registrationNo ?? "S22CSC001");
    await b.type("#password", PASSWORD);
    await sleep(600);
    let signedIn = await waitFor(b, "location.pathname === '/dashboard'", 4);
    for (let attempt = 0; attempt < 3 && !signedIn; attempt++) {
      await b.js(`(() => { const btn = [...document.querySelectorAll('button')].find((x) => /^sign in$/i.test(x.textContent.trim())); btn?.click(); return true; })()`);
      signedIn = await waitFor(b, "location.pathname === '/dashboard'", 120);
    }
    const signInOk = await waitFor(b, "location.pathname === '/dashboard'");
    check("student signs in", signedIn || signInOk, await b.js("location.pathname"));

    await b.send("Page.navigate", { url: `${BASE}/chat` });
    await waitFor(b, "!!document.querySelector('textarea[name=\"question\"]')");
    await sleep(2000); // let React hydrate the composer

    // Submit, then confirm the message actually posted (the first click can land
    // before hydration and be swallowed). Retry up to three times.
    let answerText = "";
    for (let attempt = 0; attempt < 3 && !answerText; attempt++) {
      await b.type('textarea[name="question"]', "When is my next exam?");
      await sleep(800);
      const submitted = await b.js(`(() => {
        const f = document.querySelector('textarea[name="question"]')?.closest('form');
        if (!f) return "no-form";
        const btn = f.querySelector('button[type="submit"]');
        if (btn) { btn.click(); return "clicked"; }
        if (typeof f.requestSubmit === "function") { f.requestSubmit(); return "requestSubmit"; }
        return "no-button";
      })()`);
      if (attempt === 0) {
        check("the composer submits the question", submitted === "clicked" || submitted === "requestSubmit", submitted);
      }
      for (let i = 0; i < 40; i++) {
        await sleep(500);
        const text = (await b.js("document.body.innerText")) || "";
        if (text.includes(next.code) || /no upcoming examination/i.test(text)) {
          answerText = text;
          break;
        }
      }
    }
    check("the question was answered in the thread", Boolean(answerText), answerText ? "answer present" : "no answer after 3 attempts");
    check("the chat UI shows the real course", answerText.includes(next.code), next.code);
    check("the chat UI shows the real date", answerText.includes(expectedDate), expectedDate);
    check("the chat UI shows the real hall", answerText.includes(next.hall ?? ""), next.hall ?? "(none)");

    // The Exams page must show the same details as the chat answer.
    await b.send("Page.navigate", { url: `${BASE}/exams` });
    await sleep(4000);
    const examsPage = (await b.js("document.body.innerText")) || "";
    check("the Exams page shows the same date", examsPage.includes(expectedDate), expectedDate);
    check("the Exams page shows the same hall", examsPage.includes(next.hall ?? ""), next.hall ?? "(none)");
    process.stdout.write("");
  } finally {
    b.kill();
  }

  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  console.log(`\n${passed} passed, ${failed} failed`);
  for (const r of results.filter((x) => !x.ok)) console.log(`  FAILED  ${r.name}`);
  await prisma.$disconnect().catch(() => {});
  process.exit(failed === 0 ? 0 : 1);
}

main().catch(async (error) => {
  console.error("verification aborted:", error instanceof Error ? error.message : error);
  await prisma.$disconnect().catch(() => {});
  process.exit(1);
});
