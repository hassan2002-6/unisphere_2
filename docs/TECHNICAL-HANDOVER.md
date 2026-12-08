# UniSphere — technical handover & viva guide

This document describes the **implemented** system, not an intended one. Every
claim here can be reproduced with the commands in §18.

- **Live:** https://unisphere-hazel.vercel.app
- **Repository:** https://github.com/hassan2002-6/unisphere_2 (branch `main`)
- **One installation = one university.** The SHU deployment is a single-tenant
  installation; a second university gets its own deployment, database, Clerk
  application and knowledge base (see §20). There is deliberately no tenant
  switching inside one running app.

---

## 1. Project overview

UniSphere is a university portal that replaces separate notice boards, spreadsheets
and e-mail threads with one role-aware system: students see their own record,
timetable, exams, results and requests; faculty run attendance, marks and
assignments; the Course Coordinator runs the timetable, exam schedule, student
records and complaints; the FYP Head runs the FYP workflow; the Administrator runs
accounts, departments, imports and the AI knowledge base.

**Objectives:** one sign-in for every role · a single source of truth for academic
records · timetables and exam schedules that the coordinator edits and every
affected student sees immediately · auditable administrative actions · an AI
assistant that answers only from verified institutional information.

## 2. Problem statement and solution

| Problem at SHU | How UniSphere addresses it |
| --- | --- |
| Students chase coordinators for timetable/exam changes | Coordinator edits once; students see it and are notified |
| Records corrected verbally, with no trail | Every change is audited (actor, time, before/after) |
| Complaints lost in e-mail | Complaint box with reference numbers, routing, statuses and history |
| One-off spreadsheets per department | Configurable departments/programmes + CSV/Excel import with preview |
| Answering the same policy questions repeatedly | RAG chatbot grounded in the university's own documents, with sources |

## 3. System architecture

```
Browser (React 19 client components)
   │  HTTPS
   ▼
Next.js 16 App Router on Vercel
   ├── React Server Components  → data (Prisma, server-side only)
   ├── Server Actions           → mutations, revalidated paths
   ├── Route handlers           → /api/health, photo bytes, import templates, Clerk webhook
   ├── proxy.ts (middleware)    → Clerk session, public-route allow-list
   └── Clerk (auth)             → sessions, password, invitations/activation
   ▼
Neon PostgreSQL (Prisma ORM)      CommandCode AI (chatbot, optional key)
```

## 4. Frontend technologies

| Technology | Purpose | Where |
| --- | --- | --- |
| Next.js 16 (App Router) | Routing, RSC data loading, server actions | `apps/web/src/app` |
| React 19 | UI, client interactivity (forms, dialogs, pickers) | `src/components` |
| TypeScript (strict) | Types across app, services and DB | repo-wide |
| Tailwind CSS 4 | SHU red/white design system, responsive layouts | `globals.css`, component classes |
| shadcn-style UI primitives | Buttons, inputs, cards, tables, dialogs, selects | `src/components/ui` |
| lucide-react | Icon set | throughout |

## 5. Backend technologies

| Technology | Purpose | Where |
| --- | --- | --- |
| Server Actions | Mutations with server-side authorization; `revalidatePath` | `src/app/(portal)/**/actions.ts` |
| Service layer | Business rules, transactions, notifications, audit | `src/server/services/*.ts` |
| Route handlers | Health, photo bytes, import template, Clerk webhook | `src/app/api/**` |
| Zod/validation | Input validation in services (explicit checks + typed inputs) | services |
| Turborepo + Bun | Monorepo tasks (`bun run test`, `lint`, `build`) | root |

## 6. Database and Prisma

- Prisma 7 with PostgreSQL (Neon). Schema: `packages/db/prisma/schema.prisma`.
- Migrations are plain SQL folders; the repo ships a safe generator:
  `bash packages/db/scripts/new-migration.sh <name>` (diffs the live schema,
  filters the raw-SQL `tsv` column, applies, resolves and regenerates the client).
- Seed: `packages/db/prisma/seed.ts` — idempotent demo fleet (see §17).

