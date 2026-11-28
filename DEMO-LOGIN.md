# UniSphere — demo login & account inventory

Everything below is the **actual configured flow** of the deployed app. No
credentials are invented here; every account listed exists in the live database
and was created by the project's own scripts. All records are fictional demo data.

## Where

- **Production portal:** https://unisphere-hazel.vercel.app (backup alias
  https://unisphere-shu.vercel.app)
- Sign-in page: `/sign-in` — one page for every role.

## The demo credential

The seeded personas share **one demo password: `UniSphere#Demo2026`**.
This is the only place the credential is recorded. The application never displays
passwords, API keys or verification codes — not in the UI, not in logs, not in
screenshots. Use the eye icon on the password field to check what you typed.

> Demonstrating on a projector? Sign in before the audience arrives, or keep one
> private window per role. Don't type the password on screen.

## Complete inventory (verified 2026-11-28)

Extracted from the live database and the Clerk instance. Login status comes from
`bun run verify:accounts`, which signs every persona in through the real
`/sign-in` form with the demo password (no tickets).

### Students

| Full name | Email | Role | Department | University ID | Programme | Semester | Section | Account status | Login status | Password setup |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Ali Raza | student@shu.edu.pk | Student | Computer Science | S22CSC001 | BSCS | 8 | A | Active | **Tested — signs in** | Completed |
| Sara Khan | student2@shu.edu.pk | Student | Doctor of Pharmacy | S22PHM002 | PharmD | 7 | A | Active | **Tested — signs in** | Completed |
| Ahmed Malik | student3@shu.edu.pk | Student | Computer Science | S22CSC003 | BSCS | 8 | A | **Inactive (by design)** | **Tested — refused at `/account-disabled`** | Completed |
| Fatima Noor | student4@shu.edu.pk | Student | Management Science | S22CSC004 | BSMS | 3 | A | Active | **Tested — signs in** | Completed |
| Bilal Ahmed | student5@shu.edu.pk | Student | Computer Science | S22CSC005 | BSCS | 7 | A | Active | **Tested — signs in** | Completed |
| Ayesha Siddiqui | student6@shu.edu.pk | Student | Computer Science | S22CSC006 | BSCS | 7 | A | Active | **Tested — signs in** | Completed |
| Hamza Iqbal | student7@shu.edu.pk | Student | Computer Science | S22CSC007 | BSCS | 8 | A | Active | **Tested — signs in** | Completed |
| Zainab Ali | student8@shu.edu.pk | Student | Computer Science | S22CSC008 | BSCS | 7 | A | Active | **Tested — signs in** | Completed |
| Usman Tariq | student9@shu.edu.pk | Student | Computer Science | S22CSC009 | BSCS | 7 | A | Active | **Tested — signs in** | Completed |
| Maryam Sheikh | student10@shu.edu.pk | Student | Computer Science | S22CSC010 | BSCS | 6 | A | Active | **Tested — signs in** | Completed |
| Osama Farooqi | osamafarooqi@shu.edu.pk | Student | Computer Science | F22CSC001 | BSCS | 8 | — | Active — **no authentication account** | **Blocked — no Clerk user exists** | Not provisioned; needs an activation link from an admin |

### Staff

| Full name | Email | Role | Department | University ID | Account status | Login status | Password setup |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Ms. Hina Qureshi | coordinator@shu.edu.pk | Course Coordinator | Examinations & Coordination | COORD001 | Active | **Tested — signs in** | Completed |
| Dr. Ateeque Rahman | faculty@shu.edu.pk | Faculty | Computer Science | FAC001 | Active | **Tested — signs in** | Completed |
| Dr. Sana Tariq | faculty2@shu.edu.pk | Faculty | Computer Science | FAC002 | Active | **Tested — signs in** | Completed |
| Dr. Kamran Shah | faculty3@shu.edu.pk | Faculty | Computer Science | FAC003 | Active | **Tested — signs in** | Completed |
| Ms. Saadia Karim | saadia.karim@shu.edu.pk | Faculty | Computer Science | FAC004 | Active | **Tested — signs in** | Completed |
| Prof. Kamran Ali | fyphead@shu.edu.pk | FYP Head | Computer Science | FYP001 | Active | **Tested — signs in** | Completed |
| UniSphere Administrator | admin@shu.edu.pk | Administrator | IT Services | ADMIN001 | Active | **Tested — signs in** | Completed |

### Records that are NOT demo personas

| Email | Why it is excluded |
| --- | --- |
| `cshassan421@gmail.com` | Project owner's own account (no student record) |
| `groupfyp525@gmail.com` | Project group account |
| `gamingweb909@gmail.com` | Personal test account without a linked authentication account |
| `osamafarooqi@shu.edu.pk` | Real-looking student record with no Clerk account — listed above as blocked, never used in the demo |

## What each persona can show

| Persona | Good for demonstrating |
| --- | --- |
| S22CSC001 Ali Raza | Two seeded issues (section correction + timetable clash), today's timetable, GPA, messages |
| S22PHM002 Sara Khan | A non-CS department (Pharmacy) — the portal is university-wide; a *waiting for information* issue |
| S22CSC004 Fatima Noor | Management Science student with a *resolved* registration issue |
| S22CSC005 Bilal Ahmed | *Under review* missing-result issue |
| S22CSC006 Ayesha Siddiqui | Resolved timetable clash with a record-correction trail |
| S22CSC007 Hamza Iqbal | *Rejected* late-drop request with the reason visible to the student |
| FAC001 Dr. Ateeque Rahman | Faculty: attendance, marks, assignments, course rosters |
| COORD001 Ms. Hina Qureshi | **Issue desk** (counters, resolve, correct records), timetable manager, clash monitor |
| FYP001 Prof. Kamran Ali | FYP approval desk, supervisor assignment |
| ADMIN001 | Users & roles, activation links, data import, departments, audit log |

