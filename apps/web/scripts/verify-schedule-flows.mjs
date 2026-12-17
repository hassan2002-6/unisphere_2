/**
 * Timetable + examination schedule verification (master prompt §5, §15 #11–14).
 *
 * Proves the loop the exhibition depends on, in a real browser against the
 * production build — the same sequence a coordinator performs on stage:
 *
 *  1. coordinator opens the timetable manager, edits a slot's day/time through
 *     the UI, sees the impact preview, and publishes it;
 *  2. the row changes in the database (no fake preview);
 *  3. the STUDENT logs in fresh and sees that exact time on /timetable;
 *  4. the coordinator reschedules an exam in the exam desk and the student's
 *     /exams page shows the new date and room;
 *  5. demo data is restored afterwards.
 *
 * Inputs are driven with native setters + real button clicks (React 19 tracks
 * controlled fields; requestSubmit() alone does not open the client dialog).
 */

import { rmSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { prisma } from "@unisphere/db";

const BASE = (process.env.BASE || "http://localhost:3000").replace(/\/$/, "");
const CHROME = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PROFILE_ROOT = resolve(process.env.TMPDIR || process.env.TEMP || ".", "unisphere-schedule-verify");
const PASSWORD = process.env.DEMO_PASSWORD || "UniSphere#Demo2026";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
/** Set as soon as the demo slot is known, so an abort can still restore it. */
let demoSlot = null;
function check(name, ok, detail = "") {
  results.push({ name, ok: Boolean(ok) });
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}

async function launch(name, port) {
  const profile = resolve(PROFILE_ROOT, name);
  rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 400 });
  mkdirSync(profile, { recursive: true });
  const chrome = spawn(
    CHROME,
    ["--headless=new", "--disable-gpu", "--no-first-run", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--window-size=1440,1600", "about:blank"],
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
  await b.js(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.focus(); el.select?.(); return true; })()`);
  await b.send("Input.insertText", { text });
  await sleep(150);
}

async function signIn(b, email) {
  await b.send("Page.navigate", { url: `${BASE}/sign-in` });
  for (let i = 0; i < 80; i++) {
    await sleep(250);
    if (await b.js(`!!document.querySelector('#identifier')`)) break;
  }
  await type(b, "#identifier", email);
  await type(b, "#password", PASSWORD);
  await sleep(200);
  await b.js(`(() => { [...document.querySelectorAll('button')].find((x) => /sign in/i.test(x.textContent))?.click(); return true; })()`);
  for (let i = 0; i < 200; i++) {
    await sleep(250);
    if ((await b.js("location.pathname").catch(() => "")).startsWith("/dashboard")) return true;
  }
  return false;
}

const hhmm = (min) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

async function main() {
  mkdirSync(PROFILE_ROOT, { recursive: true });

  const studentUser = await prisma.user.findFirstOrThrow({ where: { email: "student@shu.edu.pk" } });
  const profile = await prisma.studentProfile.findUniqueOrThrow({ where: { userId: studentUser.id } });
  const section = profile.section ?? "A";

  const cls = await prisma.courseClass.findFirstOrThrow({
    where: { section, semester: "Fall 2026", slots: { some: {} } },
    orderBy: { courseCode: "asc" },
    include: { slots: { orderBy: [{ day: "asc" }, { startMin: "asc" }] }, exams: { orderBy: { date: "asc" } } },
  });
  const slot = cls.slots[0];
  check("a timetable slot exists for the demo student's section", Boolean(slot), `${cls.courseCode} · sec ${cls.section}`);
  if (!slot) return finish();

  const original = { day: slot.day, startMin: slot.startMin, endMin: slot.endMin };
  demoSlot = { id: slot.id, ...original };
  const duration = original.endMin - original.startMin;

  // A genuinely free window: no other section, no clash for this faculty or room.
  const others = await prisma.timetableSlot.findMany({
    where: { id: { not: slot.id } },
    include: { class: { select: { facultyId: true, section: true } } },
  });
  const candidateFor = (day) => {
    for (let start = 8 * 60; start + duration <= 19 * 60; start += 30) {
      const end = start + duration;
      const taken = others.some(
        (o) =>
          o.day === day &&
          o.startMin < end &&
          start < o.endMin &&
          (o.class.section === section || o.class.facultyId === cls.facultyId || o.room === original.room),
      );
      if (!taken) return { start, end };
    }
    return null;
  };
  const targetDay = original.day;
  const target = candidateFor(targetDay);
  check("a free window was found for the demo change", Boolean(target), target ? `${targetDay} ${hhmm(target.start)}–${hhmm(target.end)}` : "none");
  if (!target) return finish();

  console.log("\n1. Coordinator edits the timetable slot through the UI");
  const coord = await launch("coord", 9931);
  try {
    if (!(await signIn(coord, "coordinator@shu.edu.pk"))) {
      // Report the failure instead of continuing into a page that cannot exist.
      check("the timetable manager renders the section's slots", false, "not reached — sign-in failed");
      check("the slot's own editor is present", false, "not reached — sign-in failed");
      return finish();
    }
    check("coordinator signs in", true);
    await coord.send("Page.navigate", { url: `${BASE}/coordinator/timetable` });
    for (let i = 0; i < 140; i++) {
      await sleep(300);
      const n = await coord.js(`document.querySelectorAll('form').length`);
      if (n && n > 5) break;
    }
    await sleep(1200);
    check("the timetable manager renders the section's slots", (await coord.js(`document.querySelectorAll('form').length`)) > 5);

    const formIndex = await coord.js(
      `(() => [...document.querySelectorAll('form')].findIndex((f) => f.querySelector('input[type="hidden"][name="id"]')?.value === ${JSON.stringify(slot.id)}))()`,
    );
    check("the slot's own editor is present", formIndex >= 0, `form #${formIndex}`);

    const typed = await coord.js(`(() => {
      const f = [...document.querySelectorAll('form')][${formIndex}];
      const start = f.querySelector('input[aria-label="Start time"]');
      const end = f.querySelector('input[aria-label="End time"]');
      if (!start || !end) return { ok: false };
      const setInput = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setInput.call(start, ${JSON.stringify(hhmm(target.start))});
      start.dispatchEvent(new Event('input', { bubbles: true }));
      setInput.call(end, ${JSON.stringify(hhmm(target.end))});
      end.dispatchEvent(new Event('input', { bubbles: true }));
      return { ok: true, start: start.value, end: end.value };
    })()`);
    check("the editor accepts the new time", typed?.ok === true, JSON.stringify(typed));

    const previewClicked = await coord.js(`(() => {
      const f = [...document.querySelectorAll('form')][${formIndex}];
      const btn = [...f.querySelectorAll('button')].find((x) => /preview/i.test(x.textContent));
      if (!btn) return false;
      btn.click();
      return true;
    })()`);
    check("the slot's Preview button is the entry point to publishing", previewClicked === true);

    let dialog = { dialogs: 0, dialogText: "", saveButton: null };
    for (let i = 0; i < 140; i++) {
      await sleep(300);
      dialog = await coord.js(`(() => {
        const d = [...document.querySelectorAll('[role="dialog"], dialog')];
        const save = [...document.querySelectorAll('button')].find((x) => /save & publish/i.test(x.textContent));
        return { dialogs: d.length, dialogText: d[0]?.innerText?.slice(0, 600) ?? '', saveButton: save ? save.textContent.trim() : null };
      })()`);
      if (dialog.saveButton) break;
    }
    check("the impact preview opens with clash detection", dialog.dialogs > 0 && dialog.dialogText.includes("Impact preview"));

    const blocking = /Room, faculty and student clashes block the save/i.test(dialog.dialogText);
    check("the chosen window has no blocking clash", !blocking, blocking ? "preview reports a blocking clash" : "clean");

    const saveEnabled = await coord.js(
      `(() => { const b = [...document.querySelectorAll('button')].find((x) => /save & publish/i.test(x.textContent)); return !!b && !b.disabled; })()`,
    );
    check("Save & publish is enabled for a clean window", saveEnabled === true);

    if (saveEnabled) {
      await coord.js(`(() => { [...document.querySelectorAll('button')].find((x) => /save & publish/i.test(x.textContent))?.click(); return true; })()`);
      for (let i = 0; i < 160; i++) {
        await sleep(250);
        if (await coord.js(`!document.querySelector('[role="dialog"], dialog')`)) break;
      }
      await sleep(1500);
    }

    const after = await prisma.timetableSlot.findUniqueOrThrow({ where: { id: slot.id } });
    check(
      "the change is written to the database",
      after.day === targetDay && after.startMin === target.start && after.endMin === target.end,
      `${after.day} ${hhmm(after.startMin)}–${hhmm(after.endMin)}`,
    );
    check(
      "a revision was recorded for the change",
      (await prisma.timetableRevision.count({ where: { createdAt: { gte: new Date(Date.now() - 5 * 60_000) } } })) > 0,
    );
  } finally {
    coord.kill();
  }

  console.log("\n2. The student sees the updated timetable after a fresh login");
  const stu = await launch("student", 9933);
  try {
    check("student signs in", await signIn(stu, studentUser.registrationNo ?? "S22CSC001"));
    await stu.send("Page.navigate", { url: `${BASE}/timetable` });
    let text = "";
    for (let i = 0; i < 160; i++) {
      await sleep(300);
      text = await stu.js("document.body.innerText");
      if (text.includes(cls.courseCode) || /no classes scheduled/i.test(text)) break;
    }
    check("the student's timetable is no longer empty", !/No classes scheduled/i.test(text), text.includes("No classes") ? "still empty" : "schedule rendered");
    check("the student sees their course", text.includes(cls.courseCode), cls.courseCode);
    check("the student sees the coordinator's new time", text.includes(hhmm(target.start)), `looking for ${hhmm(target.start)}`);
  } finally {
    stu.kill();
  }

  console.log("\n3. Examination schedule: coordinator reschedules, student sees it");
  const exam = cls.exams[0];
  check("the section has a seeded examination entry", Boolean(exam), exam ? `${exam.date.toISOString().slice(0, 10)} ${hhmm(exam.startMin)}` : "none");
  if (exam) {
    const originalExam = { date: exam.date, startMin: exam.startMin, endMin: exam.endMin, hall: exam.hall };
    const newDate = new Date(exam.date.getTime() + 7 * 86_400_000);
    const iso = newDate.toISOString().slice(0, 10);
    const examCoord = await launch("exam-coord", 9935);
    try {
      // A rate-limited sign-in here used to look like "the exam desk is empty",
      // so it is asserted and retried explicitly.
      let examSignIn = await signIn(examCoord, "coordinator@shu.edu.pk");
      for (let attempt = 0; attempt < 2 && !examSignIn; attempt++) {
        await sleep(3000);
        examSignIn = await signIn(examCoord, "coordinator@shu.edu.pk");
      }
      check("the exam-desk coordinator session is established", examSignIn, await examCoord.js("location.pathname"));
      if (!examSignIn) return finish();
      await examCoord.send("Page.navigate", { url: `${BASE}/coordinator/exams` });
      for (let i = 0; i < 120; i++) {
        await sleep(300);
        if (await examCoord.js(`!!document.querySelector('#ex-class')`)) break;
      }
      // Wait for the row itself, not the create-form's dropdown: on a cold
      // serverless render the shell and the select arrive before the rows, and
      // reading `#ex-class` alone made this check flaky against production.
      let desk = "";
      let rowForm = -1;
      for (let i = 0; i < 200; i++) {
        await sleep(300);
        rowForm = await examCoord.js(`(() => [...document.querySelectorAll('form')].findIndex((f) => {
          const hiddenClass = f.querySelector('input[type="hidden"][name="classId"]')?.value;
          const dateInput = f.querySelector('input[name="date"]');
          return hiddenClass === ${JSON.stringify(cls.id)} && !!dateInput;
        }))()`);
        if (rowForm >= 0) {
          desk = await examCoord.js("document.body.innerText");
          break;
        }
      }
      if (!desk) desk = await examCoord.js("document.body.innerText");
      check("the exam desk renders the schedule", desk.includes(cls.title) || desk.includes(cls.courseCode), cls.title);
      check("the exam row has an editable form", rowForm >= 0, `form #${rowForm}`);
      if (rowForm < 0) return finish();

      const changed = await examCoord.js(`(() => {
        const f = [...document.querySelectorAll('form')][${rowForm}];
        const date = f.querySelector('input[name="date"]');
        const hall = f.querySelector('input[name="hall"]');
        if (!date || !hall) return { ok: false };
        const setInput = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setInput.call(date, ${JSON.stringify(iso)});
        date.dispatchEvent(new Event('input', { bubbles: true }));
        setInput.call(hall, 'Exhibition Hall');
        hall.dispatchEvent(new Event('input', { bubbles: true }));
        return { ok: true, date: date.value, hall: hall.value };
      })()`);
      check("the exam form accepts a new date and room", changed?.ok === true, JSON.stringify(changed));

      await examCoord.js(`(() => {
        const f = [...document.querySelectorAll('form')][${rowForm}];
        [...f.querySelectorAll('button')].find((x) => /save/i.test(x.textContent))?.click();
        return true;
      })()`);
      for (let i = 0; i < 160; i++) {
        await sleep(250);
        if (await examCoord.js(`/saved|updated|notified/i.test(document.body.innerText)`)) break;
        if (await prisma.examSchedule.findFirst({ where: { classId: cls.id, date: newDate } })) break;
      }
      const moved = await prisma.examSchedule.findFirst({ where: { classId: cls.id, date: newDate } });
      check("the new exam date is saved to the database", Boolean(moved), moved ? moved.date.toISOString().slice(0, 10) : "no row");

      const stuExams = await launch("student-exams", 9937);
      try {
        // Asserted + retried: a swallowed sign-in here used to look like "the
        // student's exam page is empty", which points at the wrong subsystem.
        let examStudentIn = await signIn(stuExams, studentUser.registrationNo ?? "S22CSC001");
        for (let attempt = 0; attempt < 2 && !examStudentIn; attempt++) {
          await sleep(3000);
          examStudentIn = await signIn(stuExams, studentUser.registrationNo ?? "S22CSC001");
        }
        check("the exam-page student session is established", examStudentIn, await stuExams.js("location.pathname"));
        if (!examStudentIn) return finish();
        await stuExams.send("Page.navigate", { url: `${BASE}/exams` });
        let examText = "";
        for (let i = 0; i < 180; i++) {
          await sleep(300);
          examText = await stuExams.js("document.body.innerText");
          if (examText.includes(iso) || /No examination/i.test(examText)) break;
        }
        check("the student's exam page is populated", !/No examination schedule/i.test(examText), examText.includes(iso) ? "date visible" : "empty state");
        // The page renders "Tue, 22 Dec 2026" — match its own formatter.
        const label = newDate.toLocaleDateString("en-GB", {
          weekday: "short",
          day: "2-digit",
          month: "short",
          year: "numeric",
          timeZone: "UTC",
        });
        const shortLabel = newDate.toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" });
        check(
          "the student sees the rescheduled date",
          examText.includes(label) || examText.includes(shortLabel) || examText.includes(iso),
          `${label}`,
        );
        check("the student sees the exam room", /Exhibition Hall/i.test(examText));
      } finally {
        stuExams.kill();
      }
    } finally {
      examCoord.kill();
    }

    await prisma.examSchedule.updateMany({
      where: { classId: cls.id, date: newDate },
      data: { date: originalExam.date, startMin: originalExam.startMin, endMin: originalExam.endMin, hall: originalExam.hall },
    });
    const restoredExam = await prisma.examSchedule.findFirst({ where: { classId: cls.id, date: originalExam.date } });
    check("the seeded exam was restored", Boolean(restoredExam));
  }

  await prisma.timetableSlot.update({ where: { id: slot.id }, data: { day: original.day, startMin: original.startMin, endMin: original.endMin } });
  const restoredSlot = await prisma.timetableSlot.findUniqueOrThrow({ where: { id: slot.id } });
  check(
    "the seeded timetable slot was restored",
    restoredSlot.day === original.day && restoredSlot.startMin === original.startMin && restoredSlot.endMin === original.endMin,
  );
  demoSlot = null;

  return finish();
}

async function finish() {
  // Safety net: if a step aborted before its own restore, put the demo slot back
  // so a failed run never leaves the exhibition data altered.
  if (demoSlot?.id) {
    await prisma.timetableSlot
      .update({ where: { id: demoSlot.id }, data: { day: demoSlot.day, startMin: demoSlot.startMin, endMin: demoSlot.endMin } })
      .catch(() => {});
    console.log("\n(demo timetable slot restored after an aborted run)");
  }
  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  console.log(`\n${passed} passed, ${failed} failed`);
  for (const r of results.filter((x) => !x.ok)) console.log(`  FAILED  ${r.name}`);
  await prisma.$disconnect().catch(() => {});
  process.exit(failed > 0 ? 1 : 0);
}

main().catch(async (e) => {
  console.error("verification aborted:", e instanceof Error ? e.message : e);
  await prisma.$disconnect().catch(() => {});
  process.exit(1);
});