Core models (see §14 for the full map): `User`, `StudentProfile`, `FacultyProfile`,
`Department`, `CourseClass`, `TimetableSlot`, `TimetableRevision`, `ExamSchedule`,
`AttendanceRecord`, `Assessment`, `Score`, `CourseResult`, `Assignment`,
`AssignmentSubmission`, `Complaint`, `ComplaintEvent`, `ComplaintRecipient`,
`Conversation`, `ConversationParticipant`, `Message`, `Notification`, `FormTemplate`,
`FormSubmission`, `FormEvent`, `FypApplication`, `KnowledgeDoc`, `AuditLog`.

## 7. Authentication and Clerk

- Clerk handles identity; the database row is the authorization source of truth
  (`User.role`, `isActive`, department scope).
- Sign-in: `/sign-in` — University ID **or** e-mail + password, show/hide toggle,
  clear error mapping, Google SSO button (only usable when the Clerk instance has
  Google enabled), device-trust bypass for provisioned demo accounts.
- **Activation (the reliable onboarding path):** the admin creates an account;
  the server creates the Clerk user without a password (or reuses it), stores the
  real `clerkId`, mints a **24-hour single-use sign-in ticket** and returns
  `/activate?__clerk_ticket=…`. The holder opens it, sets **their own password**
  (`user.updatePassword`), and from then on signs in normally. No password is ever
  set or seen by an administrator.
- **Invitations/e-mail:** `POST /v1/invitations` is still attempted and its real
  status is reported (never a fake "sent"). On the current **development** Clerk
  instance the invitation link opens Clerk's hosted portal, so e-mail delivery is
  **BLOCKED** until a production instance with a verified sender domain exists —
  exact steps in `docs/ROMAN-URDU-HANDOVER.md`.
- Forgot password: `/forgot-password` (Clerk reset code). Reset codes need working
  e-mail; the admin activation link covers the same need without e-mail.
- Protected routes: `src/proxy.ts` redirects unauthenticated requests to `/sign-in`
  with `redirect_url`; every page/action re-checks role server-side.
- Sign-out: `SignOutButton` in the shell.

## 8. Next.js and React usage

Server Components load data directly through services (no client fetch of
sensitive data). Client Components are only used where interaction requires it
(forms with `useActionState`, dialogs, the recipient picker, the timetable impact
preview). Mutations go through Server Actions, which re-validate authorization and
call `revalidatePath` so the next render shows the new state — this is why an edit
appears in the student view after a refresh without any websocket.

## 9. TypeScript and Tailwind

Strict TypeScript across the repo; shared types come from Prisma. Tailwind 4
provides the design tokens (primary `#c8102e`, neutral background, pastel status
badges) used consistently across all five roles. Dark mode is supported by the
same tokens.

## 10. Vercel deployment

- Project `unisphere` (root directory of the monorepo), production alias
  `unisphere-hazel.vercel.app` plus `unisphere-shu.vercel.app`.
- `.vercelignore` excludes `node_modules`, `.next`, `.turbo`, `resources`.
- Deploy from the **repository root**: `bunx vercel deploy --prod --yes`.
- Verification is the health endpoint: `/api/health` returns
  `{ ok, db, latencyMs, ai, version }` where `version` is the deployed commit hash.
