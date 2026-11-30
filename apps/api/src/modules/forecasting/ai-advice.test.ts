import { describe, expect, it, vi } from 'vitest';
import { ADVICE_SYSTEM_PROMPT, createOpenRouterAdviceWriter, mergeAdvice, type AdviceAiInput } from './ai-advice';
import type { AdviceRanking, AdviceSubject } from '../../../../../packages/shared/src/forecasting/advice';

const subject = (code: string, group: AdviceSubject['group'], extra: Partial<AdviceSubject> = {}): AdviceSubject => ({
  subjectId: 1, subjectCode: code, subjectName: 'Subject ' + code, creditHours: 3, classType: 'LECTURE', group, status: 'PENDING',
  eligible: 18, nearGraduation: group === 'NEAR_GRADUATION' ? 4 : 0, uncertain: 0, classes: 1, fillPercent: 40, reachesBreakEven: false,
  minimum: 15, shortBy: group === 'COULD_WAIT' ? 6 : null, capacityMissing: false, normalMaximum: 45, belowMinimum: group === 'COULD_WAIT', ...extra,
});
const ranking: AdviceRanking = { subjects: [subject('A', 'NEAR_GRADUATION'), subject('D', 'COULD_WAIT', { eligible: 9 })], counts: { NEAR_GRADUATION: 1, FILLS_CLASS: 0, COULD_WAIT: 1 } };
const input: AdviceAiInput = { programmeCode: 'ECJH', semesterLabel: '2026/2027 – Semester 2', subjects: ranking.subjects.map(s => { const rest: Partial<AdviceSubject> = { ...s }; delete rest.subjectId; return rest as Omit<AdviceSubject, 'subjectId'>; }) };
const reply = (content: string, finish = 'stop', status = 200) => new Response(JSON.stringify({ model: 'anthropic/claude-haiku-5.5', choices: [{ finish_reason: finish, message: { content } }] }), { status });
const good = JSON.stringify({ summary: 'S', notes: [{ subjectCode: 'A', note: 'N' }] });

