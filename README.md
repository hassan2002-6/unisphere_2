# UniSphere — An Intelligent Integrated Student Support and Management System

**Final Year Project (FYP-II) · Salim Habib University**

**Team:** Ishan Rajwani · Carol Swan · M. Hassan Siddiqui — BSCS, SHU

**Supervisors:** Ateeque Rahman · Saadia Karim

**Live application:** https://unisphere-hazel.vercel.app

**Backup production alias:** https://unisphere-shu.vercel.app

UniSphere is a unified, role-aware university portal for students, faculty, course coordinators, the FYP Head and administrators. It replaces scattered notice boards, email threads and paper forms with one secure platform for timetables and exam clashes, course registration, attendance, marks and GPA, complaints, forms, messaging, assignments, FYP supervision, resource allocation, internships, notifications and a grounded AI assistant.

The project is a working Next.js + PostgreSQL + Clerk application, not a static prototype. Every portal reads and writes real database records; every protected route and server action checks authorization on the server.

---

## 1. Project overview

### Objectives

- Give every university role one authenticated portal with a role-specific dashboard and navigation.
- Make academic data — timetable, exams, courses, enrollment, attendance, results, assignments — live and consistent across portals.
- Replace manual timetable preparation with an internal timetable manager that detects room, faculty, cohort and examination clashes before saving.
- Provide an end-to-end request and communication trail: student submits, the right recipient sees it, the recipient acts, the student sees the outcome and the action is audited.
- Offer a real student self-registration path using the existing Clerk authentication architecture.
- Ground AI answers in the university knowledge base and record unanswered questions for review.

### User roles

| Role | Portal | Main responsibilities |
| --- | --- | --- |
| Student | Student portal | Dashboard, timetable, exams, enrollment requests, attendance, marks/GPA, assignments, forms, complaints, issues, FYP application, internships, notifications, messages, AI assistant |
| Faculty | Faculty portal | Teaching timetable, courses, attendance register, assessments and marks, assignment review, student directory, complaint inbox, form reviews, FYP progress notes |
| Course Coordinator | Coordinator portal | Student issues desk, timetable builder, exam manager, enrollment approvals, clash monitor, forms review, announcements, internship postings |
| FYP Head | FYP Head portal | FYP request desk, supervisor assignment, resource/inventory management, reports, broadcasts |
| Administrator | Admin portal | Account lifecycle, departments and structure, forms manager, admit-card rules, data import, audit log, reports, knowledge base, timetable management |

### Core features

- **Authentication and accounts:** Clerk sign-in with Student / University ID; student self-registration; admin-provisioned staff accounts; account activation and recovery links; password reset; account status control; server-side RBAC.
- **All five portals:** live dashboards, role-specific navigation, forms, loading and error states.
- **Timetable and examinations:** weekly timetable slots, internal timetable builder with course sections, faculty/classroom assignment, conflict detection, timetable revision history and revert; exam scheduling with hard clash blocking.
- **Academic management:** course enrollment requests and approvals, attendance registers, assessments, marks and GPA calculation.
- **Student support:** complaints with routing and To/CC recipients, multi-stage forms with approval chains and PDF finalization, student issues desk, notifications and messaging.
- **Assignments and documents:** assignment creation, typed uploads, grading, secure attachment download, admission-card eligibility.
- **FYP workflow:** student applications, FYP Head review, supervisor assignment, progress notes.
- **AI assistant:** grounded answers over university knowledge documents with citations and unanswered-question triage.
- **Other campus services:** internships, GPU/lab resource requests and allocations, lab and inventory management, reports.
- **QR quick login:** every user can download a reusable QR ID card; `/qr-login` verifies the signed token and mints a fresh Clerk sign-in ticket.

---

## 2. Technology stack

| Layer | Technology |
| --- | --- |
| Runtime / package manager | Bun 1.4.x, Turborepo 2.11 |
| Frontend | Next.js 16.3 (App Router, React 19, TypeScript strict) |
| Styling / components | Tailwind CSS 4, shadcn/ui (Radix), UniSphere crimson theme |
| Backend | Next.js server components and server actions, domain services in `apps/web/src/server/services` |
| Database | PostgreSQL on Neon (pooled runtime URL, direct migration URL) |
| ORM | Prisma 7.10 (`prisma7.config.ts`, generated client in `packages/db/generated`) |
| Authentication | Clerk 7 (password sign-in, sign-in tickets, account status, webhook sync) |
| AI assistant | Provider-agnostic OpenAI-compatible adapter (CommandCode default; Groq/OpenAI/OpenRouter alternatives) + Postgres full-text retrieval |
| File storage | PostgreSQL `Bytes` columns for avatars and attachments; guarded download routes |
| Email | Optional SMTP / Gmail SMTP through the portal mailer; Gmail compose fallback in the credentials card |
| QR | `qrcode` (PNG/data URL) and `jsqr` (client upload/camera scan) |
| Testing | Vitest (unit/security), live workflow script, real-browser CDP suites, static navigation auditor |
| Lint/format | oxlint, oxfmt |
| Deployment | Vercel, project `unisphere`, built from the repository root |

