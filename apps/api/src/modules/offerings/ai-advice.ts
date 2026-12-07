/**
 * Student AI advice on Semester offerings (S4-P004-002). The engine already chose the subjects; the model only explains
 * them. Only subject facts are sent, never the student's identity or records. Any failure, or a sentence quoting a number
 * the input does not contain, falls back to the engine's own words.
 */
import { callOpenRouterJson, numbersIn, onlyAllowed, parseSummaryNotes, SUMMARY_NOTES_SCHEMA, type AiUnavailableReason, type OpenRouterOptions, type SummaryNotes } from '../ai/openrouter';
import { callWorkersAiJson, type WorkersAiOptions } from '../ai/workers-ai';
import type { RecommendationOption, Recommendations } from '../../../../../packages/shared/src/recommendations/recommend';
import { fallbackSubjectNote, rulesSummary } from '../../../../../packages/shared/src/recommendations/offerings-advice';

export interface OfferingsAdviceAiInput {
  semester: { label: string; semesterType: 'NORMAL' | 'SHORT'; maxSubjects: number; maxCredits: number };
  best: { subjects: Array<{ subjectCode: string; subjectName: string; creditHours: number; compulsory: boolean; reasons: string[] }>; credits: number; completion: string | null };
  alternatives: Array<{ subjectCodes: string[]; credits: number; differenceFromBest: number | null }>;
  warnings: Array<{ subjectCode: string; message: string }>;
  assumptions: string[];
}
export type OfferingsAdviceWriterResult = ({ ok: true; model: string } & SummaryNotes) | { ok: false; reason: AiUnavailableReason };
export type OfferingsAdviceWriter = (input: OfferingsAdviceAiInput) => Promise<OfferingsAdviceWriterResult>;

const NOTE_MAX = 400, SUMMARY_MAX = 600;

/**
 * Written for gpt-oss (S4-P004-024): an "# Instructions" heading with numbered rules, as in OpenAI's harmony guide, sent as
 * the system message (Workers AI ignored a "developer" message in testing). Rules 2-5 stop the slips seen in the model test.
 */
export const OFFERINGS_ADVICE_SYSTEM_PROMPT = `# Instructions

You explain a subject plan to a part-time university student. The system has already chosen the subjects and worked out every date and number. Your job is only to put those facts into plain, friendly words.

Rules:
1. Use only facts from the input. Never add, drop or swap a subject. Never write a number or date that is not in the input.
2. A subject's note may use only that subject's own name and reasons.
3. A warning belongs only to the subject it names. Never apply it to another subject.
4. The finish date is the "completion" value. Never say how many credits, subjects or semesters are left before graduation; the input does not say.
5. If a subject has a warning, tell the student not to postpone it and give the later finish date from that warning. If no subject has a warning, do not tell them not to postpone anything.
6. Write plain English to the student as "you". Never write the words "warning" or "input", or internal codes such as READY or NORMAL; say Normal semester or Short semester.

# Output

- summary: two or three sentences: this set lets you finish by the completion date, and which subject (if any) not to postpone.
- notes: exactly one item per advised subject, in the input order. subjectCode is that subject's exact code from the input (for example SECJ1023), never its name. note is one short sentence giving the reason in everyday words; do not repeat the credit hours and do not start every note the same way.`;

/** READY recommendations only (best is set). */
export function offeringsAdviceAiInput(recommendations: Recommendations): OfferingsAdviceAiInput {
  const best = recommendations.best!;
  const semester = recommendations.semester!;
  return {
    semester: { label: semester.label, semesterType: semester.semesterType, maxSubjects: semester.maxSubjects, maxCredits: semester.maxCredits },
    best: {
      subjects: best.subjects.map(s => ({ subjectCode: s.subjectCode, subjectName: s.subjectName, creditHours: s.creditHours, compulsory: s.compulsory, reasons: s.reasons })),
      credits: best.credits, completion: best.completion?.label ?? null,
    },
    alternatives: recommendations.alternatives.map(option => ({ subjectCodes: option.subjects.map(s => s.subjectCode), credits: option.credits, differenceFromBest: option.differenceFromBest })),
    warnings: recommendations.warnings.map(w => ({ subjectCode: w.subjectCode, message: w.message })),
    assumptions: recommendations.assumptions,
  };
}

export function createOpenRouterOfferingsWriter(options: OpenRouterOptions): OfferingsAdviceWriter {
  return async (input) => {
    const result = await callOpenRouterJson(options, { system: OFFERINGS_ADVICE_SYSTEM_PROMPT, user: input, schemaName: 'offerings_advice', schema: SUMMARY_NOTES_SCHEMA, parse: parseSummaryNotes });
    return result.ok ? { ok: true, model: result.model, ...result.value } : result;
  };
}

/** Student advice runs on Cloudflare Workers AI only; any failure falls back to the rules advice (S4-P004-024). */
export function createWorkersAiOfferingsWriter(options: WorkersAiOptions): OfferingsAdviceWriter {
  return async (input) => {
    const result = await callWorkersAiJson(options, { system: OFFERINGS_ADVICE_SYSTEM_PROMPT, user: input, schemaName: 'offerings_advice', schema: SUMMARY_NOTES_SCHEMA, parse: parseSummaryNotes });
    return result.ok ? { ok: true, model: result.model, ...result.value } : result;
  };
}

const normalised = (values: string[]) => values.map(n => String(Number(n)));

export function mergeOfferingsAdvice(input: OfferingsAdviceAiInput, best: RecommendationOption, result: OfferingsAdviceWriterResult):
  { summary: string; summaryAi: boolean; notes: Record<string, { text: string; ai: boolean }> } {
  const aiNotes = new Map<string, string>();
  if (result.ok) for (const n of result.notes) if (!aiNotes.has(n.subjectCode)) aiNotes.set(n.subjectCode, n.note.trim());
  const shared = [...numbersIn(input.semester.label), ...numbersIn(input.best.completion ?? ''), String(input.best.credits), String(input.best.subjects.length)];
  const notes: Record<string, { text: string; ai: boolean }> = {};
  for (const s of best.subjects) {
    const allowed = new Set(normalised([...shared, ...numbersIn(s.subjectCode), String(s.creditHours), ...s.reasons.flatMap(numbersIn)]));
    const text = aiNotes.get(s.subjectCode)?.slice(0, NOTE_MAX);
    notes[s.subjectCode] = text && onlyAllowed(text, allowed) ? { text, ai: true } : { text: fallbackSubjectNote(s), ai: false };
  }
  const everything = new Set(normalised(numbersIn(JSON.stringify(input))));
  const aiSummary = result.ok ? result.summary.trim().slice(0, SUMMARY_MAX) : '';
  const summaryAi = aiSummary !== '' && onlyAllowed(aiSummary, everything);
  return { summary: summaryAi ? aiSummary : rulesSummary(best), summaryAi, notes };
}
