# Testing Strategy

## Framework

Watchtower uses Vitest with Node environment tests and setup under `tests/setup.ts`. Tests use isolated in-memory SQLite databases or temporary resource-specific fixtures. The test setup prevents test imports from opening the production database.

## Coverage areas

- HTTP collection and response limits
- HTML extraction and CSS selectors
- URL and destination security
- Text normalisation and hashing
- Change comparison
- Snapshot persistence
- Watch registration and status changes
- Settings and notification configuration
- Notification retries and concurrency
- Monitoring runner isolation
- Scheduler intervals and overlapping work

Tests use temporary SQLite databases where persistence matters and dependency injection for collectors, notification services and runners. This keeps database behaviour realistic without requiring external Discord or website services.

## Running checks

```powershell
npm.cmd test
npm.cmd run test:coverage
npm.cmd run test:typecheck
npm.cmd run typecheck
npm.cmd run build
```

The test suite is the behavioural check. The test type check covers source and tests. The application type check and build verify production compilation.

## Adding tests

Prefer a test that fails because the documented behaviour is wrong, rather than a test that repeats implementation details. Include:

- A meaningful description
- A fresh database or injected dependency
- One clear failure or edge case
- Cleanup through Vitest hooks or the existing test database helpers

Areas that need particular care include DNS address handling, redirects, concurrent in-flight work and SQLite transactions.
