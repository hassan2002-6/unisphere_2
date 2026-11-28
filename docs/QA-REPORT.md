# UniSphere — QA report (final demo round)

Statuses: **PASS** = tested successfully · **FAIL** = tested and broken ·
**BLOCKED** = external configuration/access missing · **NOT TESTED** = not verified.
Nothing here is claimed without a command you can re-run.

Date: 2026-11-28 · Commit under test: see `git log -1` · Environment: production
build served by `next start` on the same commit deployed to Vercel.

## Authentication, activation and passwords

| # | Check | Status | Evidence |
| --- | --- | --- | --- |
| A1 | Every demo persona signs in with the documented password through `/sign-in` | **PASS** | `bun run verify:accounts` → **18/18 behave as expected** (inactive account refused at `/account-disabled`, no-auth row reported as blocked) |
| A2 | Admin creates an account; the holder receives a **UniSphere** activation link (not a Clerk-hosted URL) | **PASS** | `bun run verify:auth` — the link starts with the app origin and `/activate` |
| A3 | The holder sets their own password and lands on the role dashboard | **PASS** | `verify:auth` — “Your password is set” → `/dashboard` with the student portal |
| A4 | The new credentials then sign in normally | **PASS** | `verify:auth` — clean browser, email + password → `/dashboard` |
| A5 | Tampered/expired activation links fail safely with a clear message | **PASS** | `verify:auth` — “invalid or has expired” |
| A6 | Forgot-password page offers the reset flow | **PASS** | `verify:auth`; the Clerk reset call needs e-mail delivery (see E1) |
| A7 | Password visibility toggle, loading states, error messages on sign-in | **PASS** | `src/components/sign-in-form.tsx` (eye toggle, `busy` spinner, mapped errors); `verify:nav`/`verify:ui` drive the real form |
| A8 | Sign-out works and protected routes bounce to `/sign-in` | **PASS** | `SignOutButton` in the shell; `verify:nav` visits every protected route signed-out → sign-in with `redirect_url` |
| A9 | Role-based landing (each role sees its own dashboard) | **PASS** | `verify:accounts` (role dashboards), `verify:ui`, `verify:nav` |
| A10 | Invitation **e-mail** arrives in a real Gmail inbox | **BLOCKED** | Clerk instance is a **development** instance; its invitation link points at `*.clerk.accounts.dev` and no SMTP/e-mail domain is configured. Exact fix in `docs/ROMAN-URDU-HANDOVER.md` → “Email / invitation” (production instance + verified sender + `NEXT_PUBLIC_APP_URL`). The activation link replaces it for the demo. |

## Demo data

| # | Check | Status | Evidence |
| --- | --- | --- | --- |
| B1 | Complete, real inventory of demo accounts (role, ID, department, programme, semester, section, login status) | **PASS** | `DEMO-LOGIN.md` — generated from the DB + Clerk, logins verified by `verify:accounts` |
| B2 | Controlled dataset: each demo student has 1–2 realistic issues | **PASS** | Seed → **7 issues across 6 students** (1 submitted, 2 under review, 1 waiting, 2 resolved, 1 rejected); no student flooded with notifications |
| B3 | Old/obsolete demo accounts identified and handled safely | **PASS** | `DEMO-LOGIN.md` “Records that are NOT demo personas”; nothing real was deleted; `student3` kept as the intentional inactive account |
| B4 | Demo identities internally consistent (programme ↔ department ↔ ID) | **PASS** | Sara Khan corrected to PharmD / S22PHM002 / Doctor of Pharmacy; Fatima Noor → BSMS; seed updated so re-seeding keeps it |

## Course Coordinator issue desk

| # | Check | Status | Evidence |
| --- | --- | --- | --- |
| C1 | Student raises an issue; it is routed to their Course Coordinator | **PASS** | `verify:auth` (browser, full flow); E2E 4d (service) |
| C2 | Coordinator sees assigned students, pending, under review and resolved counts | **PASS** | `verify:auth` — desk counters render; dashboard stats wired in `dashboard.ts` |
| C3 | Coordinator resolves with a written outcome; student is notified | **PASS** | `verify:auth` — resolve → student’s issue page shows the resolution; notification rows asserted in E2E |
| C4 | Permitted record correction (section/semester) applies and resolves the issue | **PASS** | E2E 4d — profile updated, issue `RESOLVED`, `CORRECTION` event written |
| C5 | Grades/GPA/fee/identity are refused from an issue | **PASS** | E2E 4d — `applyIssueCorrection(..., "gpa", ...)` throws; policy unit tests pin the allowed fields |
| C6 | Status machine: no reopening, no skipping, note required on close | **PASS** | `tests/issue-policy.test.ts` (13 assertions) + E2E 4d |
| C7 | Every action audited | **PASS** | E2E 4d — `issue.create`, `issue.status`, `issue.correction` entries present |
| C8 | Coordinators only see/resolve within their scope | **PASS** | `canViewIssue` + `listIssues` scoping; unit boundary checks in the service; E2E denial case |
| C9 | Students cannot decide their own issue or correct records | **PASS** | E2E 4d — both refusals asserted |

