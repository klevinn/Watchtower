
import { and, asc, eq, lte, isNull } from "drizzle-orm";
import {
    EmbedBuilder,
    type Client,
    type TextBasedChannel
} from "discord.js";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { z } from "zod";

import { db } from "../database/client.js";
import * as schema from "../database/schema.js";
import { notificationOutbox } from "../database/schema.js";
import { getNotificationChannel } from "./settings-service.js";
import { logger } from "../config/logger.js";

const textDiffSchema = z.object({
    added: z.array(z.string()),
    removed: z.array(z.string())
});

const MAX_RETRY_DELAY_MS = 60 * 60 * 1000;
const INITIAL_RETRY_DELAY_MS = 30 * 1000;

type NotificationDatabase = BetterSQLite3Database<typeof schema>;

type NotificationServiceOptions = {
    database?: NotificationDatabase;
    getChannel?: (guildId: string) => Promise<string | null>;
};

type DeliverySummary = {
    delivered: number;
    failed: number;
    waitingForChannel: number;
    skipped: boolean;
};

function isSendableChannel(channel: unknown): channel is TextBasedChannel & {
    send: (options: unknown) => Promise<unknown>;
} {
    return Boolean(
        channel &&
        typeof channel === "object" &&
        "isTextBased" in channel &&
        typeof (channel as { isTextBased?: unknown }).isTextBased === "function" &&
        (channel as { isTextBased: () => boolean }).isTextBased() &&
        "send" in channel &&
        typeof (channel as { send?: unknown }).send === "function"
    );
}

export function createNotificationService(
    client: Client,
    options: NotificationServiceOptions = {}
) {
    const database = options.database ?? db;
    const getChannel = options.getChannel ?? getNotificationChannel;

    let deliveryInProgress = false;

    async function deliverPending(): Promise<DeliverySummary> {
        const summary: DeliverySummary = {
            delivered: 0,
            failed: 0,
            waitingForChannel: 0,
            skipped: false
        };

        if (deliveryInProgress) {
            logger.debug(
                "Skipping notification delivery because another delivery batch is running"
            );

            return {
                ...summary,
                skipped: true
            };
        }

        deliveryInProgress = true;

        try {
            const now = Date.now();

            const pending = await database
                .select()
                .from(notificationOutbox)
                .where(and(
                    isNull(notificationOutbox.deliveredAt),
                    lte(notificationOutbox.nextAttemptAt, now)
                ))
                .orderBy(asc(notificationOutbox.id))
                .limit(50);

            for (const item of pending) {
                try {
                    const channelId = await getChannel(item.guildId);

                    if (!channelId) {
                        summary.waitingForChannel += 1;
                        continue;
                    }

                    const channel = await client.channels.fetch(channelId);

                    if (!isSendableChannel(channel)) {
                        throw new Error(
                            "Configured notification channel is not a sendable text channel"
                        );
                    }

                    const diff = textDiffSchema.parse(
                        JSON.parse(item.diffJson)
                    );

                    const added = diff.added.length
                        ? diff.added.slice(0, 8).map((line) => `+ ${line}`).join("\n")
                        : "None";

                    const removed = diff.removed.length
                        ? diff.removed.slice(0, 8).map((line) => `- ${line}`).join("\n")
                        : "None";

                    const embed = new EmbedBuilder()
                        .setTitle(`Website change detected · Watch #${item.watchId}`)
                        .setURL(item.url)
                        .setDescription(
                            `**Website:** ${item.url}\n` +
                            `**Target:** ${item.selector ?? "Entire webpage"}`
                        )
                        .addFields(
                            {
                                name: "Added",
                                value: added.slice(0, 1024),
                                inline: false
                            },
                            {
                                name: "Removed",
                                value: removed.slice(0, 1024),
                                inline: false
                            }
                        )
                        .setTimestamp(new Date(item.createdAt));

                    await channel.send({
                        embeds: [embed],
                        allowedMentions: { parse: [] }
                    });

                    await database.update(notificationOutbox)
                        .set({
                            deliveredAt: Date.now(),
                            lastError: null
                        })
                        .where(eq(notificationOutbox.id, item.id));

                    summary.delivered += 1;
                } catch (error) {
                    const attempts = item.attempts + 1;

                    const retryDelay = Math.min(
                        INITIAL_RETRY_DELAY_MS * (2 ** Math.min(attempts - 1, 10)),
                        MAX_RETRY_DELAY_MS
                    );

                    try {
                        await database.update(notificationOutbox)
                            .set({
                                attempts,
                                nextAttemptAt: Date.now() + retryDelay,
                                lastError: error instanceof Error
                                    ? error.message.slice(0, 1000)
                                    : "Unknown notification delivery error"
                            })
                            .where(eq(notificationOutbox.id, item.id));
                    } catch (persistenceError) {
                        logger.error(
                            {
                                error: persistenceError,
                                originalError: error,
                                outboxId: item.id,
                                watchId: item.watchId
                            },
                            "Failed to record notification delivery failure"
                        );

                        summary.failed += 1;
                        continue;
                    }

                    summary.failed += 1;

                    logger.error(
                        {
                            error,
                            outboxId: item.id,
                            watchId: item.watchId,
                            attempts
                        },
                        "Notification delivery failed; it will be retried"
                    );
                }
            }

            return summary;
        } finally {
            deliveryInProgress = false;
        }
    }

    return {
        deliverPending
    };
}
