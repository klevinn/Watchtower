
import {
    and,
    eq
} from "drizzle-orm";

import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";

import { db } from "../database/client.js";
import * as schema from "../database/schema.js";
import { watches } from "../database/schema.js";
import { logger } from "../config/logger.js";
import {
    validateHttpUrl
} from "../collectors/http/url-security.js";

type WatchDatabase = BetterSQLite3Database<typeof schema>;

export type AddWatchResult =
    | { success: true; watchId: number; url: string }
    | {
        success: false;
        reason: "invalid_url" | "invalid_selector" | "duplicate";
    };

export type WatchStatusResult =
    | { success: true; status: "active" | "paused" }
    | { success: false; reason: "not_found" | "already_in_status" };

const MAX_URL_LENGTH = 2048;

function isUniqueConstraintError(error: unknown): boolean {
    return typeof error === "object"
        && error !== null
        && "code" in error
        && error.code === "SQLITE_CONSTRAINT_UNIQUE";
}

function validateUrl(input: string): URL | null {
    try {
        return validateHttpUrl(input);
    } catch {
        return null;
    }
}

export function createWatchService(database: WatchDatabase) {
    async function addWatch(
        guildId: string,
        rawUrl: string,
        rawSelector?: string
    ): Promise<AddWatchResult> {
        const parsedUrl = validateUrl(rawUrl);

        if (!parsedUrl || parsedUrl.toString().length > MAX_URL_LENGTH) {
            return { success: false, reason: "invalid_url" };
        }

        const selector = rawSelector?.trim() || null;

        if (selector && selector.length > 500) {
            return { success: false, reason: "invalid_selector" };
        }

        const url = parsedUrl.toString();

        try {
            const existingWatches = await database
                .select()
                .from(watches)
                .where(eq(watches.guildId, guildId));

            const duplicate = existingWatches.some(
                (watch) => watch.url === url && watch.selector === selector
            );

            if (duplicate) {
                return { success: false, reason: "duplicate" };
            }

            const result = await database
                .insert(watches)
                .values({
                    guildId,
                    url,
                    selector,
                    status: "active",
                    createdAt: Date.now()
                })
                .returning({ id: watches.id });

            const inserted = result[0];

            if (!inserted) {
                throw new Error("Watch insertion did not return an ID");
            }

            logger.info(
                {
                    watchId: inserted.id,
                    guildId,
                    hasSelector: selector !== null
                },
                "Website registered"
            );

            return {
                success: true,
                watchId: inserted.id,
                url
            };
        } catch (error) {
            if (isUniqueConstraintError(error)) {
                return {
                    success: false,
                    reason: "duplicate"
                };
            }

            logger.error(
                { error, guildId, watchUrlLength: url.length },
                "Failed to register website"
            );

            throw error;
        }
    }

    async function listWatches(guildId: string) {
        return database
            .select()
            .from(watches)
            .where(eq(watches.guildId, guildId))
            .orderBy(watches.id);
    }

    async function removeWatch(
        guildId: string,
        watchId: number
    ): Promise<boolean> {
        try {
            const result = await database
                .delete(watches)
                .where(
                    and(
                        eq(watches.id, watchId),
                        eq(watches.guildId, guildId)
                    )
                )
                .returning({ id: watches.id });

            const removed = result.length > 0;

            if (removed) {
                logger.info(
                    { watchId, guildId },
                    "Website registration removed"
                );
            }

            return removed;
        } catch (error) {
            logger.error(
                { error, watchId, guildId },
                "Failed to remove website registration"
            );

            throw error;
        }
    }

    async function setWatchStatus(
        guildId: string,
        watchId: number,
        targetStatus: "active" | "paused"
    ): Promise<WatchStatusResult> {
        try {
            const existing = await database
                .select({
                    id: watches.id,
                    status: watches.status
                })
                .from(watches)
                .where(
                    and(
                        eq(watches.id, watchId),
                        eq(watches.guildId, guildId)
                    )
                )
                .limit(1);

            const watch = existing[0];

            if (!watch) {
                return {
                    success: false,
                    reason: "not_found"
                };
            }

            if (watch.status === targetStatus) {
                return {
                    success: false,
                    reason: "already_in_status"
                };
            }

            await database
                .update(watches)
                .set({ status: targetStatus })
                .where(
                    and(
                        eq(watches.id, watchId),
                        eq(watches.guildId, guildId)
                    )
                );

            logger.info(
                { watchId, guildId, status: targetStatus },
                "Website monitoring status updated"
            );

            return {
                success: true,
                status: targetStatus
            };
        } catch (error) {
            logger.error(
                { error, watchId, guildId, targetStatus },
                "Failed to update website monitoring status"
            );

            throw error;
        }
    }

    async function pauseWatch(
        guildId: string,
        watchId: number
    ): Promise<WatchStatusResult> {
        return setWatchStatus(guildId, watchId, "paused");
    }

    async function resumeWatch(
        guildId: string,
        watchId: number
    ): Promise<WatchStatusResult> {
        return setWatchStatus(guildId, watchId, "active");
    }

    return {
        addWatch,
        listWatches,
        removeWatch,
        pauseWatch,
        resumeWatch
    };
}

const productionWatchService = createWatchService(db);

export const addWatch = productionWatchService.addWatch;
export const listWatches = productionWatchService.listWatches;
export const removeWatch = productionWatchService.removeWatch;
export const pauseWatch = productionWatchService.pauseWatch;
export const resumeWatch = productionWatchService.resumeWatch;
