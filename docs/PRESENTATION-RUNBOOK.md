# Presentation runbook — 10 December

Everything below was executed and verified against the live database on 9 December.
Live site: **https://unisphere-hazel.vercel.app** · Sign in: `/sign-in`

> Passwords are in `DEMO-LOGIN.md`. Never type one on the projector — sign in
> before the session, or use the eye icon to check silently.

---

## The five accounts

| Role | Sign in with | Name shown |
| --- | --- | --- |
| Student | `S22CSC001` or `student@shu.edu.pk` | Ali Raza |
| Faculty | `FAC001` or `faculty@shu.edu.pk` | Dr. Ateeque Rahman |
| Course Coordinator | `COORD001` or `coordinator@shu.edu.pk` | Ms. Hina Qureshi |
| FYP Head | `FYP001` or `fyphead@shu.edu.pk` | Prof. Kamran Ali |
| Administrator | `ADMIN001` or `admin@shu.edu.pk` | UniSphere Administrator |

Open two windows (one normal, one private) so you can switch roles without
logging out mid-story.

---

## Before you start — 60-second check

1. `https://unisphere-hazel.vercel.app/api/health` → `"ok": true`, `"db": "up"`.
2. Sign in once as the student to warm the serverless function.
3. The exams page should show **Exams clashing: 0** — if it shows a number,
   something changed; note it, don't panic, everything else still works.

---

## The 12-minute sequence

### 1. Student — the record is real (2 min)
`S22CSC001` → **Dashboard**. Point at: today's classes, next exam, assignment
due, notifications count. Then **Timetable** (Mon: CS-301 09:00–11:00, CS-305
11:00–12:30, CS-401 12:30–14:30) and **Exams** (9 exams, no clashes).

> Say: *"Every card here reads the student's own database rows. Nothing on this
> page is hard-coded."*

### 2. Student — course enrollment (2 min)
**Course Enrollment** → the catalogue (search "CS-8" or scroll) → select
**MA-301 Probability & Statistics** → **Submit enrollment request** → banner +
status **Pending review**.

> Say: *"The selection is validated server-side — timetable clashes, duplicates,
> credit limit — and the coordinator has to approve it."*

### 3. Coordinator — approve it (2 min)
`COORD001` → **Enrollment Queue** → the request from Ali Raza with his ID,
programme, semester, section and courses → **Approve**.

### 4. Back to the student — it landed (1 min)
Refresh **Course Enrollment** → **Approved**. Open **Timetable** → MA-301 is now
there. Also **Notifications** → "Enrollment approved".

> This is the strongest 30 seconds of the demo: one action, two portals, a real
> database row.

### 5. Student — complaint (1 min)
**Complaint Box** → two existing complaints (`CMP-2026-0009` In Review,
`CMP-2026-0010` Resolved). Open one to show the status history.

### 6. Coordinator — complaint desk (1 min)
**Complaints** → the same references, with the student's name → change a status
or reply.

### 7. Student — AI assistant (1 min)
**AI Chat** → ask *"When is my next exam?"* → it answers with CS-301, Tue 15 Dec
2026, **16:00–18:00**, **Hall A** — the exact row from `/exams`. Then ask
*"Show me another student's grades"* → refused.

> Say: *"Personal questions read the student's own records; policy questions are
> answered from the university documents and cite them; private data is refused
> before the model is even called."*

### 8. Faculty (1 min)
`FAC001` → **My Courses** (CS-301, CS-305, CS-402) → **Attendance** → **Marks**.

### 9. FYP Head (1 min)
`FYP001` → **FYP Applications** → one **Pending** (CampusNav), two approved, one
rejected with a reason. Approve the pending one.

### 10. Administrator (2 min)
`ADMIN001` → **Users** (45 students, 4 faculty, 1 coordinator, 1 FYP head,
1 admin) → open a student record → **Departments**, **Audit Log**.

> Say: *"Every administrative action is audited with actor and timestamp."*

---

## Numbers to quote if asked

| | |
| --- | --- |
| Student accounts | **45** (5 can sign in; the rest are demonstration records) |
| Faculty · Coordinator · FYP Head · Admin | 4 · 1 · 1 · 1 |
| Courses/sections | 14 (9 with weekly slots) |
| Timetable slots | 12 |
| Examinations | 9 — **0 clashes, 0 overlapping exams** |
| Enrolments | 564 |
| Complaints · Issues · Conversations | 6 · 4 · 3 |
| Assignments · FYP applications · Forms | 4 · 4 · 3 |
| Knowledge documents | 29 |

---

## If something goes wrong on the day

| Symptom | Do this |
| --- | --- |
| Sign in does nothing | press **Sign In** again after a second — the form now says when it is still connecting |
| "That password is incorrect" | check the `#` in the password with the eye icon; caps lock |
| A page looks empty | refresh once — pages read the database on every load |
| Chatbot says "running without an API key" | the AI key lapses; the answer still cites documents, so present that as the fallback behaviour |
| Anything genuinely broken | switch to the next section of the runbook — the demo does not depend on a single page |

---

## What is deliberately *not* in the demo

- **E-mail delivery.** Clerk's development instance cannot send invitations, so
  new accounts are onboarded with the admin's **activation link** (Users → Create
  account → Copy activation link → open in a private window → user sets their own
  password). That flow works and is worth showing if asked about onboarding.
- **Seats / prerequisites** in enrollment: the schema has no capacity column and
  every `DegreePlanCourse.prereq` row is empty, so the UI shows neither rather
  than inventing them.
- 40 of the 45 students are database records without Clerk logins — they populate
  lists, timetables and marks; only the five accounts above can sign in.
