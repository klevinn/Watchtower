import {
    EmbedBuilder,
    Events,
    PermissionFlagsBits,
    type Interaction
} from "discord.js";

import { client } from "./bot/client.js";
import { env } from "./config/env.js";
import { logger } from "./config/logger.js";
import { closeDatabase } from "./database/client.js";

import {
    addWatch,
    listWatches,
    removeWatch,
    pauseWatch,
    resumeWatch
} from "./monitoring/watch-service.js";

import {
    setNotificationChannel,
    getNotificationChannel
} from "./monitoring/settings-service.js";

import {
    startMonitoringScheduler
} from "./monitoring/scheduler.js";

let scheduler: ReturnType<typeof startMonitoringScheduler> | undefined;

let shuttingDown = false;
let shutdownPromise: Promise<void> | undefined;

const activeInteractions = new Set<Promise<void>>();

client.once(Events.ClientReady, (readyClient) => {
    if (shuttingDown) {
        return;
    }

    logger.info(
        {
            bot: readyClient.user.tag,
            guilds: readyClient.guilds.cache.size
        },
        "Watchtower is online"
    );

    scheduler = startMonitoringScheduler(client);
});

async function handleInteraction(
    interaction: Interaction
): Promise<void> {
    if (!interaction.isChatInputCommand()) {
        return;
    }

    try {
        if (interaction.commandName === "ping") {
            await interaction.reply({
                content: `Pong! 🏓\nWebSocket latency: ${client.ws.ping}ms`
            });
            return;
        }

        if (interaction.commandName === "about") {
            await interaction.reply({
                content:
                    "**Watchtower** monitors public webpages for meaningful changes and sends notifications to a channel configured by each server."
            });
            return;
        }

        if (interaction.commandName === "help") {
            await interaction.reply({
                content:
                    "**Watchtower Commands**\n\n" +
                    "`/ping` — Check responsiveness.\n" +
                    "`/about` — Learn what Watchtower does.\n" +
                    "`/help` — Show commands.\n" +
                    "`/notifications set` — Configure the notification channel.\n" +
                    "`/notifications show` — Show the current channel.\n" +
                    "`/watch add` — Register a website.\n" +
                    "`/watch list` — List websites.\n" +
                    "`/watch check` — Check a website now.\n" +
                    "`/watch remove` — Remove a website.\n" +
                    "`/watch pause` and `/watch resume` — Control monitoring."
            });
            return;
        }

        if (!interaction.guildId) {
            await interaction.reply({
                content: "This command can only be used inside a server.",
                ephemeral: true
            });
            return;
        }

        const guildId = interaction.guildId;
        const subcommand = interaction.options.getSubcommand();

        await interaction.deferReply({ ephemeral: true });

        if (interaction.commandName === "notifications") {
            if (subcommand === "set") {
                if (
                    !interaction.memberPermissions?.has(
                        PermissionFlagsBits.ManageGuild
                    )
                ) {
                    await interaction.editReply(
                        "You need the Manage Server permission to change notification settings."
                    );
                    return;
                }

                const selectedChannel = interaction.options.getChannel(
                    "channel",
                    true
                );

                const channel = await interaction.guild!.channels.fetch(
                    selectedChannel.id
                );

                if (!channel || channel.type !== 0) {
                    await interaction.editReply(
                        "Please choose a server text channel that can receive messages."
                    );
                    return;
                }

                const permissions = channel.permissionsFor(client.user!);

                if (
                    !permissions?.has([
                        PermissionFlagsBits.ViewChannel,
                        PermissionFlagsBits.SendMessages,
                        PermissionFlagsBits.EmbedLinks
                    ])
                ) {
                    await interaction.editReply(
                        "I need View Channel, Send Messages and Embed Links permissions in that channel."
                    );
                    return;
                }

                await setNotificationChannel(guildId, channel.id);

                await interaction.editReply(
                    `Notifications will be sent to <#${channel.id}>.`
                );
                return;
            }

            const channelId = await getNotificationChannel(guildId);

            await interaction.editReply(
                channelId
                    ? `The notification channel is <#${channelId}>.`
                    : "No notification channel is configured. A server manager can run `/notifications set`."
            );

            return;
        }

        if (interaction.commandName !== "watch") {
            await interaction.editReply("Unknown command.");
            return;
        }

        switch (subcommand) {
            case "add": {
                const url = interaction.options.getString("url", true);
                const selector = interaction.options.getString("selector");

                const result = await addWatch(
                    guildId,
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
                    return;
                }

                await interaction.editReply(
                    `**Website registered successfully!**\n\n` +
                    `ID: \`${result.watchId}\`\n` +
                    `URL: ${result.url}\n` +
                    `Selector: ${selector?.trim() || "Entire webpage"}\n` +
                    `Status: Active\n\n` +
                    `The first check will establish a baseline. Changes will be checked hourly.`
                );

                return;
            }

            case "list": {
                const registered = await listWatches(guildId);

                if (!registered.length) {
                    await interaction.editReply(
                        "There are currently no registered websites in this server."
                    );
                    return;
                }

                const shown = registered.slice(0, 25);

                const embed = new EmbedBuilder()
                    .setTitle("Registered Websites")
                    .setDescription(
                        `Showing ${shown.length} of ${registered.length} registered watches.`
                    )
                    .setColor(0x3498db)
                    .addFields(
                        shown.map((watch) => ({
                            name: `Watch #${watch.id} · ${watch.status}`,
                            value:
                                `**URL:** ${watch.url}\n` +
                                `**Target:** ${watch.selector ?? "Entire webpage"}`,
                            inline: false
                        }))
                    );

                if (registered.length > 25) {
                    embed.setFooter({
                        text: "Only the first 25 watches are displayed."
                    });
                }

                await interaction.editReply({ embeds: [embed] });
                return;
            }

            case "remove": {
                const id = interaction.options.getInteger("id", true);
                const removed = await removeWatch(guildId, id);

                await interaction.editReply(
                    removed
                        ? `Successfully removed watch \`#${id}\`.`
                        : "Watch not found in this server. Check the ID and try again."
                );

                return;
            }

            case "pause":
            case "resume": {
                const id = interaction.options.getInteger("id", true);

                const result = subcommand === "pause"
                    ? await pauseWatch(guildId, id)
                    : await resumeWatch(guildId, id);

                if (!result.success) {
                    await interaction.editReply(
                        result.reason === "not_found"
                            ? "Watch not found in this server."
                            : `This watch is already ${subcommand === "pause" ? "paused" : "active"}.`
                    );
                    return;
                }

                await interaction.editReply(
                    subcommand === "pause"
                        ? `Paused watch \`#${id}\`.`
                        : `Resumed watch \`#${id}\`. It will be checked on the next scheduled cycle.`
                );

                return;
            }

            case "check": {
                const id = interaction.options.getInteger("id", true);
                const result = await scheduler?.checkWatch(id, guildId);

                if (
                    !result ||
                    result.status === "not_found_or_paused"
                ) {
                    await interaction.editReply(
                        "Watch not found in this server, or it is paused."
                    );
                    return;
                }

                if (
                    result.status === "failed"
                ) {
                    await interaction.editReply(
                        "The check failed. Your previous snapshot was retained, and the error was logged."
                    );
                    return;
                }

                if (result.status === "already_running") {
                    await interaction.editReply(
                        "This watch is already being checked."
                    );
                    return;
                }

                if (result.status === "shutting_down") {
                    await interaction.editReply(
                        "Watchtower is shutting down and cannot start another check."
                    );
                    return;
                }

                const statusMessages = {
                    baseline_created:
                        "Initial baseline created. No notification was sent.",
                    unchanged:
                        "The monitored content has not changed.",
                    changed:
                        "A change was detected. Its notification has been queued for delivery."
                };

                await interaction.editReply(statusMessages[result.status]);
                return;
            }
        }
    } catch (error) {
        logger.error(
            { error, command: interaction.commandName },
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
}

client.on(Events.InteractionCreate, (interaction) => {
    if (shuttingDown) {
        return;
    }

    const operation = handleInteraction(interaction);

    activeInteractions.add(operation);

    void operation.then(
        () => activeInteractions.delete(operation),
        () => activeInteractions.delete(operation)
    );
});

client.on(Events.Error, (error) => {
    logger.error({ error }, "Discord client error");
});

async function waitForActiveInteractions(): Promise<void> {
    while (activeInteractions.size > 0) {
        await Promise.allSettled([...activeInteractions]);
    }
}

function shutdown(reason: string): Promise<void> {
    if (shutdownPromise) {
        logger.info(
            { reason },
            "Shutdown already in progress; waiting for existing shutdown"
        );

        return shutdownPromise;
    }

    shuttingDown = true;

    logger.info({ reason }, "Watchtower shutdown started");

    shutdownPromise = (async () => {
        try {
            if (scheduler) {
                await scheduler.stop();
            }
        } catch (error) {
            logger.error(
                { error },
                "Failed to stop the monitoring scheduler cleanly"
            );
        }

        try {
            await waitForActiveInteractions();
        } catch (error) {
            logger.error(
                { error },
                "Failed while waiting for active Discord interactions"
            );
        }

        try {
            client.destroy();
            logger.info("Discord client destroyed");
        } catch (error) {
            logger.error(
                { error },
                "Failed to destroy the Discord client"
            );
        }

        try {
            closeDatabase();
        } catch (error) {
            logger.error(
                { error },
                "Failed to close the database connection"
            );

            process.exitCode = 1;
        }

        logger.info("Watchtower shutdown completed");
    })();

    return shutdownPromise;
}

async function startBot(): Promise<void> {
    try {
        logger.info("Starting Watchtower...");
        await client.login(env.BOT_TOKEN);
    } catch (error) {
        logger.fatal({ error }, "Failed to start Watchtower");
        process.exitCode = 1;
        await shutdown("startup failure");
    }
}

process.once("SIGINT", () => {
    void shutdown("SIGINT");
});

process.once("SIGTERM", () => {
    void shutdown("SIGTERM");
});

void startBot();
