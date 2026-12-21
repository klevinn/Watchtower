import {
    index,
    integer,
    sqliteTable,
    text
} from "drizzle-orm/sqlite-core";

export const watches = sqliteTable(
    "watches",
    {
        id: integer("id").primaryKey({ autoIncrement: true }),
        guildId: text("guild_id").notNull(),
        url: text("url").notNull(),
        selector: text("selector"),
        status: text("status", {
            enum: ["active", "paused"]
        })
            .notNull()
            .default("active"),
        createdAt: integer("created_at").notNull()
    },
    (table) => [
        index("watches_guild_id_idx").on(table.guildId)
    ]
);

export const snapshots = sqliteTable(
    "snapshots",
    {
        watchId: integer("watch_id")
            .primaryKey()
            .references(() => watches.id, {
                onDelete: "cascade"
            }),

        content: text("content").notNull(),
        contentHash: text("content_hash").notNull(),
        finalUrl: text("final_url").notNull(),
        fetchedAt: integer("fetched_at").notNull()
    },
    (table) => [
        index("snapshots_fetched_at_idx").on(table.fetchedAt)
    ]
);

export type Watch = typeof watches.$inferSelect;
export type NewWatch = typeof watches.$inferInsert;

export type Snapshot = typeof snapshots.$inferSelect;
export type NewSnapshot = typeof snapshots.$inferInsert;