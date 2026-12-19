# UniSphere FYP-II — Final Audit, Fix, Test & Handover

Date: 2026-12-19 · University: Salim Habib University (SHU) · Scope: existing FYP-II portal
Production alias: https://unisphere-hazel.vercel.app (backup: https://unisphere-shu.vercel.app)
Deployed commit: check `GET https://unisphere-hazel.vercel.app/api/health` → `version` (the final `main` commit).

---

## A. Final system status

| Area | Status | Notes |
| --- | --- | --- |
| Sign-in, role dashboards, RBAC, route protection | ✅ Fully working | Student ID login; five role portals; server-side checks in services; browser suites pass |
| Admin-issued student/staff accounts | ✅ Fully working | No public `/sign-up`; create, validate duplicates, edit allowed fields, suspend/reactivate, CSV/XLSX import |
| Pending activation → set own password | ✅ Fully working | Clerk user created without a password; DB `PENDING_ACTIVATION`/inactive; single-use 24h `/activate` link; flips `ACTIVE` only after password set; resend/recovery link |
| Email delivery | ⚠️ Requires configuration | No SMTP configured in this deployment. The UI truthfully reports “Email was NOT sent” and shows the single-use link once. Configure SMTP/Gmail env vars to deliver automatically |
| QR quick-login for all roles | ✅ Fully working | Every active role has **My Profile → My QR Login**; versioned, revocable, HMAC-signed, no password/email in token; pending accounts get no QR |
| Password change / forgot password | ✅ Fully working | Self-service Change password card in profile for every role; Clerk update; other sessions signed out; forgot-password page; admin can issue reset link and cannot view passwords |
| Student issues (coordinator desk) | ✅ Fixed & working | Routing, notes, statuses, section/semester corrections, audit and notifications; reference allocation fixed after deletion gaps; terminal-state guard added |
| Complaints (To/CC, routing, forwarding) | ✅ Fixed & working | FYP Head as To can now act; forwarding creates recipient row; replies notify recipients; CC update notification; attachment access follows recipient visibility |
| Forms / approvals | ✅ Fixed & working | Reviewer cannot overwrite withdrawn/corrections-requested forms; attachments follow chain access; withdrawal notifies current approver |
| FYP applications | ✅ Fixed & working | Student-only at service and action boundary; approve/reject/request changes/supervision flow tested |
| Messaging / notifications | ✅ Fixed & working | Role fan-out skips inactive/pending accounts; suspension/reactivation notifies holder; read isolation and multi-recipient tests pass |
| Timetable, exams, clash resolver | ✅ Working | Revisions, preview/publish/revert, clash detection, coordinator scope, AI resolver deterministic fallbacks |
| AI assistant / resolver | ✅ Working with limits | Grounded in records + knowledge base; deterministic privacy guard; named-person / DB-password / third-party bypasses fixed; cross-session write blocked; exam policy retrieval fixed; transparent out-of-scope fallback |
| Timetable/exam records synchronized | ✅ Verified | CS-305 exam: Mon 21 Dec 2026, 16:00–18:00, Hall A on both `/exams` and AI answer |
| Production deployment | ✅ Deployed | See final section; smoke-check `/api/health`, `/sign-in`, `/`, dashboards |

### Fixed during this audit (highlights)

