import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSubjectRequestsClient, SubjectRequestApiError } from './client';

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const page = { window: { status: 'OPEN' }, semester: null, requestable: [{ subjectId: '1', code: 'A', prerequisiteNotice: [] }], requests: [{ requestId: '2', status: 'WAITING', code: 'B' }] };
afterEach(() => vi.unstubAllGlobals());

describe('subject requests client (S4-P004-005)', () => {
  it('loads, sends and withdraws with the bearer token and no caching', async () => {
    const fetcher = vi.fn(async (_url: string, init?: RequestInit) => init?.method === 'POST' ? reply({ data: { requestId: '9' } }, 201) : init?.method === 'DELETE' ? reply({ data: { requestId: '9' } }) : reply({ data: page }));
    vi.stubGlobal('fetch', fetcher);
    const client = createSubjectRequestsClient(async () => 'TEST_ONLY', 'https://api.test/');
    expect(await client.load()).toEqual(page);
    expect(fetcher.mock.calls[0]![0]).toBe('https://api.test/api/subject-requests');
    expect(fetcher.mock.calls[0]![1]).toMatchObject({ method: 'GET', cache: 'no-store', headers: { Authorization: 'Bearer TEST_ONLY' } });
    expect(await client.create({ subjectId: '1', reason: 'INTEREST', notes: null })).toEqual({ requestId: '9' });
    expect(JSON.parse(String(fetcher.mock.calls[1]![1]!.body))).toEqual({ subjectId: '1', reason: 'INTEREST', notes: null });
    await client.withdraw('9');
    expect(fetcher.mock.calls[2]![0]).toBe('https://api.test/api/subject-requests/9');
    expect(fetcher.mock.calls[2]![1]).toMatchObject({ method: 'DELETE' });
  });

  it('keeps the read-only curriculum separate from the subjects a student can request', async () => {
    const subject = { subjectId: '3', curriculumSubjectId: '33', code: 'C', name: 'Example', creditHours: 3,
      academicStatus: 'PASSED', offeringStatus: 'OUT_OF_SCOPE', alreadyRequested: false };
    const withCurriculum = { ...page, curriculumSubjects: [subject] };
    vi.stubGlobal('fetch', vi.fn(async () => reply({ data: withCurriculum })));
    const client = createSubjectRequestsClient(async () => 'TEST_ONLY');
    expect(await client.load()).toEqual(withCurriculum);
    for (const invalid of [null, {}, [{ ...subject, academicStatus: 'constructor' }], [{ ...subject, offeringStatus: 'INVALID' }], [{ ...subject, alreadyRequested: 'false' }]]) {
      vi.stubGlobal('fetch', vi.fn(async () => reply({ data: { ...page, curriculumSubjects: invalid } })));
      await expect(client.load()).rejects.toThrow('Subject requests could not be loaded. Please retry.');
    }
  });

  it('turns API errors into SubjectRequestApiError and rejects malformed data', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply({ error: { code: 'ALREADY_REQUESTED', message: 'You have already requested this subject.' } }, 409)));
    const client = createSubjectRequestsClient(async () => 'TEST_ONLY');
    await expect(client.create({ subjectId: '1', reason: 'INTEREST', notes: null })).rejects.toEqual(new SubjectRequestApiError(409, 'ALREADY_REQUESTED', 'You have already requested this subject.'));
    vi.stubGlobal('fetch', vi.fn(async () => reply({ data: { window: {}, requestable: 'x', requests: [] } })));
    await expect(client.load()).rejects.toThrow('Subject requests could not be loaded. Please retry.');
    await expect(createSubjectRequestsClient(async () => null).load()).rejects.toMatchObject({ code: 'SESSION_REQUIRED' });
  });
});
