import { parseSmpPreview, PreviewError, type SmpPreview } from './smp-parser';

export { PreviewError } from './smp-parser';
export type { ResultCandidate, SmpPreview, ReviewIssue } from './smp-parser';

export const MAX_PDF_BYTES = 2 * 1024 * 1024;
const MAX_CONVERTED_CHARS = 250_000;

export interface MarkdownBinding {
  toMarkdown(
    document: { name: string; blob: Blob },
    options: { conversionOptions: { pdf: { metadata: boolean } } },
  ): Promise<unknown>;
}

/** Provide the matric number from the verified student profile on the server. */
export async function previewSmpPdf(
  file: File,
  ai: MarkdownBinding,
  expectedMatricNo: string,
): Promise<SmpPreview> {
  if (!/^[A-Z0-9]{4,30}$/i.test(expectedMatricNo.replace(/\s+/g, ''))) {
    throw new PreviewError('IDENTITY_UNVERIFIED', 422, 'A verified matric number is required for this student.');
  }
  if (file.size > MAX_PDF_BYTES) {
    throw new PreviewError('UPLOAD_TOO_LARGE', 413, 'Choose a PDF no larger than 2 MiB.');
  }
  const header = await file.slice(0, 5).text();
  if (!/\.pdf$/i.test(file.name) || header !== '%PDF-' ||
      (file.type && file.type !== 'application/pdf' && file.type !== 'application/octet-stream')) {
    throw new PreviewError('INVALID_UPLOAD', 400, 'Choose an SMP result PDF.');
  }

  let result: unknown;
  try {
    result = await ai.toMarkdown(
      { name: 'smp-result.pdf', blob: file.slice(0, file.size, 'application/pdf') },
      { conversionOptions: { pdf: { metadata: false } } },
    );
  } catch {
    throw new PreviewError('CONVERTER_UNAVAILABLE', 503, 'PDF reading is temporarily unavailable. Try again later.');
  }

  if (!result || typeof result !== 'object' || !('format' in result) ||
      result.format !== 'markdown' || !('data' in result) ||
      typeof result.data !== 'string' || !result.data.trim() || result.data.length > MAX_CONVERTED_CHARS) {
    throw new PreviewError('CONVERSION_FAILED', 422, 'The PDF could not be converted into readable result text.');
  }

  return parseSmpPreview(result.data, expectedMatricNo);
}
