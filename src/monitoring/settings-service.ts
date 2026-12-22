import { eq } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { db } from "../database/client.js";
import * as schema from "../database/schema.js";
import { guildSettings } from "../database/schema.js";

type SettingsDatabase = BetterSQLite3Database<typeof schema>;

export function createSettingsService(database: SettingsDatabase) {
    async function setNotificationChannel(
        guildId: string,
        channelId: string
    ): Promise<void> {
        await database.insert(guildSettings)
            .values({
                guildId,
                notificationChannelId: channelId,
                updatedAt: Date.now()
            })
            .onConflictDoUpdate({
                target: guildSettings.guildId,
                set: {
                    notificationChannelId: channelId,
                    updatedAt: Date.now()
                }
            });
    }

    async function getNotificationChannel(
        guildId: string
    ): Promise<string | null> {
        const row = await database
            .select({
                channelId: guildSettings.notificationChannelId
            })
            .from(guildSettings)
            .where(eq(guildSettings.guildId, guildId))
            .limit(1);

        return row[0]?.channelId ?? null;
    }

    return {
        setNotificationChannel,
        getNotificationChannel
    };
}

const service = createSettingsService(db);

export const setNotificationChannel = service.setNotificationChannel;
export const getNotificationChannel = service.getNotificationChannel;