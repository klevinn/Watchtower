import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
    BOT_TOKEN: z.string().min(1, "BOT_TOKEN is required"),
    CLIENT_ID: z.string().min(1, "CLIENT_ID is required"),
    GUILD_ID: z.string().min(1, "GUILD_ID is required"),
    NODE_ENV: z
        .enum(["development", "production", "test"])
        .default("development"),
    DATABASE_PATH: z.string().min(1).default("data/watchtower.db"),
});

const parsedEnv = envSchema.safeParse(process.env);

if (!parsedEnv.success) {
    console.error("Invalid environment configuration:");

    for (const issue of parsedEnv.error.issues) {
        console.error(`- ${issue.path.join(".")}: ${issue.message}`);
    }

    process.exit(1);
}

export const env = parsedEnv.data;
