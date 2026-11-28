# UniSphere — Handover Guide (Roman Urdu)

یہ گائیڈ اُس شخص کے لیے ہے جو یہ پروجیکٹ چلائے گا، سیٹ اپ کرے گا یا ڈیمو دے گا۔
ہر کمانڈ اور route اس repository میں واقعی موجود ہے — کوئی چیز فرضی نہیں۔
Secrets (keys/passwords) کہیں بھی نہیں لکھے گئے — وہ صرف `.env.local` میں رہتے ہیں۔

---

## 1. Ye application kya karti hai?

UniSphere **Salim Habib University** کا multi-user portal hai (FYP-II project).
ایک ہی login page (`/sign-in`) سے پانچ roles aate hain aur har role ka apna
dashboard hota hai:

| Role | University ID (demo) | Kya kar sakta hai (short) |
| --- | --- | --- |
| Student | `S22CSC001` | complaints, forms, FYP apply, internships, resources request, assignments submit, messages, apna profile (limited fields) |
| Faculty | `FAC001` | apni courses ke marks/attendance, assignments + forms banana, complaints review, corrections request |
| Course Coordinator | `COORD001` | timetable (sessions, rooms, clashes, revisions), exam schedule, forms review — scope ke sath |
| FYP Head | `FYP001` | FYP applications decide karna, supervisor assign, resources/inventory |
| Administrator | `ADMIN001` | har cheez: users, data import, forms, complaints routing, admit cards, knowledge base, audit log, reports |

مکمل roles/permissions میٹرکس: `docs/PERMISSIONS.md` (خودکار طور پر
`apps/web/src/lib/rbac.ts` سے بنتی ہے)۔

---

## 2. Local par chalane ka tareeqa

