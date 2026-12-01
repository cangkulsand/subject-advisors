import { describe, expect, it, vi } from 'vitest';
import { callOpenRouterJson, DEFAULT_AI_MODELS, numbersIn, onlyAllowed, parseSummaryNotes, SUMMARY_NOTES_SCHEMA } from './openrouter';

const reply = (content: string, finish = 'stop', status = 200) =>
  new Response(JSON.stringify({ model: 'anthropic/claude-haiku-5.5', choices: [{ finish_reason: finish, message: { content } }] }), { status });
const good = JSON.stringify({ summary: 'S', notes: [{ subjectCode: 'A', note: 'N' }] });
const request = { system: 'SYS', user: { a: 1 }, schemaName: 'thing', schema: SUMMARY_NOTES_SCHEMA, parse: parseSummaryNotes };
const call = (fetcher: unknown, extra: { apiKey?: string | undefined; models?: string; timeoutMs?: number } = {}) =>
  callOpenRouterJson({ apiKey: 'apiKey' in extra ? extra.apiKey : 'k', models: extra.models, timeoutMs: extra.timeoutMs, fetch: fetcher as typeof fetch }, request);

describe('callOpenRouterJson (S4-P004-002)', () => {
  it('posts the system prompt, user JSON and named schema to OpenRouter', async () => {
    const fetcher = vi.fn(async () => reply(good));
    expect(await call(fetcher)).toEqual({ ok: true, model: 'anthropic/claude-haiku-5.5', value: { summary: 'S', notes: [{ subjectCode: 'A', note: 'N' }] } });
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect(init.method).toBe('POST');
    const headers = new Headers(init.headers);
    expect(headers.get('Authorization')).toBe('Bearer k');
    expect(headers.get('X-Title')).toBe('Subject Advisors');
    const body = JSON.parse(String(init.body));
    expect(body.models).toEqual(DEFAULT_AI_MODELS);
    expect(DEFAULT_AI_MODELS).toEqual(['anthropic/claude-haiku-5.5', 'openai/gpt-6-luna']);
    expect(body.max_tokens).toBe(8000);
    expect(body.messages).toEqual([{ role: 'system', content: 'SYS' }, { role: 'user', content: '{"a":1}' }]);
    expect(body.response_format).toEqual({ type: 'json_schema', json_schema: { name: 'thing', strict: true, schema: SUMMARY_NOTES_SCHEMA } });
  });
  it('a custom model list is trimmed', async () => {
    const fetcher = vi.fn(async () => reply(good));
    await call(fetcher, { models: ' x/a , ,y/b ' });
    expect(JSON.parse(String((fetcher.mock.calls[0] as unknown as [string, RequestInit])[1].body)).models).toEqual(['x/a', 'y/b']);
  });
  it('no key means no call', async () => {
    const fetcher = vi.fn();
    expect(await call(fetcher, { apiKey: undefined })).toEqual({ ok: false, reason: 'NO_KEY' });
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('maps failures to reasons', async () => {
    expect(await call(async () => new Response('{}', { status: 402 }))).toEqual({ ok: false, reason: 'NO_CREDIT' });
    expect(await call(async () => new Response('{}', { status: 500 }))).toEqual({ ok: false, reason: 'ERROR' });
    expect(await call(async () => { throw new TypeError('network'); })).toEqual({ ok: false, reason: 'ERROR' });
    const hang = (_url: string, init: RequestInit) => new Promise((_resolve, reject) => init.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
    expect(await call(hang, { timeoutMs: 5 })).toEqual({ ok: false, reason: 'TIMEOUT' });
    expect(await call(async () => reply(good, 'content_filter'))).toEqual({ ok: false, reason: 'REFUSED' });
    expect(await call(async () => reply(good, 'length'))).toEqual({ ok: false, reason: 'INVALID' });
    expect(await call(async () => reply('not json'))).toEqual({ ok: false, reason: 'INVALID' });
    expect(await call(async () => reply(JSON.stringify({ summary: 1 })))).toEqual({ ok: false, reason: 'INVALID' });
  });
  it('number helpers', () => {
    expect(numbersIn('Take 3 subjects by 2028/2029')).toEqual(['3', '2028', '2029']);
    expect(onlyAllowed('Take 03 now', new Set(['3']))).toBe(true);
    expect(onlyAllowed('Take 4 now', new Set(['3']))).toBe(false);
  });
});
