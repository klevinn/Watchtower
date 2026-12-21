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
            FOREIGN KEY (watch_id)
                REFERENCES watches(id)
                ON DELETE CASCADE
        );

        CREATE INDEX snapshots_fetched_at_idx
            ON snapshots (fetched_at);
    `);

  const db = drizzle(sqlite, { schema });

  return {
    db,
    close: () => sqlite.close()
  };
}