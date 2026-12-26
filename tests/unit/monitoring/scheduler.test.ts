
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Client } from "discord.js";

import { startMonitoringScheduler } from "../../../src/monitoring/scheduler.js";

type CheckWatchResult = {
    status: "baseline_created";
    watchId: number;
    contentHash: string;
};

describe("Monitoring scheduler", () => {
    const client = {} as Client;

    let checkAllActive: ReturnType<typeof vi.fn<() => Promise<void>>>;
    let retryNotifications: ReturnType<typeof vi.fn<() => Promise<void>>>;
    let checkWatch: ReturnType<
        typeof vi.fn<
            (watchId: number, guildId?: string) => Promise<CheckWatchResult>
        >
    >;

    beforeEach(() => {
        vi.useFakeTimers();

        checkAllActive = vi.fn<() => Promise<void>>()
            .mockResolvedValue(undefined);

        retryNotifications = vi.fn<() => Promise<void>>()
            .mockResolvedValue(undefined);

        checkWatch = vi.fn<
            (watchId: number, guildId?: string) => Promise<CheckWatchResult>
        >().mockResolvedValue({
            status: "baseline_created",
            watchId: 1,
            contentHash: "test-hash"
        });
    });

    afterEach(() => {
        vi.clearAllTimers();
        vi.useRealTimers();
    });

    function createScheduler() {
        return startMonitoringScheduler(client, {
            checkIntervalMs: 60_000,
            retryIntervalMs: 10_000,
            createRunner: () => ({
                checkAllActive,
                retryNotifications,
                checkWatch,
                stopAndWait: vi.fn().mockResolvedValue(undefined)
            })
        });
    }

    it("runs an initial monitoring cycle when started", async () => {
        const scheduler = createScheduler();

        await vi.waitFor(() => {
            expect(checkAllActive).toHaveBeenCalledTimes(1);
        });

        scheduler.stop();
    });

    it("runs monitoring cycles at the configured interval", async () => {
        const scheduler = createScheduler();

        await vi.waitFor(() => {
            expect(checkAllActive).toHaveBeenCalledTimes(1);
        });

        await vi.advanceTimersByTimeAsync(60_000);

        expect(checkAllActive).toHaveBeenCalledTimes(2);

        scheduler.stop();
    });

    it("retries notifications at the configured interval", async () => {
        const scheduler = createScheduler();

        await vi.advanceTimersByTimeAsync(10_000);

        expect(retryNotifications).toHaveBeenCalledTimes(1);

        await vi.advanceTimersByTimeAsync(10_000);

        expect(retryNotifications).toHaveBeenCalledTimes(2);

        scheduler.stop();
    });

    it("does not start overlapping monitoring cycles", async () => {
        let resolveCycle!: () => void;

        checkAllActive.mockImplementationOnce(
            () =>
                new Promise<void>((resolve) => {
                    resolveCycle = resolve;
                })
        );

        const scheduler = createScheduler();

        await vi.waitFor(() => {
            expect(checkAllActive).toHaveBeenCalledTimes(1);
        });

        await vi.advanceTimersByTimeAsync(60_000);

        expect(checkAllActive).toHaveBeenCalledTimes(1);

        resolveCycle();

        await vi.waitFor(() => {
            // The next scheduled cycle can run after the previous one finishes.
            expect(checkAllActive).toHaveBeenCalledTimes(1);
        });

        await vi.advanceTimersByTimeAsync(60_000);

        expect(checkAllActive).toHaveBeenCalledTimes(2);

        scheduler.stop();
    });

    it("does not start new work after stopping", async () => {
        const scheduler = createScheduler();

        await vi.waitFor(() => {
            expect(checkAllActive).toHaveBeenCalledTimes(1);
        });

        scheduler.stop();

        await vi.advanceTimersByTimeAsync(120_000);

        expect(checkAllActive).toHaveBeenCalledTimes(1);
        expect(retryNotifications).not.toHaveBeenCalled();
    });

    it("allows the scheduler to be stopped more than once", () => {
        const scheduler = createScheduler();

        expect(() => {
            scheduler.stop();
            scheduler.stop();
        }).not.toThrow();
    });

    it("does not start overlapping notification retries", async () => {
        let resolveRetry!: () => void;

        retryNotifications.mockImplementationOnce(
            () =>
                new Promise<void>((resolve) => {
                    resolveRetry = resolve;
                })
        );

        const scheduler = createScheduler();

        await vi.advanceTimersByTimeAsync(10_000);

        expect(retryNotifications).toHaveBeenCalledTimes(1);

        await vi.advanceTimersByTimeAsync(20_000);

        expect(retryNotifications).toHaveBeenCalledTimes(1);

        resolveRetry();

        await Promise.resolve();
        await Promise.resolve();

        await vi.advanceTimersByTimeAsync(10_000);

        expect(retryNotifications).toHaveBeenCalledTimes(2);

        scheduler.stop();
    });

    it("continues scheduling after a failed monitoring cycle", async () => {
        checkAllActive
            .mockRejectedValueOnce(new Error("Temporary database failure"))
            .mockResolvedValue(undefined);

        const scheduler = createScheduler();

        await vi.waitFor(() => {
            expect(checkAllActive).toHaveBeenCalledTimes(1);
        });

        await vi.advanceTimersByTimeAsync(60_000);

        expect(checkAllActive).toHaveBeenCalledTimes(2);

        scheduler.stop();
    });
});