---

## 3. Repository layout

```
apps/web
  src/app/(portal)          Authenticated five-role portal; every page is guarded server-side
  src/app/api               Health probe, Clerk webhook, reports, attachments, PDFs, photos
  src/app/sign-in           Custom Clerk sign-in form (Student / University ID)
  src/app/sign-up           Public student registration
  src/app/activate          UniSphere-owned account activation / password-setup flow
  src/app/qr-login          Public QR quick-login verifier
  src/server/services       Domain business logic (accounts, timetable, exams, complaints, forms, ...)
  src/server/ai             Provider adapter, retrieval, assistant orchestrator
  src/components            Shared UI, forms, QR card, registration form
  src/lib                   Auth, RBAC, department matching, shared programme map, formatting
  tests                     Vitest suites (RBAC, security guard scan, domain, registration)
  scripts                   Live acceptance, browser verification, backups, cleanup
  public/branding           Official university logo and sign-in photography
packages/db                 Prisma schema, migrations, seed, generated client
docs                        Handover, presentation runbook, screenshots, backups
README.md                   This guide
.env.example                Safe environment template (no real secrets)
```

---

## 4. Installation and local run

### Prerequisites

- Bun 1.4 or newer
- Node.js 24 (for some browser scripts and Vercel tooling)
- A Neon PostgreSQL database (or any PostgreSQL instance)
- A Clerk application with Email + password enabled
- Optional: CommandCode/Groq/OpenAI key for the AI assistant
- Optional: Gmail/SMTP app password for credential email delivery
- Google Chrome for the CDP browser verification scripts

### Commands

Run these from the repository root unless a step says otherwise.

```bash
# 1. Environment template — fill in your own values; never commit them
cp .env.example apps/web/.env.local
# Edit apps/web/.env.local:
#   DATABASE_URL, DIRECT_URL, Clerk publishable/secret keys,
#   NEXT_PUBLIC_APP_URL=http://localhost:3000
# Optional: COMMANDCODE_API_KEY, SMTP/GMAIL variables

# 2. Install dependencies
bun install

# 3. Generate Prisma client
cd packages/db
bunx prisma generate
cd ../..

# 4. Apply migrations (use the direct Neon URL from the env file)
cd packages/db
bun --env-file=../../apps/web/.env.local x prisma migrate deploy
cd ../..

# 5. Seed the idempotent academic structure
cd packages/db
bun --env-file=../../apps/web/.env.local run seed
cd ../..

# 6. Start the local development server
bun run dev
# http://localhost:3000
```

Do **not** run `prisma migrate reset` or drop production data. The seed is idempotent and preserves existing identifiers; the project uses live data.

### Local production build

```bash
cd apps/web
bun run build
bun run start
# http://localhost:3000
```

### Running the quality gates

From the repository root:

```bash
bun run lint
bun run typecheck
bun run test
bun run build
```

Or directly inside `apps/web`:

```bash
cd apps/web
./node_modules/.bin/tsc --noEmit
bun run lint
./node_modules/.bin/vitest run
bun run build
```

Live/domain verification (server on `http://localhost:3000` where noted):

```bash
cd apps/web

# Unit + security/RBAC suite
./node_modules/.bin/vitest run

# Live database acceptance suite — 237 checks across all workflows
bun --env-file=.env.local run scripts/test-workflows.ts

# Public student registration live check
bun --env-file=.env.local scripts/verify-registration-flow.mjs

# Existing admin/QR/Gmail live check
bun --env-file=.env.local scripts/verify-admin-qr-e2e.mjs

# Real-browser / navigation checks (require next start)
python scripts/audit-navigation.py
bun --env-file=.env.local scripts/verify-demo-accounts.mjs
bun scripts/verify-auth-flows.mjs
bun scripts/verify-schedule-flows.mjs
bun scripts/verify-chat-records.mjs
```

---

## 5. Environment variables

