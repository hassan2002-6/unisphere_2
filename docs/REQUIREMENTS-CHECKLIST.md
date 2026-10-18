# UniSphere — Requirements Checklist (2026-10-16 goal)

Status key: **DONE** = implemented + tested · **NEW** = implemented this goal round ·
**PARTIAL** = works with documented limits · **BLOCKED** = needs institutional access ·
**N/A** = not applicable.

## §1 Audit
- DONE — Repo/workspace audit complete (Next.js 16 + React 19, bun+turbo monorepo,
  Prisma + Neon Postgres, Clerk auth, CommandCode AI, Tailwind + shadcn-style UI,
  vitest + scripted E2E). Existing features catalogued; regressions fixed instead
  of hidden.

## §2 UI redesign
- DONE — Red/white SHU identity from the approved prototype (`resources/setup2.html`
  is the authoritative design); grouped sidebar, compact dashboard cards, tables with
  search/filters/pagination, empty/loading/error states, responsive 390px→desktop
  (verified via `app-mobile/` captures).
- DONE — No fabricated branding: text wordmark + shield glyph; official SHU photos
  NOT bundled (no authorization); campus address/phone only as verified public facts
  in the AI knowledge base.

## §3 Login and identity
- DONE — Custom `/sign-in` (Institutional ID or email + password), Google button,
  reset flow, clear errors, responsive.
- DONE — Root-caused the verification-code demand: Clerk **Device Trust** on
  development keys; resolved per account (`bypass_client_trust=true`) — no universal
  code, no auth bypass. Documented in `DEMO-LOGIN.md`.
- DONE — `AUTO_PROVISION="false"`; no public self-signup.

## §4 Profile photos, all five roles
- DONE — Staff self-service upload/change/remove (header + profile + dashboard),
  content-sniffed (magic bytes), size-capped, stored as DB `Bytes` (persistent,
  not localStorage), served via auth-checked route, default avatar, cross-device
  persistence (E2E section 17). **Students' official photographs are
  administrator-managed** (W2 §5): students see them read-only, faculty cannot
  change them, admins upload/remove from the account page — service-enforced,
  audited.

## §5 Student admission + institutional IDs
- DONE — Admin: create individual account; validated CSV import with per-row error
  report; institutional IDs (`S22CSC0xx`, `FAC0xx`, `COORD001`, `FYP001`, `ADMIN001`);
  name/official email/program/semester/section; Clerk linkage (pending placeholder
  until first sign-in); activate/deactivate; recovery-link issuance; duplicate
  detection (ID + email + Clerk mapping); downloadable template.
- NEW — Account-setup status column (Linked / Invited-not-linked / Deactivated) in
  Admin → Data → Accounts.
- PARTIAL — Invitation emails: no email provider configured; the supported path is
  admin-issued single-use recovery links (documented). Institutional ID rule is
  configurable seed data, not invented against real university records.

## §6 Data management + correction workflow
- DONE — Admin → Data screens: students, faculty, accounts, courses, enrollments,
  timetable, exams, assignments, complaints, forms, FYP, resources, notifications;
  search by ID/name; edit permitted fields; audit log.
- NEW — Faculty **data-correction requests**: faculty opens a student record they
  cannot edit → submits a correction request (field, old, new, reason) → routed to
  Admin → approve/reject with note → value applied + audit + both notified. Old/new
  shown; validation; whitelisted fields only.
- PARTIAL — Approval routing for corrections is Admin (and Coordinators for course
  data) — configurable per university policy, not hardcoded to roles we don't have.

## §7 Role permissions
- DONE — Server-side matrix (`lib/rbac.ts`) enforced in every page, action, API route
  and file download; statically scanned by `tests/security.test.ts` (28 capabilities ×
  6 roles) + E2E negative tests. Buttons hidden ≠ authorization.
- NEW — Capabilities added this round: `corrections.request`, `corrections.manage`,
  `admitcards.manage`.

## §8 Gmail-style complaints
- DONE — Canonical complaint + refNo, categories, routing rules, priorities; status
  machine; PUBLIC/INTERNAL event visibility (internal notes hidden from students);
  attachments; forward/reassign; escalation/overdue; search/filters; audit history.
- NEW — **Multi-recipient (To/CC)**: recipient rows on one canonical record (no
  duplicates), compose with To + CC multi-select from the staff directory, per-recipient
  inbox with unread state, CC is read-only (cannot resolve/forward unless assigned),
  all recipients notified with a direct link.
- Required test (§8): student → Faculty (To) + Coordinator (CC): both see it, faculty
  responds, history recorded, student sees permitted update, CC cannot resolve. → E2E.