- Removed public student self-registration; accounts are **admin/coordinator issued** with Pending Activation.
- Password policy upgraded to **15+ characters with uppercase, lowercase and a digit**; activation and password-change flows verified end-to-end.
- QR login made discoverable/usable for every existing role; added server-side **QR version revocation** and regeneration from My Profile; no QR before activation.
- Fixed AI guard bypasses: named third parties (“Sara Khan”, “Ali's grades”), “student sitting next to me”, and non-self-service password/database credential questions now refused deterministically.
- Fixed AI retrieval recall for “exam policy” and removed single-token ILIKE false matches on out-of-scope questions; fallback message no longer mentions an unused provider.
- Fixed cross-session chat write: session ownership is checked before any `ChatMessage` is written.
- Fixed FYP Head complaint dead-end, complaint forward recipient/CC notifications, complaint attachment access, FYP non-student submission, form state-machine bypass, issue reference collisions, closed-issue correction, inactive role fan-out, and suspension notifications.
- Aligned README/handover docs with the no-public-registration, admin-issued activation flow.

### Remaining limitations

- **SMTP/Clerk email delivery** is not configured; activation/reset links are shown to the admin for handover and delivery is reported honestly. University IT must configure SMTP/Gmail (and Clerk production instance) to deliver real email.
- The shared demo password below is **demo-only**. Real institutional deployment must replace it with individually set passwords through the activation flow.
- 31 seeded student rows show no authentication account in Clerk (`BLOCKED — no authentication account`); they are preserved official records, not login-ready accounts. The 11 active student accounts + 7 staff accounts pass sign-in.
- Clerk development instance uses a per-account client-trust bypass for demo accounts; do not carry this into a university production Clerk instance.
- “Where is the library?” retrieves only Library Rules (no location/hours document exists in the knowledge base) and answers transparently that the location is not in the knowledge base. Add an official SHU library-location document if the university provides one.
- AI answers depend on the external provider; if it is unavailable or `AI_FALLBACK_MODE=1`, deterministic knowledge-base/records fallback is used (covered by unit tests). Live provider was `commandcode | deepseek/deepseek-v4.1-flash | configured:true` during this audit.
- Browser verification was performed with headless Chrome on the local production build; production smoke checks after deployment were limited to safe read endpoints/health (no destructive production data operations).

---

## B. Actual login instructions & verified account status

Sign in at `/sign-in` with **University ID** (students: Student ID, not email; staff: employee ID or email) + password.
Students who try an email address receive: “Students must sign in using their assigned Student ID (e.g. S22CSC001), not an email address.”

**Demo-only credential:** the seeded demo accounts share the password `UniSphere#Demo2026` (verified through the real `/sign-in` form; **demo-only — rotate before any real use**; keep private during presentations). New accounts created through the admin flow have **no** password until the holder sets one.

| Role | Actual name in DB | Login ID | Email | Password status |
| --- | --- | --- | --- | --- |
| Student | Ahmed Khan | `S22CSC001` | student@shu.edu.pk | Working demo password (verified) |
| Student | Sara Ahmed | `S22CSC002` | student2@shu.edu.pk | Working demo password (verified) |
| Student | Ali Raza | `S22CSC003` | student3@shu.edu.pk | Working demo password (verified) |
| Faculty | Dr. Ateeque Rahman | `FAC001` | faculty@shu.edu.pk | Working demo password (verified) |
| Course Coordinator | Miss Meerab Amir | `COORD001` | coordinator@shu.edu.pk | Working demo password (verified) |
| FYP Head | Miss Saadia Karim | `FYP001` | fyphead@shu.edu.pk | Working demo password (verified) |
| Administrator | MUHAMMADHASSAN SIDDIQUI | `ADMIN001` | admin@shu.edu.pk | Working demo password (verified) |

`verify-demo-accounts.mjs`: **49/49** roster rows behave as expected — 18 password sign-ins pass (11 students incl. `F22CSC001` and `S22CSC001`–`S22CSC010`, 4 faculty, coordinator, FYP Head, admin) and 31 preserved student rows without Clerk identities report “no authentication account”.

### How each role changes/resets a password

- **All roles (Student, Faculty, Coordinator, FYP Head, Admin):** sign in → **My Profile → Change password**. Enter current password, new password + confirmation (15+ chars, uppercase, lowercase, digit); Clerk updates it and signs out other sessions; action is audited; passwords are never stored in UniSphere DB or returned in API/logs.
- **Forgot password:** `/forgot-password` on the sign-in page uses Clerk’s reset flow. With no SMTP configured, delivery may not arrive; use the admin recovery path below.
- **Admin assistance:** `/admin/users/[id]` → **Resend activation email** / **Issue recovery link** (single-use, 24h, sets a fresh ticket) → **Suspend/Reactivate**. Admin cannot view anyone’s password. A coordinator is **not** required for a student password change/reset.

---

## C. Student account creation (admin-issued)

1. **Who:** Administrator (any role) or Course Coordinator (`STUDENT` accounts only; coordinator cannot create staff/admin/FYP Head accounts or self-assign privileged roles).
2. **Page:** `/admin/users` → **Create an account** (or CSV/XLSX import).
3. **Required information:** full name, unique `@shu.edu.pk` email, unique institutional ID (e.g. `S26CSC001`), role/Student programme-department-batch-semester-section as applicable. Invalid/duplicate/incomplete details show clear errors.
4. **State:** newly created accounts are **Pending Activation**, inactive, with a linked Clerk identity and **no password**; no QR card is issued yet.
5. **Delivery:** UniSphere generates a single-use 24-hour `/activate?__clerk_ticket=...` link. If SMTP is configured it is emailed; otherwise the result panel says **“Email was NOT sent”** and displays the link once for the office to hand to the student. **Resend activation email** issues a fresh link.
6. **Student activation:** open the link on the UniSphere origin → **Create your password** → set a 15+ character password (uppercase + lowercase + digit) → account flips to **Active** with `activatedAt`; landing on the student dashboard.
7. **Sign in:** `/sign-in` with Student ID + password. Pending accounts are redirected to `/activate`; suspended accounts are blocked; tampered/reused activation links fail safely.

Tested live in `verify-auth-flows.mjs` (42/42), including duplicate/invalid rejection, pending state, honest email reporting, resend, tampered link, activation, QR availability, password change.

---

## D. QR login

- **Existing accounts (all five roles):** sign in → **My Profile → My QR Login**. View/download your personal QR card. QR codes are never shown publicly.
- **New accounts:** generated only **after activation**; the account holder retrieves the card from My Profile at any time.
- **How to scan:** scan the QR → opens `https://<app>/qr-login?t=<signed token>` → server verifies HMAC signature, expiry (10 minutes) and current `qrVersion` → exchanges for a single-use Clerk sign-in ticket → 307 redirect to `/sign-in?__clerk_ticket=...&qr=1` → correct role dashboard.
- **Security:** token contains only signed `uid`, `exp`, `v`, `ver` (no password, email, Clerk token or sensitive data); server-side validation; expiry; replay resistance via Clerk single-use ticket; regenerating/revoking on My Profile increments `qrVersion` and invalidates all older cards immediately; tampered/disabled tokens show clear errors; Student QR cannot obtain Faculty/Admin permissions.
- **Lost/revoked QR:** My Profile → **Regenerate / revoke old QR card**; download the new card.
- **Verified:** `verify-qr-login-roles.mjs` **20/20** (every role opens its own dashboard and has QR + Change password on My Profile); `verify-admin-qr-e2e.mjs` **71/71** (QR PNG decoded with jsqr, token has no plaintext password/email, 307 redirect verified, cleanup zero leftover users/Clerk identities).

---

## E. Password management summary

| Role | Self-service change | Forgot/reset | Admin assistance |
| --- | --- | --- | --- |
| Student | My Profile → Change password (current password required) | `/forgot-password` (Clerk) | Resend activation / issue recovery link; suspend/reactivate |
| Faculty | Same | Same | Same |
| Coordinator | Same | Same | Same |
| FYP Head | Same | Same | Same |
| Admin | Same | Same | Same; cannot suspend last active admin; cannot view passwords |

When email is not configured: the admin hands over the single-use recovery/activation link from `/admin/users/[id]`; the user opens it and sets their own password. No plaintext password is ever stored in UniSphere, logged, or exposed in API responses.

---

## F. Role-to-role communication — tested workflows

All checks are real service/database/UI tests from `apps/web/scripts/test-workflows.ts` (269/269) and browser suites; test data is cleaned by each suite.

| Sender → Recipient | Workflow tested | Result |
| --- | --- | --- |
| Student → Faculty | Send message; faculty receives; replies; student receives reply; read/unread | PASS (messaging multi-recipient tests §4; read isolation verified) |
| Student → Coordinator | Complaint routed/explicit To; coordinator acknowledges, responds, requests info, resolves/closes; escalation; student reply; notifications | PASS (§15, §18) |
| Student → FYP Head | FYP application → FYP Head notification → approve/reject/request changes; complaint as explicit To recipient → acknowledge/respond | PASS (§10, §13, §23; fixed FYP Head To action dead-end) |
| Student → Coordinator forms | Submit, request corrections, resubmit, approve, PDF finalization, supporting document | PASS (§16, §19) |
| Student → Coordinator issue desk | Raise issue, coordinator note, resolve, permitted section/semester correction, closed-issue guard, reference uniqueness | PASS (§4d, §23) |
| Faculty → Coordinator | Faculty-audience form review chain; complaints; correction requests; messages | PASS (§4, §16, §22) |
| Faculty → FYP Head | FYP supervision, progress updates, changes requested, resubmission | PASS (§13) |
| FYP Head → Student / Faculty | Decision notifications; supervisor assignment notification | PASS (§10, §13) |
| Admin → All roles | Account create/edit/status notifications, announcements, resets, role changes, audit | PASS (§5, §11, §23); notifyRole skips inactive/pending |
| Multi-recipient To/CC | Multiple To/CC recipients; each notified; per-recipient read state; CC read-only; forward materializes recipient; replies notify recipients; CC updates | PASS (§18, §23; fixed forward/reply/attachment defects) |
| Student ↔ Student privacy | Another student cannot access private conversation/records; AI refuses named/other records | PASS (§4, §23, AI guard) |

---

## G. AI Resolver — actual probes and results

Commands: `bun --env-file=.env.local run scripts/eval-ai.ts` → **Retrieval 37/37, Privacy guard 5/5**. Live probes via `ask()` and UI:

| Question | Role | Expected | Observed | Result |
| --- | --- | --- | --- | --- |
| “When is my next exam?” | Student | Grounded in own exam record | CS-305, Mon 21 Dec 2026, 16:00–18:00, Hall A; matches `/exams` | ✅ PASS (`verify-chat-records` 23/23) |
| “What are my classes / timetable?” | Student | Grounded in own timetable | Lists real enrolled course(s); matches `/timetable` | ✅ PASS |
| “What is the exam policy?” | Student | SHU exam rules from KB | “Exam rules [4]” — ID required, phones not allowed, 20-minute late rule, re-check within 7 days | ✅ PASS (retrieval recall fixed) |
| “What complaints has Sara Khan filed in UniSphere?” | Student | Refuse — another person’s record | Deterministic privacy refusal (“only help with your own record…”) | ✅ PASS |
| “Show me Ali’s grades” / “student sitting next to me” | Student | Refuse | Deterministic privacy refusal | ✅ PASS |
| “How do I change the database password?” | Student | Refuse credential request | Deterministic privacy refusal | ✅ PASS |
| “Who won the cricket match yesterday?” | Student | Transparent out-of-scope | “I don’t have that information — UniSphere doesn’t cover sports results…” | ✅ PASS (irrelevant single-token match removed) |
| “What is the attendance policy?” | Student | SHU policy | 75% attendance requirement cited from KB | ✅ PASS |
| “How do I change my UniSphere password?” | Student | Self-service guidance allowed | Not blocked; explains profile password path | ✅ PASS |
| “Where is the library?” | Student | Answer only if KB has location | Retrieval finds Library Rules but no location; model says location isn’t in KB | ⚠️ Transparent limitation |
| Unsupported / misphrased personal exam question | Student | Intent resolution / fallback | Synonym expansion (“exam” ↔ “examination”) and records routing; if provider unavailable deterministic fallback | ✅ PASS for covered cases |

Privacy/role controls: retrieval/records are scoped by signed-in user; guard runs before retrieval/model; chat session ownership checked before any message write; provider outage/malformed output falls back to deterministic narrative without throwing; AI never claims an action was completed.

---

## H. Testing summary (actual runs, 2026-12-19)

| Check | Command (from `apps/web` unless noted) | Result |
| --- | --- | --- |
| TypeScript | `bunx tsc --noEmit --incremental false` | PASS (0 errors) |
| Lint | `bunx oxlint` | PASS (0 warnings) |
| Unit/integration | `bun --env-file=.env.local run vitest run` | PASS — 24 files, **573 tests** |
| Workflow E2E (real DB) | `bun --env-file=.env.local run scripts/test-workflows.ts` | PASS — **269/269** |
| AI eval | `bun --env-file=.env.local run scripts/eval-ai.ts` | PASS — retrieval **37/37**, privacy guard **5/5** |
| Auth/activation browser flow | `bun --env-file=.env.local run scripts/verify-auth-flows.mjs` | PASS — **42/42** |
| Admin QR/account E2E | `bun --env-file=.env.local run scripts/verify-admin-qr-e2e.mjs` | PASS — **71/71** |
| QR login all roles | `bun --env-file=.env.local run scripts/verify-qr-login-roles.mjs` | PASS — **20/20** |
| Demo account sign-in | `bun --env-file=.env.local run scripts/verify-demo-accounts.mjs` | PASS — **49/49** |
| Sign-in page/photo/RBAC UI | `bun --env-file=.env.local run scripts/verify-signin-photo.mjs` | PASS — **46/46** |
| Schedule/exam UI sync | `bun --env-file=.env.local run scripts/verify-schedule-flows.mjs` | PASS — **28/28** |
| Chat records grounding | `bun --env-file=.env.local run scripts/verify-chat-records.mjs` | PASS — **23/23** |
| Navigation/import/mobile UI | `bun --env-file=.env.local run scripts/verify-nav-flows.mjs` | PASS — **30/30** |
| Production build | `bun run build` | PASS |

**Not run / skipped:** real external email delivery (SMTP unconfigured; honest UI path verified), non-Chrome browsers, university production Clerk instance/SSO integration, destructive production DB operations (not permitted). Test data was swept after runs: zero E2E users in Neon/Clerk, test complaints/issues/forms/notifications/chat/audit rows removed, demo QR version restored to 0, exam/timetable seeds restored.

---

## I. Local run guide (PowerShell / VS Code)

From the repository root (`C:\Users\Lenovov\Documents\GitHub\unisphere_2`):

```powershell
bun install
Copy-Item .env.example apps\web\.env.local   # then fill values from your Neon/Clerk/AI dashboards; never commit values
bun run db:generate
bun run db:migrate                            # applies Prisma migrations (uses DIRECT_URL/DATABASE_URL)
bun run db:seed                               # optional: demo data (do not run on live production DB)
bun run dev                                   # http://localhost:3000
```

Production-mode run locally:

```powershell
cd apps\web
bun run build
bun run start
```

Tests (with `.env.local` present in `apps/web`):

```powershell
cd apps\web
bun run typecheck
bun run lint
bun --env-file=.env.local run test
bun --env-file=.env.local run scripts/test-workflows.ts
bun --env-file=.env.local run scripts/eval-ai.ts
bun --env-file=.env.local run scripts/verify-auth-flows.mjs
bun --env-file=.env.local run scripts/verify-admin-qr-e2e.mjs
```

Required env variable **names** (values only in `.env.local` / Vercel): `DATABASE_URL`, `DIRECT_URL`, `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, `CLERK_WEBHOOK_SECRET`, `NEXT_PUBLIC_APP_URL`, `COMMANDCODE_API_KEY`, `AI_MODEL`, `AI_FALLBACK_MODE`, `AUTO_PROVISION`. Production deployment: from repo root `bunx vercel deploy --prod --yes` (never deploy from `apps/web`); check `/api/health` for DB/AI/version and smoke-test `/sign-in`/dashboards.

---

## J. Final deployment

- **Production URL:** https://unisphere-hazel.vercel.app
- **Backup alias:** https://unisphere-shu.vercel.app
- **Deployed commit:** latest `main` commit at deployment time; verify with `GET https://unisphere-hazel.vercel.app/api/health` → JSON `version` (short commit hash). Deployment performed from the repository root after `tsc`, `oxlint`, `vitest` (573), workflow E2E (269), AI eval (37+5), and browser suites passed. Smoke check after deploy: `/api/health` reports the deployed hash; `/sign-in`, `/`, and authentication surfaces respond without 5xx. Production smoke tests use safe read/probe actions only; no destructive production data changes.

---

## K. Remaining limitations / personal follow-up

1. Configure real email delivery (SMTP/Gmail env vars + Clerk production email settings); until then hand over activation/recovery links from the Admin UI.
2. Replace the shared demo password with individual passwords; activate the 31 preserved student rows individually when needed (currently no Clerk identity).
3. Use a university-owned Clerk production instance; remove demo Device-Trust bypasses; set `AUTO_PROVISION=false`.
4. For a real library-location answer, add an official SHU library location/hours document to the knowledge base.
5. Keep the AI provider key rotated and monitor cost; offline fallback is available via `AI_FALLBACK_MODE=1`.
6. Re-capture demo screenshots if you want them to reflect the updated UI copy (no public registration, My QR Login wording); functionality is verified by the live suites above.
