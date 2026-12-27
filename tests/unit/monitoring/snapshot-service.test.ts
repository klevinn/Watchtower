import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it
} from "vitest";
import { eq } from "drizzle-orm";

import { createTestDatabase } from "../../helpers/create-test-database.js";
import { createWatchService } from "../../../src/monitoring/watch-service.js";
import { createSnapshotService } from "../../../src/monitoring/snapshot-service.js";
import { notificationOutbox } from "../../../src/database/schema.js";

import type { CollectionResult } from "../../../src/monitoring/collection-service.js";

describe("Snapshot service", () => {
    let testDatabase: ReturnType<typeof createTestDatabase>;
    let watchService: ReturnType<typeof createWatchService>;
    let snapshotService: ReturnType<typeof createSnapshotService>;
    let watchId: number;

    function createCollection(
        content: string,
        fetchedAt = 1000
    ): CollectionResult {
        return {
            url: "https://example.com/",
            finalUrl: "https://example.com/",
            status: 200,
            fetchedAt,
            content,
            selector: null,
            matchedElements: 1
        };
    }

    beforeEach(async () => {
        testDatabase = createTestDatabase();

        watchService = createWatchService(testDatabase.db);

        snapshotService = createSnapshotService(
            testDatabase.db
        );

        const result = await watchService.addWatch(
            "guild-1",
            "https://example.com"
        );

        if (!result.success) {
            throw new Error("Failed to create test watch");
        }

        watchId = result.watchId;
    });

    afterEach(() => {
        testDatabase.close();
    });

    describe("processCollection", () => {
        it("creates an initial baseline without reporting a change", () => {
            const result = snapshotService.processCollection(
                watchId,
                createCollection("First announcement")
            );

            expect(result.status).toBe("baseline_created");

            const snapshot = snapshotService.getSnapshot(watchId);

            expect(snapshot?.content).toBe("First announcement");
            expect(snapshot?.contentHash).toBeTruthy();
            expect(snapshot?.fetchedAt).toBe(1000);
        });

        it("does not report unchanged content as a change", () => {
            snapshotService.processCollection(
                watchId,
                createCollection("First announcement", 1000)
            );

            const result = snapshotService.processCollection(
                watchId,
                createCollection("First announcement", 2000)
            );

            expect(result.status).toBe("unchanged");

            const snapshot = snapshotService.getSnapshot(watchId);

            expect(snapshot?.fetchedAt).toBe(2000);
            expect(snapshot?.content).toBe("First announcement");
        });

        it("ignores insignificant whitespace changes", () => {
            snapshotService.processCollection(
                watchId,
                createCollection("First   announcement\n\nSecond line")
            );

            const result = snapshotService.processCollection(
                watchId,
                createCollection("First announcement\nSecond line")
            );

            expect(result.status).toBe("unchanged");
        });

        it("detects changed content", () => {
            snapshotService.processCollection(
                watchId,
                createCollection("Old announcement")
            );

            const result = snapshotService.processCollection(
                watchId,
                createCollection("New announcement", 2000)
            );

            expect(result.status).toBe("changed");

            if (result.status === "changed") {
                expect(result.diff.added).toContain(
                    "New announcement"
                );

                expect(result.diff.removed).toContain(
                    "Old announcement"
                );
            }
        });

        it("queues a notification transactionally with a changed snapshot", () => {
            snapshotService.processCollection(
                watchId,
                createCollection("Old announcement", 1000)
            );

            snapshotService.processCollection(
                watchId,
                createCollection("New announcement", 2000)
            );

            const snapshot = snapshotService.getSnapshot(watchId);
            const queued = testDatabase.db
                .select()
                .from(notificationOutbox)
                .where(eq(notificationOutbox.watchId, watchId))
                .all();

            expect(snapshot?.content).toBe("New announcement");
            expect(queued).toHaveLength(1);
            expect(queued[0]?.watchId).toBe(watchId);
            expect(queued[0]?.deliveredAt).toBeNull();
        });

        it("rolls back the snapshot when notification queue insertion fails", () => {
            snapshotService.processCollection(
                watchId,
                createCollection("Old announcement", 1000)
            );

            testDatabase.db.$client.exec(`
                CREATE TRIGGER fail_notification_insert
                BEFORE INSERT ON notification_outbox
                BEGIN
                    SELECT RAISE(ABORT, 'forced outbox failure');
                END;
            `);

            expect(() =>
                snapshotService.processCollection(
                    watchId,
                    createCollection("New announcement", 2000)
                )
            ).toThrow("forced outbox failure");

            expect(
                snapshotService.getSnapshot(watchId)?.content
            ).toBe("Old announcement");

            expect(testDatabase.db
                .select()
                .from(notificationOutbox)
                .all()
            ).toHaveLength(0);
        });

        it("updates the stored snapshot after a change", () => {
            snapshotService.processCollection(
                watchId,
                createCollection("Old announcement")
            );

            snapshotService.processCollection(
                watchId,
                createCollection("New announcement", 2000)
            );

            const snapshot = snapshotService.getSnapshot(watchId);

            expect(snapshot?.content).toBe("New announcement");
            expect(snapshot?.fetchedAt).toBe(2000);
        });

        it("uses the latest snapshot for subsequent comparisons", () => {
            snapshotService.processCollection(
                watchId,
                createCollection("Version one")
            );

            snapshotService.processCollection(
                watchId,
                createCollection("Version two", 2000)
            );

            const result = snapshotService.processCollection(
                watchId,
                createCollection("Version three", 3000)
            );

            expect(result.status).toBe("changed");

            if (result.status === "changed") {
                expect(result.diff.removed).toContain("Version two");
                expect(result.diff.added).toContain("Version three");

                expect(result.diff.removed).not.toContain("Version one");
            }
        });

        it("does not overwrite snapshots belonging to another watch", async () => {
            const otherWatch = await watchService.addWatch(
                "guild-1",
                "https://another-example.com"
            );

            if (!otherWatch.success) {
                throw new Error("Failed to create second watch");
            }

            snapshotService.processCollection(
                watchId,
                createCollection("First watch")
            );

            snapshotService.processCollection(
                otherWatch.watchId,
                {
                    ...createCollection("Second watch"),
                    url: "https://another-example.com/",
                    finalUrl: "https://another-example.com/"
                }
            );

            expect(
                snapshotService.getSnapshot(watchId)?.content
            ).toBe("First watch");

            expect(
                snapshotService.getSnapshot(otherWatch.watchId)?.content
            ).toBe("Second watch");
        });

        it("rejects snapshots for nonexistent watches", () => {
            expect(() =>
                snapshotService.processCollection(
                    999,
                    createCollection("Invalid watch")
                )
            ).toThrow("watch 999 does not exist");
        });

        it("removes a snapshot when its watch is deleted", async () => {
            snapshotService.processCollection(
                watchId,
                createCollection("First announcement")
            );

            await watchService.removeWatch("guild-1", watchId);

            expect(
                snapshotService.getSnapshot(watchId)
            ).toBeUndefined();
        });
    });
});