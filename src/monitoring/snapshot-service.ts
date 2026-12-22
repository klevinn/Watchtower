import { eq } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { db } from "../database/client.js";
import * as schema from "../database/schema.js";
import { notificationOutbox, snapshots, watches } from "../database/schema.js";
import { normaliseContent } from "../detection/normaliser.js";
import { hashContent } from "../detection/hashing.js";
import { compareContent } from "../detection/comparison.js";
import type { CollectionResult } from "./collection-service.js";
import type { ChangeDetectionResult } from "../detection/types.js";

type SnapshotDatabase = BetterSQLite3Database<typeof schema>;

export function createSnapshotService(database: SnapshotDatabase) {
    function processCollection(
        watchId: number,
        collection: CollectionResult
    ): ChangeDetectionResult {
        const content = normaliseContent(collection.content);
        const contentHash = hashContent(content);

        return database.transaction((transaction) => {
            const watch = transaction
                .select()
                .from(watches)
                .where(eq(watches.id, watchId))
                .limit(1)
                .get();

            if (!watch) {
                throw new Error(`Cannot save snapshot: watch ${watchId} does not exist`);
            }

            const previous = transaction
                .select()
                .from(snapshots)
                .where(eq(snapshots.watchId, watchId))
                .limit(1)
                .get();

            if (!previous) {
                transaction.insert(snapshots).values({
                    watchId,
                    content,
                    contentHash,
                    finalUrl: collection.finalUrl,
                    fetchedAt: collection.fetchedAt
                }).run();

                return {
                    status: "baseline_created",
                    watchId,
                    contentHash
                };
            }

            if (previous.contentHash === contentHash) {
                transaction.update(snapshots)
                    .set({
                        finalUrl: collection.finalUrl,
                        fetchedAt: collection.fetchedAt
                    })
                    .where(eq(snapshots.watchId, watchId))
                    .run();

                return {
                    status: "unchanged",
                    watchId,
                    contentHash
                };
            }

            const diff = compareContent(previous.content, content);

            transaction.update(snapshots)
                .set({
                    content,
                    contentHash,
                    finalUrl: collection.finalUrl,
                    fetchedAt: collection.fetchedAt
                })
                .where(eq(snapshots.watchId, watchId))
                .run();

            transaction.insert(notificationOutbox).values({
                watchId,
                guildId: watch.guildId,
                url: watch.url,
                selector: watch.selector,
                previousHash: previous.contentHash,
                currentHash: contentHash,
                diffJson: JSON.stringify(diff),
                createdAt: collection.fetchedAt,
                attempts: 0,
                nextAttemptAt: collection.fetchedAt
            }).run();

            return {
                status: "changed",
                watchId,
                previousHash: previous.contentHash,
                currentHash: contentHash,
                diff
            };
        });
    }

    function getSnapshot(watchId: number) {
        return database
            .select()
            .from(snapshots)
            .where(eq(snapshots.watchId, watchId))
            .limit(1)
            .get();
    }

    return {
        processCollection,
        getSnapshot
    };
}

const productionSnapshotService = createSnapshotService(db);

export const processCollection = productionSnapshotService.processCollection;
export const getSnapshot = productionSnapshotService.getSnapshot;