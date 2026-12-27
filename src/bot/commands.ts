import { ChannelType, SlashCommandBuilder } from "discord.js";

export const commands = [
    new SlashCommandBuilder()
        .setName("ping")
        .setDescription("Check whether Watchtower is responsive"),

    new SlashCommandBuilder()
        .setName("about")
        .setDescription("Learn what Watchtower does"),

    new SlashCommandBuilder()
        .setName("help")
        .setDescription("View available Watchtower commands"),

    new SlashCommandBuilder()
        .setName("notifications")
        .setDescription("Configure website change notifications")
        .addSubcommand((subcommand) =>
            subcommand
                .setName("set")
                .setDescription("Choose this server's notification channel")
                .addChannelOption((option) =>
                    option
                        .setName("channel")
                        .setDescription("A server text channel")
                        .addChannelTypes(ChannelType.GuildText)
                        .setRequired(true)
                )
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName("show")
                .setDescription("Show the configured notification channel")
        ),

    new SlashCommandBuilder()
        .setName("watch")
        .setDescription("Manage monitored websites")
        .addSubcommand((subcommand) =>
            subcommand
                .setName("add")
                .setDescription("Register a website for monitoring")
                .addStringOption((option) =>
                    option
                        .setName("url")
                        .setDescription("The website URL to monitor")
                        .setMaxLength(2048)
                        .setRequired(true)
                )
                .addStringOption((option) =>
                    option
                        .setName("selector")
                        .setDescription("Optional CSS selector to monitor")
                        .setMaxLength(500)
                )
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName("list")
                .setDescription("List registered websites")
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName("remove")
                .setDescription("Remove a registered website")
                .addIntegerOption((option) =>
                    option
                        .setName("id")
                        .setDescription("The watch ID to remove")
                        .setMinValue(1)
                        .setRequired(true)
                )
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName("pause")
                .setDescription("Pause a registered website")
                .addIntegerOption((option) =>
                    option
                        .setName("id")
                        .setDescription("The watch ID to pause")
                        .setMinValue(1)
                        .setRequired(true)
                )
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName("resume")
                .setDescription("Resume a paused website")
                .addIntegerOption((option) =>
                    option
                        .setName("id")
                        .setDescription("The watch ID to resume")
                        .setMinValue(1)
                        .setRequired(true)
                )
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName("check")
                .setDescription("Check a website immediately")
                .addIntegerOption((option) =>
                    option
                        .setName("id")
                        .setDescription("The watch ID to check")
                        .setMinValue(1)
                        .setRequired(true)
                )
        )
];