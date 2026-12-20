
import {
    and,
    eq
} from "drizzle-orm";

import { db } from "../database/client.js";
import { watches } from "../database/schema.js";
import { logger } from "../config/logger.js";

export type AddWatchResult =
    | { success: true; watchId: number; url: string }
    | {
        success: false;
        reason: "invalid_url" | "invalid_selector" | "duplicate";
    };

export type WatchStatusResult =
    | { success: true; status: "active" | "paused" }
    | { success: false; reason: "not_found" | "already_in_status" };

function validateUrl(input: string): URL | null {
    try {
        const url = new URL(input.trim());

        if (url.protocol !== "http:" && url.protocol !== "https:") {
            return null;
        }

        if (url.username || url.password) {
            return null;
        }

        const hostname = url.hostname.toLowerCase();

        if (
            hostname === "localhost" ||
            hostname.endsWith(".localhost") ||
            hostname.endsWith(".local")
        ) {
            return null;
        }

        return url;
    } catch {
        return null;
    }
}

export async function addWatch(
    guildId: string,
    rawUrl: string,
    rawSelector?: string
): Promise<AddWatchResult> {
    const parsedUrl = validateUrl(rawUrl);

    if (!parsedUrl) {
        return { success: false, reason: "invalid_url" };
    }

    const selector = rawSelector?.trim() || null;

    if (selector && selector.length > 500) {
        return { success: false, reason: "invalid_selector" };
    }

    const url = parsedUrl.toString();

    try {
        const existingWatches = await db
            .select()
            .from(watches)
            .where(eq(watches.guildId, guildId));

        const duplicate = existingWatches.some(
            (watch) => watch.url === url && watch.selector === selector
        );

        if (duplicate) {
            return { success: false, reason: "duplicate" };
        }

        const result = await db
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
                url,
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
        logger.error(
            { error, guildId, url },
            "Failed to register website"
        );

        throw error;
    }
}

export async function listWatches(guildId: string) {
    return db
        .select()
        .from(watches)
        .where(eq(watches.guildId, guildId))
        .orderBy(watches.id);
}

export async function removeWatch(
    guildId: string,
    watchId: number
): Promise<boolean> {
    try {
        const result = await db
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
        const existing = await db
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

        await db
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

export async function pauseWatch(
    guildId: string,
    watchId: number
): Promise<WatchStatusResult> {
    return setWatchStatus(guildId, watchId, "paused");
}

export async function resumeWatch(
    guildId: string,
    watchId: number
): Promise<WatchStatusResult> {
    return setWatchStatus(guildId, watchId, "active");
}
