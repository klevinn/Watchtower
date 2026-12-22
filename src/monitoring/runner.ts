import { and, eq } from "drizzle-orm";
import { db } from "../database/client.js";
import { watches } from "../database/schema.js";
import { logger } from "../config/logger.js";
import { collectWatch } from "./collection-service.js";
import { processCollection } from "./snapshot-service.js";
import { createNotificationService } from "./notification-service.js";
import type { Client } from "discord.js";

export function createMonitoringRunner(client: Client) {
    const notifications = createNotificationService(client);
    const inFlight = new Set<number>();

    async function checkWatch(watchId: number, guildId?: string) {
        if (inFlight.has(watchId)) {
            return { status: "already_running" as const };
        }

        inFlight.add(watchId);

        try {
            const rows = await db
                .select()
                .from(watches)
                .where(and(
                    eq(watches.id, watchId),
                    eq(watches.status, "active"),
                    guildId ? eq(watches.guildId, guildId) : undefined
                ))
                .limit(1);

            const watch = rows[0];

            if (!watch) {
                return { status: "not_found_or_paused" as const };
            }

            const collection = await collectWatch(watch.url, watch.selector);
            const result = processCollection(watch.id, collection);

            logger.info(
                { watchId, result: result.status },
                "Website check completed"
            );

            if (result.status === "changed") {
                await notifications.deliverPending();
            }

            return result;
        } catch (error) {
            logger.error(
                { error, watchId },
                "Website check failed; existing snapshot was retained"
            );

            return {
                status: "failed" as const,
                error
            };
        } finally {
            inFlight.delete(watchId);
        }
    }

    async function checkAllActive(): Promise<void> {
        const active = await db
            .select({ id: watches.id })
            .from(watches)
            .where(eq(watches.status, "active"))
            .orderBy(watches.id);

        for (const watch of active) {
            await checkWatch(watch.id);
        }

        const delivery = await notifications.deliverPending();

        logger.info(
            { checked: active.length, delivery },
            "Scheduled monitoring cycle completed"
        );
    }

    async function retryNotifications(): Promise<void> {
        try {
            const result = await notifications.deliverPending();

            if (
                result.delivered ||
                result.failed ||
                result.waitingForChannel
            ) {
                logger.info(result, "Notification queue processed");
            }
        } catch (error) {
            logger.error(
                { error },
                "Failed to process the notification queue"
            );
        }
    }

    return {
        checkWatch,
        checkAllActive,
        retryNotifications
    };
}