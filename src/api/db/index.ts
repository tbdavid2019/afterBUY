import { drizzle as drizzleD1 } from 'drizzle-orm/d1';
import { drizzle as drizzleSqlite } from 'drizzle-orm/better-sqlite3';
import Database from 'better-sqlite3';
import * as schema from './schema.ts';

export type AppDatabase = ReturnType<typeof drizzleD1<typeof schema>> | ReturnType<typeof drizzleSqlite<typeof schema>>;

let localSqliteInstance: Database.Database | null = null;
const ensuredApiKeyDbs = new WeakSet<object>();
let ensuredLocalApiKeys = false;

export function getDb(d1Instance?: D1Database): AppDatabase {
  // If running inside Cloudflare Edge with D1 binding
  if (d1Instance) {
    return drizzleD1(d1Instance, { schema });
  }

  // Fallback to local SQLite file for local dev / testing
  if (!localSqliteInstance) {
    localSqliteInstance = new Database(process.env.DATABASE_URL || 'local.db');
    localSqliteInstance.pragma('journal_mode = WAL');
    localSqliteInstance.pragma('foreign_keys = ON');
  }

  return drizzleSqlite(localSqliteInstance, { schema });
}

/**
 * Ensures `api_keys.expires_at` exists in environments where D1 migrations
 * have not yet been applied manually after Worker deployment.
 */
export async function ensureApiKeySchema(d1Instance?: D1Database): Promise<void> {
  if (d1Instance) {
    if (ensuredApiKeyDbs.has(d1Instance)) return;
    try {
      await d1Instance.prepare('SELECT expires_at FROM api_keys LIMIT 1').all();
    } catch {
      try {
        await d1Instance.prepare('ALTER TABLE api_keys ADD COLUMN expires_at TEXT').run();
      } catch {
        // Ignore duplicate column race
      }
    }
    ensuredApiKeyDbs.add(d1Instance);
    return;
  }

  if (ensuredLocalApiKeys) return;
  getDb();
  if (localSqliteInstance) {
    try {
      localSqliteInstance.prepare('SELECT expires_at FROM api_keys LIMIT 1').all();
    } catch {
      try {
        localSqliteInstance.exec('ALTER TABLE api_keys ADD COLUMN expires_at TEXT');
      } catch {
        // Ignore duplicate column race
      }
    }
    ensuredLocalApiKeys = true;
  }
}

export * from './schema.ts';