پہلے [Bun](https://bun.sh) اور Node 20+ install کریں۔ پھر repository کے root سے:

```bash
bun install
cp .env.example apps/web/.env.local     # پھر file کھول کر keys bhar dijiye
bun run db:generate                      # Prisma client
bun run db:deploy                        # migrations apply (packages/db)
bun run db:seed                          # demo data + departments + demo logins
bun run dev                              # http://localhost:3000
```

Production build دیکھنی ہو:

```bash
cd apps/web
bun run build && bun run start          # http://localhost:3000
```

---

## 3. Environment variables (نام، ویلیوز نہیں)

`.env.local` صرف `apps/web/.env.local` میں رکھیں (gitignored ہے)۔ نام یہ ہیں:

| Variable | کس لیے |
| --- | --- |
| `DATABASE_URL` | Neon Postgres (pooled) — app runtime |
| `DIRECT_URL` | Neon direct — Prisma CLI/migrations |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Clerk (browser) |
| `CLERK_SECRET_KEY` | Clerk (server) — صرف server پر |
| `NEXT_PUBLIC_CLERK_SIGN_IN_URL` / `..._SIGN_UP_URL` / `..._FALLBACK_REDIRECT_URL` | Clerk redirects |
| `NEXT_PUBLIC_APP_URL` | invitations/recovery links کا absolute origin |
| `COMMANDCODE_API_KEY` | AI assistant (default provider) |
| `AI_MODEL` (optional) | default `deepseek/deepseek-v4.1-flash` |
| `AI_FALLBACK_MODE` | `1` = بغیر internet بھی knowledge-base جوابات |
| `AUTO_PROVISION` | `"false"` = unknown sign-in پر account خود نہ بنے |

کوئی key chat/README/logs میں نہ لکھیں اور نہ app کے UI میں دکھائیں — یہ rule
project بھر میں نافذ ہے۔

---

## 4. Authentication aur database configuration

- **Auth = Clerk** (REST-based integration; `apps/web/src/server/clerk-admin.ts`).
  Dashboard → API keys → `.env.local` میں paste. Local par `clerk env pull`
  بھی چل سکتا ہے۔
- **Sign-in = University ID یا email**: custom `/sign-in` form University ID
  (مثلاً `S22CSC003`, `FAC001`) کو email میں resolve کرتا ہے
  (`resolveLoginIdentifier`)۔ Google SSO optional ہے۔
- **Accounts coordination office بناتا ہے** (`AUTO_PROVISION="false"`)۔ اگر
  Clerk account موجود نہ ہو تو صفحہ صاف بتاتا ہے کہ account provision نہیں
  ہوا — fake login کبھی نہیں ہوتا۔
- **DB row ہی role کی اصل ہے** — Clerk صرف identity دیتا ہے۔

---

## 5. Migrations safely apply karna

```bash
cd packages/db
bash scripts/new-migration.sh apna_migration_naam   # schema.prisma بدلنے کے بعد
```

یہ script: diff بناتی ہے (raw-SQL `tsv` column filter کر کے)، SQL لکھ کر
`prisma db execute` سے live DB پر **apply** کرتی ہے، phir
`migrate resolve --applied` + `prisma generate` چلاتی ہے۔ Vercel/production پر
`bun run db:deploy` استعمال کریں۔ کبھی `migrate reset` نہ چلائیں — data جاتا ہے۔

---

## 6. Deploy kaise hota hai

```bash
vercel login                 # device flow: link browser میں کھلیگا، approve کر دیں
vercel deploy --prod --yes   # repository ROOT سے چلائیں (~2 منٹ)
```

نوٹ: `apps/web` سے deploy نہ کریں (ایک stray "web" project موجود ہے)۔
`.vercelignore` بڑی directories کو خارج کرتا ہے ورنہ upload 6GB+ ہو جاتا ہے۔
Deploy کے بعد: `/api/health` (JSON: `{"ok":true,...}`) اور `/sign-in` چیک کریں۔

---

## 7. University-wide data import (students / faculty / courses)

Admin → **Data Management → Data import** (`/admin/data/import`):

1. پہلے **University Structure** (`/admin/departments`) میں department + اس کے
   programmes موجود ہونے چاہئیں — import انہی کے مطابق validate کرتا ہے
   (seed پہلے سے *Computer Science* اور *Examinations & Coordination* بنا دیتا ہے)۔
2. CSV یا Excel **template download** کریں (اسی صفحے پر دونوں بٹن ہیں)،
   rows بھر کر upload کریں (یا CSV paste کریں)۔
3. **Preview import** دبائیں — ہر row کا نتیجہ دکھتا ہے: *Create / Update /
   Error* (department غلط، programme غلط، semester out of range، duplicate
   email/registrationNo/employeeId — سب پکڑے جاتے ہیں)۔
4. کچھ ابھی save نہیں ہوا۔ **Confirm import** دبائیں تو صرف ٹھیک rows ایک ہی
   database transaction میں لکھی جاتی ہیں؛ خراب rows کی **error report**
   download ہو سکتی ہے۔
5. اہم: import صرف **record** بناتا ہے — **login account نہیں** بنتا۔ Accounts
   Admin → Users & Roles → **Import accounts** سے invite کیے جاتے ہیں۔
6. ہر import **audit log** (`/admin/audit`) میں درج ہوتی ہے۔

---

## 8. Account invitations aur password setup

- Admin → Users & Roles → account banائیں → Claude/Clerk invitation جاتی ہے
  (settings میں configured ہو تو email پر؛ local demo میں link screen پر دکھتا ہے)۔
- User pehli بار **Forgot password** → `/forgot-password` سے اپنا password set
  کرتا ہے۔
- Admin کسی کو **recovery ticket** (single-use link) دے سکتا ہے — link صرف
  بندہ خود استعمال کرتا ہے، کبھی logs/chat میں نہیں آتا۔
- Account **deactivate** کرنے پر Clerk sign-in بھی block ہو جاتا ہے۔ **Last
  active Admin کو deactivate کرنا block ہے** — warna sab bahar ho جاتے۔

---

## 9. Kaun sa role kaun sa field edit kar sakta hai (My Profile vs Student record)

Server-side rules: `apps/web/src/lib/profile-policy.ts` (students) — صرف UI
چھپا کر نہیں، service ہر edit پر خود check کرتی ہے۔

| Field | Student خود؟ | Admin؟ | نوٹ |
| --- | :---: | :---: | --- |
| Name, phone, personal email, address, office hours | ✅ | ✅ | self-edit (audit ہوتی ہے) |
| **Official photograph** | ❌ | ✅ | students کی photo صرف Admin بدل سکتا ہے |
| University ID, official email, department, programme, batch, semester, section | ❌ | ✅ | official record |
| GPA/CGPA, results | ❌ | ✅ (correction workflow) | صرف authorized correction flow سے |
| Fee status, admit-card eligibility | ❌ | ✅ | verified data ہی استعمال ہوتی ہے |

Faculty اپنی photo/office hours خود بدل سکتا ہے؛ کسی student کی photo نہیں
بدل سکتا۔ ہر تبدیلی **audit log** میں `field → from, to` کے ساتھ جاتی ہے۔

---

## 10. User permissions manage karna

- Single source of truth: `apps/web/src/lib/rbac.ts` (capabilities × roles)۔
- میٹرکس دوبارہ بنانے کے لیے:

```bash
cd apps/web && bun scripts/gen-permissions.ts   # docs/PERMISSIONS.md اپ ڈیٹ
```

- Role بدلنے/نئے Admin بنانے کا official tareeqa: Users & Roles → account →
  role assign. Har badlav audit ہوتا ہے۔

---

## 11. Multi-recipient Messages (To + CC) — kaise use karein

- `/messages` = conversation inbox (unread badges + search), `/messages/new` =
  composer: search box میں نام/role/department لکھیں، candidate کے سامنے
  **To** یا **CC** دبائیں (chip بن جاتا ہے؛ ایک بندہ دونوں جگہ نہیں آ سکتا)۔
- ایک ہی **Send** سے سب recipients کو پیغام چلا جاتا ہے؛ ہر بندہ apنے inbox
  میں دیکھتا ہے، reply کا پورا thread سب کو نظر آتا ہے (unread count ساتھ)۔
- Server rules: کم از کم ایک To، خود کو recipient نہیں بنا سکتے، صرف permitted
  directory والے، To/CC میں duplicate نہیں (`src/lib/message-policy.ts`)۔
- Sender apنی "Sent" view میں thread دیکھتا رہتا ہے۔

---

## 12. Timetable clashes manage karna

- Coordinator/Admin: `/coordinator/timetable` — session add/move/cancel سے پہلے
  **impact preview** (kis ko notify ہوگا، کون سے متبادل free windows ہیں)۔
- Room / faculty / section double-booking **hard block** ہوتی ہے؛ clash monitor
  `/coordinator/clashes` میں acknowledge/resolve ہوتے ہیں۔
- ہر publish کی **revision** بنتی ہے (`/coordinator/timetable` میں history) —
  ایک click revert (revert بھی نئی revision بناتی ہے اور classes کو notify کرتی ہے)۔
- **Scope:** har timetable action `timetable-scope.ts` سے check ہوتی ہے —
  Department coordinator صرف اپنے department کی sections کو touch کر سکتا ہے
  (plus jo sections use explicitly assign kiye gaye hon); Coordination Office
  (`Examinations & Coordination`) اور Admin university-wide manage کرتے ہیں.
  Section کو accountable coordinator assign کرنا صرف Admin/Coordination Office
  کا کام ہے.

---

## 13. Assignments aur forms banana

- **Assignments:** Faculty → Assignments → New: title, description, due date,
  published/draft/closed, attachments۔ Students sirf apنی submission دیکھتے ہیں;
  faculty feedback/grade deta ہے۔
- **Forms:** Faculty/Coordinator → Forms Manager (`/admin/forms` admin کے لیے؛
  faculty اپنے scope میں): title, description, fields (text, dropdown, date,
  checkbox, file upload), required flags, draft → publish → close → archive۔
  Submissions review/approve ہوتی ہیں، PDF export موجود ہے (admit-card related
  forms بھی)۔ کوئی form خود بخود admit card یا record نہیں بدلتا — approved
  workflow لازم ہے۔

---

## 14. Chatbot sources manage karna (SHU information)

- Admin → **Knowledge Base** (`/admin/knowledge`): verified SHU facts/documents
  add/edit کریں۔ Chatbot صرف اسی grounded content + source links سے جواب دیتا
  ہے؛ جو بات verify نہ ہو وہ صاف کہتا ہے کہ "verify نہیں ہو سکی" اور official
  source/office کی طرف بھیجتا ہے۔
- AI provider settings `.env.local` میں؛ بغیر internet demo کے لیے
  `AI_FALLBACK_MODE=1`۔ Student records کبھی chatbot سے expose نہیں ہوتے۔

---

## 15. Notifications

- In-app notification bell (`/notifications`) — unread count، read/unread،
  ہر notification سے متعلقہ صفحے کا link (messages, complaints, assignments,
  timetable changes, forms)۔
- Browser pop-ups: project ایمانداری سے کہتا ہے کہ Web Push/براؤزر notifications
  production push provider کے بغیر claim نہیں کیے جاتے — in-app fallback ہے۔
- Admin broadcast: `/admin/broadcast` سے audience (students/faculty/…) کو اعلان۔

---

## 16. Testing (khud chala kar dekhna ho to)

```bash
bun run test                                  # root: vitest (web package میں)
cd apps/web && bun run test                   # 480 unit/integration tests
cd apps/web && bun scripts/test-workflows.ts  # E2E: live DB (220 checks)
cd apps/web && bun run verify:ui              # real browser: sign-in + photo rules
cd apps/web && bun run verify:nav             # real browser: nav + back/forward + flows
```

یہ سارے scripts اپنے بنائے ہوئے records خود صاف کر دیتے ہیں۔

---

## 17. Kya blocked hai / kya nahi hai (honest list)

- **Real SHU data:** fees, GPA/CGPA، department-wise official lists — جب تک
  university verified data نہ دے، portal یہ fields **khali** دکھاتا ہے یا
  verified correction/import flow سے بھرتا ہے۔ کوئی فرضی number نہیں بنایا گیا۔
- **Email notifications:** transactional email provider configured نہیں — sab
  kuch in-app hota ہے۔
- **Web Push:** service worker + push provider کے بغیر claim نہیں کیا گیا۔
- **Real-time updates:** in-process (server restart پر reset), production-grade
  queue/pusher نہیں۔
- **Clerk production instance:** demo development keys پر چل رہا ہے —
  production کے لیے Clerk dashboard سے production instance بنائیں (steps
  §4 میں)۔
- **Mentor module:** plan کے مطابق **مکمل ختم** کر دیا گیا — کوئی Mentor role،
  page، API، table یا reference باقی نہیں (notification/KB/permission سب saaf)۔

---

## 18. Quick troubleshooting

| مسئلہ | حل |
| --- | --- |
| `P1001` DB unreachable | `packages/db` کو app کے env چاہیے: `set -a; . ../../apps/web/.env.local; set +a` پھر کمانڈ |
| Sign-in پر "not provisioned" | Account DB/Clerk میں نہیں — Admin سے provision کروائیں (`AUTO_PROVISION=false` ہے) |
| `vercel` token expired | دوبارہ `vercel login` (device flow) |
| Migration نامکمل لگی | `packages/db` میں `bun scripts/new-migration.sh <name>` دوبارہ نہ چلائیں — پہلے `ls prisma/migrations` دیکھیں، پھر `prisma migrate status` |
| Local portal khula hai lekin data نہیں | env + `bun run db:seed` دوبارہ چلائیں |


---

## Naya account aur password (activation flow — 2026-11)

**Pehle kya masla tha:** naya account banane par Clerk ka invitation email bhejta tha,
lekin us email ka link **Clerk ke apne portal** (`*.clerk.accounts.dev`) par jata tha —
UniSphere par nahi. Isi liye user password set nahi kar pata tha. Doosra masla: production
par `NEXT_PUBLIC_APP_URL` set hi nahi tha, is liye invitation ka `redirect_url` sirf
`/sign-in` (adha URL) ban raha tha.

**Ab kya hota hai (jo cheez test ho chuki hai):**

1. Admin `/admin/users` → **Create an account** form bharta hai (naam, email, role,
   department, semester, section…). Admin **koi password nahi** likhta.
2. Account bante hi UniSphere khud Clerk par ek passwordless user banata hai aur ek
   **single-use activation link** deta hai:
   `https://<aap-ka-domain>/activate?__clerk_ticket=…`
   — ye link **UniSphere** par khulta hai, Clerk ke portal par nahi.
3. Admin woh link (Copy button se) naye user ko **private channel** se deta hai
   (WhatsApp, in-person, university email). Link 24 ghante tak chalta hai, ek hi dafa.
4. Link kholne par UniSphere khud user ko sign in kar deta hai (ticket se) aur
   **“Create your password”** form dikhata hai — password + confirm + show/hide +
   rules (8+ characters, letter + number).
5. Password save hote hi “Your password is set” aata hai aur user dashboard par chala
   jata hai. Ab woh apne **email + password** se normal sign-in kar sakta hai.
6. Admin ko result panel mein sach batya jata hai: activation link mila ya nahi, aur
   Clerk invitation bana ya fail hua (email delivery Clerk ke account par depend karti hai).

**Purana account, password bhool gaye?** `/forgot-password` → email par Clerk ka code
(agar Clerk email configured hai). Agar email nahi aa rahi: admin `/admin/users/[id]` →
**Create activation link** → wohi 24-ghante wala link user ko dein; woh UniSphere par
apna naya password set kar lega. Password kabhi admin ko nazar nahi aata.

**Email / invitation ka exact fix (Clerk dashboard):** Clerk **development** instance par
invitation email ka link Clerk ke hosted portal par jata hai aur real Gmail par delivery
bhi guaranteed nahi. Production ke liye:

1. Clerk Dashboard → apna application → **Production instance** banayein (ya promote karein).
2. **Configure → Email, SMS, SMTP** → apna SMTP provider (Resend / SendGrid / Gmail SMTP
   app-password) add karein aur sender domain verify karein.
3. **Configure → Paths / Domains** → primary domain `unisphere-hazel.vercel.app` (ya aapka
   apna domain) set karein.
4. Vercel → Project → **Settings → Environment Variables** →
   `NEXT_PUBLIC_APP_URL = https://unisphere-hazel.vercel.app` (Production + Preview).
   (App ab is ke bagair bhi request ke host se sahi link banati hai, lekin set karna behtar hai.)
5. Dobara test: naya account banayein → invitation email check karein → link khulne par
   `/activate` par aana chahiye.

## Student issues → Course Coordinator resolution (naya module)

- **Student:** sidebar → **My Issues** (`/issues`) → **Raise an issue**. Type chunein
  (timetable clash, wrong section, wrong semester, missing result, registration,
  enrollment, other), title aur details likhein → submit. Reference number milta hai
  `ISS-2026-0001` style. Status: Submitted → Under review → Waiting for information →
  Resolved / Rejected. Har badlav par notification aati hai.
- **Coordinator:** sidebar → **Student Issues** (`/coordinator/issues`). Dashboard par
  assigned students, pending, under review aur resolved ke counters. Issue kholne par
  student ka record sath nazar aata hai. Wahan se:
  - **Update the status** (note ke sath) — resolve/reject karte waqt note zaroori hai.
  - **Correct the record** — sirf **section** aur **semester** (allowed). Grade/GPA/fee/
    identity yahan se kabhi nahi badalte; un ke liye alag audited correction workflow hai.
  - **Add an internal note** — student ko history mein nazar aata hai.
- Har action **audit log** mein jata hai (`issue.create`, `issue.status`, `issue.note`,
  `issue.correction`) aur student ko notification jati hai.
- Coordinator sirf apne scope ke issues dekhta hai (apne department + assigned sections);
  Coordination Office aur Admin sab dekh sakte hain.

## Demo data (controlled)

- 6 demo students ke paas sirf **1–2 realistic issues** hain (total 7), statuses
  mukhtalif: 1 submitted, 2 under review, 1 waiting for information, 2 resolved,
  1 rejected. Koi bhi student complaints/notifications se bhara hua nahi.
- References `ISS-<year>-9xxx` sirf demo ke liye reserved hain; `bun run seed` dobara
  chalane par wohi issues (timeline ke sath) reset ho jate hain.
- `student2@shu.edu.pk` (Sara Khan) ab **PharmD** hai — demo dikhata hai ke portal sirf
  Computer Science ke liye nahi.

## Login troubleshooting (quick)

| Nazar aa raha hai | Matlab | Fix |
| --- | --- | --- |
| “This account has no password” | account Google se bana ya password set nahi hua | admin se **activation link** lein (`/admin/users/[id]`) |
| “verification code” maang raha hai | Clerk Device Trust | `bypass_client_trust` (link/clerk scripts set karte hain); ya activation link use karein |
| Email par invitation nahi aayi | Clerk dev instance / SMTP nahi | activation link use karein; production ke liye upar wale 5 steps |
| Link “invalid or expired” | 24 ghante guzar gaye / dobara use hua | admin se naya link |
| `/account-disabled` | account deactivate hai | admin `/admin/users` se activate karein |
