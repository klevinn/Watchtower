
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi
} from "vitest";

import type { Client } from "discord.js";
import type { CollectionResult } from "../../../src/monitoring/collection-service.js";

import { createTestDatabase } from "../../helpers/create-test-database.js";
import { createWatchService } from "../../../src/monitoring/watch-service.js";
import { createSnapshotService } from "../../../src/monitoring/snapshot-service.js";
import { createMonitoringRunner } from "../../../src/monitoring/runner.js";

describe("Monitoring runner", () => {
    let testDatabase: ReturnType<typeof createTestDatabase>;
    let watchService: ReturnType<typeof createWatchService>;
    let snapshotService: ReturnType<typeof createSnapshotService>;

    const client = {} as Client;

    function createCollection(
        content: string,
        fetchedAt = Date.now()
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

    async function addWatch(
        guildId: string,
        url: string
    ): Promise<number> {
        const result = await watchService.addWatch(guildId, url);

        if (!result.success) {
            throw new Error("Failed to create test watch");
        }

        return result.watchId;
    }

    beforeEach(() => {
        testDatabase = createTestDatabase();
        watchService = createWatchService(testDatabase.db);
        snapshotService = createSnapshotService(testDatabase.db);
    });

    afterEach(() => {
        testDatabase.close();
    });

    it("continues checking other watches when one collection fails", async () => {
        const firstWatchId = await addWatch(
            "guild-1",
            "https://first.example.com"
        );

        const secondWatchId = await addWatch(
            "guild-1",
            "https://second.example.com"
        );

        const collect = vi.fn()
            .mockRejectedValueOnce(new Error("Collection failed"))
            .mockResolvedValueOnce(createCollection("Second website"));

        const notifications = {
            deliverPending: vi.fn().mockResolvedValue({
                delivered: 0,
                failed: 0,
                waitingForChannel: 0,
                skipped: false
            })
        };

        const runner = createMonitoringRunner(client, {
            database: testDatabase.db,
            collect,
            process: snapshotService.processCollection,
            notifications
        });

        await runner.checkAllActive();

        expect(collect).toHaveBeenCalledTimes(2);

        const secondSnapshot = snapshotService.getSnapshot(secondWatchId);

        expect(secondSnapshot?.content).toBe("Second website");

        expect(snapshotService.getSnapshot(firstWatchId)).toBeUndefined();
    });

    it("reports a successful website check when notification delivery fails", async () => {
        const watchId = await addWatch(
            "guild-1",
            "https://example.com"
        );

        snapshotService.processCollection(
            watchId,
            createCollection("Old announcement", 1000)
        );

        const notifications = {
            deliverPending: vi.fn().mockRejectedValue(
                new Error("Discord unavailable")
            )
        };

        const runner = createMonitoringRunner(client, {
            database: testDatabase.db,
            collect: vi.fn().mockResolvedValue(
                createCollection("New announcement", 2000)
            ),
            process: snapshotService.processCollection,
            notifications
        });

        const result = await runner.checkWatch(watchId, "guild-1");

        expect(result.status).toBe("changed");
        expect(notifications.deliverPending).toHaveBeenCalledTimes(1);

        const snapshot = snapshotService.getSnapshot(watchId);

        expect(snapshot?.content).toBe("New announcement");
    });

    it("does not allow concurrent checks for the same watch", async () => {
        const watchId = await addWatch(
            "guild-1",
            "https://example.com"
        );

        let releaseCollection!: () => void;
        let notifyCollectionStarted!: () => void;

        const collectionStarted = new Promise<void>((resolve) => {
            notifyCollectionStarted = resolve;
        });

        const collectionGate = new Promise<void>((resolve) => {
            releaseCollection = resolve;
        });

        const collect = vi.fn(async () => {
            notifyCollectionStarted();
            await collectionGate;
            return createCollection("Website content");
        });

        const notifications = {
            deliverPending: vi.fn().mockResolvedValue({
                delivered: 0,
                failed: 0,
                waitingForChannel: 0,
                skipped: false
            })
        };

        const runner = createMonitoringRunner(client, {
            database: testDatabase.db,
            collect,
            process: snapshotService.processCollection,
            notifications
        });

        const firstCheck = runner.checkWatch(watchId, "guild-1");

        await collectionStarted;

        const secondCheck = await runner.checkWatch(watchId, "guild-1");

        expect(secondCheck.status).toBe("already_running");
        expect(collect).toHaveBeenCalledTimes(1);

        releaseCollection();

        const firstResult = await firstCheck;

        expect(firstResult.status).toBe("baseline_created");
    });

    it("does not check a watch belonging to another guild", async () => {
        const watchId = await addWatch(
            "guild-1",
            "https://example.com"
        );

        const collect = vi.fn().mockResolvedValue(
            createCollection("Website content")
        );

        const runner = createMonitoringRunner(client, {
            database: testDatabase.db,
            collect,
            process: snapshotService.processCollection,
            notifications: {
                deliverPending: vi.fn().mockResolvedValue({
                    delivered: 0,
                    failed: 0,
                    waitingForChannel: 0,
                    skipped: false
                })
            }
        });

        const result = await runner.checkWatch(watchId, "guild-2");

        expect(result.status).toBe("not_found_or_paused");
        expect(collect).not.toHaveBeenCalled();
    });
});