- PARTIAL — Recipient directory = configured staff roles (FACULTY, COORDINATOR,
  FYP_HEAD, ADMIN). Dean/VC office names are university-specific and remain configurable.

## §9 Forms + approvals + PDF
- DONE — Configurable templates (fields/validation/attachments/SLA/active), refNos,
  approver portals, approve/reject-with-reason/request-corrections, timestamps +
  audit, sequential chains with template snapshots, documents (upload/download),
  admin chain editing without corrupting submitted forms.
- NEW — **Finalized PDF**: once the chain completes, a downloadable PDF with form
  details, refNo, per-step approval history (actor, role, timestamp, decision) and an
  explicitly-labelled *in-portal approval representation* — no fabricated signatures,
  no legal-validity claim (documented distinctly from cancellation-proof e-signatures).
- Required test (§9): submit → correction → resubmit → approve → PDF contains the
  correct approval info. → E2E.
- BLOCKED — Official Dean/VC **signature image**: requires an approved asset from the
  university; the label clearly distinguishes in-portal approval from a signature.

## §10 Enrollment + faculty-form integration / admit card
- BLOCKED (integration) — No authorized SHU API/export access; scraping forbidden and
  not attempted. The supported mechanism is the validated manual CSV import (students,
  enrollments) with templates, duplicate detection, error reports — ready for an
  authorized data drop.
- NEW — **Admit-card workflow (internal preview)**: configurable prerequisites
  (required approved form e.g. Faculty Examination Form, enrollment check, optional
  fee-clearance flag off by default); Admin config + eligibility board; student sees
  exactly which prerequisite is missing and how to resolve it; when eligible, a
  *watermarked internal preview PDF* — explicitly NOT an official university-issued
  admit card.
- Required test (§10): generation blocked while prerequisite missing; allowed when
  satisfied. → E2E.

## §11 Timetable + exam conflicts
- DONE — Central scheduling: coordinator/Admin create/edit slots; conflict detection
  (student/faculty/room/exam); clash report + resolutions; edits apply to the shared
  course/section slot (all enrolled students see it via their enrollment — no per-student
  records); affected-user notifications; audit trail.
- NEW — Impact preview before publish (affected students, conflicting slots,
  alternatives), timetable **revision history + revert** (each publish records a
  before/after snapshot; revert creates a new revision), students' timetable shows an
  "updated" indicator after a recent change.
- Required test (§11): create conflict → detect → resolve via coordinator → publish
  once → affected students see the same updated schedule. → E2E.

## §12 Assignments
- DONE — Faculty create per assigned course (instructions, deadline, attachments,
  grading rules); students see only their courses' assignments; submit with file;
  late flag; resubmission; grading + feedback; guarded downloads; DB-backed (no
  localStorage).
- DONE — Alumni-mentorship module and Mentor role fully removed (role enum narrowed,
  models/tables dropped by migration, service deleted, nav/routes/copy/seed/KB/scripts/
  tests cleaned, Clerk mentor accounts deleted); no mentorship code or data remains.

## §13 Notifications
- DONE — In-app centre: unread count, read/unread, per-type categories, timestamps,
  direct links, mark-one/all-read.
- NEW — Bulk timetable revisions group into one notification per affected student
  (change summary + link), never one per slot-edited; duplicate prevention via
  event-keyed creation.
- PARTIAL — Email: optional per spec; no provider configured → not claimed.

## §14 AI chatbot
- DONE — CommandCode provider (deepseek-v4.1-flash), grounded retrieval over the KB,
  refusals for policy/out-of-scope questions, role/record boundaries (never exposes
  records), no privileged actions via chat, safe retries, timeouts, rate-limit, honest
  offline fallback, Admin KB management + unanswered-question capture.
- NEW — Verified public SHU facts (campus address NC-24 Deh Dih, Dr. Salim Habib Road,
  Korangi Creek, Karachi 74900; main line 021-111-248-338) as an official-source KB
  document after checking shu.edu.pk — plus eval questions on them and on
  refusing private-data requests.

## §15 Data migration + handover
- DONE — Synthetic demo data labelled; CSV templates; import reports; dry-run-style
  validation (errors before commit); duplicate detection; audit trail; deployment
  + backup/restore runbook; env vars by name; security model; known limitations —
  `docs/FINAL-REPORT.md` + `docs/HANDOVER.md`.
- BLOCKED — Real student/faculty data import: requires written university authorization
  and an authorized environment; not attempted and never scraped.

