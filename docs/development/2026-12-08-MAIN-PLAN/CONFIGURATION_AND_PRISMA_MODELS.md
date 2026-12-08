# CONFIGURATION AND PRISMA MODELS

These are proposed TypeScript contracts and Prisma models for review. The pricing and catalog examples show how changing the configured steps changes the conversation.

Configuration files from the examples below are available separately. [`constants.ts` example](./artifacts/config/constants.ts) · [`filterNewComment.ts` example](./artifacts/config/filterNewComment.ts) · [`config.ts` example](./artifacts/config/config.ts)

The Prisma artifact is intended for `db/schema.prisma` in the proposed project. Its generator output is relative to that location. [Prisma schema](./artifacts/schema.prisma)

## TypeScript configuration

`packages/config/instagramAutomation/constants.ts`. In this example `*` matches any post owned by the specified account.

```ts
export const watchingPosts = [
  { accountId: 'shop-ig', flowId: 'pricing', postId: '*', keywords: ['pricing'] },
  { accountId: 'shop-ig', flowId: 'catalog', postId: 'post-42', keywords: ['catalog', 'pricing'] },
]
```

`packages/config/instagramAutomation/filterNewComment.ts`. Each rule compiles its nonblank keywords once, escaping regex metacharacters so keywords are literal text. `pattern.test(comment.text)` looks for a case-insensitive match anywhere in the comment, with JavaScript’s `\b` word boundary at both ends. For `pricing`, a hyphen marks a boundary and an underscore does not. These boundaries suit the English keyword examples. They do not reliably delimit keywords such as `café` or `C++`.

```ts
import { watchingPosts } from './constants'
import type { InstagramComment } from '@my/api'

function wholeWordPattern(keyword: string): RegExp {
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`\\b${escaped}\\b`, 'i')
}

const rulesWithPatterns = watchingPosts.map(rule => ({
  ...rule,
  patterns: rule.keywords.map(keyword => keyword.trim()).filter(Boolean).map(wholeWordPattern),
}))
const rulesByPost = Map.groupBy(rulesWithPatterns, rule => rule.postId)

export function filterNewComment(flowId: string, comment: InstagramComment): boolean {
  const rules = [
    ...(rulesByPost.get(comment.postId) ?? []),
    ...(rulesByPost.get('*') ?? []),
  ]
  return rules.some(rule =>
    rule.accountId === comment.accountId &&
    rule.flowId === flowId &&
    rule.patterns.some(pattern => pattern.test(comment.text))
  )
}
```

`packages/config/instagramAutomation/config.ts`. The order of the `flows` array determines precedence. Here `pricing` on `post-42` sends the catalog link. The same keyword on another post starts email collection. Moving the pricing flow first changes the outcome for new comments. `replyFor` ties a prompt to its wait even when another step comes between them.

```ts
import type { AutomationFlow } from '@my/api'
import { filterNewComment } from './filterNewComment'

export const config = {
  flows: [
    {
      id: 'catalog',
      filterNewComment: comment => filterNewComment('catalog', comment),
      steps: [
        { id: 'catalog-link', kind: 'privateReply', text: 'Catalog: https://example.com/catalog' },
      ],
    },
    {
      id: 'pricing',
      filterNewComment: comment => filterNewComment('pricing', comment),
      steps: [
        { id: 'ask', kind: 'privateReply', text: 'What is your email address?', replyFor: 'email' },
        { id: 'ack', kind: 'publicReply', text: 'Sent you a DM!' },
        { id: 'email', kind: 'waitForEmail', saveAs: 'email', invalidText: 'Please send a valid email address.' },
        { id: 'link', kind: 'directMessage', text: 'Pricing: https://example.com/pricing' },
      ],
    },
  ] satisfies AutomationFlow[],
}
```

For each new comment, `handleComment` selects the flow once. If no filter matches, it marks the event handled and starts no run.

```ts
const flow = config.flows.find(candidate => candidate.filterNewComment(comment))
```

Each flow and each step has a stable ID. Editing a message or reordering future steps takes effect for an open run when the worker next executes it. In one job the worker skips completed step IDs and runs consecutive ready steps inline, recording each outbound message’s actual content at dispatch. A wait saves its ID and releases the worker. The `waitForEmail` handler validates the current reply with Zod, saves the trimmed address, or sends the correction from the deployed definition. Validate IDs, wait references and supported ordering at startup. Check Instagram’s messaging window at send time.

## Prisma models

Five application tables hold account ownership, received events, flow progress, DM routing decisions and outbound receipts. pg-boss uses its own PostgreSQL schema. A run stores its flow ID, current step ID, completed step IDs and collected values. The worker reads future step definitions from the deployed configuration.

