# Course Enrollment — how it works

Student-facing page: **`/enrollment`** · Staff queue: **`/coordinator/enrollment`**

---

## What it does

1. A student opens **Course Enrollment** in the sidebar (Academics group).
2. The catalogue lists every section offered to their department, with course
   code, title, credit hours, faculty, section, the weekly slots and rooms, and
   the semester of the degree plan the course belongs to.
3. They search/filter, select courses, and see problems **before** submitting:
   timetable clashes, courses they already take, and the per-request credit cap.
4. Submitting creates an `EnrollmentRequest` (status **PENDING**) and notifies
   the Course Coordinator.
5. The coordinator opens **Enrollment Queue**, sees the student, their ID,
   programme/semester/section, the selected courses and the submission date, and
   **approves** or **rejects with a reason**.
6. Approval writes real `Enrollment` rows inside one transaction. The courses
   appear on the student's **Timetable** and **Exams** pages on the next load,
   because those pages read the same tables.
7. The student is notified either way; a rejection carries the coordinator's
   reason onto the student's page.

---

## Rules enforced on the server

| Rule | Where |
| --- | --- |
| Only a student may request | `requireStudent()` in `src/server/services/enrollment.ts` |
| Only a Coordinator/Admin may decide | `requireDecider()` + `can(role, "enrollment.manage")` |
| A student reads only their own requests | every query is scoped by `studentId: user.id` |
| No duplicate request while one is pending | `submitEnrollmentRequest()` (409) |
| No duplicate enrollment | `Enrollment @@unique([studentId, classId])` + `upsert` on approval |
| Timetable conflicts | `validateSelection()` against real `TimetableSlot` rows |
| Conflict with courses already taken | same function, second pass |
| Credit cap | `MAX_CREDITS_PER_REQUEST` (18), **per request** |
| Course must be in the student's department | department alias match |
| Rejection needs a written reason | `decideEnrollmentRequest()` (422) |
| A decided request cannot be decided again | status check (409) |

Deleting a request, editing a decision, or approving twice is impossible through
the UI **and** refused by the service.

---

## Data model

```
EnrollmentRequest
  id, studentId → User, status (PENDING|APPROVED|REJECTED)
  note            (student's optional message)
  reviewNote      (coordinator's reason, required on rejection)
  decidedById → User, decidedAt, createdAt, updatedAt
  items → EnrollmentRequestItem[]

EnrollmentRequestItem
  requestId → EnrollmentRequest, classId → CourseClass, credits
  @@unique([requestId, classId])
```

Approval writes `Enrollment` rows — the model that already existed and that the
timetable/exam pages read, so nothing else needed changing.

---

## Honest limits in the current data

| Thing | Status |
| --- | --- |
| **Available seats** | **Not modelled.** `CourseClass` has no capacity column, so the UI shows no seat count rather than inventing one. |
| **Prerequisites** | The column exists (`DegreePlanCourse.prereq`) but **every row is empty** in this database. The validator supports them; nothing is displayed because there is nothing to display. |
| **Credit-hour cap** | 18 per request, a constant in the service — not a per-programme rule, because no such rule is stored. |
| **Catalogue size** | Two electives (MA-301, CS-803) plus one conflicting elective (CS-802, section B) were added from the **existing BSCS degree plan** so the workflow could be demonstrated; every other course was already enrolled by all demo students. Course codes, titles and credits come from `DegreePlanCourse`; faculty are existing users; days/times/rooms were checked to be free. |
| **Terms** | There is no term table. A class carries a `semester` string ("Fall 2026"), which the catalogue and clash checks use. |
