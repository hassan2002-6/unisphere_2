# Exhibition account sheet

**Live site:** https://unisphere-hazel.vercel.app
**Sign in at:** https://unisphere-hazel.vercel.app/sign-in

> Passwords are **not** written here and are not in Git. The demo password for the
> seeded accounts is in `DEMO-LOGIN.md` on your machine (or hand-set via the
> activation link). Anything marked *activation link* needs you to run the admin
> flow and copy the link — it is single-use and expires.

---

## The five roles you will demo

| Role | Display name | Login email | University ID | Status | How to get in |
| --- | --- | --- | --- | --- | --- |
| **Administrator** | UniSphere Administrator | `admin@shu.edu.pk` | `ADMIN001` | active | demo password |
| **FYP Head** | Prof. Kamran Ali | `fyphead@shu.edu.pk` | `FYP001` | active | demo password |
| **Course Coordinator** | Ms. Hina Qureshi | `coordinator@shu.edu.pk` | `COORD001` | active | demo password |
| **Faculty** | Dr. Ateeque Rahman | `faculty@shu.edu.pk` | `FAC001` | active | demo password |
| **Faculty** (2nd) | Dr. Sana Tariq | `faculty2@shu.edu.pk` | `FAC002` | active | demo password |

## The five exhibition students (all Section A, BSCS)

Each has its own Clerk identity, its own timetable and its own exam rows.

| # | Display name | Login email | University ID | Semester | Notes |
| --- | --- | --- | --- | --- | --- |
| 1 | Ali Raza | `student@shu.edu.pk` | `S22CSC001` | 8 | the main demo student |
| 2 | Fatima Noor | `student4@shu.edu.pk` | `S22CSC004` | 3 | |
| 3 | Bilal Ahmed | `student5@shu.edu.pk` | `S22CSC005` | 7 | |
| 4 | Ayesha Siddiqui | `student6@shu.edu.pk` | `S22CSC006` | 7 | |
| 5 | Hamza Iqbal | `student7@shu.edu.pk` | `S22CSC007` | 8 | |

## Two accounts to know about (not for the demo)

| Account | State | Why |
| --- | --- | --- |
| `S22CSC003` / `student3@shu.edu.pk` | **deactivated on purpose** | demonstrates the `/account-disabled` gate — sign in with it if a visitor asks "what if an account is revoked?" |
| `S22CSC011` / `gamingweb909@gmail.com` | active, freshly provisioned | was a stray account with no Clerk identity; it now has one and an activation link in `C:\Users\Lenovov\unisphere-backups\activation-links.txt` |

---

## Creating a brand-new account during the demo (the onboarding story)

1. Sign in as **Administrator** → left nav → **Users** (`/admin/users`).
2. Fill **Create account**: full name, university email, role, department,
   university ID, and for students programme / batch / semester / section.
3. Submit. The account appears in the list immediately with a status chip.
4. Press **Copy activation link** on that row. It is a single-use ticket valid
   for 24 hours.
5. Open the link in a private window → the user sets **their own** password →
   they land on their role dashboard. No password is ever seen or set by you.

If a step fails, the card shows the real error (duplicate email, duplicate
university ID, Clerk message) — nothing is silently swallowed.

---

## What resets between tests

The cleanup removed all demo transactions (complaints, issues, FYP applications,
forms, messages, assignments, notifications, chat history, clash reports). The
accounts, timetable, exams, attendance, marks, results and knowledge documents
are untouched. So:
- Student dashboards start clean — no invented "problems".
- Complaint / issue / FYP / message lists are empty until you create something.
- Notifications start at zero and grow from *your* actions — which is exactly
  what makes the notification test convincing.
