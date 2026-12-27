# Security Considerations

## Secrets

Discord credentials belong in `.env`. The repository ignores `.env`, environment variants and local database files. Never add tokens or real guild identifiers to examples or logs.

Pino logs database paths and watch metadata, but the environment variable and bot token are not logged directly. Discord errors are logged as structured objects.

## URL validation

The watch service and HTTP collector both use `validateHttpUrl`:

- Only HTTP and HTTPS are accepted.
- Embedded URL credentials are rejected.
- Hostnames for localhost and `.local` are rejected.
- Literal private or restricted IP addresses are rejected.
- Fragments are removed.

HTML is required to be text/html or application/xhtml+xml.

## SSRF controls

`resolvePublicDestination` resolves hostnames and verifies every returned address before connecting. The HTTP collector creates a pinned Undici Agent for that resolved address set, then validates redirect destinations and DNS addresses again at each redirect hop.

The collector limits:

- Request duration
- Redirect count
- Response body size
- The accepted response content type
- HTTP status to successful responses

## Remaining limitations

Validation does not provide a complete guarantee against every SSRF or DNS rebinding scenario. It is based on a public-address policy and pinned DNS resolution, but operational deployments still need network controls such as outbound firewall rules and monitoring.

IPv6 policy is deliberately restrictive: it accepts global unicast prefixes and rejects known special-purpose ranges, but global unicast address classification can still change with IANA allocations. This should be reviewed when adding support or accepting more address space.

The IPv6 policy also rejects NAT64 prefixes, the IANA special-purpose 2001::/23 block, mapped-transition addresses, documentation ranges and other non-global ranges. The policy is intentionally conservative rather than attempting to track every future IANA allocation.

The application also cannot validate content after a legal redirect to a third-party host beyond the URL and DNS checks implemented in the collector.

## Data handling

SQLite foreign keys and cascade deletion keep snapshots and notifications connected to their watch. The database is not synchronised to a remote service.

Notification embeds contain the monitored URL and extracted diff text. Server managers control the notification channel through Discord permission checks.

The outbox stores diff JSON and retry metadata. Sending it requires a configured text channel and an accepted Discord send result.
