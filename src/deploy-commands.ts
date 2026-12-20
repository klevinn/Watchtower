
import { REST, Routes } from "discord.js";
import { commands } from "./bot/commands.js";
import { env } from "./config/env.js";
import { logger } from "./config/logger.js";

const rest = new REST({ version: "10" }).setToken(env.BOT_TOKEN);

async function deployCommands(): Promise<void> {
    try {
        logger.info("Deploying Watchtower slash commands...");

        await rest.put(
            Routes.applicationGuildCommands(env.CLIENT_ID, env.GUILD_ID),
            {
                body: commands.map((command) => command.toJSON())
            }
        );

        logger.info(
            { count: commands.length },
            "Slash commands deployed successfully"
        );
    } catch (error) {
        logger.error({ error }, "Failed to deploy slash commands");
        process.exitCode = 1;
    }
}

void deployCommands();
