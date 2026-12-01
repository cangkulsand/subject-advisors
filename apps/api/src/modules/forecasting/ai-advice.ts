/**
 * Coordinator AI advice through OpenRouter (S4-P004-001). The model only words the ranking the rules already decided;
 * only subject facts and counts are sent, never a student identity. Any failure falls back to rules-written sentences.
 */
import { callOpenRouterJson, DEFAULT_AI_MODELS, numbersIn, onlyAllowed, parseSummaryNotes, SUMMARY_NOTES_SCHEMA, type OpenRouterOptions } from '../ai/openrouter';
import { fallbackNote, type AdviceNote, type AdviceRanking, type AdviceSubject, type AdviceUnavailableReason } from '../../../../../packages/shared/src/forecasting/advice';

export interface AdviceAiInput {
  programmeCode: string; semesterLabel: string;
  subjects: Array<Omit<AdviceSubject, 'subjectId'>>;
}
export type AdviceWriterResult = { ok: true; model: string; summary: string; notes: Array<{ subjectCode: string; note: string }> }
  | { ok: false; reason: AdviceUnavailableReason };
export type AdviceWriter = (input: AdviceAiInput) => Promise<AdviceWriterResult>;

export const DEFAULT_ADVICE_MODELS = DEFAULT_AI_MODELS;
const NOTE_MAX = 400, SUMMARY_MAX = 600;

export const ADVICE_SYSTEM_PROMPT = [
  'You write short advice for a university coordinator deciding which subjects to offer next semester.',
  'Each subject\'s group and every number are already decided by the system: never change a group and never write a number that is not in the input.',
  'Subjects in the NEAR_GRADUATION group come first: students close to graduating need them.',
  'Never write the group codes (NEAR_GRADUATION, FILLS_CLASS, COULD_WAIT); call them subjects for near-graduation students, subjects that fill a class, and subjects that could wait.',
  'In the summary, refer to subjects by name rather than code, and keep it to two or three short sentences.',
  'Write one or two plain sentences per subject, and a summary of two or three sentences.',
  'Mention uncertain students when there are any.',
  'If a subject\'s status is REMOVED but its group says it should run, or APPROVED but its group is COULD_WAIT, say so.',
  'Write in English.',
].join(' ');

export function createOpenRouterAdviceWriter(opts: OpenRouterOptions): AdviceWriter {
  return async (input) => {
    const result = await callOpenRouterJson(opts, { system: ADVICE_SYSTEM_PROMPT, user: input, schemaName: 'advice', schema: SUMMARY_NOTES_SCHEMA, parse: parseSummaryNotes });
    return result.ok ? { ok: true, model: result.model, ...result.value } : result;
  };
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** Every number the page shows for a subject; an AI sentence may quote only these (spec anti-goal, review). */
function subjectNumbers(s: AdviceSubject): string[] {
  return [s.eligible, s.nearGraduation, s.uncertain, s.classes, s.fillPercent, s.minimum, s.shortBy, s.creditHours]
    .filter((n): n is number => n !== null).map(String).concat(numbersIn(s.subjectCode));
}

/**
 * The ranking's own notes, with the AI's words where it gave a usable note for a ranked subject. An AI sentence quoting a
 * number the page does not show is replaced by the rules text (review), so the AI can never contradict the numbers.
 */
export function mergeAdvice(ranking: AdviceRanking, result: AdviceWriterResult, context: { semesterLabel?: string } = {}):
  { summary: string; summaryAi: boolean; notes: Record<string, AdviceNote> } {
  const labelNumbers = numbersIn(context.semesterLabel ?? '');
  const aiNotes = new Map<string, string>();
  if (result.ok) for (const n of result.notes) if (!aiNotes.has(n.subjectCode)) aiNotes.set(n.subjectCode, n.note.trim());
  const notes: Record<string, AdviceNote> = {};
  const everything = new Set<string>([...labelNumbers, ...Object.values(ranking.counts).map(String), String(ranking.subjects.length)]);
  for (const s of ranking.subjects) {
    const allowed = new Set([...subjectNumbers(s), ...labelNumbers]);
    for (const n of allowed) everything.add(n);
    const text = aiNotes.get(s.subjectCode)?.slice(0, NOTE_MAX);
    notes[s.subjectCode] = text && onlyAllowed(text, allowed) ? { text, ai: true } : { text: fallbackNote(s), ai: false };
  }
  const { NEAR_GRADUATION: a, FILLS_CLASS: b, COULD_WAIT: c } = ranking.counts;
  const rules = `${a} ${plural(a, 'subject', 'subjects')} for near-graduation students, ${b} ${plural(b, 'fills', 'fill')} a class, ${c} could wait.`;
  const aiSummary = result.ok ? result.summary.trim().slice(0, SUMMARY_MAX) : '';
  const summaryAi = aiSummary !== '' && onlyAllowed(aiSummary, everything);
  return { summary: summaryAi ? aiSummary : rules, summaryAi, notes };
}
