import { db, closeDatabase } from "./client.js";
import { watches } from "./schema.js";

try {
    const results = await db.select().from(watches);

    console.log("Database connection successful!");
    console.log("Existing watches:", results.length);
} catch (error) {
    console.error("Database connection failed:", error);
    process.exitCode = 1;
} finally {
    closeDatabase();
}