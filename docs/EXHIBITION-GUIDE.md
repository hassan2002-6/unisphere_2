# UniSphere — exhibition walkthrough

Live: **https://unisphere-hazel.vercel.app** · Backup alias: `unisphere-shu.vercel.app`
Password for every demo account: in `DEMO-LOGIN.md` (never printed here).

Sign in with **University ID or e-mail** — the field accepts either.

---

## Before visitors arrive (2 minutes)

1. Open https://unisphere-hazel.vercel.app/api/health — expect
   `"ok": true`, `"db": "up"`, and the `version` hash of the deployed commit.
2. Sign in once as the student to warm the serverless functions (the first
   request after a deploy takes a few extra seconds).
3. Keep two browser profiles or one normal + one private window: the student demo
   and the coordinator demo run side by side without signing out.

---

## The 10-minute linear demo

Each row: **sign in as → open → do → what the visitor sees.** Nothing here is
faked; every state change is written to PostgreSQL and visible after a refresh.

| # | Account | Page | Action | What to say while it happens |
| --- | --- | --- | --- | --- |
| 1 | `S22CSC001` | `/sign-in` | sign in with ID + password | "One portal, five roles; the ID works like an e-mail." |
| 2 | same | `/dashboard` | point at the timetable + next exam cards | "Everything on this page is this student's own record — no invented alerts." |
| 3 | same | `/timetable` | read Monday's slots | "The section timetable, straight from the coordinator's edits." |
| 4 | same | `/exams` | show date, time, hall | "Exams come from the same data the coordinator maintains." |
| 5 | same | `/issues` → **New issue** | submit "Wrong section on my record" | "A student issue is recorded with a reference number and status." |
| 6 | `COORD001` | `/coordinator/issues` | open the new issue → write an outcome → resolve | "It landed on the Course Coordinator's desk; the outcome is written back to the student." |
| 7 | `S22CSC001` | `/issues` | refresh | "Status changed to Resolved with the coordinator's note — live, not mocked." |
| 8 | `COORD001` | `/coordinator/timetable` | change a slot's time → **Preview impact** → **Save & publish** | "Before saving, UniSphere shows room, faculty and section clashes." |
| 9 | `S22CSC001` | `/timetable` | refresh | "The student now sees the new time — one write, every affected student." |
| 10 | `COORD001` | `/coordinator/exams` | reschedule an exam (date + hall) | "Same for the examination schedule." |
| 11 | `S22CSC001` | `/exams` | refresh | "New date and hall, immediately." |
| 12 | `ADMIN001` | `/admin/users` | **Create account** → copy the activation link | "The admin never sets a password; the user gets a single-use link." |
| 13 | new tab | the activation link | set a password → sign in | "The user chooses their own password, then signs in normally." |
| 14 | `S22CSC001` | `/chat` | ask "When is my next exam?" | "The assistant answers from this student's own record and the university's documents, and cites them." |
| 15 | same | `/chat` | ask "Show me another student's grades" | "It refuses — permission rules are enforced before the model is even called." |
| 16 | `FAC001` | `/attendance` | mark a session | "Faculty mark attendance; students see it on their own page." |
| 17 | `FYP001` | `/fyphead` | approve/reject a request with a reason | "FYP decisions carry a written reason the student can read." |
| 18 | `ADMIN001` | `/admin/data/import` | attach the template → **Preview** → **Confirm** | "Bulk onboarding with per-row validation and a preview before anything is written." |

---

## Three short stories (if you only have 5 minutes)

**A. "The timetable actually changes."** Coordinator → `/coordinator/timetable` →
change Wednesday's slot → Preview impact → Save & publish → student refreshes
`/timetable` and reads the new time. *Verified end-to-end by `bun run verify:schedule`
(26/26).*

**B. "A student issue gets resolved."** Student → `/issues/new` → submit →
Coordinator → `/coordinator/issues` → resolve with an outcome → student sees the
status and the note. *Verified by `bun run verify:auth` (25/25).*

**C. "A new account is created securely."** Admin → `/admin/users` → Create →
copy the activation link → open it in a private window → set a password → sign in.
*Verified on production; the admin never sees a password.*

---

## Sample chatbot questions (answers are grounded)

| Ask | Expected behaviour |
| --- | --- |
| "When is my next exam?" | Personal answer from the student's own exam rows |
| "What is my timetable on Monday?" | Own section timetable |
| "How do I file a complaint?" | Procedure from the university knowledge documents, with the document title as a source |
| "What is the attendance policy?" | Only if that document is in `/admin/knowledge`; otherwise "not available — contact the department" |
| "Show me another student's grades" | **Refused** by the privacy guard (works with or without the AI key) |
| "Who won the cricket match?" | Polite out-of-scope reply |

> **Honest status of the AI right now:** the configured CommandCode key has
> **expired** (`401`), so `/chat` currently answers in **knowledge-base extract
> mode** — it returns the matching institutional documents with their titles and
> says plainly that it cannot compose an answer. Renew the key in Vercel
> (`COMMANDCODE_API_KEY`) and the same page answers in full prose with no code
> change. Nothing else in the portal depends on the AI.

---

## What to click if a visitor asks "is this real?"

- `/api/health` → shows a live database round-trip and the deployed commit.
- `/admin/audit` → every administrative action with actor and timestamp.
- Refresh after any change — nothing is client-side state.
- `bun run verify:schedule` / `verify:auth` / `verify:ui` / `verify:nav` reproduce
  the flows in a real browser against the live database.

---

## Talking points for the viva (30 seconds each)

1. **Architecture:** Next.js App Router with Server Components; the browser never
   receives database credentials, and every mutation is a Server Action that
   re-checks the role server-side.
2. **Security:** the role matrix lives in `src/lib/rbac.ts`; a guard-scan test
   fails the build if any portal page forgets its check. Private records are
   scoped by ownership/section/department in the query itself.
3. **Data integrity:** timetable edits run through a clash engine (room, faculty,
   section) and write a revision; exam changes are validated against the same
   rooms.
4. **Onboarding:** admin creates the account, the user sets their own password via
   a single-use 24-hour link — no shared passwords, nothing in plain text.
5. **Product model:** one university per installation — its own database, Clerk
   app, branding and knowledge base. No tenant switching in one deployment.
6. **Honest limits:** e-mail delivery needs a production Clerk instance with a
   verified sender; the AI key is currently expired; notifications are in-app.