## Timetable (manual)

| # | Check | Status | Evidence |
| --- | --- | --- | --- |
| D1 | Coordinator creates/edits/deletes slots with day, time, room, faculty, course, section | **PASS** | Existing timetable manager; `verify:nav` loads it for coordinator/admin; E2E clash sections |
| D2 | Faculty / room / section clash detection blocks conflicting saves | **PASS** | E2E clash + revision sections; `verify:nav` runs the impact preview |
| D3 | Students see the timetable for their own section | **PASS** | `/timetable` resolves the student’s section; `verify:nav` visits it per role |
| D4 | Changes notify affected students/faculty and are recorded | **PASS** | E2E revision/publish checks; audit entries |

## Messages, complaints, profiles

| # | Check | Status | Evidence |
| --- | --- | --- | --- |
| E1 | One message to many recipients (To + CC) in one send | **PASS** | `verify:nav` (UI, `?sent=N`), E2E multi-recipient block, `tests/message-policy.test.ts` |
| E2 | Recipients see it; replies, history, unread counts, notifications | **PASS** | E2E; `verify:nav` thread content |
| E3 | Unauthorized users cannot open a conversation | **PASS** | E2E non-participant check; `tests/security.test.ts` guard scan |
| E4 | Complaint submission with reference number, status, replies, routing | **PASS** | E2E complaint sections |
| E5 | Profile photo: admin uploads a student photo; student cannot; persists across login | **PASS** | `verify:ui` — **46/46** incl. persistence after a new login and removal fallback |
| E6 | Profile field permissions enforced server-side | **PASS** | `tests/profile-policy.test.ts`; `verify:ui` protected-field rendering |

## Application-wide

| # | Check | Status | Evidence |
| --- | --- | --- | --- |
| F1 | Mentor role/module absent everywhere | **PASS** | `tests/rbac.test.ts` negative assertions; repo sweep (only historical SQL + docs) |
| F2 | Every navigation item works for all five roles, no dead links | **PASS** | `bun run verify:nav` — **30/30**; `python scripts/audit-navigation.py` — 95 entries, 0 dead |
| F3 | Back/Forward navigation | **PASS** | `verify:nav` (CDP history entries) |
| F4 | Mobile (390 px) layouts: navigation sheet + dashboard | **PASS** | `verify:nav` mobile section; `docs/demo/screenshots/app-mobile/` |
| F5 | No uncaught browser exceptions on visited pages | **PASS** | `verify:nav` subscribes to `Runtime.exceptionThrown` and fails on any |
| F6 | Unit/integration suite | **PASS** | `bun run test` — **493 passed / 0 failed** (17 files, includes 13 new issue-policy assertions) |
| F7 | Service-level end-to-end workflows | **PASS** | `bun run scripts/test-workflows.ts` — **237 passed / 0 failed** (incl. the new 4d issue workflow: routing, decisions, refusals, audit) |
| F8 | External e-mail notifications | **BLOCKED** | Same root cause as A10 — no SMTP/provider configured; in-app notifications work |
| F9 | Web Push / browser pop-ups | **NOT TESTED (not implemented)** | No service worker/push provider; the in-app panel is the documented fallback and the app never requests permission |

## How to reproduce

```bash
cd apps/web
bun run verify:auth        # activation + issue resolution (real browser)
bun run verify:accounts    # every demo persona's password sign-in
bun run verify:ui          # sign-in page + photo policy
bun run verify:nav         # all nav items × 5 roles, history, To+CC, import, 390px
bun run test               # vitest
bun run scripts/test-workflows.ts
python scripts/audit-navigation.py
```

All suites sign in with single-use Clerk tickets or the documented demo password;
they never print passwords, tickets or activation links. The probe accounts and
issues they create are removed again.
