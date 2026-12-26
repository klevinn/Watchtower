
import { and, eq } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type { Client } from "discord.js";

import { db } from "../database/client.js";
import * as schema from "../database/schema.js";
import { watches } from "../database/schema.js";
import { logger } from "../config/logger.js";
import {
    collectWatch,
    type CollectionResult
} from "./collection-service.js";
import { processCollection } from "./snapshot-service.js";
import { createNotificationService } from "./notification-service.js";

type RunnerDatabase = BetterSQLite3Database<typeof schema>;

type NotificationService = {
    deliverPending: () => Promise<{
        delivered: number;
        failed: number;
        waitingForChannel: number;
        skipped: boolean;
    }>;
};

type RunnerOptions = {
    database?: RunnerDatabase;
    collect?: typeof collectWatch;
    process?: typeof processCollection;
    notifications?: NotificationService;
};

export function createMonitoringRunner(
    client: Client,
    options: RunnerOptions = {}
) {
    const database = options.database ?? db;
    const collect = options.collect ?? collectWatch;
    const process = options.process ?? processCollection;
    const notifications = options.notifications
        ?? createNotificationService(client);

    const inFlight = new Set<number>();
    const activeOperations = new Set<Promise<unknown>>();

    let acceptingWork = true;

    function trackOperation<T>(operation: () => Promise<T>): Promise<T> {
        const promise = Promise.resolve().then(operation);

        activeOperations.add(promise);

        void promise.then(
            () => activeOperations.delete(promise),
            () => activeOperations.delete(promise)
        );

        return promise;
    }

    async function checkWatchInternal(
        watchId: number,
        guildId?: string
    ) {
        if (inFlight.has(watchId)) {
            return { status: "already_running" as const };
        }

        inFlight.add(watchId);

        try {
            const rows = await database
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

            const collection: CollectionResult = await collect(
                watch.url,
                watch.selector
            );

            const result = process(watch.id, collection);

            logger.info(
                { watchId, result: result.status },
                "Website check completed"
            );

            if (result.status === "changed") {
                try {
                    const delivery = await notifications.deliverPending();

                    if (delivery.failed > 0) {
                        logger.warn(
                            { watchId, delivery },
                            "Website check succeeded, but some notifications failed"
                        );
                    }
                } catch (error) {
                    logger.error(
                        { error, watchId },
                        "Website check succeeded, but notification delivery failed"
                    );
                }
            }

            return result;
        } catch (error) {
            logger.error(
                { error, watchId },
                "Website check failed"
            );

            return {
                status: "failed" as const,
                error
            };
        } finally {
            inFlight.delete(watchId);
        }
    }

    function checkWatch(watchId: number, guildId?: string) {
        if (!acceptingWork) {
            return Promise.resolve({
                status: "shutting_down" as const
            });
        }

        return trackOperation(
            () => checkWatchInternal(watchId, guildId)
        );
    }

    function checkAllActive(): Promise<void> {
        if (!acceptingWork) {
            return Promise.resolve();
        }

        return trackOperation(async () => {
            const active = await database
                .select({ id: watches.id })
                .from(watches)
                .where(eq(watches.status, "active"))
                .orderBy(watches.id);

            let checked = 0;
            let failed = 0;

            for (const watch of active) {
                const result = await checkWatchInternal(watch.id);

                if (
                    result.status === "failed" ||
                    result.status === "not_found_or_paused"
                ) {
                    failed += 1;
                } else if (result.status !== "already_running") {
                    checked += 1;
                }
            }

            let delivery;

            try {
                delivery = await notifications.deliverPending();
            } catch (error) {
                logger.error(
                    { error },
                    "Final notification delivery failed after the monitoring cycle"
                );
            }

            logger.info(
                {
                    total: active.length,
                    checked,
                    failed,
                    delivery
                },
                "Scheduled monitoring cycle completed"
            );
        });
    }

    function retryNotifications(): Promise<void> {
        if (!acceptingWork) {
            return Promise.resolve();
        }

        return trackOperation(async () => {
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
        });
    }

    async function stopAndWait(): Promise<void> {
        if (acceptingWork) {
            acceptingWork = false;
            logger.info("Monitoring runner is no longer accepting new work");
        }

        while (activeOperations.size > 0) {
            await Promise.allSettled([...activeOperations]);
        }

        logger.info("All monitoring runner operations have finished");
    }

    return {
        checkWatch,
        checkAllActive,
        retryNotifications,
        stopAndWait
    };
}
