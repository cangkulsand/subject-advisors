/**
 * Coordinator AI advice through OpenRouter (S4-P004-001). The model only words the ranking the rules already decided;
 * only subject facts and counts are sent, never a student identity. Any failure falls back to rules-written sentences.
 */
import { fallbackNote, type AdviceNote, type AdviceRanking, type AdviceSubject, type AdviceUnavailableReason } from '../../../../../packages/shared/src/forecasting/advice';

export interface AdviceAiInput {
  programmeCode: string; semesterLabel: string;
  subjects: Array<Omit<AdviceSubject, 'subjectId'>>;
}
export type AdviceWriterResult = { ok: true; model: string; summary: string; notes: Array<{ subjectCode: string; note: string }> }
  | { ok: false; reason: AdviceUnavailableReason };
export type AdviceWriter = (input: AdviceAiInput) => Promise<AdviceWriterResult>;

export const DEFAULT_ADVICE_MODELS = ['anthropic/claude-haiku-5.5', 'openai/gpt-6-luna'];
const ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';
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

const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['summary', 'notes'],
  properties: {
    summary: { type: 'string' },
    notes: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['subjectCode', 'note'], properties: { subjectCode: { type: 'string' }, note: { type: 'string' } } } },
  },
};

function parseAdvice(content: unknown): { summary: string; notes: Array<{ subjectCode: string; note: string }> } | null {
  if (typeof content !== 'string') return null;
  let value: unknown;
  try { value = JSON.parse(content); } catch { return null; }
  if (!value || typeof value !== 'object') return null;
  const { summary, notes } = value as Record<string, unknown>;
  if (typeof summary !== 'string' || !Array.isArray(notes)) return null;
  if (!notes.every(n => n && typeof n === 'object' && typeof (n as Record<string, unknown>).subjectCode === 'string' && typeof (n as Record<string, unknown>).note === 'string')) return null;
  return { summary, notes: notes as Array<{ subjectCode: string; note: string }> };
}

export function createOpenRouterAdviceWriter(opts: { apiKey: string | undefined; models?: string; fetch?: typeof fetch; timeoutMs?: number }): AdviceWriter {
  const models = (opts.models ?? '').split(',').map(m => m.trim()).filter(Boolean);
  const fetcher = opts.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  return async (input) => {
    if (!opts.apiKey) return { ok: false, reason: 'NO_KEY' };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 30_000);
    try {
      const response = await fetcher(ENDPOINT, {
        method: 'POST', signal: controller.signal,
        headers: { Authorization: `Bearer ${opts.apiKey}`, 'Content-Type': 'application/json', 'X-Title': 'Subject Advisors' },
        body: JSON.stringify({
          models: models.length ? models : DEFAULT_ADVICE_MODELS, max_tokens: 8000,
          messages: [{ role: 'system', content: ADVICE_SYSTEM_PROMPT }, { role: 'user', content: JSON.stringify(input) }],
          response_format: { type: 'json_schema', json_schema: { name: 'advice', strict: true, schema: SCHEMA } },
        }),
      });
      if (response.status === 402) return { ok: false, reason: 'NO_CREDIT' };
      if (!response.ok) return { ok: false, reason: 'ERROR' };
      const data = await response.json() as { model?: unknown; choices?: Array<{ finish_reason?: string; message?: { content?: unknown } }> };
      const choice = data.choices?.[0];
      if (choice?.finish_reason === 'content_filter') return { ok: false, reason: 'REFUSED' };
      if (choice?.finish_reason === 'length') return { ok: false, reason: 'INVALID' };
      const parsed = parseAdvice(choice?.message?.content);
      if (!parsed) return { ok: false, reason: 'INVALID' };
      return { ok: true, model: typeof data.model === 'string' ? data.model : (models[0] ?? DEFAULT_ADVICE_MODELS[0]!), ...parsed };
    } catch (error) {
      return { ok: false, reason: controller.signal.aborted || (error instanceof DOMException && error.name === 'AbortError') ? 'TIMEOUT' : 'ERROR' };
    } finally {
      clearTimeout(timer);
    }
  };
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

const numbersIn = (text: string) => text.match(/\d+/g) ?? [];
/** Every number the page shows for a subject; an AI sentence may quote only these (spec anti-goal, review). */
function subjectNumbers(s: AdviceSubject): string[] {
  return [s.eligible, s.nearGraduation, s.uncertain, s.classes, s.fillPercent, s.minimum, s.shortBy, s.creditHours]
    .filter((n): n is number => n !== null).map(String).concat(numbersIn(s.subjectCode));
}
const onlyAllowed = (text: string, allowed: ReadonlySet<string>) => numbersIn(text).every(n => allowed.has(String(Number(n))));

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
