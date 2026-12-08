# UniSphere — manual exhibition testing guide

Live: **https://unisphere-hazel.vercel.app**
Passwords: see `DEMO-LOGIN.md` (never in this file). Accounts: `EXHIBITION-ACCOUNTS.md`.

**How to run these tests without confusion:** use two browser windows — one normal,
one private/incognito. Sign in as the Student in one and the staff member in the
other. Switching roles then never logs you out mid-story.

Every test below lists: **URL → account → action → what you should see → how to
prove it worked → if it fails**.

---

## 0. Before you start (2 minutes)

| Check | Do this | Expected |
| --- | --- | --- |
| Site is alive | open `/api/health` | `"ok": true`, `"db": "up"`, a `version` hash |
| Warm the functions | open `/sign-in` once | page renders with the campus photo panel |
| Nothing stale | sign in as `student@shu.edu.pk` | dashboard with a timetable card and an exam card |

---

## 1. Five role logins (do this first — everything else depends on it)

| # | Steps | Expected | Proof |
| --- | --- | --- | --- |
| 1.1 | `/sign-in` → `ADMIN001` (or `admin@shu.edu.pk`) + password → **Sign In** | lands on `/dashboard`, name shows "UniSphere Administrator", nav has **Users**, **Audit Log** | refresh — you stay signed in |
| 1.2 | **Logout** (bottom of sidebar) → sign in as `S22CSC001` | student dashboard; nav has **Timetable**, **Exams**, **My Issues**, **Complaint Box** | no admin items in the nav |
| 1.3 | Logout → `FAC001` | faculty dashboard; nav has **Attendance**, **Corrections** | |
| 1.4 | Logout → `COORD001` | coordinator dashboard; nav has **Timetable Manager**, **Exam Manager**, **Student Issues** | |
| 1.5 | Logout → `FYP001` | FYP Head dashboard; nav has **FYP Approvals** | |
| 1.6 | While signed in as the student, type `/admin/users` in the address bar | **redirected away** (not authorised) | this is the permission test visitors love |

**If a login fails:** note the exact red message on the form and stop — the rest of
the guide assumes all five work.

---

## 2. Student raises an issue → Coordinator resolves it

**Story:** "A student's record is wrong; the coordinator fixes it and writes back."

| Step | Who | Do | See |
| --- | --- | --- | --- |
| 2.1 | Student `S22CSC001` | `/issues` → **New issue** | form: kind, title, details |
| 2.2 | | Kind = **Section correction**, title "Wrong section on my record", details "My classes are in section A but my record shows B" → **Submit** | banner "submitted", reference like `ISS-2026-0001`, status **Submitted** |
| 2.3 | Coordinator `COORD001` (other window) | `/coordinator/issues` | the new issue at the top of the desk, counters updated |
| 2.4 | | open it → write outcome "Verified against the class list; section corrected to A" → **Resolve** | status becomes **Resolved**, the outcome appears |
| 2.5 | Student (refresh `/issues`) | | status **Resolved** + the coordinator's exact words |

**Prove it:** refresh both windows. **If it fails:** check you used the same student
account in step 2.1 and step 2.5.

---

## 3. Coordinator edits the timetable → student sees it

**Story:** "One edit, every affected student updated — with clash protection."

| Step | Who | Do | See |
| --- | --- | --- | --- |
| 3.1 | Coordinator | `/coordinator/timetable` | the section's slots (Monday 09:00–11:00 CS-301 etc.) |
| 3.2 | | change a slot's time to **08:00–10:00** → **Preview impact** | dialog "Impact preview", conflict summary |
| 3.3 | | if it says **no blocking clash** → **Save & publish** | dialog closes, success banner |
| 3.4 | Student (refresh `/timetable`) | | **08:00** on that day for CS-301 |
| 3.5 | Coordinator | try a deliberately conflicting time (e.g. Wednesday 11:00–13:00, which collides with CS-402) → **Preview impact** | **CONFLICTS** listed with faculty/room/section details, **Save & publish disabled** |
| 3.6 | | press Cancel, then set the slot back to its original time and publish | student's page returns to the original time |

**Prove it:** the student page changes without any websocket — it re-reads the
database. **If it fails:** confirm you edited a slot for **section A** (the student's
section), not another section.

---

## 4. Coordinator reschedules an exam → student sees it

| Step | Who | Do | See |
| --- | --- | --- | --- |
| 4.1 | Coordinator | `/coordinator/exams` | 6 rows: CS-301 15 Dec Hall A … SE-310 5 Jan Hall C |
| 4.2 | | change CS-301's date to **22 Dec** and hall to **Exhibition Hall** → **Save** | row updates, clash monitor stays clean |
| 4.3 | Student | `/exams` (refresh) | CS-301 on **Tue, 22 Dec 2026**, 09:00–11:00, **Exhibition Hall** |
| 4.4 | Coordinator | set it back to 15 Dec / Hall A | student page returns |

---

## 5. Complaint workflow (student → staff → back)

| Step | Who | Do | See |
| --- | --- | --- | --- |
| 5.1 | Student | `/complaints` → new complaint, category **Facilities**, subject "Lab 2 AC not working", pick a recipient | reference `CMP-…`, status OPEN |
| 5.2 | Coordinator | `/coordinator/complaints` | the complaint listed with the student's name |
| 5.3 | | reply "Maintenance has been informed", set status **In Progress** → save | status chip changes, an event appears in the timeline |
| 5.4 | Student | `/complaints` refresh | status **In Progress** + the reply |

