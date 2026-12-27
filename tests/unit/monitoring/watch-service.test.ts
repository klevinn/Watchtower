
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it
} from "vitest";

import { createWatchService } from "../../../src/monitoring/watch-service.js";
import { createTestDatabase } from "../../helpers/create-test-database.js";
import { watches } from "../../../src/database/schema.js";

describe("Watch service", () => {
    let testDatabase: ReturnType<typeof createTestDatabase>;
    let service: ReturnType<typeof createWatchService>;

    beforeEach(() => {
        testDatabase = createTestDatabase();
        service = createWatchService(testDatabase.db);
    });

    afterEach(() => {
        testDatabase.close();
    });

    describe("addWatch", () => {
        it("registers a valid HTTP website", async () => {
            const result = await service.addWatch(
                "guild-1",
                "http://example.com"
            );

            expect(result.success).toBe(true);

            if (result.success) {
                expect(result.watchId).toBe(1);
                expect(result.url).toBe("http://example.com/");
            }
        });

        it("registers a valid HTTPS website", async () => {
            const result = await service.addWatch(
                "guild-1",
                "https://example.com"
            );

            expect(result.success).toBe(true);
        });

        it("rejects malformed URLs", async () => {
            const result = await service.addWatch(
                "guild-1",
                "not-a-url"
            );

            expect(result).toEqual({
                success: false,
                reason: "invalid_url"
            });
        });

        it("rejects unsupported protocols", async () => {
            const result = await service.addWatch(
                "guild-1",
                "ftp://example.com"
            );

            expect(result).toEqual({
                success: false,
                reason: "invalid_url"
            });
        });

        it("rejects URLs containing credentials", async () => {
            const result = await service.addWatch(
                "guild-1",
                "https://user:password@example.com"
            );

            expect(result).toEqual({
                success: false,
                reason: "invalid_url"
            });
        });

        it("rejects localhost URLs", async () => {
            const result = await service.addWatch(
                "guild-1",
                "http://localhost:3000"
            );

            expect(result).toEqual({
                success: false,
                reason: "invalid_url"
            });
        });

        it("trims CSS selectors", async () => {
            const result = await service.addWatch(
                "guild-1",
                "https://example.com",
                "  h1  "
            );

            expect(result.success).toBe(true);

            const registered = await service.listWatches("guild-1");

            expect(registered[0]?.selector).toBe("h1");
        });

        it("treats an empty selector as whole-page monitoring", async () => {
            await service.addWatch(
                "guild-1",
                "https://example.com",
                "   "
            );

            const registered = await service.listWatches("guild-1");

            expect(registered[0]?.selector).toBeNull();
        });

        it("rejects selectors longer than 500 characters", async () => {
            const result = await service.addWatch(
                "guild-1",
                "https://example.com",
                "a".repeat(501)
            );

            expect(result).toEqual({
                success: false,
                reason: "invalid_selector"
            });
        });

        it("rejects URLs longer than 2048 characters", async () => {
            const result = await service.addWatch(
                "guild-1",
                `https://example.com/${"a".repeat(2048)}`
            );

            expect(result).toEqual({
                success: false,
                reason: "invalid_url"
            });
        });

        it("rejects duplicate URL and selector combinations", async () => {
            await service.addWatch(
                "guild-1",
                "https://example.com",
                "h1"
            );

            const result = await service.addWatch(
                "guild-1",
                "https://example.com",
                "h1"
            );

            expect(result).toEqual({
                success: false,
                reason: "duplicate"
            });
        });

        it("allows the same URL with a different selector", async () => {
            await service.addWatch(
                "guild-1",
                "https://example.com",
                "h1"
            );

            const result = await service.addWatch(
                "guild-1",
                "https://example.com",
                "p"
            );

            expect(result.success).toBe(true);
        });

        it("allows the same URL in different Discord servers", async () => {
            await service.addWatch(
                "guild-1",
                "https://example.com"
            );

            const result = await service.addWatch(
                "guild-2",
                "https://example.com"
            );

            expect(result.success).toBe(true);
        });

        it("allows concurrent duplicate requests to resolve to one registered watch", async () => {
            const values = {
                guildId: "guild-1",
                url: "https://example.com/",
                selector: null,
                status: "active" as const,
                createdAt: Date.now()
            };

            const results = await Promise.allSettled([
                testDatabase.db.insert(watches).values(values).returning(),
                testDatabase.db.insert(watches).values(values).returning()
            ]);

            expect(results.filter(
                (result) => result.status === "fulfilled"
            )).toHaveLength(1);
            expect(results.filter(
                (result) => result.status === "rejected"
            )).toHaveLength(1);
            expect(await service.addWatch(
                "guild-1",
                "https://example.com"
            )).toEqual(expect.objectContaining({
                success: false,
                reason: "duplicate"
            }));
            expect(await service.listWatches("guild-1")).toHaveLength(1);
        });
    });

    describe("listWatches", () => {
        it("returns watches belonging to the requested server", async () => {
            await service.addWatch("guild-1", "https://example.com");
            await service.addWatch("guild-2", "https://google.com");

            const result = await service.listWatches("guild-1");

            expect(result).toHaveLength(1);
            expect(result[0]?.guildId).toBe("guild-1");
        });

        it("returns an empty array when no watches exist", async () => {
            const result = await service.listWatches("guild-1");

            expect(result).toEqual([]);
        });

        it("returns watches ordered by ID", async () => {
            await service.addWatch("guild-1", "https://example.com");
            await service.addWatch("guild-1", "https://google.com");

            const result = await service.listWatches("guild-1");

            expect(result.map((watch) => watch.id)).toEqual([1, 2]);
        });
    });

    describe("removeWatch", () => {
        it("removes an existing watch", async () => {
            await service.addWatch("guild-1", "https://example.com");

            const result = await service.removeWatch("guild-1", 1);

            expect(result).toBe(true);
            expect(await service.listWatches("guild-1")).toHaveLength(0);
        });

        it("returns false when the watch does not exist", async () => {
            const result = await service.removeWatch("guild-1", 999);

            expect(result).toBe(false);
        });

        it("cannot remove another server's watch", async () => {
            await service.addWatch("guild-2", "https://example.com");

            const result = await service.removeWatch("guild-1", 1);

            expect(result).toBe(false);
            expect(await service.listWatches("guild-2")).toHaveLength(1);
        });

        it("does not reuse IDs after removal", async () => {
            await service.addWatch("guild-1", "https://example.com");
            await service.removeWatch("guild-1", 1);

            const result = await service.addWatch(
                "guild-1",
                "https://google.com"
            );

            expect(result.success).toBe(true);

            if (result.success) {
                expect(result.watchId).toBe(2);
            }
        });
    });

    describe("pauseWatch", () => {
        it("pauses an active watch", async () => {
            await service.addWatch("guild-1", "https://example.com");

            const result = await service.pauseWatch("guild-1", 1);

            expect(result).toEqual({
                success: true,
                status: "paused"
            });
        });

        it("rejects pausing an already paused watch", async () => {
            await service.addWatch("guild-1", "https://example.com");
            await service.pauseWatch("guild-1", 1);

            const result = await service.pauseWatch("guild-1", 1);

            expect(result).toEqual({
                success: false,
                reason: "already_in_status"
            });
        });

        it("cannot pause another server's watch", async () => {
            await service.addWatch("guild-2", "https://example.com");

            const result = await service.pauseWatch("guild-1", 1);

            expect(result).toEqual({
                success: false,
                reason: "not_found"
            });
        });
    });

    describe("resumeWatch", () => {
        it("resumes a paused watch", async () => {
            await service.addWatch("guild-1", "https://example.com");
            await service.pauseWatch("guild-1", 1);

            const result = await service.resumeWatch("guild-1", 1);

            expect(result).toEqual({
                success: true,
                status: "active"
            });
        });

        it("rejects resuming an already active watch", async () => {
            await service.addWatch("guild-1", "https://example.com");

            const result = await service.resumeWatch("guild-1", 1);

            expect(result).toEqual({
                success: false,
                reason: "already_in_status"
            });
        });

        it("cannot resume another server's watch", async () => {
            await service.addWatch("guild-2", "https://example.com");
            await service.pauseWatch("guild-2", 1);

            const result = await service.resumeWatch("guild-1", 1);

            expect(result).toEqual({
                success: false,
                reason: "not_found"
            });
        });
    });
});
