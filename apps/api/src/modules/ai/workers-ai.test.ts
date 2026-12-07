import { describe, expect, it, vi } from 'vitest';
import { callWorkersAiJson, DEFAULT_STUDENT_AI_MODEL, type WorkersAiBinding } from './workers-ai';
import { parseSummaryNotes, SUMMARY_NOTES_SCHEMA } from './openrouter';

const request = { system: 'S', user: { a: 1 }, schemaName: 'x', schema: SUMMARY_NOTES_SCHEMA, parse: parseSummaryNotes };
const binding = (run: WorkersAiBinding['run']): WorkersAiBinding => ({ run: vi.fn(run) });
const good = { summary: 'Sum', notes: [{ subjectCode: 'A1', note: 'N' }] };

describe('Workers AI JSON call', () => {
  it('sends the default model, both messages and the JSON schema, and reads a string response', async () => {
    const ai = binding(async () => ({ response: JSON.stringify(good) }));
    expect(await callWorkersAiJson({ ai }, request)).toEqual({ ok: true, model: DEFAULT_STUDENT_AI_MODEL, value: good });
    expect(DEFAULT_STUDENT_AI_MODEL).toBe('@cf/openai/gpt-oss-120b');
    expect(ai.run).toHaveBeenCalledWith(DEFAULT_STUDENT_AI_MODEL, expect.objectContaining({
      messages: [{ role: 'system', content: 'S' }, { role: 'user', content: '{"a":1}' }],
      response_format: { type: 'json_schema', json_schema: SUMMARY_NOTES_SCHEMA },
      reasoning_effort: 'low',
    }));
  });

  it('asks only gpt-oss models for low reasoning effort', async () => {
    const ai = binding(async () => ({ response: good }));
    await callWorkersAiJson({ ai, model: '@cf/zai-org/glm-4.7-flash' }, request);
    expect((ai.run as ReturnType<typeof vi.fn>).mock.calls[0]![1]).not.toHaveProperty('reasoning_effort');
  });

  it('accepts an already-parsed object, an OpenAI-style choices reply and JSON wrapped in extra text', async () => {
    expect(await callWorkersAiJson({ ai: binding(async () => ({ response: good })) }, request)).toMatchObject({ ok: true, value: good });
    expect(await callWorkersAiJson({ ai: binding(async () => ({ choices: [{ message: { content: JSON.stringify(good) } }] })) }, request))
      .toMatchObject({ ok: true, value: good });
    expect(await callWorkersAiJson({ ai: binding(async () => ({ response: 'Here you go:\n```json\n' + JSON.stringify(good) + '\n```' })) }, request))
      .toMatchObject({ ok: true, value: good });
  });

  it('uses a configured model', async () => {
    const ai = binding(async () => ({ response: good }));
    expect(await callWorkersAiJson({ ai, model: ' @cf/google/gemma-4-26b-a4b-it ' }, request)).toMatchObject({ ok: true, model: '@cf/google/gemma-4-26b-a4b-it' });
  });

  it('maps every failure to a reason so the caller falls back to the rules advice', async () => {
    expect(await callWorkersAiJson({}, request)).toEqual({ ok: false, reason: 'NO_KEY' });
    expect(await callWorkersAiJson({ ai: binding(async () => { throw new Error('AiError: 4006: you have used up your daily free allocation of 10,000 neurons'); }) }, request))
      .toEqual({ ok: false, reason: 'NO_CREDIT' });
    expect(await callWorkersAiJson({ ai: binding(async () => { throw new Error('boom'); }) }, request)).toEqual({ ok: false, reason: 'ERROR' });
    expect(await callWorkersAiJson({ ai: binding(async () => ({ response: 'not json' })) }, request)).toEqual({ ok: false, reason: 'INVALID' });
    expect(await callWorkersAiJson({ ai: binding(async () => ({})) }, request)).toEqual({ ok: false, reason: 'INVALID' });
    expect(await callWorkersAiJson({ ai: binding(() => new Promise(() => undefined)), timeoutMs: 5 }, request)).toEqual({ ok: false, reason: 'TIMEOUT' });
  });
});