## §16 Performance / reliability / maintainability
- DONE — Measured hot paths (`scripts/measure-perf.ts` against live Neon): dashboards
  p50 ≈ 0.33–0.45 s, lists 0.09–0.53 s; no widget pulls attachment bytes (omit/select);
  indexes on hot filters; pagination throughout; transactions for multi-record ops;
  rate limits; audit logs; accessible labels (E2E a11y checks); no destructive schema
  changes without migrations.
- PARTIAL — Caching: deliberately none beyond Next defaults (private data). No
  staging environment provisioned (documented in HANDOVER).

## §17 Automated tests
- DONE — 509 unit/integration (vitest) + 165-check scripted E2E against the live DB +
  38-question AI eval (38/38); scripts clean up their records.
- NEW — E2E sections for the §8 complaint test (To acts / CC read-only, unread view),
  §9 PDF finalization (pre-approval has no finalized timestamp; renderer output embeds
  ref no + approval label), §10 admit-card eligibility (blocked → approved → eligible),
  §11 timetable publish-once (impact preview, one revision per publish, revert, student
  notice audit), §5/§6 correction request audit (pending → approved → value applied,
  decided-once); AI eval extended with SHU-fact + privacy-refusal questions.

## §18 Stages
- DONE — Stage 1 (audit/login) → 9 (performance/docs) executed in order across waves;
  this round: Stages 4–7 gaps closed (multi-recipient, PDF, admit card, timetable
  revisions, corrections), Stage 8 (AI facts), Stage 9 (tests + docs + deploy).

## §19 Final report
- DONE — `docs/FINAL-REPORT.md` (structure, files, workflows, evidence, limitations,
  start/run/test instructions, per-role demo logins in `DEMO-LOGIN.md`); updated this
  round with the new modules.
- Demo script: `docs/demo-script.md`. Handover checklist: `docs/HANDOVER.md`.

---

# Master prompt round — 2026-10-18 (final master implementation prompt)

Status per section of the final master prompt. Same key: **DONE** / **PARTIAL** / **BLOCKED** /
**N/A**. Full matrix + evidence in `docs/FINAL-REPORT.md` §16.

## §2 Remove Mentor completely
- DONE — `ada56d4`. Enum value, DB tables (data-preserving migration
  `20261018210211_remove_mentor_role`), service, nav, dashboard cards, seed/KB, scripts, tests,
  Clerk accounts and docs. Repo sweep: only deliberate negative assertions (they fail if it
  returns), historical migration SQL and FYP-I research extracts remain. Five roles only.

## §3 Slow navigation / broken links
- DONE — `021807e` + `90270fb`. `scripts/audit-navigation.py` (95 link/nav entries, 0 dead, 0
  nav-invalid), request-level query dedupe (`requireUser`/`getCurrentUser` in React `cache()`,
  unread notification count memoised), targeted loading skeletons on heavy routes, and
  `verify:nav` — a real-browser suite that clicks **every nav item for all five roles**,
  exercises Back/Forward, and fails on error pages, uncaught exceptions or infinite loads.

## §4 Professional SHU design
- DONE — `5a7c12a` (logo + sign-in) + `90270fb` (campus photograph). Official logo
  (`public/branding/shu-logo.png`) and a campus photograph (`public/branding/shu-campus.jpg`)
  both sourced from the university's own website (provenance + crop documented in
  `public/branding/README.md`); built-in fallbacks: dashed logo placeholder + crimson gradient if
  the photo is removed. Red/white theme, spacing/typography/cards/tables verified against the
  approved `setup2.html` values and over real-browser computed styles.

## §5 Student profile vs My Profile + photo restrictions
- DONE — `fc279b7`. My Profile = the signed-in user's permitted fields; Student Record = the
  university's verified data (read-only for students). `profile-policy.ts` enforces field-level
  permissions **server-side** (students: name/phone/personalEmail/address/officeHours only;
  identity, academic, financial fields refused even via forged requests). Student photos are
  Admin-managed only (upload/remove on `/admin/users/[id]`); faculty cannot change them; uploads
  are type/size/magic-byte validated and served from a guarded route; default avatar fallback.
  Every change is audited (who/when/what) via the audit log.

## §6 University-wide (not only CS)
- DONE — `d015699`. Department model + `/admin/departments` (university structure), import
  validates department/programme/batch/semester against configured records — nothing hardcodes
  Computer Science. Real SHU data still requires the university's actual dataset (see §7).

## §7 Admin data import + provisioning
- DONE — `d015699`. CSV + XLSX import at `/admin/data/import`: downloadable templates
  (`/api/admin/import-template`), required-field + enum validation, duplicate ID/e-mail
  detection, preview before import, row-by-row errors with counts, explicit confirm step,
  transactional apply, import summary + audit log. Record import is separate from account
  creation (Clerk invitations); the UI states per-row whether an account is provisioned.

