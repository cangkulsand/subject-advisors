import { P001Error } from '../../profile/validation';
import type { ResultCandidate } from './smp-parser';

export const MAX_IMPORT_ROWS = 250;
export const MAX_CONFIRM_BYTES = 160 * 1024;
const PREVIEW_TTL_MS = 15 * 60 * 1000;

export interface Snapshot {
  userId: string;
  studentId: number;
  curriculumId: number;
  profileVersion: string;
  expiresAt: number;
  rows: ResultCandidate[];
}

function encode(bytes: Uint8Array): string {
  let value = '';
  for (const byte of bytes) value += String.fromCharCode(byte);
  return btoa(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decode(value: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('Invalid encoding');
  return Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0));
}

async function key(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

export async function createImportToken(secret: string, snapshot: Omit<Snapshot, 'expiresAt'>): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify({ ...snapshot, expiresAt: Date.now() + PREVIEW_TTL_MS }));
  const signature = await crypto.subtle.sign('HMAC', await key(secret), bytes);
  return encode(bytes) + '.' + encode(new Uint8Array(signature));
}

export async function readImportToken(secret: string, token: string, userId: string): Promise<Snapshot> {
  const [payload, signature, extra] = token.split('.');
  try {
    if (!payload || !signature || extra !== undefined) throw new Error('Invalid token');
    const bytes = decode(payload);
    if (!await crypto.subtle.verify('HMAC', await key(secret), decode(signature), bytes)) throw new Error('Invalid signature');
    // Only this service issues tokens. Resolve ownership and revalidate every chosen row against live data.
    const snapshot = JSON.parse(new TextDecoder().decode(bytes)) as Snapshot;
    if (snapshot.userId !== userId || snapshot.expiresAt <= Date.now()) throw new Error('Expired or different account');
    return snapshot;
  } catch {
    throw new P001Error(409, 'IMPORT_PREVIEW_EXPIRED', 'This preview is no longer available. Read the PDF again.');
  }
}
