/**
 * Timetable scope rules (§19-10) — pure functions, shared by the service
 * (authoritative) and unit tests.
 *
 * Who may manage which section:
 *  - ADMIN — the whole timetable.
 *  - The coordination office (department “Examinations & Coordination”) — the
 *    university-wide timetable authority, so the whole timetable too.
 *  - A COORDINATOR with a teaching department — only sections in their own
 *    department, plus every section explicitly assigned to them
 *    (CourseClass.coordinatorId).
 *  - Any other role — nothing (the caller still needs `timetable.manage`).
 */

export const COORDINATION_OFFICE_DEPARTMENT = "Examinations & Coordination";

export type ScopeUser = { id: string; role: string; department?: string | null };
export type ScopedClass = { department: string; coordinatorId: string | null };

const dept = (value: string | null | undefined) => (value ?? "").trim().toLowerCase();

export function isCoordinationOffice(user: ScopeUser): boolean {
  return user.role === "COORDINATOR" && dept(user.department) === dept(COORDINATION_OFFICE_DEPARTMENT);
}

/** Admin or the coordination office: may manage every section. */
export function hasWideTimetableScope(user: ScopeUser): boolean {
  return user.role === "ADMIN" || isCoordinationOffice(user);
}

/** May this user manage (edit slots of, reassign, delete) this section? */
export function mayManageClass(user: ScopeUser, cls: ScopedClass): boolean {
  if (hasWideTimetableScope(user)) return true;
  if (user.role !== "COORDINATOR") return false;
  if (cls.coordinatorId && cls.coordinatorId === user.id) return true;
  const own = dept(user.department);
  return own.length > 0 && own === dept(cls.department);
}

/** May this user create a NEW section in `department`? */
export function mayCreateClassIn(user: ScopeUser, department: string): boolean {
  if (hasWideTimetableScope(user)) return true;
  if (user.role !== "COORDINATOR") return false;
  const own = dept(user.department);
  return own.length > 0 && own === dept(department);
}

/** May this user (re)assign a section's accountable coordinator? */
export function mayAssignCoordinator(user: ScopeUser): boolean {
  return hasWideTimetableScope(user);
}

/** One-line explanation for the timetable screen. */
export function scopeDescription(user: ScopeUser): string {
  if (user.role === "ADMIN") return "Administrator — you manage every department's timetable.";
  if (isCoordinationOffice(user)) {
    return `Coordination office (${COORDINATION_OFFICE_DEPARTMENT}) — university-wide timetable scope.`;
  }
  if (user.role === "COORDINATOR") {
    const own = (user.department ?? "").trim();
    return own
      ? `Scoped to the ${own} timetable — sections in other departments are read-only for you.`
      : "No department set on your account — ask an administrator to configure your scope.";
  }
  return "Read-only view.";
}