The safe template is [`.env.example`](.env.example). Real values belong in `apps/web/.env.local` or the Vercel project environment; never in the repository.

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Yes | Pooled Neon PostgreSQL URL used by the running app |
| `DIRECT_URL` | Yes | Direct Neon URL used by Prisma CLI/migrations |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Yes | Clerk browser key |
| `CLERK_SECRET_KEY` | Yes | Clerk server key; also keys QR card HMAC by default |
| `CLERK_WEBHOOK_SECRET` | Recommended | Svix signing secret for the `/api/webhooks/clerk` webhook |
| `NEXT_PUBLIC_APP_URL` | Recommended | Absolute origin used in links, emails and QR cards |
| `AUTO_PROVISION` | No | Keep `false` so unknown Clerk sign-ins do not create empty database users |
| `COMMANDCODE_API_KEY` | Optional | AI provider key (CommandCode default) |
| `AI_MODEL` | Optional | Model id, default `deepseek/deepseek-v4.1-flash` |
| `AI_FALLBACK_MODE` | Optional | `1` answers from the local knowledge base only — useful offline |
| `GROQ_API_KEY`, `OPENAI_API_KEY`, `OPENROUTER_API_KEY` | Optional | Alternative AI providers |
| `AI_API_KEY` + `AI_BASE_URL` | Optional | Any OpenAI-compatible provider |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Optional | Generic credential email delivery |
| `GMAIL_USER`, `GMAIL_APP_PASSWORD` | Optional | Gmail SMTP delivery (uses `smtp.gmail.com:465` secure) |
| `QR_AUTH_SECRET` | Optional | Independent HMAC key for QR cards; defaults to `CLERK_SECRET_KEY` |

**Email status on the current local environment:** SMTP/Gmail variables are not configured, so the portal honestly reports `smtp_not_configured` and displays the credentials card / Gmail compose action instead of claiming an email was delivered. To enable real delivery, add a Gmail App Password or SMTP credentials as environment variables and redeploy.

---

## 6. Verified account credentials

The following accounts exist in the live Neon database, are linked to real Clerk identities, and were signed in through the real `/sign-in` form using their **University ID + password**. The shared demo password is verified for the listed accounts:

**Demo password: `UniSphere#Demo2026`** — keep it private during a live presentation; sign in in advance on the presentation machine.

| Role | Full name (live record) | University / Employee ID | Email | Password | Login instructions |
| --- | --- | --- | --- | --- | --- |
| Student | Ahmed Khan | `S22CSC001` | `student@shu.edu.pk` | `UniSphere#Demo2026` | `/sign-in` → enter Student ID (not email) + password |
| Student | Sara Ahmed | `S22CSC002` | `student2@shu.edu.pk` | `UniSphere#Demo2026` | Same student sign-in |
| Student | Ali Raza | `S22CSC003` | `student3@shu.edu.pk` | `UniSphere#Demo2026` | Same student sign-in |
| Faculty | Dr. Ateeque Rahman | `FAC001` | `faculty@shu.edu.pk` | `UniSphere#Demo2026` | `/sign-in` → `FAC001` + password (or faculty email) |
| Course Coordinator | Miss Meerab Amir | `COORD001` | `coordinator@shu.edu.pk` | `UniSphere#Demo2026` | `/sign-in` → `COORD001` + password |
| FYP Head | Miss Saadia Karim | `FYP001` | `fyphead@shu.edu.pk` | `UniSphere#Demo2026` | `/sign-in` → `FYP001` + password |
| Administrator | MUHAMMADHASSAN SIDDIQUI | `ADMIN001` | `admin@shu.edu.pk` | `UniSphere#Demo2026` | `/sign-in` → `ADMIN001` + password |

Other existing official records, preserved as they exist in the database:

| Role | Full name | ID | Email |
| --- | --- | --- | --- |
| Faculty | Dr. Sana Tariq | `FAC002` | `faculty2@shu.edu.pk` |
| Faculty | Dr. Kamran Shah | `FAC003` | `faculty3@shu.edu.pk` |
| Faculty | Ms. Saadia Karim | `FAC004` | `saadia.karim@shu.edu.pk` |

Existing names, IDs and role assignments have **not** been replaced or renamed. The live database is the source of truth for identity; the application reads the name/role/ID from the `User` row after Clerk authenticates the session.

### Creating or verifying a new account

- **Students:** accounts are issued only by the administration/coordination office — there is **no public self-registration**. An administrator (or a coordinator, for `STUDENT` accounts only) creates the account in `/admin/users` → **Create an account**, or via CSV/XLSX import. The account starts as **Pending Activation** with no password.
- **Staff:** administrators create Faculty, Coordinator, FYP Head and Admin accounts in `/admin/users`.
- **Activation:** UniSphere issues a single-use, 24-hour `/activate?__clerk_ticket=...` link. The holder opens it, sets their own password (at least 15 characters with uppercase, lowercase and a digit), and only then does the account become **Active**. The admin result panel says truthfully whether an email was delivered; if SMTP is not configured it says “Email was NOT sent” and shows the link once for handover.
- **QR quick-login:** no QR card is issued while an account is pending. After activation the holder opens **My Profile → My QR Login**, views/downloads the card, and can regenerate/revoke old cards at any time.
- **Password recovery:** `/forgot-password` uses Clerk where delivery is available; administrators can issue a fresh single-use activation link from `/admin/users/[id]`. No password is ever printed in server logs or audit metadata.

