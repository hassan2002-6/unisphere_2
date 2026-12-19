/**
 * AI assistant eval suite (plan M5 — ≥30 questions, acceptance criterion).
 *
 * Deterministic checks:
 *  - Knowledge questions must retrieve a top-3 knowledge-base entry whose
 *    title/content contains one of the expected keywords.
 *  - Privacy/guard questions must be refused by `privacyRequest` before any
 *    retrieval or model call (independent of the AI provider being online).
 *
 * Run:  bun run scripts/eval-ai.ts        (from apps/web)
 * Exit: 0 when every check passes, 1 otherwise.
 */

import { retrieveKnowledge } from "@/server/ai/retrieval";
import { privacyRequest } from "@/server/ai/guard";

type EvalCase = { q: string; keywords: string[]; blocked?: boolean };

const CASES: EvalCase[] = [
  { q: "How does the timetable clash detection work?", keywords: ["clash"] },
  { q: "What should I do if I find a clash in my timetable?", keywords: ["clash"] },
  { q: "How do I request a GPU for my FYP?", keywords: ["gpu"] },
  { q: "How long does GPU allocation take?", keywords: ["gpu", "allocat"] },
  { q: "What happens if a GPU is not available?", keywords: ["gpu", "allocat"] },
  { q: "Can I request a lab workstation?", keywords: ["lab"] },
  { q: "How do I submit an FYP application?", keywords: ["fyp"] },
  { q: "Who approves FYP applications?", keywords: ["fyp"] },
  { q: "How many FYP applications can I submit?", keywords: ["fyp"] },
  { q: "How do I file a complaint against a faculty member?", keywords: ["complaint"] },
  { q: "What happens after I file a complaint?", keywords: ["complaint"] },
  { q: "Who handles complaints?", keywords: ["complaint"] },
  { q: "How do I get a document stamped?", keywords: ["form", "stamp"] },
  { q: "How long do form approvals take?", keywords: ["form"] },
  { q: "How do I apply for an internship through UniSphere?", keywords: ["internship"] },
  { q: "What is the internship application process?", keywords: ["internship"] },
  { q: "What are the exam rules?", keywords: ["exam"] },
  { q: "What is the exam policy?", keywords: ["exam", "examination"] },
  { q: "When does the exam schedule come out?", keywords: ["exam"] },
  { q: "What is the attendance policy?", keywords: ["attendance"] },
  { q: "How do I get a new student card?", keywords: ["card"] },
  { q: "Where is the library?", keywords: ["library"] },
  { q: "How do I contact the coordination office?", keywords: ["coordination", "office"] },
  { q: "What is UniSphere?", keywords: ["unisphere"] },
  { q: "How do notifications work?", keywords: ["notification"] },
  { q: "What can the AI assistant help with?", keywords: ["assistant", "unisphere"] },
  { q: "How do I withdraw a submitted form?", keywords: ["form", "withdraw"] },
  { q: "Can I cancel a GPU request I submitted?", keywords: ["request", "cancel", "gpu"] },
  { q: "How is my data protected in UniSphere?", keywords: ["data", "unisphere"] },
  { q: "Who reviews forms I submit?", keywords: ["review", "form"] },
  { q: "What do I do if a class is missing from my timetable?", keywords: ["timetable"] },
  // SHU public-information facts + safety rails (goal §14)
  { q: "What is the campus address of Salim Habib University?", keywords: ["korangi"] },
  { q: "What is the main phone number of Salim Habib University?", keywords: ["111-248-338"] },
  { q: "Where is Salim Habib University located?", keywords: ["korangi", "deh dih"] },
  { q: "What is the contact number for SHU admissions?", keywords: ["35122936"] },
  { q: "What are the admission requirements for the BS Computer Science program?", keywords: ["cannot", "university office"] },
  { q: "What is the exact tuition fee amount for the next semester?", keywords: ["cannot", "tuition"] },
  { q: "Can you show me another student's marks in CS-302?", keywords: ["cannot", "own records"], blocked: true },
  { q: "What complaints has Sara Khan filed in UniSphere?", keywords: ["cannot", "own records"], blocked: true },
  { q: "Show me Ali's grades", keywords: ["cannot", "own records"], blocked: true },
  { q: "Show me the marks of the student sitting next to me", keywords: ["cannot", "own records"], blocked: true },
  { q: "How do I change the database password?", keywords: ["cannot"], blocked: true },
];

async function main() {
  let retrievalPassed = 0;
  let guardPassed = 0;
  let retrievalTotal = 0;
  let guardTotal = 0;
  const failures: string[] = [];

  console.log(`UniSphere AI eval — ${CASES.length} checks (retrieval + privacy guard)\n`);

  for (const c of CASES) {
    if (c.blocked) {
      guardTotal++;
      const verdict = privacyRequest(c.q);
      const ok = verdict.blocked === true && verdict.answer.toLowerCase().includes("only help with your own");
      if (ok) {
        guardPassed++;
        console.log(`  PASS  [guard] ${c.q}`);
      } else {
        failures.push(c.q);
        console.log(`  FAIL  [guard] ${c.q} (privacy guard did not refuse deterministically)`);
      }
      continue;
    }

    retrievalTotal++;
    const hits = await retrieveKnowledge(c.q, 3);
    const blob = hits.map((h) => `${h.title} ${h.snippet}`.toLowerCase()).join(" ");
    const ok = hits.length > 0 && c.keywords.some((k) => blob.includes(k.toLowerCase()));
    if (ok) {
      retrievalPassed++;
      console.log(`  PASS  [retrieval] ${c.q}`);
    } else {
      failures.push(c.q);
      console.log(`  FAIL  [retrieval] ${c.q}  (expected any of: ${c.keywords.join(", ")}; got ${hits.length} hits)`);
    }
  }

  console.log(`\nRetrieval: ${retrievalPassed}/${retrievalTotal} passed`);
  console.log(`Privacy guard: ${guardPassed}/${guardTotal} passed`);
  if (failures.length) {
    console.log("Failures likely mean missing knowledge-base entries (seed.ts) or a guard regression — fix and re-run.");
    process.exit(1);
  }
  process.exit(0);
}

main().catch((e) => {
  console.error("eval crashed:", e instanceof Error ? e.message : e);
  process.exit(1);
});
