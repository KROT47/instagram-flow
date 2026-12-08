import type { AutomationRun, Prisma } from '../../db/generated/client'
import { inConversation, runWhere } from '../../db/runs'
import type { AutomationContext } from './context'

export async function reconcileRuns(context: AutomationContext): Promise<void> {
  const { prisma } = context
  const runs = await prisma.automationRun.findMany({
    where: { status: { in: ['RUNNING', 'WAITING'] } },
    select: { id: true, accountId: true, senderId: true },
  })
  for (const run of runs) {
    await inConversation(prisma, run, async tx => {
      const current = await tx.automationRun.findUnique({
        where: runWhere({ accountId: run.accountId, runId: run.id }),
      })
      if (current && (current.status === 'RUNNING' || current.status === 'WAITING')) {
        await pauseIfConfigurationMissing(context, tx, current)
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
  const missingWait = run.activeWaitStepId && !flow?.steps.some(step =>
    step.id === run.activeWaitStepId && step.kind === 'waitForEmail',
  )
  const missingPinnedStep = run.cursorPinned && !flow?.steps.some(step =>
    step.id === run.cursorStepId && step.kind === run.cursorKind,
  )

  if (flow && !missingWait && !missingPinnedStep) {
    return false
  }

  let reason = 'flow-removed'
  if (flow) {
    reason = missingWait ? 'active-wait-removed' : 'pinned-step-removed'
  }
  await tx.automationRun.update({
    where: runWhere({ accountId: run.accountId, runId: run.id }),
    data: { status: 'PAUSED', pauseReason: reason, pausedAt: now() },
  })
  return true
}
