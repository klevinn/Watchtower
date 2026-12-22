import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it
} from "vitest";

import { createTestDatabase } from "../../helpers/create-test-database.js";
import { createSettingsService } from "../../../src/monitoring/settings-service.js";

describe("Settings service", () => {
    let testDatabase: ReturnType<typeof createTestDatabase>;
    let service: ReturnType<typeof createSettingsService>;

    beforeEach(() => {
        testDatabase = createTestDatabase();
        service = createSettingsService(testDatabase.db);
    });

    afterEach(() => {
        testDatabase.close();
    });

    it("returns null when no notification channel is configured", async () => {
        await expect(
            service.getNotificationChannel("guild-1")
        ).resolves.toBeNull();
    });

    it("stores and retrieves a notification channel", async () => {
        await service.setNotificationChannel("guild-1", "channel-1");

        await expect(
            service.getNotificationChannel("guild-1")
        ).resolves.toBe("channel-1");
    });

    it("updates an existing guild channel instead of creating duplicates", async () => {
        await service.setNotificationChannel("guild-1", "channel-1");
        await service.setNotificationChannel("guild-1", "channel-2");

        await expect(
            service.getNotificationChannel("guild-1")
        ).resolves.toBe("channel-2");
    });

    it("keeps settings separate between guilds", async () => {
        await service.setNotificationChannel("guild-1", "channel-1");
        await service.setNotificationChannel("guild-2", "channel-2");

        await expect(
            service.getNotificationChannel("guild-1")
        ).resolves.toBe("channel-1");

        await expect(
            service.getNotificationChannel("guild-2")
        ).resolves.toBe("channel-2");
    });
});