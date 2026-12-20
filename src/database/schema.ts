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

export type Watch = typeof watches.$inferSelect;
export type NewWatch = typeof watches.$inferInsert;
