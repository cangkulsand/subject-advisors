import { SMP_IMPORT_ROOT, type ImportSelection } from '../../../../../../packages/shared/src/profile/smp-import';
import { authJson } from '../../auth';
import { fields, invalid, jsonBody, P001Error } from '../../profile/validation';
import { MAX_PDF_BYTES } from './preview';
import { importGradePattern, type SmpImportService } from './service';
import { MAX_CONFIRM_BYTES, MAX_IMPORT_ROWS } from './token';

export const smpStatusPath = SMP_IMPORT_ROOT + '/status';
export const smpPreviewPath = SMP_IMPORT_ROOT + '/preview';
export const smpConfirmPath = SMP_IMPORT_ROOT + '/confirm';
export function isSmpImportPath(path: string): boolean {
  return path === smpStatusPath || path === smpPreviewPath || path === smpConfirmPath;
}

async function readPdfUpload(request: Request): Promise<File> {
  const limit = MAX_PDF_BYTES + 16 * 1024;
  const contentType = request.headers.get('content-type') ?? '';
  if (!/^multipart\/form-data(?:\s*;|$)/i.test(contentType) || !request.body) invalid('Choose a PDF file.');
  if (Number(request.headers.get('content-length')) > limit) {
    throw new P001Error(413, 'UPLOAD_TOO_LARGE', 'This PDF is over 2 MB.');
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > limit) {
        await reader.cancel().catch(() => undefined);
        throw new P001Error(413, 'UPLOAD_TOO_LARGE', 'This PDF is over 2 MB.');
      }
      chunks.push(new Uint8Array(part.value));
    }
    const form = await new Response(new Blob(chunks), { headers: { 'Content-Type': contentType } }).formData();
    const values = form.getAll('file');
    if (values.length === 1 && values[0] instanceof File) return values[0];
  } catch (error) {
    if (error instanceof P001Error) throw error;
  } finally { reader.releaseLock(); }
  return invalid('Choose a PDF file.');
}

function confirmation(value: unknown): { token: string; rows: ImportSelection[]; ownCurriculumResults?: boolean } {
  const { token, rows, ownCurriculumResults } = fields(value, ['token', 'rows', 'ownCurriculumResults']);
  if (ownCurriculumResults !== undefined && typeof ownCurriculumResults !== 'boolean') invalid('Confirm ownership of the curriculum results.');
  if (typeof token !== 'string' || !token || !Array.isArray(rows) || !rows.length || rows.length > MAX_IMPORT_ROWS) {
    invalid('Select between 1 and 250 rows from the preview.');
  }
  const result: ImportSelection[] = [];
  const seen = new Set<number>();
  for (const item of rows) {
    const { id, grade } = fields(item, ['id', 'grade']);
    if (typeof id !== 'number' || !Number.isInteger(id) || id < 0 || id >= MAX_IMPORT_ROWS || seen.has(id)) {
      invalid('Select each valid row at most once.');
    }
    if (grade !== undefined && (typeof grade !== 'string' || !importGradePattern.test(grade))) invalid('Choose a valid grade code.');
    seen.add(id);
    result.push({ id, ...(typeof grade === 'string' ? { grade } : {}) });
  }
  return { token, rows: result, ...(ownCurriculumResults === true ? { ownCurriculumResults } : {}) };
}

export async function handleSmpImport(request: Request, path: string, userId: string, service?: SmpImportService): Promise<Response> {
  if (path === smpStatusPath && request.method === 'GET') {
    return authJson({ data: { enabled: service ? await service.available(userId) : false } });
  }
  if (path === smpStatusPath || request.method !== 'POST') {
    return authJson({ error: { code: 'METHOD_NOT_ALLOWED', message: 'This method is not supported.' } }, 405);
  }
  if (!service) throw new P001Error(503, 'IMPORT_UNAVAILABLE', 'SMP import is not available. You can use manual entry.');
  if (path === smpPreviewPath) return authJson({ data: await service.preview(userId, await readPdfUpload(request)) });
  const input = confirmation(await jsonBody(request, MAX_CONFIRM_BYTES));
  return authJson({ data: await service.confirm(userId, input.token, input.rows, input.ownCurriculumResults) });
}
