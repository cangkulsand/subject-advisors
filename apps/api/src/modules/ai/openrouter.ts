/**
 * One OpenRouter chat call with a strict JSON schema (S4-P004-001, shared since S4-P004-002). Callers send only the facts
 * they decided; any failure maps to a reason so the caller can fall back to its rules text.
 */
export type AiUnavailableReason = 'NO_KEY' | 'TIMEOUT' | 'NO_CREDIT' | 'REFUSED' | 'INVALID' | 'ERROR';
export const DEFAULT_AI_MODELS = ['anthropic/claude-haiku-5.5', 'openai/gpt-6-luna'];
const ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';

export interface OpenRouterOptions { apiKey: string | undefined; models?: string; fetch?: typeof fetch; timeoutMs?: number }
export interface SummaryNotes { summary: string; notes: Array<{ subjectCode: string; note: string }> }

export const SUMMARY_NOTES_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['summary', 'notes'],
  properties: {
    summary: { type: 'string' },
    notes: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['subjectCode', 'note'], properties: { subjectCode: { type: 'string' }, note: { type: 'string' } } } },
  },
};

export function parseSummaryNotes(content: unknown): SummaryNotes | null {
  if (typeof content !== 'string') return null;
  let value: unknown;
  try { value = JSON.parse(content); } catch { return null; }
  if (!value || typeof value !== 'object') return null;
  const { summary, notes } = value as Record<string, unknown>;
  if (typeof summary !== 'string' || !Array.isArray(notes)) return null;
  if (!notes.every(n => n && typeof n === 'object' && typeof (n as Record<string, unknown>).subjectCode === 'string' && typeof (n as Record<string, unknown>).note === 'string')) return null;
  return { summary, notes: notes as SummaryNotes['notes'] };
}

export async function callOpenRouterJson<T>(options: OpenRouterOptions,
  request: { system: string; user: unknown; schemaName: string; schema: object; parse: (content: unknown) => T | null }):
  Promise<{ ok: true; model: string; value: T } | { ok: false; reason: AiUnavailableReason }> {
  if (!options.apiKey) return { ok: false, reason: 'NO_KEY' };
  const models = (options.models ?? '').split(',').map(m => m.trim()).filter(Boolean);
  const fetcher = options.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 30_000);
  try {
    const response = await fetcher(ENDPOINT, {
      method: 'POST', signal: controller.signal,
      headers: { Authorization: `Bearer ${options.apiKey}`, 'Content-Type': 'application/json', 'X-Title': 'Subject Advisors' },
      body: JSON.stringify({
        models: models.length ? models : DEFAULT_AI_MODELS, max_tokens: 8000,
        messages: [{ role: 'system', content: request.system }, { role: 'user', content: JSON.stringify(request.user) }],
        response_format: { type: 'json_schema', json_schema: { name: request.schemaName, strict: true, schema: request.schema } },
      }),
    });
    if (response.status === 402) return { ok: false, reason: 'NO_CREDIT' };
    if (!response.ok) return { ok: false, reason: 'ERROR' };
    const data = await response.json() as { model?: unknown; choices?: Array<{ finish_reason?: string; message?: { content?: unknown } }> };
    const choice = data.choices?.[0];
    if (choice?.finish_reason === 'content_filter') return { ok: false, reason: 'REFUSED' };
    if (choice?.finish_reason === 'length') return { ok: false, reason: 'INVALID' };
    const value = request.parse(choice?.message?.content);
    if (value === null) return { ok: false, reason: 'INVALID' };
    return { ok: true, model: typeof data.model === 'string' ? data.model : (models[0] ?? DEFAULT_AI_MODELS[0]!), value };
  } catch (error) {
    return { ok: false, reason: controller.signal.aborted || (error instanceof DOMException && error.name === 'AbortError') ? 'TIMEOUT' : 'ERROR' };
  } finally {
    clearTimeout(timer);
  }
}

export const numbersIn = (text: string): string[] => text.match(/\d+/g) ?? [];
/** True when every number in the text is one of the allowed ones (leading zeros ignored). */
export const onlyAllowed = (text: string, allowed: ReadonlySet<string>): boolean => numbersIn(text).every(n => allowed.has(String(Number(n))));
