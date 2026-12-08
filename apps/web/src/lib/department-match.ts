/**
 * Department matching for academic scope queries.
 *
 * The database stores a course section's `department` as a short code
 * (`CS`, `SE`, …) in some records and as the full department name
 * (`Computer Science`) in others — the seed, the admin import and the
 * department manager all wrote slightly different shapes. A student record
 * carries the full name (`Computer Science`).
 *
 * Comparing those strings directly left every student's timetable and exam
 * page empty ("No classes scheduled"), because no section ever matched. This
 * module is the single place that decides whether two department strings refer
 * to the same department, so timetable and exam scope agree.
 */

const DEPARTMENT_CODES: Record<string, string[]> = {
  cs: ["cs", "computer science", "computer sciences", "bscs"],
  se: ["se", "software engineering", "bsse"],
  ai: ["ai", "artificial intelligence", "bsai"],
  cy: ["cy", "cyber security", "bscy"],
  bba: ["bba", "business administration", "management science", "bsms", "management sciences"],
  phm: ["phm", "pharmd", "doctor of pharmacy", "pharmacy"],
  ee: ["ee", "electrical engineering"],
  bba_hons: ["bba (hons)"],
};

const normalize = (value: string | null | undefined) => (value ?? "").trim().toLowerCase().replace(/\s+/g, " ");

const titleCase = (value: string) =>
  value
    .split(" ")
    .map((word) => (word.length > 0 ? word[0].toUpperCase() + word.slice(1) : word))
    .join(" ");

/**
 * Every stored spelling that should match the given department value.
 *
 * Prisma's `in` filter is case-SENSITIVE (`{ department: { in: ["cs"] } }` does
 * not match the stored "CS"), so each alias is emitted in the casings the data
 * actually uses: as written, lowercase, and Title Case (plus the uppercase short
 * code). This is what makes a student's department name match course sections
 * stored as a code.
 */
export function departmentAliases(value: string | null | undefined): string[] {
  const key = normalize(value);
  if (!key) return [];
  const base = new Set<string>([key]);
  for (const group of Object.values(DEPARTMENT_CODES)) {
    if (group.includes(key)) for (const member of group) base.add(member);
  }
  const aliases = new Set<string>();
  for (const alias of base) {
    aliases.add(alias);
    aliases.add(alias.toLowerCase());
    aliases.add(titleCase(alias));
    if (alias.length <= 3) aliases.add(alias.toUpperCase());
  }
  return [...aliases];
}

/** True when two department strings refer to the same department. */
export function sameDepartment(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = departmentAliases(a);
  const right = departmentAliases(b);
  if (left.length === 0 || right.length === 0) return false;
  return left.some((value) => right.includes(value));
}

/**
 * Prisma `where` fragment matching any spelling of the department. Returns an
 * impossible condition for an unknown department so the caller never widens the
 * result set by accident (an empty object would match everything).
 */
export function departmentWhere(department: string | null | undefined): { department: { in: string[] } } {
  const aliases = departmentAliases(department);
  return { department: { in: aliases.length > 0 ? aliases : ["__no_such_department__"] } };
}
