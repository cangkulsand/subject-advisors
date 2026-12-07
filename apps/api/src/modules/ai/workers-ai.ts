/**
 * One Cloudflare Workers AI chat call through the Worker's `AI` binding, with a JSON schema. Same result shape as
 * callOpenRouterJson: any failure (no binding, daily free allowance used up, timeout, unreadable reply) maps to a reason,
 * so the caller falls back to its rules text.
 */
import type { AiUnavailableReason } from './openrouter';

/**
 * Free-plan model (not on Cloudflare's paid-only list). Chosen by a side-by-side test (2026-12-07) over glm-4.7-flash and
 * gemma-4-26b: with low reasoning it answered in 2-6 s with valid JSON and exact codes every time, at about 25-35 neurons
 * a call (roughly 300 calls in the 10,000 free neurons a day). GLM took 26-51 s; Gemma often ran out of tokens.
 */
export const DEFAULT_STUDENT_AI_MODEL = '@cf/openai/gpt-oss-120b';

export interface WorkersAiBinding { run(model: string, input: Record<string, unknown>): Promise<unknown> }
export interface WorkersAiOptions { ai?: WorkersAiBinding; model?: string; timeoutMs?: number }

/** Workers AI models answer as { response: string | object }, or OpenAI-style { choices: [{ message: { content } }] }. */
function replyText(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null;
  const { response, choices } = data as { response?: unknown; choices?: Array<{ message?: { content?: unknown } }> };
  const value = response ?? choices?.[0]?.message?.content;
  if (value && typeof value === 'object') return JSON.stringify(value);
  if (typeof value !== 'string') return null;
  // Some models wrap the JSON in prose or a code fence; keep the outermost object.
  const start = value.indexOf('{'), end = value.lastIndexOf('}');
  return start >= 0 && end > start ? value.slice(start, end + 1) : value;
}

export async function callWorkersAiJson<T>(options: WorkersAiOptions,
  request: { system: string; user: unknown; schemaName: string; schema: object; parse: (content: unknown) => T | null }):
  Promise<{ ok: true; model: string; value: T } | { ok: false; reason: AiUnavailableReason }> {
  if (!options.ai) return { ok: false, reason: 'NO_KEY' };
  const model = options.model?.trim() || DEFAULT_STUDENT_AI_MODEL;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<'TIMEOUT'>(resolve => { timer = setTimeout(() => resolve('TIMEOUT'), options.timeoutMs ?? 30_000); });
  try {
    const data = await Promise.race([options.ai.run(model, {
      messages: [{ role: 'system', content: request.system }, { role: 'user', content: JSON.stringify(request.user) }],
      response_format: { type: 'json_schema', json_schema: request.schema },
      max_tokens: 4000,
      // gpt-oss thinks before answering; low effort keeps it fast and cheap with no loss on this short task.
      ...(model.startsWith('@cf/openai/gpt-oss') ? { reasoning_effort: 'low' } : {}),
    }), timeout]);
    if (data === 'TIMEOUT') return { ok: false, reason: 'TIMEOUT' };
    const value = request.parse(replyText(data));
    return value === null ? { ok: false, reason: 'INVALID' } : { ok: true, model, value };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, reason: /\b4006\b|neurons|free allocation|quota/i.test(message) ? 'NO_CREDIT' : 'ERROR' };
  } finally {
    clearTimeout(timer);
  }
}
