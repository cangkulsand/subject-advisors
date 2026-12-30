import { describe, expect, it, vi } from 'vitest';
import type { Query } from '../../profile/contracts';
import { createSmpImportService } from './service';
import type { ImportContext, ImportRecord, StudentRecordTransaction } from './database';
import { handleSmpImport, smpConfirmPath, smpPreviewPath, smpStatusPath } from './routes';

const user = 'verified_student_a';
const matric = 'SX000000DEMO00';
const text = [
  '# smp-result.pdf', '### Page 1', 'KEPUTUSAN KESELURUHAN', 'No. Matrik: ' + matric,
  'Sesi 2024/2025 Semester 1', '| Kod Kursus | Nama Kursus | Kredit | Gred |',
  '| --- | --- | --- | --- |', '| DEMO1013 | Example subject | 3 | E |',
  '### Page 2', 'Sesi 2024/2025 Semester 2', 'Kod Kursus Nama Kursus Kredit Gred',
  'DEMO1013 Example subject 3 B+',
].join('\n');
const curriculum = [
  '### Page 1', '| No. Matrik | ' + matric + ' |', 'Jumlah Kredit', 'Kursus Wajib', 'Kursus Elektif',
  '| Kursus | Kredit | Gred Lulus | Gred | Keputusan |',
  '| --- | --- | --- | --- | --- |',
  '| DEMO1013 - TAKEN SUBJECT | 3 | E | B+ | Lulus |',
  '| DEMO1023 - PLANNED SUBJECT | 3 | E | | |',
].join('\n');
const config = {
  SMP_IMPORT_KEY: 'synthetic-only-key-for-test-beyond-32-bytes',
  SMP_GRADE_RULES: JSON.stringify({ DEMO: { E: 'FAILED', 'B+': 'COMPLETED' } }),
};
const pdf = () => new File(['%PDF-1.4 synthetic'], 'academic-results.pdf', { type: 'application/pdf' });

function fixture(markdown = text) {
  const context: ImportContext = {
    studentId: 7, matricNo: matric, curriculumId: 8, programmeCode: 'DEMO', profileVersion: 'revision-1',
    subjects: [{ subjectId: 9, subjectCode: 'DEMO1013', creditHours: 3 }],
    semesters: [
      { semesterId: 16, academicYear: '2024/2025', semesterNo: 1 },
      { semesterId: 17, academicYear: '2024/2025', semesterNo: 2 },
    ],
    records: [],
  };
  const query: Query = async (sql, args) => {
    expect(sql).toContain('p.clerk_user_id = $1');
    expect(args).toEqual([user]);
    return [context as unknown as Record<string, unknown>];
  };
  const insert = vi.fn();
  const transaction: StudentRecordTransaction = async (userId, operation) => {
    expect(userId).toBe(user);
    return operation(async (sql, args) => {
      if (!sql.startsWith('INSERT')) return query(sql, args);
      expect(args[0]).toBe(context.studentId);
      const rows = JSON.parse(String(args[1])) as ImportRecord[];
      insert(rows);
      context.records.push(...rows);
      return rows.map((_, id) => ({ record_id: id + 1 }));
    });
  };
  const ai = { toMarkdown: vi.fn(async () => ({ format: 'markdown', data: markdown })) };
  const service = createSmpImportService({ ...config, AI: ai }, query, transaction)!;
  return { service, context, ai, insert };
}

function request(path: string, init?: RequestInit): Request {
  return new Request('https://aas.example' + path, init);
}

