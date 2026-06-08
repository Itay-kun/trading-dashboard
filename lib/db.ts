import Database from "better-sqlite3";
import path from "path";
import fs from "fs";

import { tagText } from "./ticker-tagger";
import { SEED_TICKERS } from "./tickers";
import { initSettingsSchema } from "./settings";
import type {
  Item,
  NormalizedItem,
  SentimentLabel,
  SourceType,
  TaggedTicker,
  TrendWindow,
} from "./types";

const DB_PATH = path.join(process.cwd(), "db", "tradingdashboard.db");

let _db: Database.Database | null = null;

export function getDb(): Database.Database {
  if (_db) return _db;
  const dir = path.dirname(DB_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  _db = new Database(DB_PATH);
  _db.pragma("journal_mode = WAL");
  _db.pragma("foreign_keys = ON");
  initSchema(_db);
  seedTickers(_db);
  return _db;
}

function initSchema(database: Database.Database) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS sources (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_type TEXT NOT NULL CHECK(source_type IN ('twitter','reddit','rss','hn')),
      handle TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      last_synced_at INTEGER,
      created_at INTEGER NOT NULL DEFAULT (unixepoch()),
      UNIQUE(source_type, handle)
    );

    CREATE TABLE IF NOT EXISTS items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_type TEXT NOT NULL,
      external_id TEXT NOT NULL,
      url TEXT NOT NULL,
      title TEXT,
      body TEXT,
      author TEXT,
      published_at INTEGER NOT NULL,
      lang TEXT NOT NULL DEFAULT 'en',
      engagement_raw INTEGER NOT NULL DEFAULT 0,
      engagement_norm REAL NOT NULL DEFAULT 0,
      sentiment_label TEXT CHECK(sentiment_label IN ('positive','negative','neutral')),
      sentiment_score REAL,
      sentiment_detail TEXT,
      raw_json TEXT,
      created_at INTEGER NOT NULL DEFAULT (unixepoch()),
      UNIQUE(source_type, external_id)
    );

    CREATE TABLE IF NOT EXISTS item_tickers (
      item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
      ticker_id INTEGER NOT NULL REFERENCES tickers(id) ON DELETE CASCADE,
      PRIMARY KEY (item_id, ticker_id)
    );

    CREATE TABLE IF NOT EXISTS tickers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticker_symbol TEXT NOT NULL UNIQUE,
      display_name TEXT,
      category TEXT NOT NULL DEFAULT 'stock',
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL DEFAULT (unixepoch())
    );

    CREATE TABLE IF NOT EXISTS trend_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticker_id INTEGER NOT NULL REFERENCES tickers(id) ON DELETE CASCADE,
      window TEXT NOT NULL CHECK(window IN ('1h','24h','7d')),
      mention_count INTEGER NOT NULL DEFAULT 0,
      velocity REAL NOT NULL DEFAULT 0,
      sentiment_avg REAL,
      has_spike INTEGER NOT NULL DEFAULT 0,
      computed_at INTEGER NOT NULL DEFAULT (unixepoch()),
      UNIQUE(ticker_id, window)
    );

    CREATE INDEX IF NOT EXISTS idx_items_published_at ON items(published_at DESC);
    CREATE INDEX IF NOT EXISTS idx_items_source_type  ON items(source_type);
    CREATE INDEX IF NOT EXISTS idx_item_tickers_ticker ON item_tickers(ticker_id);
  `);

  // Initialize settings table alongside the rest of the schema
  initSettingsSchema();
}

function seedTickers(database: Database.Database) {
  const insert = database.prepare(`
    INSERT OR IGNORE INTO tickers (ticker_symbol, display_name, category)
    VALUES (@ticker_symbol, @display_name, @category)
  `);
  const insertMany = database.transaction((tickers: typeof SEED_TICKERS) => {
    for (const t of tickers) insert.run(t);
  });
  insertMany(SEED_TICKERS);
}

// ---------------------------------------------------------------------------
// Read helpers
// ---------------------------------------------------------------------------

export function getExistingExternalIds(
  sourceType: SourceType,
  externalIds: string[],
): Set<string> {
  if (externalIds.length === 0) return new Set();
  const db = getDb();
  const placeholders = externalIds.map(() => "?").join(",");
  const rows = db
    .prepare(
      `SELECT external_id FROM items WHERE source_type = ? AND external_id IN (${placeholders})`,
    )
    .all(sourceType, ...externalIds) as { external_id: string }[];
  return new Set(rows.map((r) => r.external_id));
}

export function queryItems(
  filters: {
    sourceType?: SourceType;
    tickerSymbol?: string;
    lang?: string;
    limit?: number;
    offset?: number;
  } = {},
): Item[] {
  const db = getDb();
  const conditions: string[] = [];
  const params: (string | number)[] = [];

  if (filters.sourceType) {
    conditions.push("i.source_type = ?");
    params.push(filters.sourceType);
  }
  if (filters.lang) {
    conditions.push("i.lang = ?");
    params.push(filters.lang);
  }
  if (filters.tickerSymbol) {
    conditions.push(
      "EXISTS (SELECT 1 FROM item_tickers it JOIN tickers tk ON it.ticker_id = tk.id WHERE it.item_id = i.id AND tk.ticker_symbol = ?)",
    );
    params.push(filters.tickerSymbol);
  }

  const where =
    conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const limit = filters.limit ?? 50;
  const offset = filters.offset ?? 0;

  return db
    .prepare(
      `SELECT i.*, GROUP_CONCAT(tk.ticker_symbol) AS ticker_symbols
       FROM items i
       LEFT JOIN item_tickers it ON it.item_id = i.id
       LEFT JOIN tickers tk ON tk.id = it.ticker_id
       ${where}
       GROUP BY i.id
       ORDER BY i.published_at DESC
       LIMIT ? OFFSET ?`,
    )
    .all(...params, limit, offset) as Item[];
}

export function countItems(
  filters: {
    sourceType?: SourceType;
    tickerSymbol?: string;
    lang?: string;
  } = {},
): number {
  const db = getDb();
  const conditions: string[] = [];
  const params: (string | number)[] = [];

  if (filters.sourceType) {
    conditions.push("i.source_type = ?");
    params.push(filters.sourceType);
  }
  if (filters.lang) {
    conditions.push("i.lang = ?");
    params.push(filters.lang);
  }
  if (filters.tickerSymbol) {
    conditions.push(
      "EXISTS (SELECT 1 FROM item_tickers it JOIN tickers tk ON it.ticker_id = tk.id WHERE it.item_id = i.id AND tk.ticker_symbol = ?)",
    );
    params.push(filters.tickerSymbol);
  }

  const where =
    conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

  const row = db
    .prepare(
      `SELECT COUNT(DISTINCT i.id) AS cnt
       FROM items i
       LEFT JOIN item_tickers it ON it.item_id = i.id
       LEFT JOIN tickers tk ON tk.id = it.ticker_id
       ${where}`,
    )
    .get(...params) as { cnt: number };
  return row.cnt;
}

export function getItemById(id: number): Item | null {
  const db = getDb();
  return (
    (db
      .prepare(
        `SELECT i.*, GROUP_CONCAT(tk.ticker_symbol) AS ticker_symbols
         FROM items i
         LEFT JOIN item_tickers it ON it.item_id = i.id
         LEFT JOIN tickers tk ON tk.id = it.ticker_id
         WHERE i.id = ?
         GROUP BY i.id`,
      )
      .get(id) as Item | undefined) ?? null
  );
}

export function getSources() {
  const db = getDb();
  return db
    .prepare(
      `SELECT s.*, COUNT(i.id) AS item_count
       FROM sources s
       LEFT JOIN items i ON i.source_type = s.source_type
       GROUP BY s.id
       ORDER BY s.source_type, s.handle`,
    )
    .all();
}

export function queryTrendingTickers(
  window: TrendWindow,
  limit = 20,
): {
  ticker_symbol: string;
  mention_count: number;
  velocity: number;
  sentiment_avg: number | null;
  has_spike: number;
}[] {
  const db = getDb();
  return db
    .prepare(
      `SELECT tk.ticker_symbol, ts.mention_count, ts.velocity, ts.sentiment_avg, ts.has_spike
       FROM trend_snapshots ts
       JOIN tickers tk ON tk.id = ts.ticker_id
       WHERE ts.window = ? AND tk.enabled = 1
       ORDER BY ts.mention_count DESC, ts.velocity DESC
       LIMIT ?`,
    )
    .all(window, limit) as {
    ticker_symbol: string;
    mention_count: number;
    velocity: number;
    sentiment_avg: number | null;
    has_spike: number;
  }[];
}

export function getTrendHistory(
  tickerSymbol: string,
  window: TrendWindow,
  limit = 48,
): { computed_at: number; mention_count: number; velocity: number }[] {
  const db = getDb();
  return db
    .prepare(
      `SELECT ts.computed_at, ts.mention_count, ts.velocity
       FROM trend_snapshots ts
       JOIN tickers tk ON tk.id = ts.ticker_id
       WHERE tk.ticker_symbol = ? AND ts.window = ?
       ORDER BY ts.computed_at DESC
       LIMIT ?`,
    )
    .all(tickerSymbol, window, limit) as {
    computed_at: number;
    mention_count: number;
    velocity: number;
  }[];
}

// ---------------------------------------------------------------------------
// Write helpers
// ---------------------------------------------------------------------------

export function insertItems(items: NormalizedItem[]): {
  inserted: number;
  skipped: number;
} {
  if (items.length === 0) return { inserted: 0, skipped: 0 };
  const db = getDb();

  const stmt = db.prepare(`
    INSERT OR IGNORE INTO items
      (source_type, external_id, url, title, body, author,
       published_at, lang, engagement_raw, raw_json)
    VALUES
      (@source_type, @external_id, @url, @title, @body, @author,
       @published_at, @lang, @engagement_raw, @raw_json)
  `);

  let inserted = 0;
  let skipped = 0;

  const insertMany = db.transaction((rows: NormalizedItem[]) => {
    for (const item of rows) {
      const result = stmt.run({
        ...item,
        raw_json: item.raw_json ? JSON.stringify(item.raw_json) : null,
      });
      if (result.changes > 0) {
        inserted++;
        const newId = Number(result.lastInsertRowid);
        const text = [item.title, item.body].filter(Boolean).join(" ");
        if (text) tagTickers(newId, text);
      } else {
        skipped++;
      }
    }
  });

  insertMany(items);
  return { inserted, skipped };
}

export function tagTickers(itemId: number, text: string): void {
  const db = getDb();
  const tagged: TaggedTicker[] = tagText(text);
  if (tagged.length === 0) return;

  const findTicker = db.prepare(
    `SELECT id FROM tickers WHERE ticker_symbol = ? AND enabled = 1`,
  );
  const insertTag = db.prepare(
    `INSERT OR IGNORE INTO item_tickers (item_id, ticker_id) VALUES (?, ?)`,
  );

  const tagAll = db.transaction(() => {
    for (const { symbol } of tagged) {
      const row = findTicker.get(symbol) as { id: number } | undefined;
      if (row) insertTag.run(itemId, row.id);
    }
  });
  tagAll();
}

export function updateItemSentiment(
  itemId: number,
  label: SentimentLabel,
  score: number,
  detail: string | null,
): void {
  const db = getDb();
  db.prepare(
    `UPDATE items SET sentiment_label = ?, sentiment_score = ?, sentiment_detail = ? WHERE id = ?`,
  ).run(label, score, detail, itemId);
}

export function getItemsForSentiment(limit = 50): {
  id: number;
  body: string | null;
  title: string | null;
}[] {
  const db = getDb();
  return db
    .prepare(
      `SELECT id, body, title FROM items
       WHERE sentiment_label IS NULL AND (body IS NOT NULL OR title IS NOT NULL)
       ORDER BY published_at DESC
       LIMIT ?`,
    )
    .all(limit) as { id: number; body: string | null; title: string | null }[];
}
