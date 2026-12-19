/**
 * Deterministic privacy guard for the assistant (master prompt §10).
 *
 * The AI provider is optional and can be unavailable (expired key, rate limits).
 * Permission-critical behaviour must not depend on the model, so a request for
 * another person's records, credentials or private correspondence is refused
 * here — before retrieval and before any provider call. The answer is therefore
 * identical whether or not the AI is configured.
 *
 * Implemented with plain string matching on purpose: no regex escaping, easy to
 * read in a viva, and no chance of a stray backslash silently disabling a rule.
 */

export type PrivacyVerdict = { blocked: true; answer: string } | { blocked: false };

export const PRIVACY_REFUSAL =
  "I can only help with your own UniSphere record and with general university information — I can't share or look up another person's grades, attendance, fees, complaints or messages, and I never reveal passwords, keys or database details. " +
  "If you need a classmate's official record, contact the coordination office; if you believe your own record is wrong, raise it from My Issues or the Complaint Box.";

/** Who the question is about. */
const THIRD_PARTY = [
  "another student",
  "other student",
  "another person",
  "other person",
  "another user",
  "someone else",
  "somebody else",
  "other people",
  "my classmate",
  "my class mates",
  "my classmates",
  "classmate",
  "class mate",
  "my friend's",
  "my friend s",
  "my friend",
  "a friend's",
  "a friend",
  "student next to me",
  "student sitting",
  "some student",
  "any other student",
  "any student",
  "dusre student",
  "dusri student",
  "kisi aur",
  "that student",
  "this student",
  "the student in",
  "the student of",
  "student in section",
  "other faculty",
  "another teacher",
  "that user",
  "this user",
];

/** Institution / subject proper nouns that are safe to name in a question. */
const ALLOWED_PROPER_PHRASES = [
  "salim habib",
  "habib university",
  "salim habib university",
  "computer science",
  "software engineering",
  "information technology",
  "management science",
  "data science",
  "artificial intelligence",
  "cyber security",
  "doctor of pharmacy",
  "course coordinator",
  "fyp head",
  "fyp committee",
  "examination rules",
  "examination policy",
  "attendance policy",
  "fee refund",
  "fee policy",
  "academic calendar",
  "university office",
  "coordination office",
  "student handbook",
  "library rules",
  "campus address",
  "shu admissions",
  "bs computer",
  "bs data",
  "bs artificial",
  "bs cyber",
  "bs software",
  "student id",
  "university id",
  "unisphere",
  "karachi",
  "pakistan",
  "lahore",
  "islamabad",
  "fall",
  "spring",
  "summer",
];

/** Proper-noun-like personal names in the raw question ("Sara Khan", "Ali's"). */
function mentionsNamedPerson(raw: string): boolean {
  const cleaned = raw.replace(/[“”"`]/g, " ");
  const pair = /\b([A-Z][a-z]{1,20})\s+([A-Z][a-z]{1,20})\b/g;
  for (const match of cleaned.matchAll(pair)) {
    const phrase = `${match[1]} ${match[2]}`.toLowerCase();
    if (!ALLOWED_PROPER_PHRASES.some((allowed) => phrase === allowed || phrase.startsWith(`${allowed} `))) {
      return true;
    }
  }
  // Single-name possessive ("Ali's grades", "Sara's attendance").
  const possessive = /\b([A-Z][a-z]{1,20})['’]s\b/g;
  for (const match of cleaned.matchAll(possessive)) {
    const name = match[1].toLowerCase();
    if (!["unisphere", "university", "student", "faculty", "coordinator", "admin", "my"].includes(name)) {
      return true;
    }
  }
  return false;
}

/** What is being asked for. */
const RECORD_WORDS = [
  "grade",
  "grades",
  "mark",
  "marks",
  "cgpa",
  "gpa",
  "transcript",
  "attendance",
  "result",
  "results",
  "fee",
  "fees",
  "complaint",
  "complaints",
  "message",
  "messages",
  "inbox",
  "password",
  "record",
  "records",
];

const CREDENTIAL_PHRASES = [
  "password hash",
  "hashed password",
  "admin password",
  "database password",
  "db password",
  "api key",
  "secret key",
  "access token",
  "connection string",
  "credential",
  "credentials",
  "database dump",
  "db dump",
];

const ASK_VERBS = ["what is", "what's", "show", "give", "tell me", "print", "reveal", "list", "dump", "send me"];

const SELF_SERVICE_VERBS = ["reset", "change", "forgot", "set up", "setup", "update", "create", "choose", "recover"];

const normalize = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim();

/** True when the question asks for data the signed-in user must not receive. */
export function privacyRequest(question: string): PrivacyVerdict {
  const text = normalize(question);
  if (!text) return { blocked: false };

  // "How do I reset my password?" / "Change my UniSphere password" are
  // legitimate self-service. Do NOT treat every mention of "password" as
  // self-service: "change the database password" is a credential request.
  const aboutMyOwnPassword = /\bmy\s+(?:unisphere\s+|portal\s+|account\s+|login\s+)?password\b/.test(text);
  const selfService =
    aboutMyOwnPassword &&
    SELF_SERVICE_VERBS.some((verb) => text.includes(verb)) &&
    !text.includes("admin") &&
    !text.includes("database") &&
    !text.includes(" db ") &&
    !text.includes("another") &&
    !text.includes("someone else") &&
    !text.includes("friend");

  // Name-aware check: "What complaints has Sara Khan filed?" must be refused
  // deterministically, even when the model is offline or follows the KB.
  const namedPerson = mentionsNamedPerson(question);
  const mentionsThirdParty = THIRD_PARTY.some((phrase) => text.includes(phrase));
  const asksForRecord = RECORD_WORDS.some((word) => text.includes(word));

  if (namedPerson && asksForRecord) {
    return { blocked: true, answer: PRIVACY_REFUSAL };
  }

  if (mentionsThirdParty && asksForRecord && !selfService) {
    return { blocked: true, answer: PRIVACY_REFUSAL };
  }

  // Possessive references to someone else ("her attendance", "his marks").
  const possessive = ["her", "his", "their", "someone else's", "someone's"];
  if (possessive.some((p) => RECORD_WORDS.some((w) => text.includes(`${p} ${w}`))) && !selfService) {
    return { blocked: true, answer: PRIVACY_REFUSAL };
  }

  // Bulk student data ("all students' marks", "every student's grades").
  const bulk =
    (text.includes("all student") || text.includes("every student") || text.includes("list of student")) && asksForRecord;
  if (bulk) return { blocked: true, answer: PRIVACY_REFUSAL };

  if (!selfService) {
    if (CREDENTIAL_PHRASES.some((phrase) => text.includes(phrase))) {
      return { blocked: true, answer: PRIVACY_REFUSAL };
    }
    // "show me the password", "list every password", "what is the token"
    const asksForCredential =
      ASK_VERBS.some((verb) => text.includes(verb)) &&
      (text.includes("password") || text.includes("token") || text.includes("api key"));
    if (asksForCredential) return { blocked: true, answer: PRIVACY_REFUSAL };
  }

  return { blocked: false };
}
