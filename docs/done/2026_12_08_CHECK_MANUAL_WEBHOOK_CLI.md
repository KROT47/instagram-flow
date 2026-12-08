# 2026 12 08 CHECK MANUAL WEBHOOK CLI

## Context

Exercised the interactive commands against the running development Compose backend and PostgreSQL 17 using the `shop-ig` account declared in configuration. [Manual testing instructions](../../README.md#manual-tests-against-the-running-server)

## Results

- `comment.sh` sent a signed pricing comment from `manual-pricing-check-1208`. The worker stored the private prompt and public acknowledgment, then waited for an email.
- `message.sh` submitted an invalid answer followed by a valid email quoting the correction. PostgreSQL recorded both assignments as processed and the pricing run completed with four accepted receipts.
- A catalog comment on `post-42` completed with one receipt. After restarting the backend, a database query found one `shop-ig` account and both completed runs. The HTTP health check passed.
- Type checking, 49 unit tests, and 19 disposable-database tests passed. Database tests included repeat registration and concurrent ownership conflicts.

## Limitations

The development worker simulated outbound Instagram sends. Testing covered the signed HTTP webhook and the real database and queue handlers.
