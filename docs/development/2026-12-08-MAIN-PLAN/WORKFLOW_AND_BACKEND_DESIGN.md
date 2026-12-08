# WORKFLOW AND BACKEND DESIGN

A matching comment starts one run of the first eligible flow in `config.ts`. PostgreSQL stores that choice and the run’s progress. When the worker resumes a wait, it reads the remaining steps of the chosen flow from the current deployment.

## Pricing flow

One worker sends the private email prompt, commits Instagram’s message ID and the run’s next step, then posts the public “Sent you a DM!” reply inline. After saving the public reply receipt, it enters the email wait and releases the job. An invalid email gets a correction. A valid email gets the link.

```mermaid
flowchart TD
    accTitle: Pricing comment to email and link
    accDescr: A matching comment starts a private conversation. One worker sends the private prompt and then posts a separate public reply after saving the successful prompt receipt. A valid email unlocks the link.
    comment(["Someone comments “pricing”"])
    prompt["Send a private reply asking for an email"]
    ack["Reply publicly: “Sent you a DM!”"]
    wait["Wait for their DM"]
    check{"Valid email?"}
    correct["DM: ask for a valid email"]
    link(["DM the pricing link"])
    comment --> prompt
    prompt -->|Save confirmed DM receipt| ack
    ack --> wait
    wait --> check
    check -->|No| correct
    correct --> wait
    check -->|Yes| link
    classDef endpoint fill:#e4f4ee,stroke:#31795f,color:#143d30
    classDef decision fill:#fff1d9,stroke:#956a26,color:#3e2a08
    class comment,link endpoint
    class check decision
```

## Backend and queue

