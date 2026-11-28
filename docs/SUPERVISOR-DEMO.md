# Supervisor demonstration guide

A linear, ~12-minute walkthrough. Every page and button below exists in the app;
the expected result is what the automated suites assert.

Open **https://unisphere-hazel.vercel.app** (or the local build at
`http://localhost:3000`). Sign in at `/sign-in` with a University ID or email.

Demo password: see `DEMO-LOGIN.md`. Never type it on a projector — sign in
beforehand and keep the session, or use the account switcher in a second tab.

| # | Who | Page | Do this | Expected result |
| --- | --- | --- | --- | --- |
| 1 | Student | `/sign-in` → `/dashboard` | Sign in as `S22CSC001` (Ali Raza) | Student portal, today's classes, and **My issues** panel showing the two seeded cases |
| 2 | Student | `/issues` | Open **My issues** | Two issues: one *Submitted* (section correction), one *Under review* (timetable clash) |
| 3 | Student | `/issues/new` | Raise a new issue → type **Wrong section** → submit | Lands on the issue page with **“Issue submitted”**; the coordinator is notified |
| 4 | Coordinator | `/coordinator/issues` | Sign in as `COORD001` (Ms. Hina Qureshi) → **Student Issues** | Counters: assigned students, pending, under review, resolved; the new issue is first |
| 5 | Coordinator | `/coordinator/issues/<id>` | Open it → status **Resolved** → write “Your section is B and the record is corrected.” → **Save status** | “Saved” banner; history shows the transition; the student gets a notification |
| 6 | Coordinator | same page | Use **Correct the record** → field *Section* → value **B** → **Apply correction** | Record corrected, issue resolved, student notified (audit entry written) |
| 7 | Coordinator | `/coordinator/timetable` | Edit a slot (day/time/room) → save | Clash warnings block conflicting saves; on save, affected students + faculty are notified and the revision is recorded |
| 8 | Student | `/timetable` | Reload as the student | The updated slot is visible for the student's own section |
| 9 | Student | `/messages/new` | Pick **two** recipients (one To, one CC) → send | One conversation; `?sent=2`; both inboxes show it; one notification each |
| 10 | Student | `/complaints` | File a complaint | Reference number (CMP-…), status *Open*, visible to the routed recipient |
| 11 | Admin | `/admin/users` | **Create an account** (a real address) | Success panel with a **single-use activation link** on UniSphere; invitation status reported truthfully |
| 12 | New user | the activation link | Open in a private window → choose a password | “Your password is set” → dashboard; the same email + password then signs in normally |
| 13 | Admin | `/admin/users` → a student | Open the student → **Admin photo card** → upload a photo | Photo appears immediately, survives refresh and a new login; the student cannot change it |

## What to say when something is blocked

- **Invitation e-mail** (`/admin/users`): the e-mail itself is delivered by Clerk.
  On the current development Clerk instance its link points at Clerk's hosted
  portal, so the demo uses the **activation link** instead — it is generated for
  every new account and is fully under UniSphere's control. Production fix: a
  Clerk **production instance** with a verified e-mail domain (see
  `docs/ROMAN-URDU-HANDOVER.md` → “Email / invitation”).
- **Self-service forgot-password** (`/forgot-password`): the reset code is mailed
  by Clerk. It works for any real mailbox once Clerk e-mail is configured; the
  demo `@shu.edu.pk` boxes cannot receive it. The activation link covers the same
  need without e-mail.

## Demo personas

| Role | University ID | Email | Name |
| --- | --- | --- | --- |
| Student | S22CSC001 | student@shu.edu.pk | Ali Raza |
| Student (other department) | S22PHM002 | student2@shu.edu.pk | Sara Khan (PharmD) |
| Faculty | FAC001 | faculty@shu.edu.pk | Dr. Ateeque Rahman |
| Course Coordinator | COORD001 | coordinator@shu.edu.pk | Ms. Hina Qureshi |
| FYP Head | FYP001 | fyphead@shu.edu.pk | Prof. Kamran Ali |
| Administrator | ADMIN001 | admin@shu.edu.pk | UniSphere Administrator |

All demo records are fictional. The seeded issues are the only “problems” a
demo student has — one or two each, never a wall of noise.
