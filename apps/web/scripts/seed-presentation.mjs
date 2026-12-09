/**
 * Presentation data population — idempotent, re-runnable, FK-safe.
 *
 * Adds realistic, interconnected data to the EXISTING demo database without
 * touching the accounts that already log in, the 6 seeded exams, the timetable
 * or any academic results:
 *
 *   - ~31 additional students (total 45) with proper profiles and enrolments
 *   - 3 extra examinations placed at 15:00–17:00 so they cannot clash with any
 *     teaching slot (the latest class ends 14:30)
 *   - complaints with status history, student issues, internal messages,
 *     assignments with submissions, FYP applications and form submissions
 *
 * Every insert is keyed on a natural identity, so running it twice adds nothing.
 *
 *   bun scripts/seed-presentation.mjs [--apply]
 */
import { prisma } from "@unisphere/db";

const APPLY = process.argv.includes("--apply");
const DAY = 86_400_000;
const now = Date.now();

/** 31 names → students S22CSC012 … S22CSC042. */
const NEW_STUDENTS = [
  "Areeba Hassan", "Muhammad Talha", "Zoya Rehman", "Ahmed Raza", "Hira Nadeem",
  "Umer Farooq", "Sania Mirza", "Faizan Ali", "Noor Fatima", "Danish Iqbal",
  "Iqra Aslam", "Hassan Javed", "Mehwish Anwar", "Talha Siddiqui", "Rabia Khan",
  "Shahzaib Ahmed", "Aiman Zafar", "Bilal Hussain", "Komal Preet", "Arsalan Sheikh",
  "Mahnoor Baig", "Saad Qureshi", "Anum Riaz", "Farhan Memon", "Laiba Yousuf",
  "Waleed Akram", "Sadia Imam", "Zain Abbas", "Maryam Nawaz", "Ibrahim Sajid",
  "Nimra Shahid",
];

const digits = (n) => String(n).padStart(3, "0");

