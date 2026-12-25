
import type { Client } from "discord.js";

import { logger } from "../config/logger.js";
import { createMonitoringRunner } from "./runner.js";

const CHECK_INTERVAL_MS = 60 * 60 * 1000;
const RETRY_INTERVAL_MS = 60 * 1000;

type MonitoringRunner = ReturnType<typeof createMonitoringRunner>;

type SchedulerOptions = {
    checkIntervalMs?: number;
    retryIntervalMs?: number;
    createRunner?: (client: Client) => MonitoringRunner;
};

export function startMonitoringScheduler(
    client: Client,
    options: SchedulerOptions = {}
) {
    const runner = (options.createRunner ?? createMonitoringRunner)(client);

    const checkIntervalMs = options.checkIntervalMs ?? CHECK_INTERVAL_MS;
    const retryIntervalMs = options.retryIntervalMs ?? RETRY_INTERVAL_MS;

    let cycleRunning = false;
    let retryRunning = false;
    let stopped = false;

    const runCycle = async (): Promise<void> => {
        if (stopped) {
            return;
        }

        if (cycleRunning) {
            logger.warn(
                "Skipping scheduled cycle because the previous cycle is still running"
            );
            return;
        }

        cycleRunning = true;

        try {
            await runner.checkAllActive();
        } catch (error) {
            logger.error(
                { error },
                "Scheduled monitoring cycle failed"
            );
        } finally {
            cycleRunning = false;
        }
    };

    const retryNotifications = async (): Promise<void> => {
        if (stopped || retryRunning) {
            return;
        }

        retryRunning = true;

        try {
            await runner.retryNotifications();
        } catch (error) {
            logger.error(
                { error },
                "Scheduled notification retry failed"
            );
        } finally {
            retryRunning = false;
        }
    };

    const checkTimer = setInterval(
        () => void runCycle(),
        checkIntervalMs
    );

    const retryTimer = setInterval(
        () => void retryNotifications(),
        retryIntervalMs
    );

    checkTimer.unref?.();
    retryTimer.unref?.();

    // Establish baselines promptly after startup, then continue hourly.
    void runCycle();

    logger.info(
        {
            intervalMinutes: checkIntervalMs / 60_000,
            retryIntervalMinutes: retryIntervalMs / 60_000
        },
        "Monitoring scheduler started"
    );

    return {
        checkWatch: runner.checkWatch,

        stop(): void {
            if (stopped) {
                return;
            }

            stopped = true;

            clearInterval(checkTimer);
            clearInterval(retryTimer);

            logger.info("Monitoring scheduler stopped");
        }
    };
}
