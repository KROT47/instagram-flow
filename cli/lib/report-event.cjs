// Read one delivered webhook and print its worker results from PostgreSQL.
// From the repository root, inside a CLI command with an open Prisma client:
//   await require('./cli/lib/report-event.cjs').reportEvent(prisma, { accountId, eventKey })
const { setTimeout: sleep } = require('node:timers/promises')

const WAIT_MS = 15_000
const POLL_MS = 300

const runFields = {
  id: true, flowId: true, status: true, cursorStepId: true, stepOccurrence: true,
  activeWaitId: true, causeEventKey: true, variables: true, pauseReason: true,
  actions: {
    where: { OR: [{ state: 'UNCERTAIN' }, { state: 'READY', retryJobId: { not: null } }] },
    orderBy: { stepOccurrence: 'desc' }, take: 1,
    select: { stepOccurrence: true, stepId: true, state: true, retryJobId: true },
  },
}

async function reportEvent(prisma, { accountId, eventKey }) {
  const deadline = Date.now() + WAIT_MS
  let event = await readEvent(prisma, accountId, eventKey)
  if (!event) {
    throw new Error(`Webhook acknowledged but no event ${eventKey} was saved for account ${accountId}.`)
  }

  console.log(`Stored ${event.kind}: ${event.key} | account ${accountId} | sender ${JSON.stringify(event.senderId)}`)
  if (event.postId) console.log(`  Post: ${JSON.stringify(event.postId)}`)
  console.log(`  Text: ${JSON.stringify(event.text)}`)
  if (event.replyToMid) console.log(`Quoted message: ${JSON.stringify(event.replyToMid)}`)

  while (!settled(event) && Date.now() < deadline) {
    await sleep(POLL_MS)
    event = await readEvent(prisma, accountId, eventKey)
    if (!event) throw new Error(`Event ${eventKey} disappeared while waiting for its worker.`)
  }

  if (!settled(event)) console.log(`Worker still pending after ${WAIT_MS / 1000}s. Current database state:`)
  if (!event.routedAt) {
    console.log(event.replyToMid ? 'Routing pending for quoted message.' : 'Routing pending.')
    return
  }

  const targets = targetsFor(event)
  if (!targets.length) console.log(event.kind === 'COMMENT' ? 'No matching flow.' : 'No eligible runs received this DM.')
  for (const { run, waitId, processedAt } of targets) {
    console.log(`Run ${run.id}: ${run.flowId} → ${run.status}${run.cursorStepId ? ` (${run.cursorStepId})` : ''}`)
    if (waitId) console.log(`  DM assignment: ${processedAt ? 'processed' : 'unprocessed'} | wait ${waitId}`)
    if (run.pauseReason) console.log(`  Paused: ${run.pauseReason}`)
    const blocked = blockedAction(run)
    if (blocked?.state === 'READY') console.log(`  ${blocked.stepId}: retry queued (${blocked.retryJobId})`)
    if (blocked?.state === 'UNCERTAIN') console.log(`  ${blocked.stepId}: send outcome uncertain; awaiting reconciliation`)
    if (run.causeEventKey === event.key && event.text) {
      for (const [name, value] of Object.entries(run.variables)) {
        if (value === event.text.trim()) console.log(`  Saved ${name}: ${JSON.stringify(value)}`)
      }
    }
    for (const action of event.actions.filter(action => action.runId === run.id)) {
      console.log(`  ${action.stepId} | ${action.mode} | ${action.state} | ${JSON.stringify(action.messageText)}`)
      if (action.providerDmMid) console.log(`    Message ID: ${action.providerDmMid}`)
      if (action.providerPublicReplyId) console.log(`    Public reply ID: ${action.providerPublicReplyId}`)
      if (action.failureReason) console.log(`    Reason: ${action.failureReason}`)
    }
  }
}

function targetsFor(event) {
  if (event.kind === 'DM') return event.targets
  return event.run ? [{ run: event.run }] : []
}

function blockedAction(run) {
  return run.actions.find(action => action.stepId === run.cursorStepId && action.stepOccurrence === run.stepOccurrence)
}

function settled(event) {
  if (!event.routedAt) return false
  if (event.repeatReply) {
    const { state } = event.repeatReply
    if (state === 'READY') return event.run?.status === 'PAUSED'
    return state !== 'SENDING'
  }
  return targetsFor(event).every(({ run, waitId, processedAt }) => {
    if (['PAUSED', 'FAILED', 'COMPLETED'].includes(run.status) || blockedAction(run)) return true
    // A DM can already have an assignment while its worker has not consumed it.
    // Valid input can also be consumed while the follow-up send is still RUNNING.
    return run.status === 'WAITING' && (!waitId || processedAt || waitId !== run.activeWaitId)
  })
}

function readEvent(prisma, accountId, eventKey) {
  // Read the worker transition in one snapshot, in order on the transaction's connection.
  return prisma.$transaction(async tx => {
    const event = await tx.instagramEvent.findUnique({
      where: { accountId_key: { accountId, key: eventKey } },
      select: { kind: true, key: true, senderId: true, postId: true, text: true, replyToMid: true, routedAt: true },
    })
    if (!event) return null

    event.actions = await tx.outboundAction.findMany({
      where: { accountId, causeEventKey: eventKey },
      orderBy: [{ runId: 'asc' }, { stepOccurrence: 'asc' }],
      select: {
        runId: true, stepId: true, stepOccurrence: true, mode: true, state: true, messageText: true,
        failureReason: true, providerDmMid: true, providerPublicReplyId: true,
      },
    })

    if (event.kind === 'COMMENT') {
      event.repeatReply = event.actions.find(action => action.stepOccurrence === 0)
      const where = event.repeatReply
        ? { accountId_id: { accountId, id: event.repeatReply.runId } }
        : { accountId_triggerKey: { accountId, triggerKey: eventKey } }
      event.run = await tx.automationRun.findUnique({ where, select: runFields })
    } else {
      event.targets = await tx.dmAssignment.findMany({
        where: { accountId, eventKey }, orderBy: { runId: 'asc' },
        select: { waitId: true, processedAt: true, run: { select: runFields } },
      })
    }

    return event
  }, { isolationLevel: 'RepeatableRead' })
}

module.exports = { reportEvent }