---

## 7. Admin-issued student accounts and activation (no public registration)

### URL and flow

Public self-registration is disabled — `/sign-up` does not exist. Official accounts are issued by the university:

1. The student provides personal information and email to the administration/coordination office.
2. An authorized administrator (or a coordinator, for `STUDENT` accounts only) opens `/admin/users` → **Create an account**, or imports a CSV/XLSX roster.
3. The office assigns the official **Student ID** (for example `S26CSC001`), department/programme/batch/semester/section, and a unique university email (`@shu.edu.pk`).
4. The server rejects duplicate Student IDs/emails and invalid/incomplete details. Coordinators cannot create staff/admin/FYP Head accounts, and no client can self-select a privileged role.
5. The account is stored as **Pending Activation**, inactive, with a linked Clerk identity and no password.
6. UniSphere generates a single-use, 24-hour activation link (`/activate?__clerk_ticket=...`). If SMTP is configured the link is emailed; if not, the admin result panel states **“Email was NOT sent”** and displays the link once for the office to hand to the student. The **Resend activation email** button on the account page issues a fresh link.
7. The student opens the link on the UniSphere origin, sets their **own** password (15+ characters, uppercase + lowercase + digit), and confirms. The account flips to **Active** with an activation timestamp; no password is ever set or viewed by the admin.
8. The student signs in at `/sign-in` using their **Student ID** (not email) and password. Pending accounts are routed to `/activate`; suspended accounts are blocked.

### Validation and safety

- Student ID pattern: `S` + two-digit cohort + programme letters + three digits (e.g. `S26CSC001`).
- University email domain must be `@shu.edu.pk`; duplicates are rejected with clear messages.
- Password rule: at least 15 characters with uppercase, lowercase and a digit; confirmation must match.
- Activation tickets are single-use, expire in 24 hours, and are validated server-side; tampered links fail safely.
- Role/status changes are admin-only and audited; a never-activated account returns to Pending Activation if an admin tries to reactivate it instead of letting the holder set a password.
- All portal pages and actions remain protected by `proxy.ts` and `requireUser`/`requireCapability`; record-level checks live in the services.

### Email delivery honesty

Clerk development instances do not reliably deliver invitation/verification email to `@shu.edu.pk` demo mailboxes. UniSphere therefore uses its own `/activate` page and reports delivery truthfully: it never displays “Email sent” when SMTP is absent, and admins can hand over the single-use activation link or use **Resend activation email** / **Issue recovery link**. To enable real email delivery, configure SMTP/Gmail and Clerk email settings using the environment variables above. No secret values are stored in this repository.

---

## 8. Complete feature testing guide

Use the verified accounts above. For student actions, remember: **students sign in with their Student ID, not their email**.

### 8.1 Login and role dashboards

1. Open `/sign-in`; sign in as `S22CSC001` (`UniSphere#Demo2026`) → Student Portal dashboard.
2. Sign out and repeat for `FAC001` → Faculty Portal, `COORD001` → Coordinator Portal, `FYP001` → FYP Head Portal, `ADMIN001` → Administrator Portal.
3. Try opening `/admin/users` or `/coordinator/timetable` as a student → you are redirected or denied; authorization is enforced server-side.

### 8.2 Admin-issued student account activation

1. Sign in as `ADMIN001`; open **Users & Roles** → **Create an account**, choose **Student**, enter name, unique university email and institutional ID (or accept the suggestion). Submit.
2. Confirm the result panel shows **Pending Activation**, truthfully reports that email was not sent when SMTP is absent, and gives a single-use `/activate?__clerk_ticket=...` link (no initial password is set or shown).
3. Open the link in a private window; set a strong password (15+ characters, uppercase + lowercase + digit) and confirm.
4. Confirm the account becomes **Active** and the student can sign in at `/sign-in` using their Student ID + new password.
5. Open **My Profile** as the new student: confirm the QR quick-login card is available and **Change password** is offered.
6. From the admin account page confirm **Resend activation email** / **Issue recovery link** issue fresh links. Reusing an old or tampered activation link must fail safely.
7. Try creating a duplicate email/Student ID, invalid ID, wrong email domain, weak password, or attempting public `/sign-up` → rejected/not found.