## §8 Roles and permissions — no Mentor
- DONE — five roles (Student, Faculty, Coordinator, FYP Head, Admin); server-side RBAC +
  scope checks (`rbac.ts`, per-service re-checks, static guard scan in `security.test.ts`);
  coordinator scope restricted to assigned sections (`611c645`), FYP Head to FYP workflows,
  students to their own records. URL/API tampering is refused server-side.

## §9 Messages — multiple recipients, To/CC
- DONE — `41f6b9a`. Searchable multi-select picker (name/role/department), To + CC with no
  duplicates across fields, one send → one conversation, replies in-thread, per-participant
  unread counts, sender's copy in Sent, one notification per recipient, duplicate-send guard,
  server-side validation of sender + every recipient. Verified in UI (`verify:nav`) and DB (E2E).

## §10 Coordinator timetable management
- DONE — `611c645` + earlier waves. Create/edit entries (course, faculty, room, day, time),
  views by semester/section/faculty/room, clash detection (room/faculty/cohort, never silently
  overwritten), impact preview before saving, alternatives suggested where data allows, changes
  recorded as revisions with notify-on-publish, and hard scope enforcement (assigned sections
  only).

## §11 Complaints and official communication
- DONE — earlier rounds. Unique reference numbers, primary + CC recipients, replies/history,
  Submitted/In Review/Resolved/Rejected statuses, assignment/escalation, notifications, status
  history for the owner, and access restrictions (participants + routed staff only).

## §12 Assignments and course communication
- DONE — earlier rounds. Faculty create assignments for their courses (title, description, due
  date, course/section, attachments), draft/published/closed states, student submissions with
  timestamps, feedback/grades, deadline validation, notifications; students never see others'
  submissions.

## §13 Forms and approval workflows
- DONE — earlier rounds. Reusable form system: faculty create forms in scope (text, dropdown,
  date, checkbox, file fields; required flags; draft/publish/close/archive), submission view,
  authorized review/approval, status tracking + notifications, PDF export of finalized
  submissions. A submitted form never grants an admit card or changes records by itself.

## §14 Results, GPA, fees, IDs, admit cards
- DONE — earlier rounds. Semester-wise results, GPA/CGPA, grades, fee status, admit-card
  eligibility — all from verified data only, missing data shown as missing (never invented),
  corrections flow (faculty request → admin approval, audited), admit-card rules configured.

## §15 SHU chatbot
- DONE — earlier rounds. Grounded retrieval over the seeded SHU knowledge base (official pages),
  source links in answers, "could not verify" responses instead of invented policies, no private
  records, admin-maintainable sources at `/admin/knowledge`. AI eval 38/38.

## §16 Notifications
- DONE — in-app notifications with unread counts, panel, read state and deep links for messages,
  replies, complaints, assignments and timetable changes. In-app fallback only: Web Push/browser
  pop-ups are **BLOCKED** (no service worker/VAPID/push provider configured — never claimed and
  never requested).

## §17 Admin profile and user management
- DONE — `611c645` + earlier rounds. Admin self-service profile; create/invite accounts (Clerk),
  assign roles, set department/course scope, activate/deactivate, review records, manage
  permissions, review audit logs. Last-admin lockout blocked server-side (`setAccountActive`),
  high-impact changes audited.

## §18 Database, security, reliability
- DONE — migrations data-preserving (all applied live), server-side validation everywhere,
  authorization on pages/actions/APIs/uploads, secrets only in env vars, no credentials in
  logs/docs, dedupe + indexes + transactions, rate limits, audit logs.

## §19 Required testing (17 items)
- DONE — all 17 tested; full PASS/FAIL/BLOCKED table in `docs/FINAL-REPORT.md` §16. 16/17 PASS
  with in-repo evidence; the three honest non-PASS items are external-config blockers (email
  provider, Web Push, real university data) — none of the 17 is FAIL.

## §20 README + Roman Urdu handover
- DONE — `1a1f886`. README refreshed (current counts, new modules, provenance, scripts);
  `docs/ROMAN-URDU-HANDOVER.md` — practical guide with actual commands/routes: run, env names,
  auth/DB setup, safe migrations, deploy, imports, invitations/resets, role-field table,
  permissions, To/CC messaging, clash handling, assignments/forms, chatbot sources,
  notifications, blocked items, troubleshooting.

## §21 Final delivery
- DONE — summary of files/modules, Mentor removal confirmation, multi-recipient explanation,
  actual test results, migrations list, blockers and next steps: `docs/FINAL-REPORT.md` §16.
