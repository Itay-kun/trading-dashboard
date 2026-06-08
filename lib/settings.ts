// Settings store — persists API keys and config to SQLite.
// Keys are stored in the local DB only, never sent to any remote.
// process.env always takes precedence over DB values (so .env.local still works).

import { getDb } from "./db";

export type SettingKey =
  | "APIFY_API_TOKEN"
  | "FIRECRAWL_API_KEY"
  | "CLAUDE_DAILY_CAP"
  | "SYNC_RATE_GATE_SECONDS";

const SECRET_KEYS: Set<SettingKey> = new Set([
  "APIFY_API_TOKEN",
  "FIRECRAWL_API_KEY",
]);

export type SettingRow = {
  key: SettingKey;
  value: string;
  is_secret: 0 | 1;
  updated_at: number;
};

// Called once from getDb() initSchema — safe to call multiple times.
export function initSettingsSchema() {
  const db = getDb();
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL DEFAULT '',
      is_secret INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL DEFAULT (unixepoch())
    );
  `);
}

export function getSetting(key: SettingKey): string | null {
  // process.env always wins — allows .env.local override.
  if (process.env[key]) return process.env[key] as string;
  const db = getDb();
  const row = db
    .prepare(`SELECT value FROM settings WHERE key = ?`)
    .get(key) as { value: string } | undefined;
  return row?.value ?? null;
}

export function upsertSetting(key: SettingKey, value: string): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO settings (key, value, is_secret, updated_at)
     VALUES (?, ?, ?, unixepoch())
     ON CONFLICT(key) DO UPDATE SET
       value = excluded.value,
       updated_at = excluded.updated_at`
  ).run(key, value, SECRET_KEYS.has(key) ? 1 : 0);
}

export function getAllSettings(): SettingRow[] {
  const db = getDb();
  const rows = db
    .prepare(`SELECT key, value, is_secret, updated_at FROM settings ORDER BY key`)
    .all() as SettingRow[];
  return rows;
}

// Returns masked value ("apify_api_****") for secret keys in API responses.
export function maskSecret(value: string): string {
  if (!value || value.length <= 8) return "••••••••";
  return value.slice(0, 8) + "••••••••";
}