describe('UC26 import from the conversion boundary through confirmation', () => {
  it('uploads multipart and previews dated candidates without writing, then imports both attempts once', async () => {
    const { service, ai, insert } = fixture();
    const form = new FormData();
    form.set('file', pdf());
    const response = await handleSmpImport(request(smpPreviewPath, { method: 'POST', body: form }), smpPreviewPath, user, service);
    const { data: preview } = await response.json();
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(ai.toMarkdown).toHaveBeenCalledWith(
      { name: 'smp-result.pdf', blob: expect.any(Blob) }, { conversionOptions: { pdf: { metadata: false } } },
    );
    expect(preview.rows.map((row: { semesterNo: number; state: string }) => [row.semesterNo, row.state])).toEqual([
      [1, 'READY'], [2, 'READY'],
    ]);
    expect(insert).not.toHaveBeenCalled();
    const rows = [{ id: 0 }, { id: 1 }];
    expect(await service.confirm(user, preview.token, rows)).toEqual({ inserted: 2, skipped: 0 });
    expect(insert).toHaveBeenCalledWith([
      { subjectId: 9, semesterId: 16, status: 'FAILED', grade: 'E', recognizedCredits: 0 },
      { subjectId: 9, semesterId: 17, status: 'COMPLETED', grade: 'B+', recognizedCredits: 3 },
    ]);
    expect(await service.confirm(user, preview.token, rows)).toEqual({ inserted: 0, skipped: 2 });
    expect(insert).toHaveBeenCalledTimes(1);
  });

  it('requires own-results confirmation on the route and saves curriculum grades without an invented semester', async () => {
    const { service, insert } = fixture(curriculum);
    const preview = await service.preview(user, pdf());
    expect(preview.requiresOwnershipConfirmation).toBe(true);
    expect(preview.rows).toMatchObject([{ academicYear: null, semesterNo: null, gradeOnPdf: 'B+', state: 'READY' }]);
    const confirm = (ownCurriculumResults?: unknown) => handleSmpImport(
      request(smpConfirmPath, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: preview.token, rows: [{ id: 0 }], ownCurriculumResults }),
      }), smpConfirmPath, user, service,
    );
    await expect(confirm()).rejects.toMatchObject({ code: 'IMPORT_OWNERSHIP_REQUIRED' });
    await expect(confirm('true')).rejects.toMatchObject({ status: 400 });
    expect(insert).not.toHaveBeenCalled();
    const result = await confirm(true);
    expect(await result.json()).toEqual({ data: { inserted: 1, skipped: 0 } });
    expect(insert).toHaveBeenCalledWith([{ subjectId: 9, semesterId: null, status: 'COMPLETED', grade: 'B+', recognizedCredits: 3 }]);
    expect(await (await confirm(true)).json()).toEqual({ data: { inserted: 0, skipped: 1 } });
  });

  it('blocks opposite printed outcomes for the same curriculum grade, including at confirmation', async () => {
    const { service, insert } = fixture(curriculum + '\n| DEMO1013 - TAKEN SUBJECT | 3 | E | B+ | Gagal |');
    const preview = await service.preview(user, pdf());
    expect(preview.issues.map(issue => issue.code)).toEqual(['CONFLICTING_ATTEMPT']);
    expect(preview.rows.map(row => row.state)).toEqual(['PDF_CONFLICT', 'PDF_CONFLICT']);
    for (const row of preview.rows) {
      await expect(service.confirm(user, preview.token, [{ id: row.id }], true))
        .rejects.toMatchObject({ code: 'IMPORT_ROW_CONFLICT' });
    }
    expect(insert).not.toHaveBeenCalled();
  });

  it('skips a repeated curriculum result regardless of outcome casing', async () => {
    const { service } = fixture(curriculum + '\n| DEMO1013 - TAKEN SUBJECT | 3 | E | B+ | LULUS |');
    const preview = await service.preview(user, pdf());
    expect(preview.issues.map(issue => issue.code)).toEqual(['DUPLICATE_ROW']);
    expect(preview.rows.map(row => row.state)).toEqual(['READY']);
  });

  it('blocks conflicting curriculum rows and keeps existing dated attempts', async () => {
    const conflicting = fixture(curriculum + '\n| DEMO1013 - TAKEN SUBJECT | 3 | E | E | Gagal |');
    const preview = await conflicting.service.preview(user, pdf());
    expect(preview.rows.map(row => row.state)).toEqual(['PDF_CONFLICT', 'PDF_CONFLICT']);
    await expect(conflicting.service.confirm(user, preview.token, [{ id: 0 }], true)).rejects.toMatchObject({ code: 'IMPORT_ROW_CONFLICT' });
    expect(conflicting.insert).not.toHaveBeenCalled();

    const existing = fixture(curriculum);
    existing.context.records.push({ subjectId: 9, semesterId: 16, status: 'COMPLETED', grade: 'B+', recognizedCredits: 3 });
    expect((await existing.service.preview(user, pdf())).rows[0]?.state).toBe('SAVED_CONFLICT');
  });

  it('blocks a different or missing matric and rejects a preview owned by another student or modified in transit', async () => {
    const wrong = fixture(text.replace(matric, 'OTHER001'));
    await expect(wrong.service.preview(user, pdf())).rejects.toMatchObject({ code: 'STUDENT_MISMATCH' });
    const missing = fixture(text.replace(matric, ''));
    await expect(missing.service.preview(user, pdf())).rejects.toMatchObject({ code: 'IDENTITY_UNVERIFIED' });
    const { service, insert } = fixture();
    const preview = await service.preview(user, pdf());
    await expect(service.confirm('another_student', preview.token, [{ id: 0 }])).rejects.toMatchObject({ code: 'IMPORT_PREVIEW_EXPIRED' });
    await expect(service.confirm(user, 'Z' + preview.token, [{ id: 0 }])).rejects.toMatchObject({ code: 'IMPORT_PREVIEW_EXPIRED' });
    expect(insert).not.toHaveBeenCalled();
  });

  it('allows an approved correction and saves only the explicit selection', async () => {
    const { service, insert } = fixture(text.replace('| E |', '| ZZ |'));
    const preview = await service.preview(user, pdf());
    expect(preview.rows[0]?.state).toBe('GRADE_UNRECOGNIZED');
    expect(await service.confirm(user, preview.token, [{ id: 0, grade: 'E' }])).toEqual({ inserted: 1, skipped: 0 });
    expect(insert).toHaveBeenCalledWith([{ subjectId: 9, semesterId: 16, status: 'FAILED', grade: 'E', recognizedCredits: 0 }]);
  });

  it('rechecks new conflicts and profile changes before writing any chosen row', async () => {
    const { service, context, insert } = fixture();
    const preview = await service.preview(user, pdf());
    context.records.push({ subjectId: 9, semesterId: 17, status: 'FAILED', grade: 'E', recognizedCredits: 0 });
    await expect(service.confirm(user, preview.token, [{ id: 0 }, { id: 1 }])).rejects.toMatchObject({ code: 'IMPORT_ROW_CONFLICT' });
    context.profileVersion = 'revision-2';
    await expect(service.confirm(user, preview.token, [{ id: 0 }])).rejects.toMatchObject({ code: 'IMPORT_PROFILE_CHANGED' });
    expect(insert).not.toHaveBeenCalled();
  });

  it('keeps conflicts with undated manual records out of the import', async () => {
    const { service, context, insert } = fixture();
    context.records.push({ subjectId: 9, semesterId: null, status: 'FAILED', grade: null, recognizedCredits: 0 });
    const preview = await service.preview(user, pdf());
    expect(preview.rows.map(row => row.state)).toEqual(['UNDATED_CONFLICT', 'UNDATED_CONFLICT']);
    await expect(service.confirm(user, preview.token, [{ id: 0 }])).rejects.toMatchObject({ code: 'IMPORT_ROW_CONFLICT' });
    expect(insert).not.toHaveBeenCalled();
  });

  it('saves a past result the app has no semester for as undated, using only the latest attempt', async () => {
    const { service, context, insert } = fixture();
    context.semesters = [];
    const preview = await service.preview(user, pdf());
    expect(preview.rows.map(row => row.state)).toEqual(['SUPERSEDED', 'READY']);
    await expect(service.confirm(user, preview.token, [{ id: 0 }])).rejects.toMatchObject({ code: 'IMPORT_ROW_CONFLICT' });
    expect(await service.confirm(user, preview.token, [{ id: 1 }])).toEqual({ inserted: 1, skipped: 0 });
    expect(insert).toHaveBeenCalledWith([{ subjectId: 9, semesterId: null, status: 'COMPLETED', grade: 'B+', recognizedCredits: 3 }]);
    expect((await service.preview(user, pdf())).rows.map(row => row.state)).toEqual(['SUPERSEDED', 'ALREADY_SAVED']);
  });

  it('treats a matching undated manual record without a grade as already saved, and a different one as a conflict', async () => {
    const { service, context } = fixture();
    context.semesters = [];
    context.records.push({ subjectId: 9, semesterId: null, status: 'COMPLETED', grade: null, recognizedCredits: 3 });
    expect((await service.preview(user, pdf())).rows.map(row => row.state)).toEqual(['SUPERSEDED', 'ALREADY_SAVED']);
    context.records[0] = { subjectId: 9, semesterId: null, status: 'EXEMPTED', grade: null, recognizedCredits: 3 };
    expect((await service.preview(user, pdf())).rows.map(row => row.state)).toEqual(['SUPERSEDED', 'SAVED_CONFLICT']);
  });

  it('keeps the latest attempt dated when its semester exists and marks older past attempts as replaced', async () => {
    const { service, context, insert } = fixture();
    context.semesters = [{ semesterId: 17, academicYear: '2024/2025', semesterNo: 2 }];
    const preview = await service.preview(user, pdf());
    expect(preview.rows.map(row => row.state)).toEqual(['SUPERSEDED', 'READY']);
    await service.confirm(user, preview.token, [{ id: 1 }]);
    expect(insert).toHaveBeenCalledWith([{ subjectId: 9, semesterId: 17, status: 'COMPLETED', grade: 'B+', recognizedCredits: 3 }]);
  });

  it('blocks duplicate selections and invalid upload requests', async () => {
    const { service, insert } = fixture();
    const preview = await service.preview(user, pdf());
    const invalid = request(smpConfirmPath, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: preview.token, rows: [{ id: 0 }, { id: 0 }] }) });
    await expect(handleSmpImport(invalid, smpConfirmPath, user, service)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(handleSmpImport(request(smpPreviewPath, { method: 'POST', body: 'hello' }), smpPreviewPath, user, service))
      .rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(insert).not.toHaveBeenCalled();
  });

  it('reports features disabled until a binding and allowed rules are configured', async () => {
    const disabled = await handleSmpImport(request(smpStatusPath), smpStatusPath, user);
    expect(await disabled.json()).toEqual({ data: { enabled: false } });
    const { service, context, ai } = fixture();
    context.programmeCode = 'UNCONFIGURED';
    expect(await service.available(user)).toBe(false);
    await expect(service.preview(user, pdf())).rejects.toMatchObject({ code: 'IMPORT_RULES_UNAVAILABLE' });
    expect(ai.toMarkdown).not.toHaveBeenCalled();
  });
});
