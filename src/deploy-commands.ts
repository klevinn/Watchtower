import { REST, Routes } from "discord.js";

import { commands } from "./bot/commands.js";
import { env, getDeploymentEnv } from "./config/env.js";
import { logger } from "./config/logger.js";

async function deployCommands(): Promise<void> {
    const { CLIENT_ID, GUILD_ID } = getDeploymentEnv();

    const rest = new REST({ version: "10" }).setToken(env.BOT_TOKEN);

    logger.info("Deploying Watchtower slash commands...");

    await rest.put(
        Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID),
        {
            body: commands.map((command) => command.toJSON())
        }
    );

    logger.info(
        { count: commands.length },
        "Slash commands deployed successfully"
    );
}

void deployCommands().catch((error: unknown) => {
    logger.fatal({ error }, "Failed to deploy slash commands");
    process.exitCode = 1;
});