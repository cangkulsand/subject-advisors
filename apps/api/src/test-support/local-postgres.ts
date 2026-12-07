/** Plain disposable PostgreSQL support for acceptance suites that also run with Neon. */
export interface LocalPostgresClient {
  connect(): Promise<void>;
  end(): Promise<void>;
  query<T extends Record<string, unknown> = Record<string, unknown>>(
    statement: string, params?: unknown[],
  ): Promise<{ rows: T[] }>;
}

export function isDisposableLocalPostgres(value: string): boolean {
  const target = new URL(value);
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname)) return false;
  if (!['postgres:', 'postgresql:'].includes(target.protocol) ||
      !/^\/utm_db_foundation_[a-z0-9_]+_test$/.test(target.pathname) || target.search || target.hash) {
    throw new Error('Local acceptance tests require an explicit disposable PostgreSQL database.');
  }
  return true;
}

export async function openLocalPostgres(connectionString: string): Promise<LocalPostgresClient> {
  if (!isDisposableLocalPostgres(connectionString)) throw new Error('Expected a local disposable PostgreSQL database.');
  // pg is a development dependency; other database suites use this same runtime import.
  const moduleName = 'pg';
  const { Client } = await import(/* @vite-ignore */ moduleName) as {
    Client: new (options: { connectionString: string }) => LocalPostgresClient;
  };
  const client = new Client({ connectionString });
  try {
    await client.connect();
    return client;
  } catch (error) {
    await client.end().catch(() => undefined);
    throw error;
  }
}
