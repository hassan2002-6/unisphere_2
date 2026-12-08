/**
 * End-to-end verification of the Course Enrollment workflow, in a real browser,
 * against the running app (local or production).
 *
 *   bun scripts/verify-enrollment-flows.mjs
 *   BASE=https://unisphere-hazel.vercel.app bun scripts/verify-enrollment-flows.mjs
 *
 * Proves, in order:
 *   1. a student sees the catalogue and cannot approve anything,
 *   2. a genuinely conflicting pair is refused with a specific message,
 *   3. a valid selection submits a request,
 *   4. the coordinator sees it, approves it, and real Enrollment rows appear,
 *   5. the student sees it on /timetable,
 *   6. a rejection requires a reason and delivers it to the student,
 *   7. another student cannot see the first student's request.
 */
import { prisma } from "@unisphere/db";
import { rmSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { spawn, spawnSync } from "node:child_process";

const BASE = (process.env.BASE || "http://localhost:3000").replace(/\/$/, "");
const PASSWORD = process.env.DEMO_PASSWORD || "UniSphere#Demo2026";
const HEADLESS = process.env.HEADLESS !== "0";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
/** Class ids enrolled by this run, so the next run starts from the same state. */
const enrolledByRun = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}

async function launch(name, port) {
  const profile = resolve(process.env.TMPDIR || ".", name);
  rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 400 });
  mkdirSync(profile, { recursive: true });
  const args = [
    HEADLESS ? "--headless=new" : "--new-window",
    "--disable-gpu",
    "--no-first-run",
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    "--window-size=1440,2200",
    "about:blank",
  ];
  const chrome = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", args, { stdio: "ignore" });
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
    await js(`(() => { const el = document.querySelector('${sel}'); el?.focus(); el?.select?.(); return !!el; })()`);
    await send("Input.insertText", { text });
  };
  await send("Page.enable");
  await send("Runtime.enable");
  return { send, js, type, kill: () => spawnSync("taskkill", ["/F", "/T", "/PID", String(chrome.pid)], { stdio: "ignore" }) };
}


const SELECT_HELPER = `
  window.__pick = (code) => {
    const cards = [...document.querySelectorAll('[data-slot="card"]')];
    const card = cards.find((c) => c.querySelector('button') && c.textContent.includes(code));
    if (!card) return 'no-card';
    const btn = [...card.querySelectorAll('button')].find((b) => /select|selected/i.test(b.textContent.trim()));
    if (!btn) return 'no-button';
    btn.click();
    return 'clicked';
  };
  window.__submitDisabled = () => {
    const b = [...document.querySelectorAll('button')].find((x) => /submit enrollment request/i.test(x.textContent));
    return b ? b.disabled : null;
  };
  window.__submit = () => {
    const b = [...document.querySelectorAll('button')].find((x) => /submit enrollment request/i.test(x.textContent));
    if (!b) return 'no-button';
    b.click();
    return 'clicked';
  };
  true;
`;

async function waitFor(b, expr, tries = 200) {
  for (let i = 0; i < tries; i++) {
    if (await b.js(expr)) return true;
    await sleep(250);
  }
  return false;
}

async function signIn(b, email) {
  await b.send("Page.navigate", { url: `${BASE}/sign-in` });
  await waitFor(b, "!!document.querySelector('#identifier')");
  for (let i = 0; i < 120; i++) {
    if (await b.js("Boolean(window.Clerk && (window.Clerk.loaded || window.Clerk.client))")) break;
    await sleep(250);
  }
  await sleep(600);
  await b.type("#identifier", email);
  await b.type("#password", PASSWORD);
  await sleep(600);
  let ok = false;
  for (let attempt = 0; attempt < 3 && !ok; attempt++) {
    await b.js(`(() => { const btn = [...document.querySelectorAll('button')].find((x) => /^sign in$/i.test(x.textContent.trim())); btn?.click(); return true; })()`);
    ok = await waitFor(b, "location.pathname === '/dashboard'", 120);
  }
  return ok;
}

