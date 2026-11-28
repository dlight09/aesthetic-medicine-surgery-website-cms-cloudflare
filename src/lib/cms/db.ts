import { env } from 'cloudflare:workers';

type SqlValue = string | number | null;

export function getDatabase() {
  if (!env.DB) throw new Error('Cloudflare D1 binding DB is not configured');
  return env.DB;
}

export function getMediaBucket() {
  if (!env.MEDIA) throw new Error('Cloudflare R2 binding MEDIA is not configured');
  return env.MEDIA;
}

export async function queryAll<T>(sql: string, ...values: SqlValue[]): Promise<T[]> {
  const result = await getDatabase()
    .prepare(sql)
    .bind(...values)
    .all<T>();
  return result.results;
}

export async function queryFirst<T>(sql: string, ...values: SqlValue[]): Promise<T | null> {
  return getDatabase()
    .prepare(sql)
    .bind(...values)
    .first<T>();
}

export function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== 'string') return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export function toBoolean(value: unknown) {
  return value === true || value === 1;
}

export function applyDefinedUpdates<T extends object>(current: T, updates: Partial<NoInfer<T>>): T {
  const supplied = Object.fromEntries(Object.entries(updates).filter(([, value]) => value !== undefined));
  return { ...current, ...supplied };
}
