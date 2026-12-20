
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";

import * as schema from "../../src/database/schema.js";

export function createTestDatabase() {
    const sqlite = new Database(":memory:");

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
  `);

    const db = drizzle(sqlite, { schema });

    return {
        db,
        close: () => sqlite.close()
    };
}
