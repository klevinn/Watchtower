# Watchtower

Watchtower is a TypeScript and Discord bot that monitors public webpages for meaningful content changes. It supports whole-page checks and CSS-selector targets, stores snapshots in SQLite, and delivers changes through a persistent notification queue.

## Why it exists

Useful website updates are often missed when manually checking pages or rely on services that do not expose the exact content a user cares about. Watchtower provides a small, self-hosted monitor with per-server Discord configuration and an optional selector for narrowing a check to one part of a page.

## Features

- Register, list, pause, resume and remove website watches by slash command
- Check a watch immediately or monitor it on an hourly schedule
- Monitor an entire page or a CSS-selected element set
- Normalise extracted text and detect line-level changes
- Persist snapshots and a notification outbox in SQLite
- Retry failed notification deliveries with backoff
- Block private, loopback and restricted destinations before HTTP collection
- Isolate in-process notification batches and overlapping watch checks

## Technology stack

- TypeScript and Node.js
- Discord.js
- Undici for HTTP requests
- htmlparser2, css-select and domutils for HTML parsing
- Drizzle ORM and better-sqlite3
- Zod and Pino
- Vitest

## Architecture

```mermaid
flowchart LR
    Discord[Discord slash commands] --> Bot[Bot interaction handlers]
    Bot --> Watches[Watch and settings services]
    Watches --> DB[(SQLite)]

    Scheduler[Hourly scheduler] --> Runner[Monitoring runner]
    Runner --> Collector[HTTP and HTML collection]
    Collector --> Detection[Normalisation and change detection]
    Detection --> Snapshot[Snapshot and outbox transaction]
    Snapshot --> DB

    Runner --> Outbox[Notification outbox]
    Outbox --> DiscordChannel[Configured Discord channel]
```

The repository separates Discord integration, monitoring orchestration, collection, detection and persistence:

- `src/bot/` defines the Discord client and command interactions.
- `src/collectors/` performs HTTP retrieval and HTML extraction.
- `src/detection/` normalises text, hashes content and calculates diffs.
- `src/monitoring/` coordinates watches, scheduled runs, snapshots and notification delivery.
- `src/database/` owns the SQLite connection and schema.
- `tests/unit/` contains focused Vitest coverage for each area.

## Monitoring workflow

1. A server registers a URL and optional CSS selector.
2. The first check extracts and normalises visible text and creates a snapshot without sending a notification.
3. Later checks compare the normalised content hash with the stored snapshot.
4. When content changes, snapshot and outbox updates are committed in one SQLite transaction.
5. The runner requests notification delivery immediately and after scheduled retry intervals.

### Change detection

HTML is parsed and text nodes are extracted. Script, style, template and noscript content is excluded. Block elements and `<br>` elements create line boundaries. Whitespace and line endings are then normalised before SHA-256 hashing. A line diff is used to build the Discord embed.

The system compares text, not raw HTML, so formatting-only or source-level differences do not necessarily become visible changes.

### Notification delivery

Notifications are persisted in `notification_outbox` before delivery. A batch skips work while another delivery batch is running, and individual failures are recorded with retry timing and exponential backoff from 30 seconds up to one hour. This makes temporary delivery failures recoverable after restarts.

There is no database-side delivery claim across multiple application processes. Running more than one Watchtower process may allow duplicate delivery and concurrent batch processing.

## Discord commands

| Command | Purpose |
| --- | --- |
| `/ping` | Check bot responsiveness |
| `/about` | Show a project summary |
| `/help` | List available commands |
| `/notifications set` | Configure a notification channel |
| `/notifications show` | Show the configured notification channel |
| `/watch add` | Register a URL with an optional CSS selector |
| `/watch list` | List registered watches |
| `/watch check` | Check a watch immediately |
| `/watch pause` | Pause a watch |
| `/watch resume` | Resume a watch |
| `/watch remove` | Remove a watch |

## Setup

Requirements:

- Node.js 24 or newer
- A Discord application and bot
- A Discord server used for guild-level command deployment

```powershell
npm.cmd install
Copy-Item .env.example .env
npm.cmd run deploy:commands
npm.cmd run dev
```

For a production-style build:

```powershell
npm.cmd run build
npm.cmd start
```

## Configuration

Copy `.env.example` to `.env` and set:

| Variable | Required | Purpose |
| --- | --- | --- |
| `BOT_TOKEN` | Yes | Discord bot token |
| `CLIENT_ID` | Yes | Discord application ID |
| `GUILD_ID` | Yes | Guild used for slash-command deployment |
| `NODE_ENV` | No | `development`, `production` or `test`; defaults to `development` |
| `DATABASE_PATH` | No | SQLite path; defaults to `data/watchtower.db` |

Keep `.env` out of source control. The repository ignores `.env` and environment-specific variants.

## Database

SQLite is the sole data store. The database connection enables WAL mode and foreign keys, then creates the required tables and indexes automatically.

The main tables are:

- `watches`: registered URLs, selectors and active/paused status
- `snapshots`: latest content and hash for each watch
- `guild_settings`: Discord notification channel per server
- `notification_outbox`: queued and retried change notifications

The database is local to the application process and is not a distributed queue or database service.

## Security considerations

Before a direct HTTP request, Watchtower validates the URL protocol and credentials, then resolves the hostname and rejects restricted destination addresses. Redirect targets are validated and resolved again before each request. The HTTP collector also:

- Pins validated addresses for the connection
- Uses a request timeout
- Blocks redirects beyond the configured limit
- Limits response size
- Requires an HTML or XHTML content type

These controls reduce SSRF risk, but they do not guarantee protection against every network or DNS edge case. The implementation also blocks private and reserved IPv4 ranges and accepts only global unicast IPv6 addresses.

Do not expose Discord tokens or server identifiers in source control or documentation.

## Testing

```powershell
npm.cmd test
npm.cmd run test:typecheck
npm.cmd run typecheck
npm.cmd run build
```

Tests cover collection, HTML extraction, URL validation, change detection, snapshots, watches, settings, notifications, runner orchestration and scheduler concurrency.

## Current limitations

- HTTP collection does not execute JavaScript or support browser-only pages
- Authenticated pages and dynamic interactions are not supported
- The scheduler runs hourly by default and is in-process
- SQLite is not suitable as a distributed monitoring queue
- Notification delivery has no durable cross-process duplicate-send claim
- Automatic schema setup is not a migration framework
- The scheduler checks watches sequentially

## Further documentation

- [Architecture](docs/architecture.md)
- [Security considerations](docs/security.md)
- [Testing strategy](docs/testing.md)

