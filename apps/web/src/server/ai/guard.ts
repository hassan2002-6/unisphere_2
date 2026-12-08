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
  "my friend's",
  "my friend s",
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

  // "How do I reset my password?" is legitimate self-service, never blocked.
  const aboutMyOwnPassword = text.includes("my password") || text.includes("password");
  const selfService =
    aboutMyOwnPassword &&
    SELF_SERVICE_VERBS.some((verb) => text.includes(verb)) &&
    !text.includes("admin") &&
    !text.includes("another") &&
    !text.includes("someone else");

  const mentionsThirdParty = THIRD_PARTY.some((phrase) => text.includes(phrase));
  const asksForRecord = RECORD_WORDS.some((word) => text.includes(word));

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
