import type { AutomationRun } from '../../db/generated/client'
import { findQuotedAction, pendingDmReceipt } from '../../db/messages'
import { inConversation } from '../../db/runs'
import { enqueueJob } from '../../queue/jobs/instagramAutomation/enqueueJob'
import { AUTOMATION_QUEUES, type RouteDmJob } from '../../queue/jobs/instagramAutomation/jobs'
import type { AutomationContext } from './context'

export async function handleDirectMessage(
  { prisma, boss, now }: AutomationContext,
  { accountId, eventKey }: RouteDmJob,
): Promise<void> {
  const where = { accountId_key: { accountId, key: eventKey } }
  const original = await prisma.instagramEvent.findUnique({ where })
  if (!original || original.routedAt || original.kind !== 'DM') {
    return
  }

  await inConversation(prisma, original, async tx => {
    const event = await tx.instagramEvent.findUniqueOrThrow({ where })
    if (event.routedAt) {
      return
    }

    const quoted = event.replyToMid ? await findQuotedAction(tx, event, event.replyToMid) : null
    if (!quoted && event.replyToMid && await pendingDmReceipt(tx, event)) {
      return
    }

    const targets = quoted
      ? quotedTarget(quoted.run, quoted.replyWaitId)
      : await tx.automationRun.findMany({
        where: {
          accountId,
          senderId: event.senderId,
          status: { in: ['RUNNING', 'WAITING'] },
          activeWaitId: { not: null },
          activeWaitSince: { lte: event.receivedAt },
        },
      }).then(runs => runs.flatMap(run => activeTarget(run)))

    for (const { runId, waitId, waiting } of targets) {
      const { count } = await tx.dmAssignment.createMany({
        data: { accountId, eventKey, runId, waitId },
        skipDuplicates: true,
      })
      // The worker already driving the opening sends picks up buffered input
      // on entering the wait. Only a run already at the wait needs a wakeup.
      if (count && waiting) {
        await enqueueJob(boss, tx, AUTOMATION_QUEUES.run, { accountId, runId })
      }
    }
    await tx.instagramEvent.update({ where, data: { routedAt: now() } })
  })
}

function quotedTarget(run: AutomationRun, replyWaitId: string | null) {
  if (run.status === 'PAUSED' && replyWaitId) {
    return [{ runId: run.id, waitId: replyWaitId, waiting: false }]
  }

  return !replyWaitId || replyWaitId === run.activeWaitId ? activeTarget(run) : []
}

function activeTarget({ id, activeWaitId, status }: AutomationRun) {
  return activeWaitId && (status === 'RUNNING' || status === 'WAITING' || status === 'PAUSED')
    ? [{ runId: id, waitId: activeWaitId, waiting: status === 'WAITING' }]
    : []
}