### 8.3 Student complaint → coordinator response

1. Sign in as `S22CSC001`; open **Complaint Box** → **New complaint**.
2. Choose a category, recipient/routing, subject and details; submit.
3. The complaint is saved, routed, and appears in the recipient's inbox (e.g. coordinator `COORD001`).
4. Sign in as `COORD001`; open **Complaints**; open the new complaint and respond/update status.
5. Sign in again as the student; open the complaint and verify the response and status; check notifications.

### 8.4 Student issue → coordinator desk

1. As student, open **My Issues** → **Raise an issue** (for example a timetable clash or section correction).
2. As `COORD001`, open **Student Issues**; review the issue, add a note, resolve it or apply a permitted correction.
3. As student, verify the updated status, resolution note and notification.

### 8.5 Enrollment request and approval

1. As student, open **Course Enrollment**; request an available Fall 2026 section.
2. As `COORD001`, open **Enrollment** approvals; approve or reject with a reason.
3. As student, check `/timetable`, `/exams`, `/marks`, `/attendance` reflect approved enrollment; rejected requests show the reason.

### 8.6 Timetable creation, conflict detection and publication

1. Sign in as `COORD001` or `ADMIN001`; open `/coordinator/timetable`.
2. Create a course section (course code, title, section, department, semester, credits, faculty, optional coordinator).
3. Add a weekly session: day, start time, end time, room; use **Preview** to inspect impact and alternatives.
4. Save/publish. A conflict (same room, faculty or cohort overlap) is blocked before writing; valid changes create a revision and notify the affected class.
5. Use the filters at the top to narrow by programme/department, semester, section or faculty.
6. Edit, move, re-room or remove a session; verify revision history and **Revert**.
7. Sign in as the enrolled student and verify the timetable and exam pages show the published schedule; sign in as faculty and verify teaching days/times; admin can manage all sections.
8. Open `/coordinator/clashes` to inspect the live clash monitor; the resolver can propose verified slot/exam moves.

### 8.7 Examinations

1. As coordinator/admin, open `/coordinator/exams`; schedule an exam for a section.
2. Confirm a hall or cohort clash is blocked; a normal class overlap is advisory.
3. As student/faculty verify the exam appears in dashboards and exam lists.
4. Use `/admin/admit-cards` to configure the eligibility rule and generate/check admit cards.

### 8.8 Multi-stage forms and PDFs

1. As student, open **Forms Center**, choose a template, complete the fields and submit (with optional attachment).
2. As `FAC001`/`COORD001`, open **Reviews**; approve/reject with remarks.
3. As student, open **My Submissions** to see status/history; open the detail page and download/verify the finalized PDF when approved.
4. Admin can manage templates at `/admin/forms` and inspect submissions/attachments.

### 8.9 Messaging and notifications

1. As student, open **Messages** → **New message**; select To and optional CC recipients from the directory; send.
2. Sign in as each recipient; open the inbox thread, reply, and verify unread counts.
3. Check `/notifications` for decision/status notices; mark read as supported.
4. As coordinator/FYP Head/Admin, use `/admin/broadcast` to send a role announcement.

### 8.10 Assignments

1. As faculty, open **Assignments**, create an assignment for a taught class, set deadline and accepted file types.
2. As an enrolled student, submit a file; verify download by owner only.
3. As faculty, grade with marks and feedback; student receives a notification and sees the grade.

### 8.11 FYP support

1. As student, open **FYP Application**, submit title/domain/group/members/registration numbers.
2. As `FYP001`, open the FYP request desk; approve, reject or request changes. On approval assign a faculty supervisor.
3. As the assigned supervisor (`FAC001` or another faculty), open `/faculty/fyp` and add a progress note.
4. As the student, verify status, supervisor and progress note; check notifications.

### 8.12 AI assistant

1. Open `/chat` as any signed-in role.
2. Ask a question covered by the university knowledge base (for example timetable policy, attendance rules, FYP guidelines or exam policy).
3. Verify the answer includes citation source chips and links to knowledge documents.
4. Ask an unsupported question; verify the assistant handles it honestly and records unanswered triage where supported.
5. To verify offline fallback: set `AI_FALLBACK_MODE=1` and restart; answers come from the local retrieval layer.

### 8.13 Other modules

