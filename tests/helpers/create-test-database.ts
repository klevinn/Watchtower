import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "../../src/database/schema.js";

export function createTestDatabase() {
    const sqlite = new Database(":memory:");

    sqlite.pragma("foreign_keys = ON");

    sqlite.exec(`
        CREATE TABLE watches (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            guild_id TEXT NOT NULL,
            url TEXT NOT NULL,
            selector TEXT,
            status TEXT NOT NULL DEFAULT 'active'
                CHECK (status IN ('active', 'paused')),
            created_at INTEGER NOT NULL
        );

        CREATE INDEX watches_guild_id_idx
            ON watches (guild_id);

        CREATE TABLE snapshots (
            watch_id INTEGER PRIMARY KEY,
            content TEXT NOT NULL,
            content_hash TEXT NOT NULL,
            final_url TEXT NOT NULL,
            fetched_at INTEGER NOT NULL,
            FOREIGN KEY (watch_id) REFERENCES watches(id) ON DELETE CASCADE
        );

        CREATE INDEX snapshots_fetched_at_idx
            ON snapshots (fetched_at);

        CREATE TABLE guild_settings (
            guild_id TEXT PRIMARY KEY,
            notification_channel_id TEXT NOT NULL,
            updated_at INTEGER NOT NULL
        );

        CREATE TABLE notification_outbox (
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
            FOREIGN KEY (watch_id) REFERENCES watches(id) ON DELETE CASCADE
        );

        CREATE INDEX notification_outbox_pending_idx
            ON notification_outbox (delivered_at, next_attempt_at);

        CREATE INDEX notification_outbox_guild_idx
            ON notification_outbox (guild_id);

        CREATE UNIQUE INDEX watches_guild_url_selector_idx
            ON watches (guild_id, url, selector)
            WHERE selector IS NOT NULL;

        CREATE UNIQUE INDEX watches_guild_url_whole_page_idx
            ON watches (guild_id, url)
            WHERE selector IS NULL;
    `);

    const db = drizzle(sqlite, { schema });

    return {
        db,
        close: () => sqlite.close()
    };
}