import { SlashCommandBuilder } from "discord.js";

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
];