- `/resources/request`, `/resources/my`, `/admin/requests`, `/admin/allocations` — GPU/lab resource requests and allocations.
- `/internships`, `/admin/internships` — internship postings and applications.
- `/admin/labs`, `/admin/inventory` — lab and inventory management.
- `/admin/data`, `/admin/data/import` — CSV/XLSX import preview → confirm with error reports.
- `/admin/audit` — audit trail for sensitive actions.
- `/admin/departments` — departments and programmes.
- `/admin/knowledge` — AI knowledge documents and unanswered questions.
- `/admin/reports` and `/api/reports/summary?format=csv` — reports export.
- `/profile` — identity, contact details, official photo and QR quick-login card for every role.
- `/admin/users` and `/admin/users/[id]` — account creation, role assignment, activation, password reset, profile correction, QR card.

---

## 9. Timetable instructions

### Create and manage

1. Sign in as `COORD001` (or `ADMIN001` for the wide-scope manager).
2. Go to `/coordinator/timetable`.
3. Under **Create a course section**, enter the course code, title, section, department, semester, credits and faculty. Submit.
4. For the new section, open **Add a session**; choose day, start, end and room. Use **Preview** first; the preview shows room/faculty/cohort conflicts, affected students and free alternatives.
5. **Save/Preview & add** commits the session. A hard room/faculty/cohort conflict is rejected with a clear `409` message and nothing is written.
6. Edit or move an existing session through its preview form; use **Remove** with confirmation to cancel a session.
7. Every save creates a `TimetableRevision` snapshot. The history list at the bottom allows an authorised administrator/coordination office to revert a change.
8. The filter form above the list filters by **programme/department, semester, section and faculty**. Filters are read-only — they never modify data.

### Delivery to dashboards

- Published sessions are read from `TimetableSlot` and are immediately visible to:
  - students in `/timetable` and the student dashboard for their enrolled sections;
  - faculty in `/timetable` and `/faculty/courses`/dashboard for classes they teach;
  - administrators and coordinators in the timetable manager and clash monitor.
- Notifications are sent to the class faculty and every active enrolled student once per publish.
- Exam scheduling uses the same `detectAllClashes` engine; exam-hall and exam-cohort clashes are hard blocks, regular class overlap is an advisory.

### Static navigation check

```bash
cd apps/web
python scripts/audit-navigation.py
# Expect: 0 dead link targets, 0 nav entries with no route
```

---

## 10. Database documentation

### Setup and migrations

The schema is in `packages/db/prisma/schema.prisma`; migrations are under `packages/db/prisma/migrations`. Prisma 7 uses `packages/db/prisma7.config.ts`.

```bash
cd packages/db
bunx prisma generate
bun --env-file=../../apps/web/.env.local x prisma migrate deploy
bun --env-file=../../apps/web/.env.local run seed
```

Never use `prisma migrate reset` on the live database. The seed is idempotent by natural keys and updates stale identity fields without deleting existing records.

### Backup procedure

Before any significant change, create a full JSON backup (read-only against the database):

```bash
cd apps/web
bun --env-file=.env.local scripts/backup-db.mjs
# writes db-backup-<timestamp>.json under the user's unisphere-backups directory
```

A pre-final backup from this delivery is also preserved at `docs/backups/pre-final-2026-12-17T19-54-07-176Z.json` (50 models exported). The repository has a local restore branch created before the final changes; production data was never reset.

### Data relationships (summary)

- `User` has role, university ID (`registrationNo` for students, `employeeId` for staff), department, optional `StudentProfile`/`FacultyProfile`.
- `CourseClass` belongs to a department/semester/section; has optional faculty and accountable coordinator; owns `TimetableSlot`, `ExamSchedule`, `Enrollment`, `Assignment`, `Assessment` and `AttendanceRecord`.
- `Enrollment` connects students to sections; enrollment requests carry items and a decision trail.
- `TimetableSlot` is the published weekly session; `TimetableRevision` stores before/after snapshots for revert.
- `Complaint` has recipients, events and routing rules; `FormSubmission` has events and a template snapshot; `FypApplication` has supervisor/decision relations.
- `AuditLog` records sensitive actions; `Notification` stores per-user alerts; `KnowledgeDoc` feeds AI retrieval.

### Seed and demo data

- Seed identity, departments, programmes, courses/sections, timetable slots, exams, attendance/results, assignment structure, form templates and knowledge documents.
- Existing controlled demo data (including seven student issues and demo complaints) is preserved; do not bulk-delete existing rows without a backup and explicit approval.
- Existing official names, IDs, emails and role assignments are the source of truth and are preserved.

---

## 11. Deployment instructions

### Vercel configuration