```prisma
generator client {
  provider = "prisma-client"
  output   = "../packages/api/src/db/generated"
}

datasource db {
  provider = "postgresql"
}

enum EventKind {
  COMMENT
  DM
}

enum RunStatus {
  RUNNING
  WAITING
  PAUSED
  COMPLETED
  FAILED
}

enum SendMode {
  PRIVATE_COMMENT_REPLY
  PUBLIC_COMMENT_REPLY
  DIRECT_MESSAGE
}

enum ActionState {
  READY
  SENDING
  ACCEPTED
  UNCERTAIN
  FAILED
}

// A provider account belongs to one customer. tokenRef identifies a secret.
model InstagramAccount {
  id         String           @id
  customerId String
  tokenRef   String
  events     InstagramEvent[]

  @@index([customerId])
}

// Stable keys include the kind, e.g. "comment/<id>" and "dm/<mid>".
model InstagramEvent {
  accountId  String
  key        String
  senderId   String
  kind       EventKind
  postId     String?
  text       String?
  replyToMid String?
  occurredAt DateTime
  receivedAt DateTime         @default(now())
  routedAt   DateTime?
  account    InstagramAccount @relation(fields: [accountId], references: [id])
  run        AutomationRun?
  targets    DmAssignment[]
  actions    OutboundAction[]

  @@id([accountId, key])
  @@index([accountId, senderId, routedAt])
}

model AutomationRun {
  accountId        String
  id               String           @default(cuid())
  triggerKey       String
  senderId         String
  flowId           String
  completedStepIds String[]         @default([])
  variables        Json             @default("{}")
  status           RunStatus        @default(RUNNING)
  cursorStepId     String?
  cursorKind       String?
  stepOccurrence   Int              @default(1)
  activeWaitId     String?
  pauseReason      String?
  pausedAt         DateTime?
  startedAt        DateTime         @default(now())
  trigger          InstagramEvent   @relation(fields: [accountId, triggerKey], references: [accountId, key])
  targets          DmAssignment[]
  actions          OutboundAction[]

  @@id([accountId, id])
  @@unique([accountId, triggerKey])
  @@index([accountId, senderId, status])
}

// A given inbound DM can reach each run at most once. Bind it to the
// wait occurrence selected at routing time, even when processing is deferred.
model DmAssignment {
  accountId   String
  eventKey    String
  runId       String
  waitId      String
  processedAt DateTime?
  event       InstagramEvent @relation(fields: [accountId, eventKey], references: [accountId, key])
  run         AutomationRun  @relation(fields: [accountId, runId], references: [accountId, id])

  @@id([accountId, eventKey, runId])
  @@index([accountId, runId, waitId, processedAt])
}

// A fresh step occurrence has a distinct number. A transport retry keeps
// the original number and causal event. Text is recorded at first dispatch.
model OutboundAction {
  accountId             String
  runId                 String
  stepId                String
  stepOccurrence        Int
  causeEventKey         String
  mode                  SendMode
  state                 ActionState    @default(READY)
  retryJobId            String?        @unique @db.Uuid
  messageText           String?
  replyWaitId           String?
  sendStartedAt         DateTime?
  providerDmMid         String?
  providerPublicReplyId String?
  acceptedAt            DateTime?
  run                   AutomationRun  @relation(fields: [accountId, runId], references: [accountId, id])
  cause                 InstagramEvent @relation(fields: [accountId, causeEventKey], references: [accountId, key])

  @@id([accountId, runId, stepOccurrence, causeEventKey])
  @@unique([accountId, providerDmMid])
}
```

The Prisma 7.8 schema engine validated the proposed models and relations. Configure the connection URL and migrations in `prisma.config.ts`. The integration tests will verify migrations against PostgreSQL and atomic pg-boss enqueue through the Prisma 7 transaction adapter.

## Worker and transaction rules

- Deduplicate received events by `(accountId, eventKey)`. The unique constraint on `(accountId, triggerKey)` enforces one run per comment even with concurrent workers. Mark a comment as routed in the same transaction, including a no-match result. A repeated delivery uses the recorded outcome.
- Match `reply_to.mid` to an outgoing DM within the account, then verify the sender through the owning run. An unmatched DM selects the current recipients in that conversation. Commit assignments and their pg-boss jobs together.
- Set a wait ID before sending the prompt. A run can then accept and buffer a reply while the public acknowledgment is retrying. Reserve a new ID for each later wait and bind every prompt or correction to its intended wait.
- On deployment, pause a run whose active wait has disappeared. Keep `cursorStepId`, `activeWaitId` and the occurrence number, and write the pause reason and time. Jobs check the current status before claiming work. The resume command checks the expected old cursor and occurrence, selects an unfinished replacement in the current flow, bumps the occurrence and enqueues continuation in one transaction. A second invocation with the same token has no effect.
- Serialize short database transitions for one account and commenter. Guard each update with the stored cursor, occurrence and wait ID. In one transaction record the confirmed receipt, mark the step complete and advance the cursor. The same worker reads the next ready step and calls Meta after releasing the database locks.
- Claim each outgoing action before calling Meta. A saved receipt skips that send on redelivery. A confirmed retryable failure schedules one delayed execution for that action on the existing work queue. Set `retryJobId` and enqueue it in one transaction. While that ID is set, only its job can claim the action. An uncertain send waits for reconciliation.
