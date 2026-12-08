import { randomUUID } from 'node:crypto'
import { fromPrisma } from 'pg-boss'
import type { AutomationFlow } from '../../contracts'
import type { AutomationRun, Prisma } from '../../db/generated/client'
import { inConversation, runWhere, type RunKey } from '../../db/runs'
import { enqueueJob } from '../../queue/jobs/instagramAutomation/enqueueJob'
import { AUTOMATION_QUEUES } from '../../queue/jobs/instagramAutomation/jobs'
import type { AutomationContext } from './context'
import { actionWhere } from './outboundAction'
import { queueDeferredRepeatReplies } from './repeatCommentReply'

const FLOW_REMOVED = 'flow-removed'

export async function reconcileRuns(context: AutomationContext): Promise<void> {
  const { prisma, flows } = context
  const runs = await prisma.automationRun.findMany({
    where: {
      OR: [
        { status: { in: ['RUNNING', 'WAITING'] } },
        { status: 'PAUSED', pauseReason: FLOW_REMOVED, flowId: { in: flows.map(flow => flow.id) } },
      ],
    },
    select: { id: true, accountId: true, senderId: true },
  })
  for (const run of runs) {
    const key = { accountId: run.accountId, runId: run.id }
    await inConversation(prisma, run, async tx => {
      const current = await tx.automationRun.findUnique({ where: runWhere(key) })
      if (current?.status === 'RUNNING' || current?.status === 'WAITING') {
        await pauseIfConfigurationMissing(context, tx, current)
      } else if (current?.status === 'PAUSED' && current.pauseReason === FLOW_REMOVED) {
        await resumeRestoredRun(context, tx, key, current)
      }
    })
  }
}

export async function pauseIfConfigurationMissing(
  { flows, now }: AutomationContext,
  tx: Prisma.TransactionClient,
  run: AutomationRun,
): Promise<boolean> {
  const flow = flows.find(candidate => candidate.id === run.flowId)
  const reason = flow ? missingStepReason(flow, run, run.cursorPinned) : FLOW_REMOVED
  if (!reason) {
    return false
  }

  await tx.automationRun.update({
    where: runWhere({ accountId: run.accountId, runId: run.id }),
    data: { status: 'PAUSED', pauseReason: reason, pausedAt: now() },
  })
  return true
}

function missingStepReason(flow: AutomationFlow, run: AutomationRun, checkCursor: boolean): string | null {
  if (run.activeWaitStepId && !flow.steps.some(step =>
    step.id === run.activeWaitStepId && step.kind === 'waitForEmail',
  )) {
    return 'active-wait-removed'
  }
  if (checkCursor && !flow.steps.some(step =>
    step.id === run.cursorStepId && step.kind === run.cursorKind,
  )) {
    return 'pinned-step-removed'
  }
  return null
}

async function resumeRestoredRun(
  { boss, flows, retryDelaySeconds }: AutomationContext,
  tx: Prisma.TransactionClient,
  key: RunKey,
  run: AutomationRun,
): Promise<void> {
  const flow = flows.find(candidate => candidate.id === run.flowId)
  if (!flow || missingStepReason(flow, run, run.cursorPinned || run.cursorStepId !== null)) {
    return
  }

  const action = await tx.outboundAction.findFirst({ where: { ...key, stepOccurrence: run.stepOccurrence } })
  if (action && action.state !== 'READY' && action.state !== 'ACCEPTED') {
    return
  }

  const retryQueue = AUTOMATION_QUEUES.retryAction
  const pendingRetry = action?.state === 'READY' && action.retryJobId
  if (pendingRetry) {
    const [job] = await boss.findJobs(retryQueue, { id: pendingRetry, db: fromPrisma(tx) })
    if (!job || job.state === 'failed' || job.state === 'cancelled') {
      return
    }
    if (job.state === 'completed') {
      // A worker may have consumed the retry while the run was paused.
      const usedAttempts = action.sendingJobId === pendingRetry ? (action.sendingJobAttempt ?? -1) + 1 : 0
      const retryLimit = job.retryLimit - usedAttempts
      if (retryLimit < 0) {
        return
      }
      const retryJobId = randomUUID()
      await tx.outboundAction.update({ where: actionWhere(action), data: { retryJobId } })
      await enqueueJob(boss, tx, retryQueue, {
        ...key, stepOccurrence: action.stepOccurrence, causeEventKey: action.causeEventKey, retryJobId,
      }, { id: retryJobId, retryLimit, retryDelay: retryDelaySeconds })
    }
  }

  const waiting = run.cursorKind === 'waitForEmail' && run.activeWaitId && run.activeWaitStepId === run.cursorStepId
  // An in-flight send can record its receipt after the run was paused.
  const completedCursor = run.cursorStepId !== null && run.completedStepIds.includes(run.cursorStepId)
  await tx.automationRun.update({
    where: runWhere(key),
    data: {
      status: waiting ? 'WAITING' : 'RUNNING',
      pauseReason: null,
      pausedAt: null,
      cursorPinned: completedCursor ? false : undefined,
      stepOccurrence: waiting && action?.state === 'ACCEPTED' ? { increment: 1 } : undefined,
    },
  })
  if (!pendingRetry) {
    await enqueueJob(boss, tx, AUTOMATION_QUEUES.run, key)
  }
  await queueDeferredRepeatReplies(boss, tx, key)
}