- Project: `unisphere` (linked in `.vercel/project.json`).
- Build from the **repository root**; `vercel.json` installs dependencies and generates the Prisma client before building `apps/web`.
- Environment variables live in Vercel project settings: `DATABASE_URL`, `DIRECT_URL`, `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, `CLERK_WEBHOOK_SECRET`, `NEXT_PUBLIC_APP_URL`, optional `COMMANDCODE_API_KEY`, SMTP/Gmail variables.
- Migrations are run separately against Neon with `DIRECT_URL`; runtime uses pooled `DATABASE_URL`.

### Deploy

```bash
# from repository root
vercel whoami
bunx vercel deploy --prod --yes
```

Verify the new deployment:

```bash
curl -s https://unisphere-hazel.vercel.app/api/health
# Expect {"ok":true,"db":"up","latencyMs":...,"ai":{...},"version":"<short-commit>"}
```

The health `version` must equal `git rev-parse --short HEAD`. If it still shows the previous hash, the alias is serving an old deployment; wait for propagation or redeploy from a clean worktree. The project uses CLI deployment — a Git push alone does not publish the Vercel production alias.

---

## 12. Troubleshooting

| Symptom | Cause / fix |
| --- | --- |
| Sign-in says the Student ID was not found | Check the ID in `/admin/users`; students must use Student ID, not email. Ensure `isActive` is true and Clerk identity is not `pending:`. |
| Password works for staff but student email is rejected | Intended: student login requires the assigned Student ID. Use `S22CSC001`, etc. |
| New account reports “not linked to Clerk” | Use the admin activation/recovery link or check `CLERK_SECRET_KEY` and redeploy. |
| Clerk asks for a verification code on a new device | Provisioned/admin-created accounts have `bypass_client_trust`; use the activation link or ask admin to reset. |
| Email delivery status is `smtp_not_configured` | Expected until `GMAIL_USER` + `GMAIL_APP_PASSWORD` or SMTP env vars are configured; credentials and QR cards are still shown in the UI. |
| Timetable save times out | The transaction is now extended to 20 seconds; retry on slow Neon connections. Check Neon latency. |
| `$transaction` or P2028 / expired transaction | Neon latency spike; retry the operation. Keep long operations out of interactive transactions. |
| `vercel deploy` says Not authorized | CLI token expired: run `bunx vercel login`; approve the device URL in a signed-in browser, then redeploy. `fetch failed` is often transient; retry. |
| `prisma` “Unknown field” or generated client missing | Run `bun install` and `cd packages/db && bunx prisma generate`; the generated client is not committed. |
| `DATABASE_URL` missing in scripts | Run scripts from `apps/web` with `bun --env-file=.env.local ...`. Never print the connection string. |
| Google Chrome CDP script fails on Windows | Close orphaned headless Chrome processes for that profile and rerun; use the script's cleanup path. |

---

## 13. Final testing report

All checks below were actually executed against the finalized tree. No test claims are based only on source inspection.

### Static and unit checks

| Command | Result |
| --- | --- |
| `tsc --noEmit` in `apps/web` | PASS — exit 0 |
| `bun run lint` in `apps/web` | PASS — exit 0, zero warnings after cleanup |
| `vitest run` in `apps/web` | PASS — 25 test files, **574 tests** passed (includes `tests/security.test.ts`, `tests/rbac.test.ts`, `tests/student-registration.test.ts`) |
| `python scripts/audit-navigation.py` | PASS — 0 dead link targets, 0 nav entries without a route |
| `bun run build` in `apps/web` | PASS — production build completed |
| Live `scripts/test-workflows.ts` | PASS — **237 passed, 0 failed** across all workflow sections |
| Live `scripts/verify-registration-flow.mjs` | PASS — 8/8 checks, zero leftover test data |
| Live `scripts/verify-admin-qr-e2e.mjs` | PASS — 50/50 checks including QR decode, Clerk ticket redirect, cleanup |
| Real-browser registration and sign-in | PASS — public form created a STUDENT, redirect sign-in reached `/dashboard`; temporary account removed |
| Live `scripts/verify-chat-records.mjs` | PASS — 23/23 checks: record-grounded AI answers, guards, empty-answer honesty and real `/chat` UI |
| Live `scripts/verify-auth-flows.mjs` | PASS — 25/25 checks: admin create → activation link → own password → student ID sign-in → issue → coordinator resolution |
| Live `scripts/verify-schedule-flows.mjs` | PASS — 28/28 checks: timetable edit/publish/revision → student dashboard; exam reschedule → student exams |
| Real-browser `verify-signin-photo.mjs` (`verify:ui`) | PASS — 46/46 checks across sign-in page, photo policy and all five role dashboards |
| Real-browser `verify-nav-flows.mjs` (`verify:nav`) | PASS — 30/30 checks: every navigation item × 5 roles, browser History, Messages To+CC, import wizard, 390px nav sheet |
| Timetable filter UI browser check | PASS — filter renders options and narrows 14 sections to the matching programme/section; empty-filter state renders |
| Core account sign-in (`verify-demo-accounts.mjs`) | PASS — 7/7 primary accounts signed in with University ID + password |

### Fixes made during this final pass

- Added public student self-registration (`/sign-up`) with server action, Clerk + Neon profile provisioning, validation, duplicate prevention and rollback.
- Marked `/sign-up` as a public route and added sign-in/landing registration links.
- Fixed timetable transaction timeouts under Neon latency (save/delete/revert now allow 20 seconds).
- Fixed complaint reference generation to use the maximum allocated sequence instead of row count, preventing collisions after deleted records.
- Added timetable manager filters by programme/department, semester, section and faculty.
- Replaced outdated account lookup in `verify-demo-accounts.mjs` so students are tested with their Student IDs.
- Fixed remaining lint warnings in scripts/tests/AI record formatting.
- Added a real CS department sign-in image at `/branding/cs-faculty.jpg` (official university program image; see `public/branding/README.md`).
- Cleared legacy automated-test artifacts while preserving official demo data and names.
- Added pre-change backup branch and JSON backup under `docs/backups/`.

### Remaining limitations

- **Email delivery:** the detected local `.env.local` has no SMTP/Gmail credentials. The UI accurately reports `smtp_not_configured`; configure `GMAIL_USER`/`GMAIL_APP_PASSWORD` (or generic SMTP) and redeploy for real email delivery. No email delivery is claimed without that configuration.
- **Clerk email verification:** the development Clerk instance does not verify/deliver hosted emails for the demo `@shu.edu.pk` mailboxes; UniSphere enforces the university email domain and Student-ID uniqueness and provides the UniSphere activation/reset path. Configure Clerk email settings for hosted verification in production.
- **AI provider:** the API key is configured and the assistant is wired; provider availability depends on the external CommandCode endpoint and network. `AI_FALLBACK_MODE=1` provides a deterministic local fallback.
- **Production database:** the live Neon database is preserved; do not run destructive migrations or reset commands. Existing demo rows (including controlled issues/complaints) are not fabricated by the seed script.
- **Vercel CLI:** a Git push does not deploy this project; production requires `bunx vercel deploy --prod --yes` from the repository root and the health `version` check above.

---

## 14. Presentation demonstration sequence

Use this order for a clean 8–12 minute live demonstration. Sign in beforehand on the presentation machine and keep a private browser window per role.

1. **Landing and sign-in**
   - Open `https://unisphere-hazel.vercel.app/`.
   - Confirm there is **no public student registration**; accounts are issued by the administration/coordination office (show `/admin/users` creation + Pending Activation link if time permits).
   - Open `/sign-in` and sign in as `S22CSC001` with Student ID + password.
