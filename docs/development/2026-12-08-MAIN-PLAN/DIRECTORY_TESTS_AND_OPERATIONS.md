# DIRECTORY TESTS AND OPERATIONS

Each direct child of `packages/` is an independent TypeScript workspace with its own `package.json`, `tsconfig.json`, and public `src/index.ts`. Cross-package imports use `@my/api`, `@my/config`, or `@my/utils`. Within a package, unit tests live beside the files they cover. The customer edits `packages/config/instagramAutomation/config.ts`.

```text
<root>/
  package.json                         # Workspace commands for build, typecheck, start, DB and Jest
  pnpm-workspace.yaml                  # Includes apps/backend and packages/*
  pnpm-lock.yaml                       # Reproducible dependency versions
  tsconfig.base.json                   # Shared strict TypeScript options
  jest.config.ts                       # Discover colocated unit tests and the root integration and e2e suites
  prisma.config.ts                     # Prisma CLI paths for db/schema.prisma and migrations
  .gitignore                           # Ignore local credentials, generated client and build products
  .env.docker                          # Existing Compose environment selector template
  apps/backend/
    package.json                       # Fastify app dependencies and workspace:* links to packages it imports
    tsconfig.json                      # TypeScript build for the backend
    Dockerfile                         # Build workspace dependencies and run the Fastify backend
    src/
      app.ts                           # Fastify factory for the server and Jest inject()
      server.ts                        # Start HTTP and queue workers, handle graceful shutdown
      plugins/queue.ts                 # Start pg-boss, create queues, register workers and close cleanly
      routes/health.ts                 # Report readiness after DB and queue startup
      routes/instagram/
        index.ts                       # Register the verification and delivery endpoints at /webhooks/instagram
        verifyWebhook.ts               # GET /webhooks/instagram checks the token and returns Meta’s challenge
        verifyWebhook.test.ts          # Exercise the verification endpoint with valid and invalid tokens
        receiveWebhook.ts              # POST /webhooks/instagram verifies the raw signature and dispatches the batch
        receiveWebhook.test.ts         # Check signature rejection and comment/DM dispatch with stubbed handlers
  packages/config/
    package.json                       # @my/config workspace name, public exports and dependencies
    tsconfig.json                      # Build src/ and the customer-editable instagramAutomation/ directory
    src/index.ts                       # @my/config entry point, re-exports the validated configuration
    env.ts                             # Zod schema for runtime settings and credential references
    instagramAutomation/
      constants.ts                     # Per-account post selectors, wildcard rules, keywords, copy and links
      config.ts                        # Trusted TS predicates and ordered step lists, including pricing and catalog
      config.test.ts                   # Check sample flow selection and declaration order
      filterNewComment.ts              # Look up post ID, apply wildcard/post and keyword rules
      filterNewComment.test.ts         # Check post selectors, account scoping and keyword matching
      validateConfig.ts                # Check flow IDs, steps, URLs and ordering constraints at startup
      validateConfig.test.ts           # Reject invalid step IDs, wait references and send order
  packages/api/
    package.json                       # @my/api workspace name, public exports and dependencies
    tsconfig.json                      # Build src/ into JavaScript and type declarations
    src/
      index.ts                         # @my/api entry point for public contracts and API operations
      contracts.ts                       # Public exports for the shared flow and Instagram event contracts
      entities/
        instagram/
          comment.ts                     # Zod schema and type for an account, media, comment, author and text
          comment.test.ts                # Validate normalized comment fixtures
          directMessage.ts               # Incoming message ID, optional reply-to ID, direction, text and send time
          directMessage.test.ts          # Validate message IDs, quoted replies and direction
          webhook.ts                     # Zod envelope and batched entries, including supported event forms
        instagramAutomation/
          flow.ts                        # Config contract and Zod union for the supported step kinds
      instagram/
        verifyWebhookSignature.ts        # Check Meta’s HMAC-SHA256 against the unchanged request bytes
        normalizeWebhook.ts              # Extract events and exclude self replies, echoes and unrelated event types
        normalizeWebhook.test.ts         # Check batched comments, messages, echoes and unrelated fields
        requestInstagram.ts              # Resolve account credentials, call the versioned API, classify outcomes
        sendPrivateReply.ts              # Send the one private response addressed to a comment ID
        replyToComment.ts                # Post the public reply to the triggering comment
        sendDirectMessage.ts             # Send a follow-up in a user-opened messaging window
      queue/
        getPgBoss.ts                     # Shared pg-boss instance pointing at the application’s PostgreSQL database
        ensureQueues.ts                  # Create dead letter queue first, then work queues with the retry policy
        registerQueueWorkers.ts          # Bind queue names to scoped handlers
        jobs/instagramAutomation/
          jobs.ts                        # Run, DM-routing and action-retry job contracts with retry settings
          enqueueJob.ts                  # Send validated ID-only payloads inside the caller’s database transaction
      handlers/instagramAutomation/
        acceptWebhookEvent.ts            # Deduplicate comments and DMs and commit the event with its first run or routing job
        handleComment.ts                 # Start the first matching flow in config order and enqueue its run job
        handleDirectMessage.ts           # Target the matching outbound message or route to eligible waiting runs
        runFlow.ts                       # Run ready steps inline, checkpoint each send and yield at a wait or failure
        handleEmailReply.ts              # Validate the reply, request a correction or advance to the link
        handleEmailReply.test.ts         # Test validation and correction behavior with fake dependencies
        reconcileRuns.ts                 # Check active waits against the deployed flow and pause affected runs
        resumePausedRun.ts               # Validate the selected replacement and enqueue a guarded continuation
        handleDeadLetter.ts              # Record the failed step and reason for operator inspection
      db/
        client.ts                        # Shared Prisma client and PostgreSQL adapter
        runs.ts                          # Stable flow and step IDs, completed steps, and transactional run advancement
        messages.ts                      # Outbound-to-run ownership and per-run inbound delivery records
      logger/logger.ts                   # Shared Fastify/worker logger with tokens and message text redacted
  packages/utils/
    package.json                       # @my/utils workspace name, public exports and dependencies
    tsconfig.json                      # Build the utility package and emit its declarations
    src/
      index.ts                         # @my/utils entry point for shared utilities
      isWithinWindow.ts                # Compare opening and follow-up send deadlines
      isWithinWindow.test.ts           # Check time boundaries with a controlled clock
  db/
    schema.prisma                      # Application models, relations, indexes and uniqueness constraints
    migrations/<timestamp>_initial/
      migration.sql                    # Versioned application DDL. pg-boss manages its own schema
  tests/
    instagramEventsMock/
      makeCommentEvent.ts              # Synthetic Meta comment with overridable IDs, content and timestamp
      makeDirectMessageEvent.ts        # Plain answer, quoted reply, non-text message or outgoing echo
      signWebhook.ts                   # Sign exactly the fixture bytes sent to Fastify
    support/
      fakeInstagram.ts                 # Record API calls and simulate success, rejection or ambiguous timeouts
      startTestBackend.ts              # Start the real application with the fake API, stop workers on teardown
    integration/
      webhook.test.ts                  # GET verification, signed POST batches, redelivery and DB write failures
      routing.test.ts                  # Targeted, untargeted and duplicate replies across concurrent runs
      deployment.test.ts               # New link, removed wait, paused input and concurrent resume
      queue.test.ts                    # Atomic enqueue/rollback, retry exhaustion and native dead lettering
    e2e/
      pricing.test.ts                  # Exercise inline opening sends, email correction, link delivery and recovery over HTTP
      catalog.test.ts                  # Confirm that a shorter configured flow needs only the initial link DM
  scripts/
    db/init.sh                         # Apply migrations and prepare Prisma/pg-boss for first startup
    db/reset.sh                        # Reset the selected development DB, reapply migrations and initialize queues
    deploy/compose.sh                  # Existing entry point for start, stop and Compose commands
    deploy/logs.sh                     # Existing Compose service log helper
    runs/listPaused.ts                 # Show account, run, missing step, reason and occurrence for review
    runs/resume.ts                     # Select a replacement step and submit the expected occurrence
    test/run.sh                        # Coordinate local DB reset, run DB-backed Jest suites serially, then shut down
  deploy/
    docker-compose.yml                 # nginx, PostgreSQL with named volume, pg-boss dashboard and backend
    docker-compose.{dev,staging,prod}.yml # Existing overlays for environment-specific overrides
    .env.docker.{common,development,staging,production} # Existing tracked env templates. Local copies hold values
    pgboss-dashboard/Dockerfile        # Package the first-party @pg-boss/dashboard for Compose
    pgboss-dashboard/package.json      # Pin the dashboard package and expose its start command
    nginx/instagram.conf               # HTTPS callback and routing to backend with restricted dashboard access
  README.md                            # Purpose, setup, config examples, Meta prerequisites, testing and operations
```

