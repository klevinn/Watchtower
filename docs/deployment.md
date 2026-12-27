# Deployment and Operations

Watchtower is designed to run as one self-managed Node.js process. It does not require a container platform or a hosted database.

## Runtime data

The application stores its SQLite database at `DATABASE_PATH`, which defaults to `data/watchtower.db`. Relative paths are resolved from the working directory.

Before starting, ensure that the process has:

- Read and write access to the database directory.
- Enough disk space for SQLite WAL, snapshots and notification history.
- Outbound HTTP and HTTPS access for monitored websites.
- Access to Discord gateway and API endpoints.

The database client enables WAL mode, foreign-key enforcement and a five-second SQLite busy timeout.

## Backups

Stop the application before copying database files if the backup procedure cannot use SQLite's backup API. Copying `watchtower.db`, `watchtower.db-wal` and `watchtower.db-shm` consistently requires coordinating the live SQLite process.

For a simple local deployment, keep regular copies of the database file and test restoration into a separate path before relying on it.

## Startup

Runtime startup requires `BOT_TOKEN`. `CLIENT_ID` and `GUILD_ID` are required only by the slash-command deployment command.

Build and start:

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd start
```

On a POSIX-compatible host, use `npm ci`, `npm run build` and `npm start`.

## Recovery

The notification outbox survives process restarts. After an unexpected shutdown:

- Pending notifications with elapsed retry times are processed again.
- Snapshots are unchanged after collection failures.
- A crash between a Discord send and outbox status update can result in duplicate delivery.
- A crash while an SQLite transaction is active is recovered by SQLite.

## Operational limitations

Run only one application process against a database file. Multiple processes or replicas do not coordinate scheduler ownership, watch checks or notification delivery leases.

The scheduler is in-process and sequentially checks active watches. It is not a distributed job system.
