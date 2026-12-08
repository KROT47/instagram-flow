# INSTAGRAM COMMENT AUTOMATION

Let customers turn a matching Instagram comment into a DM conversation. In the pricing example, the commenter receives a link after replying with a valid email address.

Approved on 2026-12-08.

## Design documents

- [Workflow, backend design, and both diagrams](./WORKFLOW_AND_BACKEND_DESIGN.md)
- [TypeScript configuration and Prisma models](./CONFIGURATION_AND_PRISMA_MODELS.md)
- [Directory structure, Jest coverage, and operations](./DIRECTORY_TESTS_AND_OPERATIONS.md)

## In scope

- Define each automation’s comment filter and ordered steps in `instagramAutomation/config.ts`. A flow can skip or reorder steps. Keep watched posts and keywords in `constants.ts`, including rules that match any post. Match configured keywords as whole words anywhere in the comment, ignoring case.
- Evaluate comment filters in the order flows appear in `config.ts`. The first match owns the comment and starts one run. A comment with no match starts none.
- Deploy `config.ts` with the backend. Existing runs use the newly deployed definition for their remaining steps. For example, if the pricing link changes while a run waits for an email, that person receives the new link. Completed sends keep their receipts.
- If a deployment removes the step a run is waiting on, pause that run for review. Keep its progress and message history. Resume only after the team selects a replacement step in the deployed flow.
- In the pricing flow, one worker job sends the email prompt by DM, saves its confirmed receipt, and immediately posts “Sent you a DM!” as the next configured step. Each send has its own retry budget and dead-letter outcome.
- For pricing, wait for a DM response, ask again after an invalid email and send the configured link after a valid one. As an example of another flow, a catalog request could receive its link in the first DM.
- Match an inbound DM to the outgoing DM it explicitly replies to. Route a match to the run that sent that message. If there is no matching message, deliver the DM to every active run waiting for input from that commenter on that Instagram account.
- Design the Fastify backend using TypeScript, PostgreSQL, pg-boss, Prisma and Zod. Include proposed Prisma models and two fenced Mermaid diagrams in Markdown covering the customer flow and transitions between components.
- Describe each directory and file in the proposed project, following the supplied reference paths. Prefer one function per file where practical.
- Give each direct child of `packages/` its own TypeScript project, `package.json` and scoped public entry point. Use `@my/api`, `@my/config` and `@my/utils` for cross-package imports.
- Register the Instagram verification and notification endpoints in separate Fastify modules through `routes/instagram/index.ts`.
- Plan Jest tests, Instagram event mocks, init/reset/start scripts and a simple Compose deployment with nginx, PostgreSQL, the queue dashboard and backend. Cover startup and the database reset used by tests in the README. Place each unit test beside its source file. Keep shared fixtures, integration tests and end-to-end tests in the root `tests/` directory.

## Acceptance criteria

- On a successful `pricing` run, one claimed job makes both opening API calls, in order, with no queue handoff between them. An invalid email gets a correction, a valid email gets the link, and retrying a failed acknowledgment never repeats the confirmed DM.
- Two overlapping rules produce one run. Reordering them changes which flow wins for the next matching comment. Redelivering a previously accepted comment preserves its original choice.
- A quoted DM reaches the run that owns the quoted message. An unmatched DM reaches all eligible runs in that account and conversation once, including after webhook redelivery.
- The catalog flow can skip email collection. A waiting pricing run uses a newly deployed link. Removing its active wait pauses it across restarts. An explicit resume continues at the team’s chosen replacement exactly once.
- Jest exercises the signed webhook, actual PostgreSQL transactions and pg-boss with a fake Instagram API. The README gives the local startup commands and explains exactly what the database-backed tests erase.

## Open questions

No open product questions remain.
