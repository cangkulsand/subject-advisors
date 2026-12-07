import { describe, expect, it, vi } from 'vitest';
import type { RecommendationOption, Recommendations } from '../../../../../packages/shared/src/recommendations/recommend';
import { createOpenRouterOfferingsWriter, createWorkersAiOfferingsWriter, mergeOfferingsAdvice, offeringsAdviceAiInput, OFFERINGS_ADVICE_SYSTEM_PROMPT } from './ai-advice';

const best: RecommendationOption = {
  subjects: [
    { curriculumSubjectId: 11, subjectCode: 'SECJ1023', subjectName: 'Programming Technique II', creditHours: 3, compulsory: true, reasons: ['Unlocks 2 later subjects', 'Compulsory'] },
    { curriculumSubjectId: 12, subjectCode: 'SECR1013', subjectName: 'Digital Logic', creditHours: 3, compulsory: true, reasons: ['Compulsory'] },
  ],
  credits: 6, completion: { academicYear: '2028/2029', semesterNo: 2, index: 5, label: '2028/2029 – Semester 2' }, differenceFromBest: 0,
};
const recommendations: Recommendations = {
  status: 'READY', semester: { label: '2026/2027 – Semester 2', semesterType: 'NORMAL', maxSubjects: 3, maxCredits: 10 },
  best, alternatives: [{ ...best, subjects: [best.subjects[1]!], credits: 3, completion: { ...best.completion!, label: '2029/2030 – Semester 1' }, differenceFromBest: 1 }],
  warnings: [{ curriculumSubjectId: 11, subjectCode: 'SECJ1023', subjectName: 'Programming Technique II', message: 'If you do not take SECJ1023 ...', semestersLater: 1, laterFinish: '2029/2030 – Semester 1' }],
  assumptions: ['Completion dates assume later semesters offer every subject in its semester type; they are not guaranteed.'],
};
const input = offeringsAdviceAiInput(recommendations);
const reply = (content: string) => new Response(JSON.stringify({ model: 'm', choices: [{ finish_reason: 'stop', message: { content } }] }), { status: 200 });

describe('student offerings AI advice writer (S4-P004-002)', () => {
  it('sends only subject facts, never identities', async () => {
    const fetcher = vi.fn(async () => reply(JSON.stringify({ summary: 'S', notes: [] })));
    expect(await createOpenRouterOfferingsWriter({ apiKey: 'k', fetch: fetcher as unknown as typeof fetch })(input)).toEqual({ ok: true, model: 'm', summary: 'S', notes: [] });
    const body = JSON.parse(String((fetcher.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body.response_format.json_schema.name).toBe('offerings_advice');
    expect(body.messages[0].content).toBe(OFFERINGS_ADVICE_SYSTEM_PROMPT);
    const sent = JSON.parse(body.messages[1].content);
    expect(Object.keys(sent).sort()).toEqual(['alternatives', 'assumptions', 'best', 'semester', 'warnings']);
    expect(body.messages[1].content).not.toMatch(/matric|email|clerk|studentId|curriculumSubjectId/i);
    expect(sent.alternatives).toEqual([{ subjectCodes: ['SECR1013'], credits: 3, differenceFromBest: 1 }]);
    expect(sent.best.completion).toBe('2028/2029 – Semester 2');
    expect(sent.warnings).toEqual([{ subjectCode: 'SECJ1023', message: 'If you do not take SECJ1023 ...' }]);
  });
  it('the Cloudflare writer sends the same prompt and facts to Workers AI and names its model', async () => {
    const run = vi.fn(async () => ({ response: { summary: 'S', notes: [] } }));
    expect(await createWorkersAiOfferingsWriter({ ai: { run } })(input)).toEqual({ ok: true, model: '@cf/openai/gpt-oss-120b', summary: 'S', notes: [] });
    const [, body] = run.mock.calls[0] as unknown as [string, { messages: Array<{ content: string }> }];
    expect(body.messages[0]!.content).toBe(OFFERINGS_ADVICE_SYSTEM_PROMPT);
    expect(body.messages[1]!.content).not.toMatch(/matric|email|clerk|studentId|curriculumSubjectId/i);
    expect(await createWorkersAiOfferingsWriter({})(input)).toEqual({ ok: false, reason: 'NO_KEY' });
  });
  it('the prompt forbids changing subjects or numbers', () => {
    expect(OFFERINGS_ADVICE_SYSTEM_PROMPT).toContain('Never add, drop or swap a subject');
    expect(OFFERINGS_ADVICE_SYSTEM_PROMPT).toContain('Never write a number or date that is not in the input');
    // Slips seen in the model test (S4-P004-024): a warning moved to another subject, and invented "credits left" claims.
    expect(OFFERINGS_ADVICE_SYSTEM_PROMPT).toContain('A warning belongs only to the subject it names');
    expect(OFFERINGS_ADVICE_SYSTEM_PROMPT).toContain('Never say how many credits, subjects or semesters are left');
    expect(OFFERINGS_ADVICE_SYSTEM_PROMPT).toMatch(/^# Instructions/);
    expect(OFFERINGS_ADVICE_SYSTEM_PROMPT).toContain('part-time university student');
  });
  it('merge falls back on invented numbers and unknown codes', () => {
    const merged = mergeOfferingsAdvice(input, best, { ok: true, model: 'm', summary: 'Take these 7 subjects now.', notes: [
      { subjectCode: 'SECJ1023', note: 'It unlocks 2 later subjects, so take it by 2031.' },
      { subjectCode: 'SECR1013', note: 'A core subject worth 3 credits.' },
      { subjectCode: 'SECR1013', note: 'second' },
      { subjectCode: 'ZZZ9999', note: 'ghost' },
    ] });
    expect(merged.notes.SECJ1023).toEqual({ text: 'Unlocks 2 later subjects.', ai: false });
    expect(merged.notes.SECR1013).toEqual({ text: 'A core subject worth 3 credits.', ai: true });
    expect(merged.notes).not.toHaveProperty('ZZZ9999');
    expect(merged).toMatchObject({ summary: 'Take these 2 subjects (6 credits) to finish by 2028/2029 – Semester 2.', summaryAi: false });
    const clean = mergeOfferingsAdvice(input, best, { ok: true, model: 'm', summary: ' Take both to finish by 2028/2029 – Semester 2. ',
      notes: [{ subjectCode: 'SECJ1023', note: 'x'.repeat(500) }] });
    expect(clean).toMatchObject({ summary: 'Take both to finish by 2028/2029 – Semester 2.', summaryAi: true });
    expect(clean.notes.SECJ1023).toEqual({ text: 'x'.repeat(400), ai: true });
  });
  it('failure result gives rules text everywhere', () => {
    const merged = mergeOfferingsAdvice(input, best, { ok: false, reason: 'TIMEOUT' });
    expect(merged).toEqual({
      summary: 'Take these 2 subjects (6 credits) to finish by 2028/2029 – Semester 2.', summaryAi: false,
      notes: { SECJ1023: { text: 'Unlocks 2 later subjects.', ai: false }, SECR1013: { text: 'Compulsory.', ai: false } },
    });
  });
});
