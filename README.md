# Instagram comment automation

An Instagram comment starts or reuses a run of the first matching flow from the deployed configuration. The pricing flow sends a private email prompt and then posts “Sent you a DM!” in the same job. A valid email unlocks the pricing link. The catalog flow sends its link in the first private reply. [Design and acceptance criteria](./docs/development/2026-12-08/INSTAGRAM_COMMENT_AUTOMATION.md)

Main config is here: [packages/config/instagramAutomation/config.ts](packages/config/instagramAutomation/config.ts)

## Requirements

- Start Docker with Docker Compose v2.24 or newer.
- Install Node.js 24.9 or newer and pnpm 10.33 for testing, type checking, and host-side operator commands.
- For production, use a separate checkout on the deployment host. Prepare a public callback hostname and its TLS certificate (`fullchain.pem`) and private key (`privkey.pem`).
- Run the commands below from the repository root.

## Development

### Setup

Copy the development templates and install the workspace dependencies.

```sh
cp -n .env.docker .env.docker.local
cp -n deploy/.env.docker.common deploy/.env.docker.common.local
cp -n deploy/.env.docker.development deploy/.env.docker.development.local
pnpm install --frozen-lockfile
```

Then set variables in `.env.docker.local`, `deploy/.env.docker.common.local` or...

To run locally with dummy data simply run:

```sh
printf '%s\n' 'NODE_ENV=development' > .env.docker.local

printf '%s\n' \
  's/^POSTGRES_DB=$/POSTGRES_DB=main/' \
  's/^POSTGRES_USER=$/POSTGRES_USER=main_user/' \
  "s/^POSTGRES_PASSWORD=$/POSTGRES_PASSWORD=$(openssl rand -hex 24)/" \
  's/^INSTAGRAM_APP_SECRET=$/INSTAGRAM_APP_SECRET=dev-app-secret/' \
  's/^INSTAGRAM_VERIFY_TOKEN=$/INSTAGRAM_VERIFY_TOKEN=dev-verify-token/' \
  's/^DASHBOARD_USERNAME=$/DASHBOARD_USERNAME=dev/' \
  's/^DASHBOARD_PASSWORD=$/DASHBOARD_PASSWORD=dev-dashboard-password/' |
  sed -i '' -f /dev/stdin deploy/.env.docker.common.local
```

### Run

```sh
./scripts/deploy/compose.sh up -d --build --wait
curl --fail http://127.0.0.1:8080/health
```

The backend container applies migrations and initializes pg-boss before serving requests. For a live webhook test, use a trusted HTTPS endpoint that forwards to the development nginx webhook route.

