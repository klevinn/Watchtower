
import { Events } from "discord.js";
import { client } from "./bot/client.js";
import { env } from "./config/env.js";
import { logger } from "./config/logger.js";

client.once(Events.ClientReady, (readyClient) => {
  logger.info(
    {
      bot: readyClient.user.tag,
      guilds: readyClient.guilds.cache.size
    },
    "Watchtower is online"
  );
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand()) {
    return;
  }

  try {
    switch (interaction.commandName) {
      case "ping": {
        await interaction.reply({
          content: `Pong! 🏓\nWebSocket latency: ${client.ws.ping}ms`
        });
        break;
      }

      case "about": {
        await interaction.reply({
          content:
            "**Watchtower** is a website monitoring bot.\n\n" +
            "It is designed to detect meaningful changes on public webpages " +
            "and notify your Discord server."
        });
        break;
      }

      case "help": {
        await interaction.reply({
          content:
            "**Watchtower Commands**\n\n" +
            "`/ping` — Check whether Watchtower is responsive.\n" +
            "`/about` — Learn what Watchtower does.\n" +
            "`/help` — Display this help message."
        });
        break;
      }

      default: {
        await interaction.reply({
          content: "Unknown command.",
          ephemeral: true
        });
      }
    }
  } catch (error) {
    logger.error(
      {
        error,
        command: interaction.commandName
      },
      "Failed to handle slash command"
    );

    const response = {
      content: "Something went wrong while processing that command.",
      ephemeral: true
    };

    if (interaction.replied || interaction.deferred) {
      await interaction.followUp(response).catch(() => undefined);
    } else {
      await interaction.reply(response).catch(() => undefined);
    }
  }
});

client.on(Events.Error, (error) => {
  logger.error({ error }, "Discord client error");
});

async function startBot(): Promise<void> {
  try {
    logger.info("Starting Watchtower...");
    await client.login(env.BOT_TOKEN);
  } catch (error) {
    logger.fatal({ error }, "Failed to start Watchtower");
    process.exitCode = 1;
  }
}

void startBot();