Fastify registers GET verification and POST event delivery through `routes/instagram/index.ts` at `/webhooks/instagram`. The POST route verifies the raw signature and uses Zod to parse each event before dispatching it to the comment or direct-message handler. For a new comment, evaluate the deployed filters in declaration order. Commit the event record, the first matching flow’s run and its run job in one PostgreSQL transaction. If there is no match, record the event as handled. Return HTTP 200 after commit. A duplicate delivery reuses that result even after the team reorders the configuration. For an inbound DM, save the event and enqueue routing in one transaction. [pg-boss Prisma transaction adapter](https://github.com/timgit/pg-boss/blob/master/docs/api/adapters.md#prisma)

The run worker executes consecutive ready steps in the deployed flow until it reaches a wait, completion, or failure. Before each send it checks the current cursor and the stored action receipt. After a confirmed send it commits the receipt and advances the cursor before making the next API call. If the worker stops between the two sends, a redelivery resumes at the public reply. If the outcome of an API call is uncertain, hold that action for reconciliation before sending again.

A confirmed retryable failure schedules the action’s first retry after 60 seconds. That retry job allows four further pg-boss retries with exponential backoff, for five retries after the original inline attempt. On success the worker continues inline. If a later action fails, it gets its own retry job and full budget. On exhaustion pg-boss delivers the failed action to the dead letter queue. Check the action’s receipt and cursor before redrive.

Meta allows one initial private reply per comment within seven days for ordinary posts. Subsequent automated DMs need an open 24-hour window following an inbound response. Recheck eligibility before sending, including on retries. [Meta private replies](https://developers.facebook.com/documentation/instagram-platform/private-replies)

```mermaid
sequenceDiagram
    accTitle: Components handling a comment and an email reply
    accDescr: For each comment, Fastify selects the first matching flow in config.ts declaration order. A pg-boss worker sends the opening private prompt and public acknowledgment in one claimed run job. It records each receipt in PostgreSQL and retries only the unfinished action. Direct replies route to the originating run, and other messages fan out to waiting runs in the same conversation. When a run resumes, the worker uses the currently deployed flow and skips completed step IDs. If the waiting step was removed, the run pauses until an operator selects an eligible replacement and requests a resume.
    participant IG as Instagram API
    participant F as Fastify
    participant C as config.ts
    participant DB as PostgreSQL<br/>via Prisma
    participant Q as pg-boss
    participant W as Worker
    actor O as Operator

    IG->>F: Comment webhook
    F->>F: Verify raw signature and parse with Zod
    F->>C: Test triggers in declaration order
    C-->>F: First matching flow and its steps
    F->>DB: Deduplicate comment and create one run
    F->>Q: Enqueue run job in same transaction
    F-->>IG: 200 after commit
    Q->>W: Claim run job with stable flow and step IDs
    W->>DB: Read action receipts for this run
    opt Private prompt is unfinished
        W->>IG: Send private prompt using comment ID
        IG-->>W: Recipient and outbound message ID
        W->>DB: Commit prompt receipt and owning run
    end
    opt Prompt receipt exists and public reply is unfinished
        W->>IG: Post “Sent you a DM!”
        IG-->>W: Public reply ID
        W->>DB: Commit public reply receipt
    end
    Note over Q,W: Both calls run in this claim. Retry eligible failures<br/>at the unfinished action. Exhausted retries go to the DLQ.
    IG->>F: Inbound DM with optional reply_to.mid
    F->>DB: Record unique inbound message
    F->>Q: Enqueue routing in same transaction
    F-->>IG: 200 after commit
    Q->>W: Route incoming DM
    W->>DB: Look up quoted message for account and sender
    alt Known outbound message
        DB-->>W: Its owning run, if still awaiting input
    else No matching outbound message
        DB-->>W: All runs awaiting input for account and sender
    end
    W->>DB: Record targets once per inbound message and run
    W->>Q: Enqueue each target with its delivery record
    Q->>W: Process each eligible run
    W->>C: Resolve the flow by ID in the deployed config
    C-->>W: Current step order
    W->>DB: Read completed step IDs to skip on resume
    opt Waiting step was removed
        W->>DB: Pause for review and retain pending input
        O->>W: Select a replacement step and request resume
        W->>C: Check replacement against deployed flow
        W->>DB: Resume once if still paused and replacement is eligible
    end
    opt Run is active and step is eligible to send
        W->>IG: Send link for valid email, otherwise ask again
        W->>DB: Save sent message ID and complete or wait again
    end
```

## Routing a reply

The lookup key is the receiving Instagram account, the sender and the outgoing message ID. A webhook’s `message.mid` identifies the new DM. Its optional `message.reply_to.mid` identifies the message the commenter quoted. Save the `message_id` returned for each outgoing prompt, including correction prompts. [Meta webhook examples](https://developers.facebook.com/documentation/instagram-platform/webhooks/examples)

| Incoming DM from Alex | Runs that receive it |
| --- | --- |
| Alex quotes the pricing prompt while pricing and demo are waiting. | Pricing only. |
| Alex quotes a correction from the demo run. | Demo only. |
| Alex sends an ordinary DM or quotes a message with no matching automation. | Every run waiting for Alex on that account. |
| Meta redelivers a previously processed DM. | Reuse the original routing decision. Each run handles the DM once. |

Proposed handling for a late quoted reply. Keep the ownership record for a completed run. A quote to that run identifies its owner and cannot advance it again. This prevents another flow from acting on a clearly addressed reply.

Persist early replies even when the public acknowledgment is still sending. Once the run reaches its wait step, process the buffered input. Store each inbound DM and its selected recipients so a delivery retry cannot reach a flow that started later. If a quote arrives while a send in that conversation still lacks its provider receipt, defer the ownership lookup. Retry routing after the receipt is available. If the send outcome is uncertain, retain the quote for reconciliation.

## Review after a deployment

Check open runs as part of worker startup before accepting new work, including runs waiting without a queued job. If the deployed flow is missing the active wait ID, change the run to `PAUSED` and record the reason for review. Retain its prior cursor, variables, queued input and receipts. A restart or another deployment leaves the pause in place. A renamed step is a new ID.

Proposed operator workflow. List paused runs, inspect the old step and the available replacement IDs, then explicitly resume a selected run at an unfinished step in its current flow. Use the occurrence number shown during review to guard the update. Change the cursor and enqueue continuation in one transaction. If the replacement is an input wait, restart that wait under the selected step and respect the original prompt ownership when handling any already received input.

A paused run performs no outbound action and receives no unmatched DM fan-out. A quote to one of its messages still identifies that run. Keep the inbound event and its association for review. The operator can carry pending input forward when selecting a compatible replacement wait. Check Meta’s messaging window again on resume.