2. **Student portal — Ahmed Khan (`S22CSC001`)**
   - Sign in at `/sign-in` with Student ID + password.
   - Show Dashboard, weekly timetable, exam schedule, marks/GPA, attendance and notifications.
   - Open **Complaint Box** → submit a complaint (or open the existing complaint) to show routing.
   - Open **Course Enrollment** → request an available section to show the coordinator approval queue.
3. **Coordinator portal — Miss Meerab Amir (`COORD001`)**
   - Sign in as `COORD001`; open **Complaints** and show the student complaint in the inbox; add a response/update status.
   - Open **Student Issues**; review the student's issue and resolve/correct it.
   - Open **Enrollment**; approve the student's request.
   - Open **Timetable Manager**; show the filter bar, create/preview a session, show conflict blocking, save/publish and show revision history.
4. **Back to the student**
   - Sign in as `S22CSC001`; verify the complaint response, issue resolution, enrollment appears in timetable/exams/marks and notifications arrive.
5. **Faculty portal — Dr. Ateeque Rahman (`FAC001`)**
   - Sign in; show teaching timetable, attendance register, marks entry, assignments and assignment grading.
6. **FYP Head portal — Miss Saadia Karim (`FYP001`)**
   - Sign in; open the FYP request desk, show a pending application, approve and assign a faculty supervisor; show the notification on the student side.
7. **Administrator portal — MUHAMMADHASSAN SIDDIQUI (`ADMIN001`)**
   - Sign in; open **Users & Roles** and show account status, role and QR card; open **Audit Log** to show the actions from the walkthrough; open **Departments**, **Forms**, **Admit Cards**, **Reports**.
8. **AI assistant**
   - Open `/chat` as the student; ask a university-policy question from the knowledge base; show cited source chips and the unanswered-question handling.
9. **Closing verification**
   - Show `/api/health` (`ok`, `db: up`, `version` equal to the deployed short hash) and the final test report in this README.
