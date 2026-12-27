import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";

import { deduplicateWatches } from "../../../src/database/watch-deduplication.js";

describe("Watch deduplication migration", () => {
    it("preserves one watch and migrates pending outbox work", () => {
        const sqlite = new Database(":memory:");

        sqlite.exec(`
            CREATE TABLE watches (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                guild_id TEXT NOT NULL,
                url TEXT NOT NULL,
                selector TEXT,
                status TEXT NOT NULL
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
                attempts INTEGER NOT NULL,
                next_attempt_at INTEGER NOT NULL,
                delivered_at INTEGER,
                last_error TEXT,
                FOREIGN KEY (watch_id) REFERENCES watches(id) ON DELETE CASCADE
            );

            CREATE TABLE snapshots (
                watch_id INTEGER PRIMARY KEY,
                content TEXT NOT NULL,
                content_hash TEXT NOT NULL,
                final_url TEXT NOT NULL,
                fetched_at INTEGER NOT NULL,
                FOREIGN KEY (watch_id) REFERENCES watches(id) ON DELETE CASCADE
            );

            INSERT INTO watches (guild_id, url, selector, status)
            VALUES ('guild-1', 'https://example.com/', NULL, 'active');
            INSERT INTO watches (guild_id, url, selector, status)
            VALUES ('guild-1', 'https://example.com/', NULL, 'active');
            INSERT INTO notification_outbox (
                watch_id, guild_id, url, selector,
                previous_hash, current_hash, diff_json,
                created_at, attempts, next_attempt_at
            )
            VALUES (
                2, 'guild-1', 'https://example.com/', NULL,
                'old', 'new', '{}',
                1000, 0, 1000
            );

            INSERT INTO snapshots (
                watch_id, content, content_hash,
                final_url, fetched_at
            )
            VALUES (
                2, 'Existing content', 'existing-hash',
                'https://example.com/', 1000
            );
        `);

        deduplicateWatches(sqlite);

        const watches = sqlite.prepare(
            "SELECT id FROM watches"
        ).all() as Array<{ id: number }>;
        const outbox = sqlite.prepare(
            "SELECT watch_id FROM notification_outbox"
        ).get() as { watch_id: number };
        const snapshot = sqlite.prepare(
            "SELECT watch_id, content FROM snapshots"
        ).get() as { watch_id: number; content: string };

        expect(watches).toEqual([{ id: 1 }]);
        expect(outbox.watch_id).toBe(1);
        expect(snapshot).toEqual({
            watch_id: 1,
            content: "Existing content"
        });

        sqlite.exec(`
            CREATE UNIQUE INDEX watches_guild_url_whole_page_idx
            ON watches (guild_id, url)
            WHERE selector IS NULL;
        `);

        expect(() => sqlite.exec(`
            INSERT INTO watches (guild_id, url, selector, status)
            VALUES ('guild-1', 'https://example.com/', NULL, 'active');
        `)).toThrow();

        sqlite.close();
    });
});