The backend imports `config` from `@my/config` and the public API from `@my/api`. `@my/config` imports its flow and event types from `@my/api`. The API receives the validated configuration at startup, uses a shared logger for Fastify and workers, and keeps distinct receipts for the three Instagram send operations. The opening DM and acknowledgment use two Meta API calls inside a single run job.

`@my/api` exposes `packages/api/src/index.ts`, `@my/config` exposes `packages/config/src/index.ts`, and `@my/utils` exposes `packages/utils/src/index.ts`. Each manifest declares its package name, the `workspace:*` dependencies it uses, and `exports` for its built JavaScript and declarations. The config entry point re-exports the existing editable file. Build packages in dependency order so Node, TypeScript and Jest can use the same package names.

`app.ts` registers `routes/instagram/index.ts` under `/webhooks/instagram`. The index registers two Fastify route modules. `verifyWebhook.ts` owns the GET challenge endpoint. `receiveWebhook.ts` owns the signed POST notification endpoint and dispatches comment and direct-message events independently to their scoped handlers. Meta uses the same callback URL for both HTTP methods. [Meta webhook setup](https://developers.facebook.com/documentation/instagram-platform/webhooks/setup)

Jest’s unit project discovers `*.test.ts` beneath `apps/` and `packages/`. Each unit test uses the source file’s basename, for example `filterNewComment.ts` and `filterNewComment.test.ts`. Exclude `dist/` and generated files from discovery, and exclude test files from production output. Keep shared mocks, integration suites and end-to-end suites in root `tests/`. Validate the workspace build and import its public package names from the built backend.

## Coverage that demonstrates the design

| Suite | Cases and expected evidence |
| --- | --- |
| Configuration and validation | An any-post `pricing` rule works on two different posts from the same account. `Can you send PRICING?` and `pricing-plan` match the `pricing` rule. `repricing`, `pricing2` and `pricing_plan` do not. The literal keyword `price.list` matches `price.list!` and rejects `priceXlist`. A post-specific rule applies to its selected media. Unmatched comments and the account’s own public replies start no run. Place a post-specific rule before an account-wide rule that also matches. Expect one run and one opening DM for the post-specific flow. Reverse their order and send a new comment. Expect the account-wide flow. Redeliver the original comment and verify it keeps its original owner. Validate the sample flows and reject a second comment-addressed private reply even after a customer response. Follow-up sends must use the normal DM operation. Check trimmed valid emails, invalid text and a non-text DM during an email wait, which receives the configured correction prompt. |
| Fastify webhook | A matching verification token returns the challenge. A changed raw POST body fails signature verification. A batch persists each supported event, drops echoes and ignores unrelated events. Return HTTP 200 after durable acceptance. A database failure returns a retryable HTTP error. Replaying the batch creates no duplicate work. |
| DM routing | With runs A and B waiting in one conversation, quoting the original prompt or the correction from A routes only to A. A quote identifying completed A has no other recipient. A plain DM or a reply with no matching sent message reaches both eligible runs. Other commenters, accounts and conversations receive zero deliveries. A duplicate inbound message, a handler restart or two workers racing results in at most one delivery per inbound message and run. Run the tests with valid and invalid email input. Delay the original send receipt while a quoted DM arrives and verify the quote reaches its owner without fan-out. |
| Database and queue | Force rollback after scheduling a job and check that both the row and job disappear. Use the prompt’s fifth retry to succeed, then fail the inline acknowledgment. Verify that it gets a separate budget of five retries starting after 60 seconds and that only one retry job owns that action. Exhaust that budget and inspect the acknowledgment in the dead letter queue. Check that the confirmed DM is never resent. An ambiguous HTTP timeout retains the attempt for reconciliation. Expired Meta windows prevent a delayed send, including on redrive. |
| End to end | Send signed mock events through Fastify, run real pg-boss workers against PostgreSQL and inspect the fake Meta API call order plus durable rows. For pricing, verify that a single run job calls Meta twice with the DM receipt committed before the public call and zero jobs enqueued between the two sends. Stop the worker after the DM receipt commits and redeliver the job. Expect only the acknowledgment. Send invalid input and then a valid email to check correction and link delivery. Catalog sends the link in its initial private reply. Restart while waiting and verify that subsequent DMs still advance the correct run. Send a reply while the acknowledgment is retrying to check that the incoming message is handled once. While pricing waits for an email, deploy a new link and reorder two remaining steps. Reply with a valid email. Assert that the new order and link apply, each previously successful send still has one receipt, and another delivery of the same DM triggers no additional send. |
| Deployment review | Remove the active wait while the run has no queued job. Restart, submit an inbound reply and replay an old job. The run stays paused and sends nothing. Select a compatible replacement, then submit the same resume command twice. Verify one continuation, the preserved email prompt receipt, and correct treatment of pending input. |

## Operations and README

Explain how to prepare local environment files, start PostgreSQL, initialize the database, start the backend and nginx, inspect the queue dashboard and stop the stack. Include the commands for each operation and a sample pricing rule. Describe where the customer’s account credentials come from, how to set up the Meta callback and account subscriptions, and how deployed changes apply to the remaining steps of existing runs. Explain how to keep flow and step IDs stable when editing copy or moving a step. Document the correction, retry, dead-letter and ambiguous-send outcomes, including what an operator can safely replay.

For the proposed single-backend deployment, stop the old workers from claiming jobs and drain in-flight sends before the new workers start. On activation, check open runs against the deployed flow, including waits with no queued job. If the active wait ID is missing, pause the run for review. List paused runs and select a replacement before resuming. Keep the receipt of any send already submitted to Instagram.

The DB-backed Jest command may erase the project's main **local development database**, including application rows and queued jobs. The README should say this beside the exact command and identify the target the reset script will show. Stop competing local workers, rebuild both the Prisma application schema and pg-boss schema, and run the database suites serially. Pure unit tests can run separately. Never point the reset-and-test command at staging or production. The Instagram client in tests is fake, so no real public replies or DMs are sent.

### Proposed local commands

The root `package.json` and scripts will expose these commands. Prepare the local environment files and set the development PostgreSQL URL before initialization. `pnpm test:db` resets the configured local development database and runs the integration and end-to-end tests serially.

```sh
pnpm install --frozen-lockfile
./scripts/deploy/compose.sh up -d db
pnpm db:init
./scripts/deploy/compose.sh up -d --build backend nginx pgboss-dashboard
pnpm test:unit
pnpm test:db
pnpm runs:list-paused --account shop-ig
pnpm runs:resume --account shop-ig --run RUN_ID --occurrence 3 --step replacement-email
./scripts/deploy/compose.sh down
```

### Instagram setup

For an integration using Meta’s Unified Login, connect the customer’s professional Instagram account, store a reference to its access token, and request `instagram_basic`, `instagram_manage_comments` and `instagram_manage_messages`. Production customer use requires a Live app, business verification and the necessary approved access. Live comment notifications need Advanced Access and a public account. Subscribe to both `comments` and `messages` and complete the signed webhook setup. [Meta webhook setup](https://developers.facebook.com/documentation/instagram-platform/webhooks/setup) · [Meta private replies](https://developers.facebook.com/documentation/instagram-platform/private-replies)

After onboarding, use a designated test post and approved test account for a live smoke test. Confirm that one matching comment produces one private prompt, a public acknowledgment and a follow-up link after a DM reply. Jest uses the fake Instagram client for all automated tests.