## Creating a new account (the reliable path)

1. Sign in as `ADMIN001` → **Users & Roles** → **Create an account** (open by default).
2. Fill in the name, email, role and — for students — department, semester and section.
3. Submit. The result panel shows:
   - a **single-use activation link on UniSphere**
     (`https://…/activate?__clerk_ticket=…`, valid 24 hours) — copy it and hand it
     over privately;
   - the truthful status of the Clerk e-mail invitation.
4. The person opens the link, **creates their own password**, and is signed in.
   From then on they use their email + password at `/sign-in`.

No password is ever set, seen or reset by an administrator. The Clerk invitation
e-mail is still attempted; on a development Clerk instance its link points at
Clerk's hosted portal, so the activation link is the dependable path.

## The two ways in

### 1. University ID + password (provisioned accounts)

1. Open `/sign-in`.
2. Enter your **University ID** (`S22CSC001`, `FAC001`, `COORD001`, `FYP001`,
   `ADMIN001`, …) or your `@shu.edu.pk` email.
3. Enter the password that was set for the account.

The application never displays passwords, API keys or verification codes.
Development builds additionally show a **development-only demo roster** (roles +
University IDs, no passwords) beneath the sign-in form; production builds do not
render it.

There is **no self-signup** — `AUTO_PROVISION="false"`. Accounts are issued by the
coordination office: an admin creates them in `/admin/users` (single form or
CSV/XLSX import via `/admin/data/import`), and the holder activates them.

### 2. Sign in with Google (Google-created accounts)

Accounts originally created with Google (for example `cshassan421@gmail.com`,
`groupfyp525@gmail.com`) have **no password**. On `/sign-in` click **Continue with
Google** — the form detects the account after you type its email and points you at
the Google button.

## The verification-code question, answered

If a sign-in asks for a **verification code** ("Check your email"), that is Clerk's
**Device Trust**, not a password problem:

- The default policy demands an email code for the first password sign-in from an
  unrecognised device; the demo `@shu.edu.pk` mailboxes cannot receive it.
- **Fix already applied:** every provisioned account carries
  `bypass_client_trust=true` (set by `scripts/link-clerk-users.ts`, the admin
  create-account flow in `accounts.ts` and the `user.created` webhook).
- For a new account, use its activation link — the ticket bypasses the check.
- No universal code exists and none is documented on purpose.

## Password resets (real flow)

- **Self-service:** `/forgot-password` → Clerk emails a reset code (works for any
  real mailbox once Clerk e-mail is configured; the demo `@shu.edu.pk` boxes are
  catch-all and won't deliver).
- **Admin fallback:** `/admin/users/[id]` → **Create activation link** → a
  single-use, 24-hour link that signs the holder in and lets them set a new
  password. It is shown once, never logged, and works even for accounts that were
  never activated.
- Stored passwords are never revealed — resets go through Clerk only.

## Requirements / environment

The demo login needs these environment variables on the deployment (names only —
values live in Vercel project settings, never in the repo):
`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, `NEXT_PUBLIC_APP_URL`,
`DATABASE_URL`, `DIRECT_URL`.

### Development setup from scratch (test accounts for all five roles)

1. **Environment** — copy `apps/web/.env.example` → `apps/web/.env.local` and fill
   in `DATABASE_URL` + `DIRECT_URL` (Neon/Postgres), the two Clerk keys and
   `NEXT_PUBLIC_APP_URL` (e.g. `http://localhost:3000`).
2. **Clerk dashboard configuration** (one-time):
   - Enable **Email + password** sign-in.
   - Optional: enable the **Google** SSO connection.
   - Keep sign-ups disabled — the portal provisions accounts itself.
3. **Seed the database:** `cd packages/db && bun run seed` (five roles, demo
   students, timetable, complaints, **7 controlled demo issues**).
4. **Create/link the Clerk users:** `cd apps/web && bun run scripts/link-clerk-users.ts`
   — creates the personas with the shared demo password, links each to its seeded
   row and applies the Device-Trust bypass. Missing secrets are stated, not faked;
   it never prints passwords.
5. **Run the app** — `bun run dev` in `apps/web`, open `/sign-in`.

There is no fake login path: authentication is Clerk's; on success the portal only
attaches the matching database row (and its role) to the session.

## Acceptance (tested live)

- `bun run verify:accounts` — every persona signs in through `/sign-in` with the
  demo password (inactive accounts are refused at `/account-disabled`).
- `bun run verify:auth` — admin creates an account → activation link on UniSphere
  → the holder sets their own password → the new credentials sign in → tampered
  links are rejected; plus the full student-issue → coordinator-resolution flow.
- `bun run verify:ui` — sign-in page at 1440/390 px and the §5 photo policy.
- `bun run verify:nav` — every navigation item for all five roles, Back/Forward,
  To+CC messaging, import wizard, 390 px navigation sheet.
- Unauthorized role actions are refused server-side everywhere (see
  `docs/PERMISSIONS.md`, `tests/security.test.ts`).

These scripts never print passwords, tickets or activation links.
