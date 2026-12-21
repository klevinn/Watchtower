import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";

import { env } from "../config/env.js";
import { logger } from "../config/logger.js";
import * as schema from "./schema.js";

const databasePath = resolve(env.DATABASE_PATH);

mkdirSync(dirname(databasePath), { recursive: true });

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
`);

export const db = drizzle(sqlite, { schema });

export function closeDatabase(): void {
    sqlite.close();
    logger.info("Database connection closed");
}

logger.info(
    { databasePath },
    "Database initialised successfully"
);