import "dotenv/config";
import { z } from "zod";

const runtimeEnvSchema = z.object({
    BOT_TOKEN: z.string().trim().min(1, "BOT_TOKEN is required"),
    NODE_ENV: z
        .enum(["development", "production", "test"])
        .default("development"),
    DATABASE_PATH: z
        .string()
        .trim()
        .min(1, "DATABASE_PATH cannot be empty")
        .default("data/watchtower.db")
});

const parsedRuntimeEnv = runtimeEnvSchema.safeParse(process.env);

if (!parsedRuntimeEnv.success) {
    console.error("Invalid runtime configuration:");

    for (const issue of parsedRuntimeEnv.error.issues) {
        console.error(`- ${issue.path.join(".")}: ${issue.message}`);
    }

    process.exit(1);
}

const deploymentEnvSchema = z.object({
    CLIENT_ID: z.string().trim().min(1, "CLIENT_ID is required"),
    GUILD_ID: z.string().trim().min(1, "GUILD_ID is required")
});

export const env = parsedRuntimeEnv.data;

export function getDeploymentEnv() {
    const parsedDeploymentEnv = deploymentEnvSchema.safeParse(process.env);

    if (!parsedDeploymentEnv.success) {
        const details = parsedDeploymentEnv.error.issues
            .map((issue) => `- ${issue.path.join(".")}: ${issue.message}`)
            .join("\n");

        throw new Error(
            `Invalid slash-command deployment configuration:\n${details}`
        );
    }

    return parsedDeploymentEnv.data;
}