describe('OpenRouter advice writer (S4-P004-001)', () => {
  it('sends the ranking without student identities to OpenRouter', async () => {
    const fetcher = vi.fn(async () => reply(good));
    const result = await createOpenRouterAdviceWriter({ apiKey: 'k', fetch: fetcher as unknown as typeof fetch })(input);
    expect(result).toEqual({ ok: true, model: 'anthropic/claude-haiku-5.5', summary: 'S', notes: [{ subjectCode: 'A', note: 'N' }] });
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect(init.method).toBe('POST');
    const headers = new Headers(init.headers);
    expect(headers.get('Authorization')).toBe('Bearer k');
    expect(headers.get('X-Title')).toBe('Subject Advisors');
    const body = JSON.parse(String(init.body));
    expect(body.models).toEqual(['anthropic/claude-haiku-5.5', 'openai/gpt-6-luna']);
    expect(body.max_tokens).toBe(8000);
    expect(body.response_format).toMatchObject({ type: 'json_schema', json_schema: { name: 'advice', strict: true } });
    const sent = JSON.parse(body.messages[1].content);
    expect(Object.keys(sent).sort()).toEqual(['programmeCode', 'semesterLabel', 'subjects']);
    for (const s of sent.subjects) expect(s).not.toHaveProperty('subjectId');
    expect(body.messages[1].content).not.toMatch(/matric|email|studentId/i);
  });
  it('the prompt asks for plain group names, not the codes (UX)', () => {
    expect(ADVICE_SYSTEM_PROMPT).toMatch(/never write the group codes/i);
    expect(ADVICE_SYSTEM_PROMPT).toContain('subjects for near-graduation students');
  });
  it('no key means no call', async () => {
    const fetcher = vi.fn();
    expect(await createOpenRouterAdviceWriter({ apiKey: undefined, fetch: fetcher as unknown as typeof fetch })(input)).toEqual({ ok: false, reason: 'NO_KEY' });
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('maps failures to reasons', async () => {
    const run = (fetcher: unknown, timeoutMs?: number) => createOpenRouterAdviceWriter({ apiKey: 'k', fetch: fetcher as typeof fetch, timeoutMs })(input);
    expect(await run(async () => new Response('{}', { status: 402 }))).toEqual({ ok: false, reason: 'NO_CREDIT' });
    expect(await run(async () => new Response('{}', { status: 500 }))).toEqual({ ok: false, reason: 'ERROR' });
    expect(await run(async () => { throw new TypeError('network'); })).toEqual({ ok: false, reason: 'ERROR' });
    const hang = (_url: string, init: RequestInit) => new Promise((_resolve, reject) => init.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
    expect(await run(hang, 5)).toEqual({ ok: false, reason: 'TIMEOUT' });
    expect(await run(async () => reply(good, 'content_filter'))).toEqual({ ok: false, reason: 'REFUSED' });
    expect(await run(async () => reply(good, 'length'))).toEqual({ ok: false, reason: 'INVALID' });
    expect(await run(async () => reply('not json'))).toEqual({ ok: false, reason: 'INVALID' });
    expect(await run(async () => reply(JSON.stringify({ summary: 1 })))).toEqual({ ok: false, reason: 'INVALID' });
  });
  it('a custom AI_ADVICE_MODELS list is used', async () => {
    const fetcher = vi.fn(async () => reply(good));
    await createOpenRouterAdviceWriter({ apiKey: 'k', models: ' x/a , ,y/b ', fetch: fetcher as unknown as typeof fetch })(input);
    expect(JSON.parse(String((fetcher.mock.calls[0] as unknown as [string, RequestInit])[1].body)).models).toEqual(['x/a', 'y/b']);
  });
  it('an AI note or summary with a number not on the page falls back to the rules text (review)', () => {
    const merged = mergeAdvice(ranking, { ok: true, model: 'm', summary: '5 subjects need you.', notes: [
      { subjectCode: 'A', note: 'Approve: 5 students close to graduating need it.' },
      { subjectCode: 'D', note: 'Only 9 eligible, 6 short of 15 for Semester 2.' },
    ] }, { semesterLabel: '2026/2027 – Semester 2' });
    expect(merged.notes.A).toEqual({ text: '4 near-graduation students need this subject; 18 eligible in total.', ai: false });
    expect(merged.notes.D).toEqual({ text: 'Only 9 eligible, 6 short of 15 for Semester 2.', ai: true });
    expect(merged).toMatchObject({ summary: '1 subject for near-graduation students, 0 fill a class, 1 could wait.', summaryAi: false });
    expect(mergeAdvice(ranking, { ok: true, model: 'm', summary: '4 students near graduation need Subject A.', notes: [] })).toMatchObject({ summaryAi: true });
  });
  it('a rules-written summary is never marked as AI (review)', () => {
    expect(mergeAdvice(ranking, { ok: true, model: 'm', summary: '  ', notes: [] }).summaryAi).toBe(false);
    expect(mergeAdvice(ranking, { ok: false, reason: 'ERROR' }).summaryAi).toBe(false);
  });
  it('merges AI notes safely', () => {
    const merged = mergeAdvice(ranking, { ok: true, model: 'm', summary: ' Sum ', notes: [{ subjectCode: 'A', note: 'first' }, { subjectCode: 'A', note: 'second' }, { subjectCode: 'Z', note: 'ghost' }, { subjectCode: 'D', note: '  ' }] });
    expect(merged.summary).toBe('Sum');
    expect(merged.notes.A).toEqual({ text: 'first', ai: true });
    expect(merged.notes.D).toEqual({ text: '9 eligible students, 6 short of the minimum of 15.', ai: false });
    expect(merged.notes).not.toHaveProperty('Z');
    expect(mergeAdvice(ranking, { ok: true, model: 'm', summary: 'S', notes: [{ subjectCode: 'A', note: 'x'.repeat(500) }] }).notes.A?.text).toHaveLength(400);
    expect(mergeAdvice(ranking, { ok: false, reason: 'NO_CREDIT' }).summary).toBe('1 subject for near-graduation students, 0 fill a class, 1 could wait.');
  });
});
