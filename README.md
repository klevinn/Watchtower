# Watchtower

Watchtower is a TypeScript-based Discord bot that monitors public webpages for meaningful content changes and delivers notifications when updates are detected.

It supports monitoring entire webpages or specific CSS selectors, stores content snapshots in SQLite, and uses a persistent notification queue to manage Discord delivery and retries.

## Features

- Register, list, pause, resume and remove website watches through Discord slash commands.
- Monitor entire webpages or specific CSS-selected elements.
- Perform manual checks or run scheduled hourly monitoring.
- Extract and normalise HTML content before comparison.
- Detect changes using SHA-256 hashing and line-level diffs.
- Store snapshots and pending notifications in SQLite.
- Retry failed notification deliveries with backoff.
- Validate URLs and block private or restricted network destinations.
- Prevent overlapping checks for the same watch.
- Handle graceful shutdown and wait for active operations.

## Technology Stack

| Area | Technology |
| --- | --- |
| Runtime | Node.js 24+ |
| Language | TypeScript |
| Discord integration | Discord.js |
| HTTP collection | Undici |
| HTML parsing | htmlparser2, css-select, domutils |
| Database | SQLite, better-sqlite3 |
| ORM | Drizzle ORM |
| Configuration validation | Zod |
| Logging | Pino |
| Testing | Vitest |
| CI | GitHub Actions |

## Architecture

Watchtower is organised into modules with separate responsibilities:

- `bot/` handles Discord interactions and command definitions.
- `collectors/` handles HTTP requests and HTML extraction.
- `config/` validates environment configuration and initialises logging.
- `database/` manages SQLite and the database schema.
- `detection/` handles normalisation, hashing and content comparison.
- `monitoring/` coordinates watches, snapshots, scheduling and notifications.

### Monitoring workflow

1. A server registers a public URL and an optional CSS selector.
2. The first successful check creates a baseline snapshot.
3. Later checks extract and compare the latest content against the stored snapshot.
4. When a change is detected, the snapshot and notification record are stored in SQLite.
5. The notification service attempts to deliver the change to the configured Discord channel.
6. Failed deliveries remain in the queue and are retried with backoff.

Watchtower compares extracted text rather than raw HTML, so formatting-only changes do not necessarily trigger notifications.

For a more detailed explanation, see [Architecture](docs/architecture.md).

## Discord Commands

| Command | Purpose |
| --- | --- |
| `/ping` | Check bot responsiveness |
| `/about` | Display project information |
| `/help` | List available commands |
| `/notifications set` | Configure the notification channel |
| `/notifications show` | Show the configured notification channel |
| `/watch add` | Register a website and optional selector |
| `/watch list` | List registered watches |
| `/watch check` | Check a watch immediately |
| `/watch pause` | Pause monitoring |
| `/watch resume` | Resume monitoring |
| `/watch remove` | Remove a watch |

## Getting Started

### Requirements

- Node.js 24 or newer
- npm
- A Discord application and bot
- A Discord server for testing

### Installation

Clone the repository and install dependencies:

```powershell
npm.cmd ci
```

Create your local environment file:

```powershell
Copy-Item .env.example .env
```

Configure the required values in `.env`.

| Variable | Required | Purpose |
| --- | --- | --- |
| `BOT_TOKEN` | Yes | Discord bot token |
| `CLIENT_ID` | Command deployment only | Discord application ID |
| `GUILD_ID` | Command deployment only | Test server ID |
| `NODE_ENV` | No | Runtime environment; defaults to `development` |
| `DATABASE_PATH` | No | SQLite database path; defaults to `data/watchtower.db` |

The bot only requires `BOT_TOKEN` to start. `CLIENT_ID` and `GUILD_ID` are additionally required when deploying slash commands.

### Deploy Slash Commands

```powershell
npm.cmd run deploy:commands
```

### Start Development

```powershell
npm.cmd run dev
```

### Production-style Local Run

Build the application:

```powershell
npm.cmd run build
```

Start the compiled application:

```powershell
npm.cmd start
```

The compiled JavaScript is written to `dist/`.

## Database

Watchtower uses SQLite to persist its application state.

| Table | Purpose |
| --- | --- |
| `watches` | Registered URLs, selectors and monitoring status |
| `snapshots` | Latest extracted content and content hashes |
| `guild_settings` | Notification channel settings |
| `notification_outbox` | Pending notifications and retry metadata |

The database path can be configured through `DATABASE_PATH`. Relative paths are resolved from the working directory used to start Watchtower.

The application enables SQLite write-ahead logging, foreign-key enforcement and a busy timeout.

Watchtower currently uses a single-process SQLite architecture. It is not designed for multiple application instances sharing the same database.

See [Deployment and Operations](docs/deployment.md) for storage, backup and recovery guidance.

## Security

Website collection includes several safeguards:

- HTTP and HTTPS URLs only.
- Rejection of embedded URL credentials.
- Blocking of private and restricted network destinations.
- DNS resolution and address validation.
- DNS-pinned HTTP connections.
- Redirect destination validation.
- Request timeouts and response-size limits.
- HTML and XHTML content-type restrictions.

These controls reduce SSRF exposure but cannot guarantee protection against every network or DNS edge case.

Only monitor pages that you are permitted to access. Watchtower does not attempt to bypass authentication or website access controls.

See [Security Considerations](docs/security.md).

## Testing

Run the automated test suite:

```powershell
npm.cmd test
```

Type-check the tests:

```powershell
npm.cmd run test:typecheck
```

Type-check the application:

```powershell
npm.cmd run typecheck
```

Build the application:

```powershell
npm.cmd run build
```

The test suite covers collection, parsing, URL security, content comparison, persistence, notification delivery, monitoring orchestration and scheduling.

See [Testing Strategy](docs/testing.md).

## Current Limitations

- JavaScript-rendered pages are not supported.
- Authenticated pages and interactive workflows are not supported.
- Monitoring runs through an in-process scheduler.
- The default monitoring interval is hourly.
- Watches are checked sequentially.
- SQLite is intended for a single running application instance.
- Notification delivery does not use a distributed delivery lease.
- A crash between a successful Discord send and the database update may result in a duplicate notification after restart.
- Database initialisation uses automatic table creation rather than a versioned migration framework.

These limitations define the current scope of the project and are documented rather than hidden.

## Project Status

Watchtower is a personal-use monitoring bot and a demonstration of TypeScript application architecture, automated testing, persistence, security controls and Discord integration.

It is currently intended to run locally. Hosting-provider configuration and multi-instance operation are outside the current scope.

## Documentation

- [Architecture](docs/architecture.md)
- [Security Considerations](docs/security.md)
- [Testing Strategy](docs/testing.md)
- [Deployment and Operations](docs/deployment.md)