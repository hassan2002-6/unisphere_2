# UniSphere — verified account inventory and login guide

The canonical, complete guide is [`README.md`](README.md). This file is the quick
login sheet for the presentation and matches the live Neon/Clerk records.

## Where

- Production portal: https://unisphere-hazel.vercel.app
- Backup alias: https://unisphere-shu.vercel.app
- Sign-in: `/sign-in` (one form for every role)
- New student registration: `/sign-up`

## Demo password

The following live accounts share one verified demo password:

**`UniSphere#Demo2026`**

Never type it on a projector. Sign in beforehand on the presentation machine and
keep a private browser window per role.

## Verified primary accounts

Every row below was signed in through the real `/sign-in` form using the
University/Employee ID and the password above.

| Role | Full name (live record) | University / Employee ID | Email | Password | Login |
| --- | --- | --- | --- | --- | --- |
| Student | Ahmed Khan | `S22CSC001` | `student@shu.edu.pk` | `UniSphere#Demo2026` | Student ID + password |
| Student | Sara Ahmed | `S22CSC002` | `student2@shu.edu.pk` | `UniSphere#Demo2026` | Student ID + password |
| Student | Ali Raza | `S22CSC003` | `student3@shu.edu.pk` | `UniSphere#Demo2026` | Student ID + password |
| Faculty | Dr. Ateeque Rahman | `FAC001` | `faculty@shu.edu.pk` | `UniSphere#Demo2026` | `FAC001` (or email) + password |
| Course Coordinator | Miss Meerab Amir | `COORD001` | `coordinator@shu.edu.pk` | `UniSphere#Demo2026` | `COORD001` + password |
| FYP Head | Miss Saadia Karim | `FYP001` | `fyphead@shu.edu.pk` | `UniSphere#Demo2026` | `FYP001` + password |
| Administrator | MUHAMMADHASSAN SIDDIQUI | `ADMIN001` | `admin@shu.edu.pk` | `UniSphere#Demo2026` | `ADMIN001` + password |

Existing official names are preserved exactly as stored in the live database.
Other staff records: Dr. Sana Tariq (`FAC002`, `faculty2@shu.edu.pk`), Dr. Kamran
Shah (`FAC003`, `faculty3@shu.edu.pk`), Ms. Saadia Karim (`FAC004`,
`saadia.karim@shu.edu.pk`).

## How sign-in works

1. Open `/sign-in`.
2. Enter the **Student / University ID** and password.
3. Students must use their Student ID, not an email address. Staff may use their
   Employee ID or university email.
4. The session lands on the role dashboard; unauthorized routes are refused
   server-side.

If Clerk asks for a device-trust code on a new machine, provisioned accounts carry
`bypass_client_trust`; alternatively use the administrator's activation/recovery
link from `/admin/users/[id]`.

## New student registration

Open `/sign-up` and register with a unique Student ID, `@shu.edu.pk` email,
programme, batch, semester, section and a password of at least 15 characters with
uppercase, lowercase and a number. Roles cannot be self-assigned. The account is
created in Clerk and Neon; the student then signs in with the Student ID and
chosen password. Real email delivery is reported truthfully and requires
`GMAIL_USER` + `GMAIL_APP_PASSWORD` or SMTP environment variables.

## Password resets

- Self-service: `/forgot-password` (Clerk reset flow).
- Administrator fallback: `/admin/users/[id]` → **Create activation link** or
  **Reset Password & Send via Gmail**.
- No password is printed in server logs, audit metadata or UI source.

## Quick verification commands

```bash
cd apps/web
bun --env-file=.env.local scripts/verify-demo-accounts.mjs
bun --env-file=.env.local scripts/verify-auth-flows.mjs
bun --env-file=.env.local scripts/verify-registration-flow.mjs
```
