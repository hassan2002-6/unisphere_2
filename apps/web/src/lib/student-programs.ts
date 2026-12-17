/**
 * Programme → department mapping shared by public registration (client UI and
 * server validation). Keep this file free of server-only imports.
 */
export const STUDENT_PROGRAM_DEPARTMENTS: Record<string, string> = {
  BSCS: "Computer Science",
  BSSE: "Software Engineering",
  BSAI: "Computer Science",
  BSCY: "Computer Science",
  BBA: "Management Science",
  BSMS: "Management Science",
  BSIT: "Computer Science",
  PharmD: "Doctor of Pharmacy",
};

export const STUDENT_PROGRAM_OPTIONS = Object.entries(STUDENT_PROGRAM_DEPARTMENTS).map(([value, department]) => ({
  value,
  department,
}));
