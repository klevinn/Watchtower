
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi
} from "vitest";

import type { Client } from "discord.js";

import { createTestDatabase } from "../../helpers/create-test-database.js";
import { createWatchService } from "../../../src/monitoring/watch-service.js";
import { createSettingsService } from "../../../src/monitoring/settings-service.js";
import { createNotificationService } from "../../../src/monitoring/notification-service.js";
import { notificationOutbox } from "../../../src/database/schema.js";

describe("Notification service", () => {
    let testDatabase: ReturnType<typeof createTestDatabase>;
    let watchService: ReturnType<typeof createWatchService>;
    let settingsService: ReturnType<typeof createSettingsService>;

    async function createPendingNotification(
        guildId: string,
        diffJson = JSON.stringify({
            added: ["New announcement"],
            removed: ["Old announcement"]
        })
    ) {
        const watch = await watchService.addWatch(
            guildId,
            `https://example-${guildId}.com`
        );

        if (!watch.success) {
            throw new Error("Failed to create test watch");
        }

        await testDatabase.db.insert(notificationOutbox).values({
            watchId: watch.watchId,
            guildId,
            url: watch.url,
            selector: null,
            previousHash: "previous-hash",
            currentHash: "current-hash",
            diffJson,
            createdAt: Date.now(),
            attempts: 0,
            nextAttemptAt: Date.now() - 1000,
            deliveredAt: null,
            lastError: null
        });

        return watch.watchId;
    }

    function createMockChannel(send: ReturnType<typeof vi.fn>) {
        return {
            isTextBased: () => true,
            send
        };
    }

    beforeEach(() => {
        testDatabase = createTestDatabase();

        watchService = createWatchService(testDatabase.db);
        settingsService = createSettingsService(testDatabase.db);
    });

    afterEach(() => {
        testDatabase.close();
    });

    describe("deliverPending", () => {
        it("skips a concurrent delivery batch", async () => {
            const watchId = await createPendingNotification("guild-1");

            await settingsService.setNotificationChannel(
                "guild-1",
                "channel-1"
            );

            let releaseSend!: () => void;
            let notifySendStarted!: () => void;

            const sendStarted = new Promise<void>((resolve) => {
                notifySendStarted = resolve;
            });

            const sendGate = new Promise<void>((resolve) => {
                releaseSend = resolve;
            });

            const send = vi.fn(async () => {
                notifySendStarted();
                await sendGate;
                return {};
            });

            const channel = createMockChannel(send);

            const client = {
                channels: {
                    fetch: vi.fn().mockResolvedValue(channel)
                }
            } as unknown as Client;

            const service = createNotificationService(client, {
                database: testDatabase.db,
                getChannel: settingsService.getNotificationChannel
            });

            const firstDelivery = service.deliverPending();

            await sendStarted;

            const secondDelivery = await service.deliverPending();

            expect(secondDelivery).toEqual({
                delivered: 0,
                failed: 0,
                waitingForChannel: 0,
                skipped: true
            });

            expect(send).toHaveBeenCalledTimes(1);

            releaseSend();

            const firstResult = await firstDelivery;

            expect(firstResult.delivered).toBe(1);
            expect(firstResult.failed).toBe(0);
            expect(firstResult.skipped).toBe(false);

            const rows = await testDatabase.db
                .select()
                .from(notificationOutbox);

            expect(rows[0]?.watchId).toBe(watchId);
            expect(rows[0]?.deliveredAt).not.toBeNull();
        });

        it("continues processing when one notification's settings lookup fails", async () => {
            const firstWatchId = await createPendingNotification("guild-1");
            const secondWatchId = await createPendingNotification("guild-2");

            const send = vi.fn().mockResolvedValue({});

            const channel = createMockChannel(send);

            const client = {
                channels: {
                    fetch: vi.fn().mockResolvedValue(channel)
                }
            } as unknown as Client;

            const getChannel = vi.fn(async (guildId: string) => {
                if (guildId === "guild-1") {
                    throw new Error("Settings lookup failed");
                }

                return "channel-2";
            });

            const service = createNotificationService(client, {
                database: testDatabase.db,
                getChannel
            });

            const result = await service.deliverPending();

            expect(result.failed).toBe(1);
            expect(result.delivered).toBe(1);
            expect(result.waitingForChannel).toBe(0);

            expect(getChannel).toHaveBeenCalledTimes(2);
            expect(send).toHaveBeenCalledTimes(1);

            const rows = await testDatabase.db
                .select()
                .from(notificationOutbox);

            const firstNotification = rows.find(
                (row) => row.watchId === firstWatchId
            );

            const secondNotification = rows.find(
                (row) => row.watchId === secondWatchId
            );

            expect(firstNotification?.deliveredAt).toBeNull();
            expect(firstNotification?.attempts).toBe(1);
            expect(firstNotification?.lastError).toBe("Settings lookup failed");

            expect(secondNotification?.deliveredAt).not.toBeNull();
            expect(secondNotification?.attempts).toBe(0);
        });

        it("records malformed outbox diff data as a delivery failure", async () => {
            await createPendingNotification(
                "guild-1",
                JSON.stringify({ added: "not-an-array", removed: [] })
            );

            await settingsService.setNotificationChannel(
                "guild-1",
                "channel-1"
            );

            const send = vi.fn().mockResolvedValue({});
            const client = {
                channels: {
                    fetch: vi.fn().mockResolvedValue(
                        createMockChannel(send)
                    )
                }
            } as unknown as Client;

            const service = createNotificationService(client, {
                database: testDatabase.db,
                getChannel: settingsService.getNotificationChannel
            });

            const result = await service.deliverPending();

            expect(result).toEqual({
                delivered: 0,
                failed: 1,
                waitingForChannel: 0,
                skipped: false
            });
            expect(send).not.toHaveBeenCalled();

            const rows = await testDatabase.db
                .select()
                .from(notificationOutbox);

            expect(rows[0]?.attempts).toBe(1);
            expect(rows[0]?.deliveredAt).toBeNull();
            expect(rows[0]?.lastError).toContain("invalid");
        });
    });
});