Use the configured dashboard credentials to sign in. [Local queue dashboard](http://127.0.0.1:8080/pgboss)

Follow logs with `./scripts/deploy/logs.sh`.
Stop the stack with `./scripts/deploy/compose.sh down`.

## Testing

### Manual tests against the running server

Start the development stack with the command above, then run these from the repository root.

```sh
./cli/comment.sh
./cli/message.sh
```

For a pricing walkthrough, accept `post-1` and `pricing` in `comment.sh`, choose a commenter, then confirm the send. The command submits a signed webhook and shows the saved comment, the waiting run, and receipts for its private prompt and public acknowledgment. Run `message.sh` as the same commenter and enter an email address. A valid email completes the run and produces a pricing-link receipt. You can also quote a previously sent message to test reply routing.

Both commands use the current development PostgreSQL database. The development Compose profile simulates outbound Instagram sends by default. Each simulated DM receipt has a unique message ID that can be quoted in a later test. To exercise a connected Instagram account with real sends, set `INSTAGRAM_SEND_MODE=live` in `deploy/.env.docker.development.local` and recreate the backend. The manual commands require simulated mode. Production uses the live client.

### Automated tests

Run `pnpm test` for all suites, or select the unit or database suites. `pnpm typecheck` builds and checks the workspace and test sources.

```sh
pnpm test
pnpm test:unit
pnpm test:db
pnpm typecheck
```

For database tests, leave `DATABASE_URL` unset in the shell. The runner starts PostgreSQL on a free loopback port, applies migrations, runs the database suites serially, and removes the container on exit. These tests use real PostgreSQL and pg-boss with a fake Instagram API.

To reuse a test database, pass `DATABASE_URL` explicitly. **This mode erases every object and row in the target’s `public` and `pgboss` schemas**, including migration history and queued jobs. It accepts loopback URLs for `instagram_automation`, `instagram_automation_dev`, or `instagram_automation_test` with the `public` schema. Stop any workers using that database and confirm the displayed database name. Use `--yes` only for an already confirmed target.

```sh
DATABASE_URL='postgresql://USER:PASSWORD@127.0.0.1:5432/instagram_automation_test' pnpm test:db
```

`pnpm db:reset` runs the reset independently of Jest.

## Production

### Setup

Copy the production templates.

```sh
cp -n .env.docker .env.docker.local
cp -n deploy/.env.docker.common deploy/.env.docker.common.local
cp -n deploy/.env.docker.production deploy/.env.docker.production.local
```

```sh
printf '%s\n' 'NODE_ENV=production' > .env.docker.local
```

In `deploy/.env.docker.common.local`, set `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `INSTAGRAM_APP_SECRET`, `INSTAGRAM_VERIFY_TOKEN`, `DASHBOARD_USERNAME`, and `DASHBOARD_PASSWORD`.

In `deploy/.env.docker.production.local`, set `NGINX_CERTS_DIR` to the absolute path of the TLS certificate directory outside the checkout. The default public HTTPS port is `443`.

### Run

```sh
./scripts/deploy/compose.sh up -d --build --wait
curl --fail http://127.0.0.1:8080/health
```

The backend applies migrations, registers configured Instagram accounts, and initializes pg-boss on startup. The public HTTPS listener serves `/webhooks/instagram`. Check health and open the authenticated dashboard through the host’s loopback listener. [Instagram account setup](#connect-an-instagram-account)

Before deploying changed flows, stop the backend so its in-flight sends can finish, then rebuild and start the stack. Startup scans open runs and pauses those whose active wait was removed.

```sh
./scripts/deploy/compose.sh stop backend
./scripts/deploy/compose.sh up -d --build --wait
```

Use `./scripts/deploy/logs.sh` to inspect logs and `./scripts/deploy/compose.sh down` to stop the stack. Compose keeps PostgreSQL data in its named volume.

## Configure the flows

Edit `constants.ts` to set account and post selectors, keywords, message copy and links. A post ID of `*` means any post on that account. The following rule matches pricing case insensitively as a whole keyword. [Flow constants](./packages/config/instagramAutomation/constants.ts)

```ts
{ accountId: 'shop-ig', flowId: 'pricing', postId: '*', keywords: ['pricing'] }
```

Edit `config.ts` to change flow precedence and the steps each flow runs. The first matching flow owns a new comment. Keep IDs stable when editing or moving a step so current runs recognize their progress. A previously accepted comment keeps its chosen flow. When an open run resumes, the worker reads its remaining steps from the current deployment. [Flow configuration](./packages/config/instagramAutomation/config.ts)

Flows inherit `reuseActiveRun: true`. A repeat comment from the same person on the same account and post attaches to the open run for the matched flow. Each distinct repeat receives “Check your DMs.” Paused runs defer these replies until an operator resumes them. Set `reuseActiveRun: false` on a flow to open a separate run for each distinct matching comment.

A private prompt can use `replyFor` to associate its replies with the next email wait. A public acknowledgment can run between the prompt and that wait.

## Connect an Instagram account

For Instagram Unified Login, connect a professional account and obtain its Business Integration System User access token. Store the token in the active profile’s `.local` file under a name such as `INSTAGRAM_TOKEN_SHOP`. Add `INSTAGRAM_TOKEN_SHOP: ${INSTAGRAM_TOKEN_SHOP}` to `services.backend.environment` in the active Compose overlay and recreate the backend.

Declare the receiving account under `accounts` in `packages/config/instagramAutomation/config.ts`, alongside `flows`. The development sample uses this entry.

```ts
{ id: 'shop-ig', customerId: 'shop', tokenRef: 'INSTAGRAM_TOKEN_SHOP' }
```

For production, use the professional account’s Instagram ID. The sample shares `SHOP_ACCOUNT_ID` between the account entry and its watched posts. On startup the backend registers missing accounts before workers or HTTP start. Restarting with the same account reuses its row and updates its token reference for the same customer. An ID already owned by a different customer causes startup to fail. Removing an entry preserves its existing row and run history.

Use the same Instagram account ID in the watched post rules. Request `instagram_basic`, `instagram_manage_comments` and `instagram_manage_messages`. Subscribe the account to `comments` and `messages` and enter `https://YOUR_CALLBACK_HOST/webhooks/instagram` and the configured verify token in Meta. Production customer accounts require a Live app, business verification and the applicable approved access. Live comment notifications require Advanced Access and a public account. A designated test account and public test post can verify the private prompt, public acknowledgment and follow-up DM. [Meta webhook setup](https://developers.facebook.com/documentation/instagram-platform/webhooks/setup) · [Meta private replies](https://developers.facebook.com/documentation/instagram-platform/private-replies)

## Recover a run

A paused run keeps its cursor, receipts and buffered input. Run the operator commands from the deployed checkout with workspace dependencies installed and a `DATABASE_URL` reachable from the process running the commands. The production database is accessible on the Compose network.

```sh
pnpm build
pnpm runs:list-paused --account shop-ig
pnpm runs:resume --account shop-ig --run RUN_ID --occurrence 3 --step replacement-email
```

Use the account, run ID and occurrence printed by the list command. A replacement email wait can consume compatible buffered input. Sending remains subject to the current Meta window.

The worker records each confirmed outbound receipt before moving to the next step. A confirmed retryable rejection schedules the unfinished action after 60 seconds and gives it four additional pg-boss retries with backoff. Exhaustion leaves the job in the dead-letter queue and marks the failed action for review. Before redriving, inspect the original action's retry job ID, receipt, cursor and messaging deadline. Retry the original job in place with `await boss.retry('instagram.retry-action', retryJobId)` from an initialized pg-boss connection. The worker checks that job ID against the failed action. If Instagram may already have accepted a request, reconcile the provider outcome and stored action before considering any replay.

When reuse is enabled and a newer run is active for the same account, flow, commenter and post, the original run stays failed. The newer run's ID appears as `activeRunId` in the worker log and the retry job's output. Read the output with `await boss.findJobs('instagram.retry-action', { id: retryJobId })`.
