# Architecture

## System boundary

Watchtower is a single Node.js process. It connects to Discord as a gateway client, uses an SQLite database for persistent state and makes outbound HTTP requests to monitored sites.

```mermaid
flowchart TD
    Interaction[Discord slash-command interaction] --> Index[src/index.ts]
    Index --> WatchService[Watch and settings services]
    WatchService --> Database[(SQLite)]

    Ready[Discord ready event] --> Scheduler[Monitoring scheduler]
    Scheduler --> Runner[Monitoring runner]
    Runner --> ActiveWatches[Active watch rows]
    Runner --> Collection[Collection service]
    Collection --> HTTP[HTTP collector]
    Collection --> HTML[HTML extractor]
    HTML --> Snapshot[Snapshot and outbox service]
    Snapshot --> Database
    Snapshot --> Notifications[Notification service]
    Notifications --> DiscordChannel[Discord channel]
```

## Major modules

### Discord boundary

`src/bot/client.ts` creates the Discord client with the Guilds intent. `src/bot/commands.ts` defines slash commands and `src/index.ts` handles interactions and readiness events.

The interaction handlers defer replies for commands that perform database or network work, then edit the original reply with the result.

### Configuration

`src/config/env.ts` validates required environment variables with Zod. The database path and Node environment have defaults. `src/config/logger.ts` provides structured Pino logging.

### Database

`src/database/client.ts` opens better-sqlite3, enables WAL and foreign keys, creates tables if needed and exports the Drizzle database instance.

`src/database/schema.ts` defines watches, snapshots, guild settings and notification outbox tables.

### Collection

`src/collectors/http/http-collector.ts` validates destinations, resolves public addresses, pins them to the Undici dispatcher and retrieves a bounded HTML response.

`src/collectors/html/html-parser.ts` parses HTML and extracts text for the whole document or a CSS selector.

`src/monitoring/collection-service.ts` combines HTTP retrieval and HTML extraction into one collection result.

### Detection

`src/detection/normaliser.ts` removes repeated whitespace and normalises line endings. `src/detection/hashing.ts` calculates SHA-256 hashes. `src/detection/comparison.ts` creates a line diff with a bounded LCS implementation.

### Monitoring

`src/monitoring/watch-service.ts` manages watch registration and status.

`src/monitoring/settings-service.ts` stores each guild's notification channel.

`src/monitoring/snapshot-service.ts` performs the baseline and change transaction. A change updates the snapshot and inserts an outbox record in the same SQLite transaction.

`src/monitoring/notification-service.ts` obtains pending outbox rows and sends Discord embeds. It updates delivery state and retry timing for every result.

`src/monitoring/runner.ts` connects active watches, collection and delivery. It prevents concurrent checks for the same watch and catches failures so one watch does not stop the batch.

`src/monitoring/scheduler.ts` runs the initial monitoring cycle and recurring hourly monitoring plus notification retries.

## Data flow

For a watch:

1. The runner verifies the watch exists and is active.
2. The collection service retrieves and extracts text.
3. The snapshot service normalises and hashes it.
4. A missing snapshot creates a baseline.
5. A matching hash leaves the snapshot unchanged, except that final URL and fetch time are refreshed.
6. A new hash updates the snapshot and creates a notification outbox row.
7. The notification service sends the queued change and updates delivered or retry state.