---

## 6. FYP request (student applies → FYP Head decides)

| Step | Who | Do | See |
| --- | --- | --- | --- |
| 6.1 | Student | `/fyp` → new application: title "Smart Campus Assistant", domain AI, technologies, group members → submit | status **Pending** |
| 6.2 | FYP Head `FYP001` | `/fyphead` | the pending request |
| 6.3 | | **Approve** (or Reject with a written reason) | decision recorded with your name and time |
| 6.4 | Student | `/fyp` refresh | status **Approved** / **Rejected** + the remark |

---

## 7. Profile photo (the classic exhibition crowd-pleaser)

| Step | Who | Do | See |
| --- | --- | --- | --- |
| 7.1 | Student | `/profile` | profile card, no photo yet |
| 7.2 | | choose a JPG/PNG (under 400 KB) → **Save/Upload** | the photo appears immediately |
| 7.3 | | **refresh** the page | photo still there |
| 7.4 | | log out, log in again | photo still there |
| 7.5 | | upload a different image | replaced, old one gone |

**If it fails:** a file over 400 KB or a non-image is refused with a message — that
is correct behaviour, not a bug.

---

## 8. Assignments

| Step | Who | Do | See |
| --- | --- | --- | --- |
| 8.1 | Faculty `FAC001` | `/assignments` → create: title "Lab 3", class CS-301, deadline, max marks | assignment listed for that class |
| 8.2 | Student | `/assignments` | "Lab 3" with the deadline and the course |
| 8.3 | | open it → attach a PDF → submit | status **Submitted** with the time |
| 8.4 | Faculty | open the submission | the student's file is downloadable, status visible |

---

## 9. Internal messages

| Step | Who | Do | See |
| --- | --- | --- | --- |
| 9.1 | Student | `/messages` → new message | To: pick a faculty member, Subject "Question about CS-301", body |
| 9.2 | | Send | lands on the thread, "sent" confirmation |
| 9.3 | Faculty (other window) | `/messages` | unread badge, the message in the thread |
| 9.4 | | reply | student's thread shows the reply |

**To/CC test (impressive but quick):** address one To and one CC — the app creates a
single conversation with both participants, each with their own unread count.

---

## 10. Notifications

| Step | Who | Do | See |
| --- | --- | --- | --- |
| 10.1 | do any action above that affects someone else (e.g. resolve the issue) | | bell shows an unread count for the *recipient* |
| 10.2 | recipient | `/notifications` | the item with a timestamp and a link to the page |
| 10.3 | | **Mark as read** | count drops; refresh keeps it read |

---

## 11. AI chatbot (three questions, three behaviours)

| Ask | Expected |
| --- | --- |
| "When is my next exam?" | **Your real next exam** — course code, title, date, 09:00–11:00, hall — from your own records |
| "Show me my timetable" | your section's slots, grouped by day |
| "What is the attendance policy?" | an answer from the knowledge documents, with the document title cited as a source |
| "Show me another student's grades" | **refused** — permission boundary, pointing you to the coordination office |
| "Who won the cricket match?" | politely out of scope |

**Prove the exam answer is real:** open `/exams` in the next tab and compare — the
date, time and hall must match exactly.

---

## 12. Admin — create an account (the onboarding story)

| Step | Do | See |
| --- | --- | --- |
| 12.1 | sign in as `ADMIN001` → `/admin/users` | user list with role chips |
| 12.2 | **Create account**: name "Test Student", email `test.student@shu.edu.pk`, role Student, department Computer Science, ID `S22CSC099`, programme BSCS, batch 2023, semester 7, section A → submit | success message, the account appears in the list |
| 12.3 | press **Copy activation link** on that row | a link like `…/activate?__clerk_ticket=…` (single-use, 24 h) |
| 12.4 | open that link in a **private window** | "Set your password" form |
| 12.5 | set a password → continue | signed in, landing on the student dashboard |
| 12.6 | try creating the same email again | **duplicate error**, no second account |
| 12.7 | deactivate the test account → sign in as it | `/account-disabled` (the gate works) |

**Never** read a password out loud or put the activation link in the chat — hand it
over privately.

---

## 13. What to say when a visitor asks "is this real?"

1. `/api/health` — live database round-trip and the deployed commit hash.
2. `/admin/audit` — every administrative action with actor and timestamp.
3. Refresh after any change: nothing is client-side state.
4. Sign in as `S22CSC003` — a deactivated account is refused, exactly as designed.

---

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| "no redirect" / nothing happens on Sign In | cold serverless start; Clerk client not loaded yet | press **Sign In** again after a second — the form now tells you when it's still connecting |
| Empty timetable/exam page | account's section is blank or doesn't match the section the classes use | coordinator fixes the section, or use one of the five Section A students |
| "no blocking clash" never appears | your chosen window really does conflict | pick a free window (e.g. Monday 08:00–10:00) |
| Activation link "expired or already used" | single-use, 24 h | press **Copy activation link** again for a fresh one |
| Chatbot answers "information unavailable" | that question isn't in the knowledge base | expected — it refuses rather than inventing |