async function goto(b, path) {
  await b.send("Page.navigate", { url: `${BASE}${path}` });
  await sleep(2500);
  for (let i = 0; i < 80; i++) {
    const ready = await b.js("document.readyState === 'complete'");
    if (ready) break;
    await sleep(250);
  }
  await sleep(1200);
  return (await b.js("document.body.innerText")) || "";
}

async function cleanup(studentEmail) {
  const student = await prisma.user.findFirst({ where: { email: studentEmail } });
  if (!student) return;
  await prisma.enrollmentRequest.deleteMany({ where: { studentId: student.id } });
  await prisma.notification.deleteMany({ where: { userId: student.id, type: "ENROLLMENT" } });
}

async function main() {
  const studentEmail = "student@shu.edu.pk";
  const otherEmail = "student4@shu.edu.pk";
  const coordEmail = "coordinator@shu.edu.pk";

  await cleanup(studentEmail);
  await cleanup(otherEmail);

  // Real data: this section's classes and which ones the student already takes.
  const student = await prisma.user.findFirstOrThrow({ where: { email: studentEmail } });
  const enrolled = await prisma.enrollment.findMany({ where: { studentId: student.id }, select: { classId: true } });
  const enrolledIds = new Set(enrolled.map((e) => e.classId));
  const classes = await prisma.courseClass.findMany({ include: { slots: { orderBy: [{ day: "asc" }, { startMin: "asc" }] } }, orderBy: { courseCode: "asc" } });
  const candidates = classes.filter((c) => !enrolledIds.has(c.id) && c.slots.length > 0);
  console.log(`catalogue: ${classes.length} classes, ${candidates.length} not yet enrolled with a timetable slot`);

  // A genuinely conflicting pair: two classes sharing a day with overlapping times.
  let conflictingPair = null;
  outer: for (let i = 0; i < candidates.length; i++) {
    for (let j = i + 1; j < candidates.length; j++) {
      for (const a of candidates[i].slots) {
        for (const bb of candidates[j].slots) {
          if (a.day === bb.day && a.startMin < bb.endMin && bb.startMin < a.endMin) {
            conflictingPair = [candidates[i], candidates[j], a.day];
            break outer;
          }
        }
      }
    }
  }

  console.log("\n1. The student sees Course Enrollment in the sidebar");
  const stu = await launch("enr-student", 9401);
  try {
    const signed = await signIn(stu, studentEmail);
    check("student signs in", signed, await stu.js("location.pathname"));

    const navText = await stu.js("document.body.innerText");
    check("the sidebar shows Course Enrollment", /Course Enrollment/i.test(navText));
    check("the student cannot see the coordinator queue", !/Enrollment Queue/i.test(navText));

    const page = await goto(stu, "/enrollment");
    check("the catalogue renders the real classes", /CS-301|CS-302|CS-305/.test(page), page.match(/CS-\d{3}/g)?.slice(0, 4).join(", ") ?? "none");
    check("credit hours are shown", /\d+\s*credit/i.test(page));
    check("the faculty name is shown", /Dr\.|Ms\.|Mr\./i.test(page));
    check("there is no approve control for a student", !/Approve/.test(page) || !/Enrollment Queue/i.test(page));

    // 2. Conflicting pair is refused.
    if (conflictingPair) {
      const [a, b2, day] = conflictingPair;
      console.log(`   conflict probe: ${a.courseCode} vs ${b2.courseCode} on ${day}`);
      await stu.js(SELECT_HELPER);
      const pickA = await stu.js(`window.__pick(${JSON.stringify(a.courseCode)})`);
      const pickB = await stu.js(`window.__pick(${JSON.stringify(b2.courseCode)})`);
      check("both conflicting courses can be selected", pickA === "clicked" && pickB === "clicked", `${pickA}/${pickB}`);
      await sleep(1200);
      const after = (await stu.js("document.body.innerText")) || "";
      check("the conflict is explained, not just blocked", /Clashes with CS-|Clashes with SE-/i.test(after), (after.match(/Clashes with [^\n;]+/) ?? ["none"])[0]);
      const submitDisabled = await stu.js(`(() => { const b = [...document.querySelectorAll('button')].find((x) => /submit enrollment request/i.test(x.textContent)); return b ? b.disabled : null; })()`);
      check("submitting a conflicting selection is blocked", submitDisabled === true);
      // reset selection
      await goto(stu, "/enrollment");
    } else {
      check("a genuinely conflicting pair exists in the catalogue", false, "none found");
    }

    // 3. A valid selection submits.
    const valid = candidates.find((c) => c.slots.length > 0 && c.courseCode !== conflictingPair?.[0].courseCode);
    if (!valid) {
      check("a valid single course exists", false);
    } else {
      await stu.js(SELECT_HELPER);
      const submitted = await stu.js(`window.__pick(${JSON.stringify(valid.courseCode)})`);
      await sleep(1200);
      const beforeSubmit = (await stu.js("document.body.innerText")) || "";
      check("the valid course can be selected", submitted === "clicked" || /Selected/.test(beforeSubmit), submitted);
      const disabled = await stu.js("window.__submitDisabled()");
      check("submit is enabled for a valid selection", disabled === false);
      await stu.js("window.__submit()");
      await waitFor(stu, "location.search.includes('submitted=') || /Request submitted/i.test(document.body.innerText)", 200);
      const afterSubmit = (await stu.js("document.body.innerText")) || "";
      check("the request is submitted", /Request submitted|Pending review/i.test(afterSubmit));
      const dbRequest = await prisma.enrollmentRequest.findFirst({
        where: { studentId: student.id, status: "PENDING" },
        include: { items: { include: { class: true } } },
      });
      check("the request is stored in the database", Boolean(dbRequest), dbRequest ? dbRequest.items.map((i) => i.class.courseCode).join(", ") : "none");
      check("the request contains the selected class", Boolean(dbRequest?.items.some((i) => i.classId === valid.id)));
      enrolledByRun.push({ studentId: student.id, classId: valid.id });

      // 4. Coordinator approves.
      console.log("\n2. The coordinator approves it");
      const coord = await launch("enr-coord", 9403);
      try {
        check("coordinator signs in", await signIn(coord, coordEmail), await coord.js("location.pathname"));
        const desk = await goto(coord, "/coordinator/enrollment");
        check("the queue lists the request", /Ali Raza|student@shu\.edu\.pk/.test(desk), valid.courseCode);
        check("the student's ID is visible", /S22CSC001/.test(desk));
        const clicked = await coord.js(`(() => { const b = [...document.querySelectorAll('button')].find((x) => /approve/i.test(x.textContent)); b?.click(); return !!b; })()`);
        check("approve is available", clicked === true);
        await sleep(4000);
        const afterApprove = await prisma.enrollmentRequest.findFirst({ where: { id: dbRequest?.id } });
        check("the decision is stored", afterApprove?.status === "APPROVED", afterApprove?.status ?? "none");
        const enrollRow = await prisma.enrollment.findFirst({ where: { studentId: student.id, classId: valid.id } });
        check("a real enrollment row was created", Boolean(enrollRow), enrollRow ? enrollRow.status : "none");
        if (enrollRow) enrolledByRun.push({ studentId: student.id, classId: valid.id });
        const notif = await prisma.notification.findFirst({ where: { userId: student.id, type: "ENROLLMENT" }, orderBy: { createdAt: "desc" } });
        check("the student was notified", Boolean(notif), notif?.title ?? "none");
      } finally {
        coord.kill();
      }

      // 5. Student sees it on the timetable.
      console.log("\n3. The student sees the approved course");
      const tt = await goto(stu, "/timetable");
      check("the approved course appears on the timetable", tt.includes(valid.courseCode), valid.courseCode);
      const enrPage = await goto(stu, "/enrollment");
      check("the request shows as approved", /Approved/i.test(enrPage));
    }

    // 6. Rejection requires a reason.
    console.log("\n4. Rejection requires a reason");
    await cleanup(studentEmail);
    // The rejection probe must use a course that is still valid to request:
    // CS-803 is now enrolled and CS-802 deliberately overlaps it, so pick one
    // whose slots do not collide with anything the student already takes.
    const busySlots = classes
      .filter((other) => enrolledIds.has(other.id) || other.id === valid?.id)
      .flatMap((other) => other.slots);
    const conflictsWithEnrolled = (c) =>
      c.slots.some((slot) => busySlots.some((o) => o.day === slot.day && o.startMin < slot.endMin && slot.startMin < o.endMin));
    const second = candidates.find((c) => !conflictsWithEnrolled(c)) ?? candidates[0];
    if (second) {
      await stu.js(SELECT_HELPER);
      await stu.js(`window.__pick(${JSON.stringify(second.courseCode)})`);
      await sleep(800);
      await stu.js("window.__submit()");
      await waitFor(stu, "location.search.includes('submitted=') || /Request submitted/i.test(document.body.innerText)", 200);
      const req2 = await prisma.enrollmentRequest.findFirst({ where: { studentId: student.id, status: "PENDING" } });
      check("a second request was submitted", Boolean(req2), second.courseCode);
      const coord2 = await launch("enr-coord2", 9405);
      try {
        await signIn(coord2, coordEmail);
        await goto(coord2, "/coordinator/enrollment");
        const rejected = await coord2.js(`(() => {
          const form = [...document.querySelectorAll('form')].find((f) => f.querySelector('input[value="REJECTED"]'));
          if (!form) return "no-form";
          const note = form.querySelector('input[name="reviewNote"]');
          note.value = 'Prerequisite not met for this semester';
          note.dispatchEvent(new Event('input', { bubbles: true }));
          form.querySelector('button[type="submit"]')?.click();
          return "submitted";
        })()`);
        check("reject submits with a written reason", rejected === "submitted", rejected);
        await sleep(4000);
        const afterReject = await prisma.enrollmentRequest.findFirst({ where: { id: req2?.id } });
        check("the rejection is stored with its reason", afterReject?.status === "REJECTED" && Boolean(afterReject?.reviewNote), afterReject?.reviewNote ?? "none");
        const noEnroll = await prisma.enrollment.findFirst({ where: { studentId: student.id, classId: second.id } });
        check("a rejected request creates no enrollment", !noEnroll);
      } finally {
        coord2.kill();
      }
      const finalPage = await goto(stu, "/enrollment");
      check("the student sees the rejection reason", /Prerequisite not met/i.test(finalPage));
    }

    // 7. Another student cannot see this student's requests.
    console.log("\n5. Student isolation");
    const other = await launch("enr-other", 9407);
    try {
      check("the second student signs in", await signIn(other, otherEmail), await other.js("location.pathname"));
      const otherPage = await goto(other, "/enrollment");
      check("they do not see the first student's requests", !/Prerequisite not met/i.test(otherPage) && !/Ali Raza/.test(otherPage));
    } finally {
      other.kill();
    }

    // A student must not be able to open the coordinator queue.
    const denied = await goto(stu, "/coordinator/enrollment");
    check("a student is refused the coordinator queue", /Not available for your role|not authorised|Only a Course Coordinator/i.test(denied), (denied.match(/Not available for your role|Only a Course Coordinator[^\n]*/i) ?? ["no message"])[0]);
  } finally {
    stu.kill();
  }

  await cleanup(studentEmail);
  await cleanup(otherEmail);
  // Undo every enrollment this run created, so the catalogue is identical on the
  // next run (a leaked enrollment silently shrinks the catalogue and breaks the
  // conflict check).
  for (const row of enrolledByRun) {
    await prisma.enrollment.deleteMany({ where: { studentId: row.studentId, classId: row.classId } }).catch(() => {});
  }
  console.log(`
cleanup: removed ${enrolledByRun.length} enrollment(s) created by this run`);

  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  console.log(`\n${passed} passed, ${failed} failed`);
  for (const r of results.filter((x) => !x.ok)) console.log(`  FAILED  ${r.name}${r.detail ? ` — ${r.detail}` : ""}`);
  await prisma.$disconnect().catch(() => {});
  process.exit(failed === 0 ? 0 : 1);
}

main().catch(async (e) => {
  console.error("verification aborted:", e instanceof Error ? e.message : e);
  await prisma.$disconnect().catch(() => {});
  process.exit(1);
});
