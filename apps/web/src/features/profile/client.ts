import { viewAsHeaders } from '../auth/view-as-header';
import { accountSessionStamp, clearAccountCache, profileSavedForSession } from '../auth/account-cache';
import { ACADEMIC_CACHE_TTL, cachedAcademicRead, clearAcademicCache, dropAcademicEntry } from './data-cache';
export class AcademicApiError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string) { super(message); }
}
/** `fresh` skips a stored snapshot for this read and stores the new response (an administrator may have changed the data since). */
type RequestOptions = { method?: 'GET' | 'PUT' | 'POST' | 'DELETE'; body?: unknown; signal?: AbortSignal; fresh?: boolean };
export type AcademicClient = <T>(path: string, options?: RequestOptions) => Promise<T>;
const cachedPaths = new Set(['/api/profile', '/api/profile/options', '/api/academic-records']);
export function createAcademicClient(getToken: () => Promise<string | null>, baseUrl = ''): AcademicClient {
  const base = baseUrl.replace(/\/+$/, '');
  return <T>(path: string, options: RequestOptions = {}): Promise<T> => {
    const sessionStamp = accountSessionStamp();
    const method = options.method ?? 'GET';
    const { body } = options;
    const multipart = body instanceof FormData;
    const cacheable = Boolean(sessionStamp) && method === 'GET' && cachedPaths.has(path);
    async function request(): Promise<T> {
      const token = await getToken();
      const assertSession = () => {
        if (sessionStamp && sessionStamp !== accountSessionStamp()) throw new AcademicApiError(401, 'SESSION_CHANGED', 'Your account changed. Please reload before saving.');
      };
      assertSession();
      if (!token) { clearAccountCache(); throw new AcademicApiError(401, 'SESSION_REQUIRED', 'Your session has ended. Please sign in again.'); }
      const response = await fetch(base + path, {
        method, signal: cacheable ? undefined : options.signal,
        headers: { Authorization: 'Bearer ' + token, ...viewAsHeaders(), ...(body === undefined || multipart ? {} : { 'Content-Type': 'application/json' }) },
        body: body === undefined || multipart ? body : JSON.stringify(body), credentials: 'omit', cache: 'no-store',
      });
      assertSession();
      // Invalidate even if the saved response cannot be decoded: the server may have committed it.
      if (response.ok && method !== 'GET') clearAcademicCache();
      let value: unknown;
      try { value = await response.json(); }
      catch {
        assertSession();
        if (response.status === 401 || response.status === 403) clearAccountCache();
        if (response.status === 401) throw new AcademicApiError(401, 'SESSION_REQUIRED', 'Your session has ended. Please sign in again.');
        if (response.status === 403) throw new AcademicApiError(403, 'ACCESS_DENIED', 'You do not have access to this academic data. Check your account access, then retry.');
        throw new AcademicApiError(response.status, 'INVALID_RESPONSE', 'Academic data could not be loaded. Please retry.');
      }
      assertSession();
      // A read-only refusal in View as Student (S3-P004-033) is not an access change: keep the account and the page.
      const code = value && typeof value === 'object' && 'error' in value ? (value.error as { code?: unknown } | null)?.code : undefined;
      if (response.status === 401 || response.status === 403 && code !== 'VIEW_AS_READ_ONLY') clearAccountCache();
      if (value && typeof value === 'object') {
        if (response.ok && 'data' in value) {
          if (path === '/api/profile' && method === 'PUT') profileSavedForSession(base, sessionStamp);
          return value.data as T;
        }
        // The saved programme differs from what this tab showed: an administrator changed it, so drop the stale snapshots.
        if (response.status === 409 && 'error' in value && (value.error as { code?: unknown } | null)?.code === 'PROFILE_PROGRAMME_LOCKED') clearAcademicCache();
        if ('error' in value && value.error && typeof value.error === 'object' && 'message' in value.error && 'code' in value.error) {
          throw new AcademicApiError(response.status, String(value.error.code), String(value.error.message));
        }
      }
      if (response.status === 401) throw new AcademicApiError(401, 'SESSION_REQUIRED', 'Your session has ended. Please sign in again.');
      if (response.status === 403) throw new AcademicApiError(403, 'ACCESS_DENIED', 'You do not have access to this academic data. Check your account access, then retry.');
      throw new AcademicApiError(response.status, 'INVALID_RESPONSE', 'Academic data could not be loaded. Please retry.');
    }
    const contractVersions = path === '/api/profile'
      ? ['current-semester-required-v1', 'configured-credit-total-v1', 'programme-admin-change-v1', 'intake-year-v1']
      : path === '/api/profile/options' ? ['current-semester-required-v1', 'programme-admin-change-v1', 'profile-options-admin-current-semester-v3', 'intake-year-v1'] : [];
    const cacheKey = JSON.stringify([sessionStamp, base, path, ...contractVersions]);
    if (cacheable && options.fresh) dropAcademicEntry(cacheKey);
    return cacheable ? cachedAcademicRead(cacheKey, request, options.signal, path === '/api/profile/options' ? ACADEMIC_CACHE_TTL : null) : request();
  };
}
export function errorMessage(error: unknown): string {
  return error instanceof AcademicApiError ? error.message : 'Unable to reach academic data. Your changes have not been confirmed. Please retry.';
}
