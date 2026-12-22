import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const watches = sqliteTable("watches", {
    id: integer("id").primaryKey({ autoIncrement: true }),
    guildId: text("guild_id").notNull(),
    url: text("url").notNull(),
    selector: text("selector"),
    status: text("status", { enum: ["active", "paused"] }).notNull().default("active"),
    createdAt: integer("created_at").notNull()
}, (table) => [index("watches_guild_id_idx").on(table.guildId)]);

export const snapshots = sqliteTable("snapshots", {
    watchId: integer("watch_id").primaryKey().references(() => watches.id, { onDelete: "cascade" }),
    content: text("content").notNull(),
    contentHash: text("content_hash").notNull(),
    finalUrl: text("final_url").notNull(),
    fetchedAt: integer("fetched_at").notNull()
}, (table) => [index("snapshots_fetched_at_idx").on(table.fetchedAt)]);

export const guildSettings = sqliteTable("guild_settings", {
    guildId: text("guild_id").primaryKey(),
    notificationChannelId: text("notification_channel_id").notNull(),
    updatedAt: integer("updated_at").notNull()
});

export const notificationOutbox = sqliteTable("notification_outbox", {
    id: integer("id").primaryKey({ autoIncrement: true }),
    watchId: integer("watch_id").notNull().references(() => watches.id, { onDelete: "cascade" }),
    guildId: text("guild_id").notNull(),
    url: text("url").notNull(),
    selector: text("selector"),
    previousHash: text("previous_hash").notNull(),
    currentHash: text("current_hash").notNull(),
    diffJson: text("diff_json").notNull(),
    createdAt: integer("created_at").notNull(),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: integer("next_attempt_at").notNull(),
    deliveredAt: integer("delivered_at"),
    lastError: text("last_error")
}, (table) => [
    index("notification_outbox_pending_idx").on(table.deliveredAt, table.nextAttemptAt),
    index("notification_outbox_guild_idx").on(table.guildId)
]);

export type Watch = typeof watches.$inferSelect;
export type NewWatch = typeof watches.$inferInsert;
export type Snapshot = typeof snapshots.$inferSelect;
export type NewSnapshot = typeof snapshots.$inferInsert;
export type NotificationOutboxItem = typeof notificationOutbox.$inferSelect;