async function main() {
  const coordinator = await prisma.user.findFirstOrThrow({ where: { role: "COORDINATOR" } });
  const fypHead = await prisma.user.findFirstOrThrow({ where: { role: "FYP_HEAD" } });
  const faculty = await prisma.user.findMany({ where: { role: "FACULTY" }, orderBy: { name: "asc" } });
  const admin = await prisma.user.findFirstOrThrow({ where: { role: "ADMIN" } });
  const demoStudent = await prisma.user.findFirstOrThrow({ where: { email: "student@shu.edu.pk" } });

  const classes = await prisma.courseClass.findMany({ include: { slots: true }, orderBy: { courseCode: "asc" } });
  const activeFall = classes.filter((c) => c.semester === "Fall 2026" && c.slots.length > 0);
  const completedSpring = classes.filter((c) => c.semester === "Spring 2026");

  console.log(`classes: ${classes.length} | active Fall with slots: ${activeFall.length} | completed: ${completedSpring.length}`);

  // ── 1. Students ────────────────────────────────────────────────────────────
  const students = [];
  for (const [i, name] of NEW_STUDENTS.entries()) {
    const n = 12 + i;
    const id = `S22CSC${digits(n)}`;
    const email = `s22csc${digits(n)}@shu.edu.pk`;
    students.push({
      name,
      email,
      registrationNo: id,
      semester: [7, 7, 8, 5][i % 4],
      section: i % 11 === 10 ? "B" : "A",
    });
  }

  if (!APPLY) {
    console.log(`would create ${students.length} students, enrolments, exams, complaints, issues, messages, assignments, FYP, forms`);
    console.log("re-run with --apply");
    await prisma.$disconnect();
    return;
  }

  let createdStudents = 0;
  for (const s of students) {
    const existing = await prisma.user.findUnique({ where: { email: s.email } });
    if (existing) continue;
    await prisma.user.create({
      data: {
        clerkId: `pending:seed-${s.registrationNo}`,
        email: s.email,
        name: s.name,
        role: "STUDENT",
        department: "Computer Science",
        registrationNo: s.registrationNo,
        isActive: true,
        studentProfile: {
          create: {
            program: "BSCS",
            batch: "BSCS-2023",
            semester: s.semester,
            section: s.section,
          },
        },
      },
    });
    createdStudents += 1;
  }
  console.log(`students created: ${createdStudents} (of ${students.length})`);

  // ── 2. Enrolments for every student, current + completed ───────────────────
  const allStudents = await prisma.user.findMany({ where: { role: "STUDENT" }, select: { id: true, studentProfile: { select: { section: true } } } });
  const enrolments = [];
  for (const stu of allStudents) {
    const section = stu.studentProfile?.section ?? "A";
    for (const c of activeFall) if (c.section === section) enrolments.push({ studentId: stu.id, classId: c.id, status: "ACTIVE" });
    for (const c of completedSpring) enrolments.push({ studentId: stu.id, classId: c.id, status: "COMPLETED" });
  }
  const before = await prisma.enrollment.count();
  await prisma.enrollment.createMany({ data: enrolments, skipDuplicates: true });
  console.log(`enrolments: ${before} → ${await prisma.enrollment.count()}`);

  // ── 3. Three exams at 15:00–17:00 (no teaching slot runs that late) ────────
  const examPlan = [
    { code: "MA-301", date: new Date("2027-01-06T00:00:00Z"), hall: "Hall D" },
    { code: "CS-802", date: new Date("2027-01-08T00:00:00Z"), hall: "Hall E" },
    { code: "CS-803", date: new Date("2027-01-11T00:00:00Z"), hall: "Hall F" },
  ];
  let examsAdded = 0;
  for (const p of examPlan) {
    const cls = classes.find((c) => c.courseCode === p.code);
    if (!cls) continue;
    const exists = await prisma.examSchedule.findFirst({ where: { classId: cls.id } });
    if (exists) continue;
    await prisma.examSchedule.create({
      data: {
        classId: cls.id,
        courseTitle: `${cls.courseCode} ${cls.title}`,
        date: p.date,
        startMin: 900,
        endMin: 1020,
        hall: p.hall,
      },
    });
    examsAdded += 1;
  }
  console.log(`exams added: ${examsAdded} (total ${await prisma.examSchedule.count()})`);

  const activeStudents = allStudents;
  const pick = (i) => activeStudents[i % activeStudents.length];

  // ── 4. Complaints with history ─────────────────────────────────────────────
  const complaintSeeds = [
    { ref: "CMP-2026-0003", by: 0, subject: "Projector not working in A-201", category: "Facilities", status: "IN_REVIEW", priority: "MEDIUM", desc: "The projector in A-201 does not power on, which affected the CS-301 lecture." },
    { ref: "CMP-2026-0004", by: 1, subject: "Fee challan not reflecting payment", category: "Finance", status: "OPEN", priority: "HIGH", desc: "I paid the semester fee on 28 November but the portal still shows an outstanding balance." },
    { ref: "CMP-2026-0005", by: 2, subject: "Library closing earlier than the published time", category: "Facilities", status: "RESOLVED", priority: "LOW", desc: "The library closed at 5pm on three days last week although the notice says 8pm." },
    { ref: "CMP-2026-0006", by: 3, subject: "Request for an extra database lab session", category: "Academic", status: "OPEN", priority: "MEDIUM", desc: "Our section would benefit from one additional lab session before the final exam." },
    { ref: "CMP-2026-0007", by: 4, subject: "Attendance marked absent despite presence", category: "Academic", status: "RESOLVED", priority: "HIGH", desc: "I attended the CS-302 lecture on 2 December but the system marked me absent." },
    { ref: "CMP-2026-0008", by: 5, subject: "Seating capacity in the exam hall", category: "Examinations", status: "IN_REVIEW", priority: "MEDIUM", desc: "Hall B seat numbering skips a row, leaving some students without a desk." },
  ];
  let complaintsAdded = 0;
  for (const c of complaintSeeds) {
    const exists = await prisma.complaint.findUnique({ where: { refNo: c.ref } });
    if (exists) continue;
    const studentId = pick(c.by).id;
    const created = await prisma.complaint.create({
      data: {
        refNo: c.ref,
        submittedById: studentId,
        subject: c.subject,
        category: c.category,
        description: c.desc,
        priority: c.priority,
        status: c.status,
        assignedToId: coordinator.id,
        createdAt: new Date(now - (10 + c.by) * DAY),
        events: {
          create: [
            { status: "OPEN", kind: "STATUS", comment: "Complaint received by the coordination office.", createdAt: new Date(now - (10 + c.by) * DAY) },
            ...(c.status === "OPEN"
              ? []
              : [
                  {
                    status: c.status,
                    kind: "STATUS",
                    actorId: coordinator.id,
                    comment:
                      c.status === "RESOLVED"
                        ? "Verified with the department and resolved; you can reopen this if it recurs."
                        : "Assigned to the relevant office and being followed up.",
                  },
                ]),
          ],
        },
      },
    });
    void created;
    complaintsAdded += 1;
  }
  console.log(`complaints added: ${complaintsAdded} (total ${await prisma.complaint.count()})`);

  // ── 5. Student issues ──────────────────────────────────────────────────────
  const issueSeeds = [
    { ref: "ISS-2026-1001", by: 0, kind: "SEMESTER_CORRECTION", status: "SUBMITTED", title: "Semester shown as 8 but I am in semester 7", details: "My profile shows semester 8; my batch is registered in semester 7 for Fall 2026." },
    { ref: "ISS-2026-1002", by: 1, kind: "SECTION_CORRECTION", status: "UNDER_REVIEW", title: "Wrong section on my record", details: "My classes and attendance are in section A but the profile lists section B." },
    { ref: "ISS-2026-1003", by: 2, kind: "MISSING_RESULT", status: "WAITING_INFO", title: "CS-305 result missing from my marks", details: "The result for CS-305 does not appear although I appeared in the final exam." },
    { ref: "ISS-2026-1004", by: 3, kind: "TIMETABLE_CONFLICT", status: "RESOLVED", title: "Two lectures scheduled at the same time", details: "CS-301 and CS-305 overlapped on Monday morning." },
  ];
  let issuesAdded = 0;
  for (const i of issueSeeds) {
    const exists = await prisma.studentIssue.findUnique({ where: { reference: i.ref } });
    if (exists) continue;
    const studentId = pick(i.by).id;
    await prisma.studentIssue.create({
      data: {
        reference: i.ref,
        studentId,
        coordinatorId: coordinator.id,
        kind: i.kind,
        status: i.status,
        title: i.title,
        details: i.details,
        createdAt: new Date(now - (6 + i.by) * DAY),
        events: {
          create: [{ actorId: studentId, kind: "CREATED", toStatus: "SUBMITTED", note: "Raised from the student portal." }],
        },
      },
    });
    issuesAdded += 1;
  }
  console.log(`student issues added: ${issuesAdded} (total ${await prisma.studentIssue.count()})`);

  // ── 6. Internal messages ───────────────────────────────────────────────────
  const convSeeds = [
    { subject: "CS-301 project checkpoint", from: demoStudent.id, to: faculty[0]?.id, msgs: [["Assalam-o-Alaikum sir, could we move Thursday's project checkpoint to Friday?", 3], ["Walaikum Assalam — Friday 11am works. Bring the ER diagram.", 2]] },
    { subject: "FYP supervision meeting", from: demoStudent.id, to: fypHead.id, msgs: [["Sir, may I book a supervision slot this week for our FYP-II progress?", 4], ["Please come on Wednesday at 2pm with the progress log.", 3]] },
    { subject: "Exam hall seating query", from: pick(5).id, to: coordinator.id, msgs: [["The exam seat list shows me in Hall B but my exam is CS-302 in Hall A.", 2], ["Corrected — your seat is Hall A row 4. Please re-check the notice.", 1]] },
  ];
  let convAdded = 0;
  for (const c of convSeeds) {
    if (!c.to) continue;
    const exists = await prisma.conversation.findFirst({ where: { subject: c.subject } });
    if (exists) continue;
    const conv = await prisma.conversation.create({
      data: {
        subject: c.subject,
        createdById: c.from,
        participants: { create: [{ userId: c.from }, { userId: c.to }] },
      },
    });
    for (const [body, daysAgo] of c.msgs) {
      await prisma.message.create({
        data: {
          conversationId: conv.id,
          senderId: body.startsWith("Assalam") || body.includes("may I") || body.includes("seat list") ? c.from : c.to,
          body,
          createdAt: new Date(now - Number(daysAgo) * DAY),
        },
      });
    }
    convAdded += 1;
  }
  console.log(`conversations added: ${convAdded} (total ${await prisma.conversation.count()})`);

  // ── 7. Assignments + submissions ───────────────────────────────────────────
  const assignSeeds = [
    { code: "CS-301", title: "Assignment 3 — Graph algorithms", instructions: "Implement BFS and DFS, then compare their time complexity on the provided dataset. Submit a single PDF.", days: 6 },
    { code: "CS-302", title: "Assignment 2 — Normalisation", instructions: "Normalise the given schema to 3NF and justify each step.", days: 4 },
    { code: "CS-401", title: "Lab 5 — Process scheduling", instructions: "Implement round-robin scheduling with a configurable quantum and submit the report.", days: 9 },
    { code: "SE-310", title: "Sprint 2 — Requirements document", instructions: "Produce the SRS for your semester project, including use cases and a data model.", days: 12 },
  ];
  let assignAdded = 0;
  for (const a of assignSeeds) {
    const cls = classes.find((c) => c.courseCode === a.code);
    if (!cls) continue;
    const exists = await prisma.assignment.findFirst({ where: { classId: cls.id, title: a.title } });
    if (exists) continue;
    await prisma.assignment.create({
      data: {
        classId: cls.id,
        title: a.title,
        instructions: a.instructions,
        deadline: new Date(now + a.days * DAY),
        maxMarks: 10,
        createdById: cls.facultyId ?? faculty[0].id,
      },
    });
    assignAdded += 1;
  }
  console.log(`assignments added: ${assignAdded} (total ${await prisma.assignment.count()})`);

  // One submission so the faculty side shows real work.
  const firstAssignment = await prisma.assignment.findFirst({ orderBy: { createdAt: "asc" }, include: { class: true } });
  if (firstAssignment) {
    const exists = await prisma.assignmentSubmission.findFirst({ where: { assignmentId: firstAssignment.id } });
    if (!exists) {
      await prisma.assignmentSubmission.create({
        data: {
          assignmentId: firstAssignment.id,
          studentId: demoStudent.id,
          fileName: "assignment-3.pdf",
          fileMime: "application/pdf",
          fileSize: 1024,
          fileData: Buffer.from("%PDF-1.4\n% UniSphere demo submission\n%%EOF\n"),
          note: "Submitted the report with both traversals and the complexity table.",
        },
      });
    }
  }

  // ── 8. FYP applications ────────────────────────────────────────────────────
  const fypSeeds = [
    { title: "CampusNav — indoor navigation for SHU", domain: "Mobile & AI", status: "PENDING", by: 0 },
    { title: "Smart Attendance via Face Recognition", domain: "Computer Vision", status: "APPROVED", by: 1 },
    { title: "UniSphere — Unified University Portal", domain: "Web Systems", status: "APPROVED", by: 2 },
    { title: "Automated Timetable Optimiser", domain: "Algorithms", status: "REJECTED", by: 3 },
  ];
  let fypAdded = 0;
  for (const f of fypSeeds) {
    const exists = await prisma.fypApplication.findFirst({ where: { title: f.title } });
    if (exists) continue;
    const applicantId = pick(f.by).id;
    await prisma.fypApplication.create({
      data: {
        applicantId,
        title: f.title,
        domain: f.domain,
        description: "Final year project proposal submitted for FYP-II approval.",
        technologies: "Next.js, PostgreSQL, TypeScript",
        groupName: `Group ${f.by + 1}`,
        members: "Three members",
        registrationNos: "S22CSC001, S22CSC004, S22CSC005",
        supervisorPref: faculty[0]?.name ?? "Dr. Ateeque Rahman",
        department: "Computer Science",
        semester: "8",
        status: f.status,
        remarks: f.status === "REJECTED" ? "Scope overlaps an already approved project; please revise and resubmit." : null,
        decidedById: f.status === "PENDING" ? null : fypHead.id,
        decidedAt: f.status === "PENDING" ? null : new Date(now - 5 * DAY),
      },
    });
    fypAdded += 1;
  }
  console.log(`FYP applications added: ${fypAdded} (total ${await prisma.fypApplication.count()})`);

  // ── 9. Form submissions from real templates ───────────────────────────────
  const templates = await prisma.formTemplate.findMany({ where: { active: true }, take: 3, orderBy: { title: "asc" } });
  let formsAdded = 0;
  for (const [i, t] of templates.entries()) {
    const studentId = pick(i).id;
    const exists = await prisma.formSubmission.findFirst({ where: { templateId: t.id, submittedById: studentId } });
    if (exists) continue;
    await prisma.formSubmission.create({
      data: {
        templateId: t.id,
        submittedById: studentId,
        payload: { note: "Submitted for the Fall 2026 semester.", reference: `DEMO-${i + 1}` },
        status: i === 0 ? "APPROVED" : "SUBMITTED",
        reviewerId: i === 0 ? coordinator.id : null,
        chain: [],
      },
    });
    formsAdded += 1;
  }
  console.log(`form submissions added: ${formsAdded} (total ${await prisma.formSubmission.count()})`);

  // ── 10. A few notifications so the bell is not empty on first login ───────
  const notifSeeds = [
    { userId: demoStudent.id, type: "ASSIGNMENT", title: "New assignment posted", body: "Assignment 3 — Graph algorithms was posted for CS-301.", link: "/assignments" },
    { userId: demoStudent.id, type: "SYSTEM", title: "Timetable updated", body: "Your Monday schedule was adjusted; check the timetable page.", link: "/timetable" },
    { userId: coordinator.id, type: "COMPLAINT", title: "New complaint submitted", body: "A student submitted a facilities complaint for A-201.", link: "/coordinator/complaints" },
  ];
  let notifAdded = 0;
  for (const n of notifSeeds) {
    const exists = await prisma.notification.findFirst({ where: { userId: n.userId, title: n.title } });
    if (exists) continue;
    await prisma.notification.create({ data: n });
    notifAdded += 1;
  }
  console.log(`notifications added: ${notifAdded}`);

  // ── Summary ───────────────────────────────────────────────────────────────
  const summary = {
    students: await prisma.user.count({ where: { role: "STUDENT" } }),
    faculty: await prisma.user.count({ where: { role: "FACULTY" } }),
    classes: await prisma.courseClass.count(),
    slots: await prisma.timetableSlot.count(),
    exams: await prisma.examSchedule.count(),
    enrolments: await prisma.enrollment.count(),
    complaints: await prisma.complaint.count(),
    issues: await prisma.studentIssue.count(),
    conversations: await prisma.conversation.count(),
    messages: await prisma.message.count(),
    assignments: await prisma.assignment.count(),
    submissions: await prisma.assignmentSubmission.count(),
    fyp: await prisma.fypApplication.count(),
    forms: await prisma.formSubmission.count(),
    notifications: await prisma.notification.count(),
  };
  console.log("\n=== final counts ===");
  for (const [k, v] of Object.entries(summary)) console.log(`  ${k.padEnd(15)} ${v}`);
  void admin;
  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error("seed failed:", e.message);
  await prisma.$disconnect();
  process.exit(1);
});