- Environment variables (Production): `DATABASE_URL`, `DIRECT_URL`,
  `CLERK_SECRET_KEY`, `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `AI_MODEL`,
  `COMMANDCODE_API_KEY`, `NEXT_PUBLIC_APP_URL` (recommended), Clerk URL vars.

## 11. AI chatbot architecture

`/chat` → server action → retrieval over `KnowledgeDoc` (Postgres full-text search
with the raw-SQL `tsv` column) → prompt built from the retrieved documents plus the
signed-in user's own safe context → CommandCode chat completions
(`deepseek/deepseek-v4.1-flash`) → answer with document titles as sources.
Without an API key the assistant replies from retrieved knowledge only. It refuses
personal/private questions and never invents policy; unknown questions are recorded
in `UnansweredQuestion` for the administrator to fill in at `/admin/knowledge`.

## 12. File and image storage

Profile photographs and form attachments are stored **in PostgreSQL** (`Bytes`
columns) and served by guarded route handlers, e.g. `/api/users/[id]/photo` with
cache-busting (`?v=timestamp`) and `Cache-Control: no-store`. Validation: MIME +
magic bytes + size cap (400 KB for avatars). This is persistent production
storage (not a temp directory) and keeps one less external service to configure;
moving to object storage later only changes the two route handlers.

## 13. E-mail integration and onboarding

Internal notifications are database rows (bell + `/notifications`) and always work.
External e-mail is only used by Clerk's invitation/reset flows and is **BLOCKED**
on the current development instance. When configured (production Clerk instance +
SMTP/Resend + verified domain), invitations and resets start working with no code
change; the activation link remains as the fallback.

## 14. Database tables and relationships (essentials)

```
User 1─1 StudentProfile / FacultyProfile
User 1─* CourseClass (as faculty, as coordinator)
CourseClass 1─* TimetableSlot 1─* TimetableRevision
CourseClass 1─* ExamSchedule
CourseClass 1─* Enrollment *─1 User
CourseClass 1─* Assessment 1─* Score *─1 User
CourseClass 1─* CourseResult *─1 User
CourseClass 1─* Assignment 1─* AssignmentSubmission *─1 User
User 1─* Complaint (submitter) 1─* ComplaintEvent 1─* ComplaintRecipient
Conversation 1─* Message 1─* ConversationParticipant *─1 User
User 1─* Notification
FormTemplate 1─* FormSubmission 1─* FormEvent
User 1─* FypApplication (applicant/supervisor/decider)
KnowledgeDoc (chatbot corpus, full-text indexed)
AuditLog (actor, action, entity, summary, metadata)
Department (name, programmes) ← validated by the importer
```

## 15. Roles and permissions

| Capability area | Student | Faculty | Coordinator | FYP Head | Admin |
| --- | --- | --- | --- | --- | --- |
| Own profile / photo | own (photo: admin-managed) | own | own | own | own + others |
| Timetable view | own section | own classes | manage (scoped) | view | manage all |
| Exam schedule | own section | own courses | manage | view | manage |
| Attendance / marks | view own | manage own courses | view | view | manage |
| Assignments | submit | create/grade | view | view | manage |
| Complaints | submit, track | respond (assigned) | respond | — | route/manage |
| Messages | send | send | send | send | send |
| Forms | submit | review | review | review | manage |
| FYP | apply | — | — | decide | decide |
| Users/roles | — | — | — | — | manage |
| Knowledge base | use | use | use | use | manage |
| Audit log | — | — | read | read | read |

The matrix lives in `src/lib/rbac.ts`; services re-check it (never trust the UI).
`tests/security.test.ts` asserts every portal page/action calls a guard.

## 16. Every module and its workflow

| Module | Route(s) | Workflow |
| --- | --- | --- |
| Auth | `/sign-in`, `/activate`, `/forgot-password` | ticket → own password → sign in; role-based redirect |
| Dashboard | `/dashboard` | role-specific stats + panels (no invented data) |
| Timetable | `/timetable`, `/coordinator/timetable` | coordinator edits → impact preview (room/faculty/section clashes) → save → revision + student/faculty notifications → student sees it |
| Exams | `/exams`, `/coordinator/exams` | coordinator schedules/reschedules/cancels → clash checks → students see date/time/hall + clash flags |
| Students | `/coordinator/students`, `/admin/users` | search, open record, permitted edits, official photo |
| Attendance | `/attendance`, faculty desk | per-session marking, student view |
| Marks | `/marks` | assessments → scores → publish → GPA/CGPA from published results only |
| Assignments | `/assignments` | faculty create (deadline, section) → student submission → grade + feedback |
| Complaints | `/complaints`, `/coordinator/complaints` | submit with category → routed recipient → reply/status → student sees status + history |
| Messages | `/messages` | multi-recipient To/CC, threads, unread counts, notifications |
| Forms | `/forms`, `/submissions`, `/reviews` | templates by reviewer role → submit → review/approve → PDF for finalized |
| FYP | `/fyp`, `/fyphead` | apply → supervisor/decide → progress notes |
| Resources | `/resources/*` | request GPU/workstation → recommend → allocate (concurrency-safe) |
| Chatbot | `/chat` | grounded answers + sources; refusal for private data |
| Admin | `/admin/*` | users, departments, imports, complaint routing, knowledge, audit, reports |

## 17. Demo data (safe and repeatable)

`bun run seed` (in `packages/db`) is idempotent and creates **labelled demo data
only**: 5 roles (student…student10, 3 faculty, coordinator, FYP Head, co-supervisor,
admin), 11 course sections, 9 timetable slots, 6 exam entries, attendance, results,
2 assignments, form templates and 2 sample complaints (one open, one resolved).
No real student data is used, and re-running never duplicates records.

## 18. Testing performed (actual results)

| Command | Result |
| --- | --- |
| `bun run verify:schedule` (this round, browser) | **26/26** — coordinator edits a slot (impact preview, clash detection, save) → DB write → revision → student sees the new time; exam rescheduled → student sees new date + hall; demo data restored |
| `bun run verify:auth` (browser) | 25/25 locally **and 25/25 against production** — create account → activation link → own password → sign in; tampered link rejected |
| `bun run verify:accounts` | 18/18 personas sign in with the demo password (inactive refused) |
| `bun run verify:ui` | 46/46 (sign-in at 1440/390 px, photo upload/replace/persist/remove, per-role denials) |
| `bun run verify:nav` | 30/30 (every nav item × 5 roles, Back/Forward, To+CC send, import wizard, 390 px) |
| `bun run test` (vitest) | 493+ unit/integration, incl. RBAC matrix and guard scan |
| `bun run scripts/test-workflows.ts` | 237 service-level workflow checks (live DB) |
| `python scripts/audit-navigation.py` | 95 link/nav entries, 0 dead |

**Fixed this round (real defects, not cosmetics):**
1. **Every student's timetable and exam page was empty.** Course sections store
   `department = "CS"` while student records store `"Computer Science"`, and
   Prisma's `in` filter is case-sensitive, so the scope query matched nothing.
   Now matched through `src/lib/department-match.ts` (aliases + casings), with unit
   tests. Verified in the browser: the student sees the coordinator's new slot.
2. **Fabricated "student problems" removed from the seed** (fake complaints, FYP
   applications, GPU requests, internship applications, messages, notification
   spam and 7 invented issues — 450 lines).

**Blocked (external, no code change needed):**
- Clerk invitation/reset **e-mail delivery** — development Clerk instance, no
  verified sender domain. The activation link is the working path (verified on
  production). Exact fix: production Clerk instance → Configure → Email/SMTP →
  verified domain → set `NEXT_PUBLIC_APP_URL` in Vercel.
- Google sign-in — only if enabled in the Clerk dashboard.

## 19. Deployment and environment configuration

```
DATABASE_URL / DIRECT_URL   Neon Postgres (pooled / direct)
CLERK_SECRET_KEY            Clerk backend API (server only)
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY
NEXT_PUBLIC_APP_URL         https://unisphere-hazel.vercel.app  (links we hand out)
AI_MODEL  COMMANDCODE_API_KEY
```
Never committed. `bun run build` locally, `bunx vercel deploy --prod --yes` from
the repo root, then check `/api/health` for the new commit hash.

## 20. A separate installation for another university

1. Copy the repository (or template it) into a new Git repo.
2. Create a **new Vercel project** (never reuse the SHU one).
3. Create a **new Neon Postgres** database; set `DATABASE_URL`/`DIRECT_URL`.
4. Create a **new Clerk application** (production instance) with the university's
   domain; set both Clerk keys and `NEXT_PUBLIC_APP_URL`.
5. Branding: replace `apps/web/public/branding/shu-logo.png` and
   `shu-campus.jpg`, and the university name strings in
   `src/app/sign-in/…/page.tsx`, `src/app/activate/page.tsx`, the shell and
   `src/lib/nav.ts`.
6. Structure: `/admin/departments` (departments + programmes), then
   `/admin/data/import` (CSV/XLSX students, faculty, course sections with a
   preview and per-row validation). Same seed is optional; a real installation
   starts empty.
7. Knowledge base: `/admin/knowledge` — add the institution's documents; the
   chatbot cites them by title.
8. First administrator: create one Clerk user manually, then create the matching
   DB row with `role = ADMIN` (or run the seed and change the admin e-mail).

There is **no multi-tenancy inside one app** by design: each university gets its
own database, Clerk app, storage of photos and knowledge base.

## 21. Limitations and future work

- E-mail delivery needs a production Clerk instance + SMTP (see §18).
- Notifications are in-app only; no Web Push (no service worker/VAPID configured).
- Photos/attachments live in Postgres (`Bytes`); object storage (S3/R2) is the
  natural next step for large files.
- No real-time push; pages reflect saved changes on reload/navigation (server
  revalidation, verified in `verify:schedule`).
- No payment/fee integration; fee status is a stored field.
- The AI assistant answers only from the configured knowledge base and the
  student's own record; it does not browse the internet.

---

## Viva questions — short, accurate answers

**Why Next.js App Router?** One codebase for server-rendered pages and mutations;
Server Components keep database access on the server, and Server Actions remove the
need for a separate REST layer for every form.

**How do you stop a student editing someone else's record?** Every service takes the
signed-in `User` from the session, never from the form; the query is scoped to that
user (or their section), and `tests/security.test.ts` verifies every page/action
calls a guard. Forged IDs fail the ownership check.

**Where does authorization live?** `src/lib/rbac.ts` (capability matrix) plus
per-service scope checks (department/section/ownership). The UI only hides buttons;
the server is authoritative.

**How does a timetable change reach students?** The coordinator saves through a
server action that validates clashes, writes the slot, records a revision, creates
notifications, and revalidates the affected paths; the student's `/timetable` reads
the same tables, so the next load shows the new time. Proven by `verify:schedule`
(26/26), including a fresh student login.

**Why is the timetable stored per section rather than per student?** Students are
enrolled in sections; keeping one section timetable avoids duplicating rows and
makes coordinator edits atomic. Individual students are never auto-allocated.

**How are passwords handled?** Clerk stores them (hashed, never in our DB). Admins
never see or set a password: they hand over a single-use activation link; the user
sets their own via `user.updatePassword`.

**Why did invitations fail?** The Clerk instance is a development instance: its
invitation link points at Clerk's hosted portal and no SMTP sender is configured;
production requires a production instance + verified domain. The activation link is
a provider-native fallback that works today.

**How do you prevent duplicate university IDs?** `createAccount` checks the email
and the institutional ID before insert (DB unique constraints back it up); the
importer reports duplicates per row instead of writing them.

**Why store photos in Postgres?** They are small (<400 KB), access is already
role-checked, and it removes an external dependency; the route handler streams the
bytes with `no-store`. Moving to object storage is contained to two handlers.

**How is the chatbot grounded?** Retrieval over `KnowledgeDoc` (Postgres full-text)
and a prompt that only allows those documents plus the user's own safe record;
answers cite the document titles, and unknown questions are logged for the admin.

**What happens if the AI key is missing?** The chat still answers from retrieved
documents (or says the information is unavailable); the health endpoint reports
whether the AI is configured.

**How is data protected in transit and at rest?** HTTPS everywhere, Neon encrypted
connections, secrets only in Vercel env vars, role-checked queries, and an audit
log for every administrative mutation.

**How would another university use it?** A separate installation: own Vercel
project, Neon database, Clerk app, branding, departments/programmes, imports and
knowledge base. No shared database, no tenant switching.

**What would you do with more time?** Production Clerk e-mail + push notifications,
object storage for attachments, and an approval workflow for grades (already partly
present through the correction-request flow).
