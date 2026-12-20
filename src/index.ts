
import {
    EmbedBuilder,
    Events
} from "discord.js";

import { client } from "./bot/client.js";
import { env } from "./config/env.js";
import { logger } from "./config/logger.js";

import {
    addWatch,
    listWatches,
    removeWatch,
    pauseWatch,
    resumeWatch
} from "./monitoring/watch-service.js";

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
                        "It detects meaningful changes on public webpages " +
                        "and notifies your Discord server."
                });
                break;
            }

            case "help": {
                await interaction.reply({
                    content:
                        "**Watchtower Commands**\n\n" +
                        "`/ping` — Check whether Watchtower is responsive.\n" +
                        "`/about` — Learn what Watchtower does.\n" +
                        "`/help` — Display this help message.\n" +
                        "`/watch add` — Register a website.\n" +
                        "`/watch list` — List registered websites.\n" +
                        "`/watch remove` — Remove a registered website.\n" +
                        "`/watch pause` — Pause a website.\n" +
                        "`/watch resume` — Resume a website."
                });
                break;
            }

            case "watch": {
                if (!interaction.guildId) {
                    await interaction.reply({
                        content: "This command can only be used inside a server.",
                        ephemeral: true
                    });
                    break;
                }

                const subcommand = interaction.options.getSubcommand();

                await interaction.deferReply({ ephemeral: true });

                switch (subcommand) {
                    case "add": {
                        const url = interaction.options.getString("url", true);
                        const selector = interaction.options.getString("selector");

                        const result = await addWatch(
                            interaction.guildId,
                            url,
                            selector ?? undefined
                        );

                        if (!result.success) {
                            const messages = {
                                invalid_url:
                                    "Please provide a valid public HTTP or HTTPS URL.",
                                invalid_selector:
                                    "Your CSS selector is too long. Maximum length is 500 characters.",
                                duplicate:
                                    "This website and selector combination is already registered in this server."
                            };

                            await interaction.editReply(messages[result.reason]);
                            break;
                        }

                        await interaction.editReply(
                            `**Website registered successfully!**\n\n` +
                            `ID: \`${result.watchId}\`\n` +
                            `URL: ${result.url}\n` +
                            `Selector: ${selector?.trim() || "Entire webpage"}\n` +
                            `Status: Active\n\n` +
                            "Monitoring will begin when the collection engine is implemented."
                        );

                        break;
                    }

                    case "list": {
                        const registeredWatches = await listWatches(
                            interaction.guildId
                        );

                        if (registeredWatches.length === 0) {
                            await interaction.editReply(
                                "There are currently no registered websites in this server."
                            );
                            break;
                        }

                        const displayedWatches = registeredWatches.slice(0, 25);

                        const embed = new EmbedBuilder()
                            .setTitle("Registered Websites")
                            .setDescription(
                                `Showing ${displayedWatches.length} of ${registeredWatches.length} registered watches.`
                            )
                            .setColor(0x3498db)
                            .addFields(
                                displayedWatches.map((watch) => ({
                                    name: `Watch #${watch.id} · ${watch.status}`,
                                    value:
                                        `**URL:** ${watch.url}\n` +
                                        `**Target:** ${watch.selector ?? "Entire webpage"}`,
                                    inline: false
                                }))
                            );

                        if (registeredWatches.length > 25) {
                            embed.setFooter({
                                text: "Only the first 25 watches are displayed."
                            });
                        }

                        await interaction.editReply({
                            embeds: [embed]
                        });

                        break;
                    }

                    case "remove": {
                        const watchId = interaction.options.getInteger("id", true);

                        const removed = await removeWatch(
                            interaction.guildId,
                            watchId
                        );

                        await interaction.editReply(
                            removed
                                ? `Successfully removed watch \`#${watchId}\`.`
                                : "Watch not found in this server. Check the ID and try again."
                        );

                        break;
                    }

                    case "pause":
                    case "resume": {
                        const watchId = interaction.options.getInteger("id", true);

                        const result =
                            subcommand === "pause"
                                ? await pauseWatch(interaction.guildId, watchId)
                                : await resumeWatch(interaction.guildId, watchId);

                        if (!result.success) {
                            const messages = {
                                not_found:
                                    "Watch not found in this server. Check the ID and try again.",
                                already_in_status:
                                    subcommand === "pause"
                                        ? "This watch is already paused."
                                        : "This watch is already active."
                            };

                            await interaction.editReply(messages[result.reason]);
                            break;
                        }

                        await interaction.editReply(
                            subcommand === "pause"
                                ? `Successfully paused watch \`#${watchId}\`.`
                                : `Successfully resumed watch \`#${watchId}\`.`
                        );

                        break;
                    }
                }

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
