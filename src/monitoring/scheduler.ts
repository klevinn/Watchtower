import type { Client } from "discord.js";
import { logger } from "../config/logger.js";
import { createMonitoringRunner } from "./runner.js";

const CHECK_INTERVAL_MS = 60 * 60 * 1000;
const RETRY_INTERVAL_MS = 60 * 1000;

export function startMonitoringScheduler(client: Client) {
    const runner = createMonitoringRunner(client);
    let cycleRunning = false;

    const runCycle = async () => {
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

    const checkTimer = setInterval(
        () => void runCycle(),
        CHECK_INTERVAL_MS
    );

    const retryTimer = setInterval(
        () => void runner.retryNotifications(),
        RETRY_INTERVAL_MS
    );

    checkTimer.unref();
    retryTimer.unref();

    // Establish baselines promptly after startup, then continue hourly.
    void runCycle();

    logger.info(
        { intervalMinutes: 60 },
        "Monitoring scheduler started"
    );

    return {
        checkWatch: runner.checkWatch,

        stop() {
            clearInterval(checkTimer);
            clearInterval(retryTimer);
            logger.info("Monitoring scheduler stopped");
        }
    };
}