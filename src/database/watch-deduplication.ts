import type Database from "better-sqlite3";

export function deduplicateWatches(
    sqlite: Database.Database
): void {
    const migration = sqlite.transaction(() => {
        sqlite.exec(`
        CREATE TEMP TABLE IF NOT EXISTS watch_duplicate_map (
            duplicate_id INTEGER PRIMARY KEY,
            survivor_id INTEGER NOT NULL
        );

        DELETE FROM watch_duplicate_map;

        INSERT INTO watch_duplicate_map (duplicate_id, survivor_id)
        SELECT
            duplicate_watch.id,
            survivor_watch.survivor_id
        FROM watches AS duplicate_watch
        JOIN (
            SELECT
                guild_id,
                url,
                selector,
                MIN(id) AS survivor_id
            FROM watches
            GROUP BY guild_id, url, selector
        ) AS survivor_watch
            ON survivor_watch.guild_id = duplicate_watch.guild_id
            AND survivor_watch.url = duplicate_watch.url
            AND survivor_watch.selector IS duplicate_watch.selector
        WHERE duplicate_watch.id != survivor_watch.survivor_id;

        UPDATE notification_outbox
        SET watch_id = (
            SELECT survivor_id
            FROM watch_duplicate_map
            WHERE duplicate_id = notification_outbox.watch_id
        )
        WHERE watch_id IN (
            SELECT duplicate_id
            FROM watch_duplicate_map
        );

        CREATE TEMP TABLE IF NOT EXISTS survivor_snapshot_source (
            survivor_id INTEGER PRIMARY KEY,
            snapshot_source INTEGER NOT NULL
        );

        DELETE FROM survivor_snapshot_source;

        INSERT INTO survivor_snapshot_source (
            survivor_id,
            snapshot_source
        )
        SELECT
            duplicate_watch.survivor_id,
            MIN(duplicate_watch.duplicate_id)
        FROM watch_duplicate_map AS duplicate_watch
        JOIN snapshots
            ON snapshots.watch_id = duplicate_watch.duplicate_id
        WHERE NOT EXISTS (
            SELECT 1
            FROM snapshots AS survivor_snapshot
            WHERE survivor_snapshot.watch_id =
                duplicate_watch.survivor_id
        )
        GROUP BY duplicate_watch.survivor_id;

        DELETE FROM snapshots
        WHERE watch_id IN (
            SELECT duplicate_id
            FROM watch_duplicate_map
        )
        AND watch_id NOT IN (
            SELECT snapshot_source
            FROM survivor_snapshot_source
        );

        UPDATE snapshots
        SET watch_id = (
            SELECT survivor_id
            FROM survivor_snapshot_source
            WHERE snapshot_source = snapshots.watch_id
        )
        WHERE watch_id IN (
            SELECT snapshot_source
            FROM survivor_snapshot_source
        );

        DELETE FROM watches
        WHERE id IN (
            SELECT duplicate_id
            FROM watch_duplicate_map
        );

        DROP TABLE watch_duplicate_map;
        DROP TABLE survivor_snapshot_source;
        `);
    });

    migration();
}
