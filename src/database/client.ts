import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";

import { env } from "../config/env.js";
import { logger } from "../config/logger.js";
import * as schema from "./schema.js";
import { deduplicateWatches } from "./watch-deduplication.js";

const inMemoryDatabase = env.DATABASE_PATH === ":memory:";
const databasePath = inMemoryDatabase
    ? ":memory:"
    : resolve(env.DATABASE_PATH);

if (!inMemoryDatabase) {
    mkdirSync(dirname(databasePath), {
        recursive: true
    });
}

const sqlite = new Database(databasePath);

sqlite.pragma("journal_mode = WAL");
sqlite.pragma("foreign_keys = ON");
sqlite.pragma("busy_timeout = 5000");

sqlite.exec(`
    CREATE TABLE IF NOT EXISTS watches (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        url TEXT NOT NULL,
        selector TEXT,
        status TEXT NOT NULL DEFAULT 'active'
            CHECK (status IN ('active', 'paused')),
        created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS watches_guild_id_idx
        ON watches (guild_id);

    CREATE TABLE IF NOT EXISTS snapshots (
        watch_id INTEGER PRIMARY KEY,
        content TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        final_url TEXT NOT NULL,
        fetched_at INTEGER NOT NULL,
        FOREIGN KEY (watch_id)
            REFERENCES watches(id)
            ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS snapshots_fetched_at_idx
        ON snapshots (fetched_at);

    CREATE TABLE IF NOT EXISTS guild_settings (
        guild_id TEXT PRIMARY KEY,
        notification_channel_id TEXT NOT NULL,
        updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notification_outbox (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        watch_id INTEGER NOT NULL,
        guild_id TEXT NOT NULL,
        url TEXT NOT NULL,
        selector TEXT,
        previous_hash TEXT NOT NULL,
        current_hash TEXT NOT NULL,
        diff_json TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        next_attempt_at INTEGER NOT NULL,
        delivered_at INTEGER,
        last_error TEXT,
        FOREIGN KEY (watch_id)
            REFERENCES watches(id)
            ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS notification_outbox_pending_idx
        ON notification_outbox (delivered_at, next_attempt_at);

    CREATE INDEX IF NOT EXISTS notification_outbox_guild_idx
        ON notification_outbox (guild_id);
`);

deduplicateWatches(sqlite);

sqlite.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS watches_guild_url_selector_idx
        ON watches (guild_id, url, selector)
        WHERE selector IS NOT NULL;

    CREATE UNIQUE INDEX IF NOT EXISTS watches_guild_url_whole_page_idx
        ON watches (guild_id, url)
        WHERE selector IS NULL;
`);

export const db = drizzle(sqlite, { schema });

let databaseClosed = false;

export function closeDatabase(): void {
    if (databaseClosed) {
        return;
    }

    sqlite.close();
    databaseClosed = true;

    logger.info("Database connection closed");
}

logger.info(
    { databasePath },
    "Database initialised successfully"
);