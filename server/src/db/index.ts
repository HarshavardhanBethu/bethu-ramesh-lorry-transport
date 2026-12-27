import pg from 'pg';
import { PGlite } from '@electric-sql/pglite';
import fs from 'fs';
import { config } from '../config.js';

export interface QueryResult<T = Record<string, any>> {
  rows: T[];
  rowCount: number;
}

export interface DbClient {
  query<T = Record<string, any>>(text: string, params?: unknown[]): Promise<QueryResult<T>>;
  exec(sql: string): Promise<void>;
}

let pgPool: pg.Pool | null = null;
let pgliteInstance: PGlite | null = null;
let dbMode: 'postgres' | 'pglite' = 'pglite';

export function getDbMode(): 'postgres' | 'pglite' {
  return dbMode;
}

export async function connectDb(): Promise<void> {
  if (config.databaseUrl) {
    dbMode = 'postgres';
    pgPool = new pg.Pool({
      connectionString: config.databaseUrl,
      ssl: config.pgSsl ? { rejectUnauthorized: false } : undefined,
      max: 15,
      idleTimeoutMillis: 30_000,
    });
    await pgPool.query('SELECT 1');
    console.log('[DB] Connected to PostgreSQL via DATABASE_URL');
  } else {
    dbMode = 'pglite';
    if (config.pgliteDir !== ':memory:') {
      fs.mkdirSync(config.pgliteDir, { recursive: true });
      pgliteInstance = new PGlite(config.pgliteDir);
    } else {
      pgliteInstance = new PGlite();
    }
    await pgliteInstance.waitReady;
    console.log(`[DB] Connected to embedded PostgreSQL (PGlite) at ${config.pgliteDir}`);
  }
}

export async function query<T = Record<string, any>>(
  text: string,
  params: unknown[] = []
): Promise<QueryResult<T>> {
  if (pgPool) {
    const res = await pgPool.query(text, params as any[]);
    return { rows: res.rows as T[], rowCount: res.rowCount ?? res.rows.length };
  }
  if (pgliteInstance) {
    const res = await pgliteInstance.query<T>(text, params);
    return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
  }
  throw new Error('Database not initialized. Call connectDb() first.');
}

export async function execSql(sql: string): Promise<void> {
  if (pgPool) {
    await pgPool.query(sql);
    return;
  }
  if (pgliteInstance) {
    await pgliteInstance.exec(sql);
    return;
  }
  throw new Error('Database not initialized.');
}

export async function withTransaction<T>(fn: (client: DbClient) => Promise<T>): Promise<T> {
  if (pgPool) {
    const client = await pgPool.connect();
    try {
      await client.query('BEGIN');
      const wrapped: DbClient = {
        async query<R = Record<string, any>>(text: string, params: unknown[] = []) {
          const r = await client.query(text, params as any[]);
          return { rows: r.rows as R[], rowCount: r.rowCount ?? r.rows.length };
        },
        async exec(sql: string) {
          await client.query(sql);
        },
      };
      const result = await fn(wrapped);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
  if (pgliteInstance) {
    return pgliteInstance.transaction(async (tx) => {
      const wrapped: DbClient = {
        async query<R = Record<string, any>>(text: string, params: unknown[] = []) {
          const r = await tx.query<R>(text, params);
          return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length };
        },
        async exec(sql: string) {
          await tx.exec(sql);
        },
      };
      return fn(wrapped);
    });
  }
  throw new Error('Database not initialized.');
}

export async function closeDb(): Promise<void> {
  if (pgPool) {
    await pgPool.end();
    pgPool = null;
  }
  if (pgliteInstance) {
    await pgliteInstance.close();
    pgliteInstance = null;
  }
}
