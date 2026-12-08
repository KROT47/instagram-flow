import type { PrismaClient } from '../../db/generated/client'
import { inConversation, runWhere } from '../../db/runs'
import { enqueueJob } from '../../queue/jobs/instagramAutomation/enqueueJob'
import { AUTOMATION_QUEUES } from '../../queue/jobs/instagramAutomation/jobs'
import type { AutomationContext } from './context'
import { queueDeferredRepeatReplies, REPEAT_COMMENT_OCCURRENCE } from './repeatCommentReply'

export type ResumeRun = {
  accountId: string
  runId: string
  occurrence: number
  stepId: string
  expectedCursorStepId?: string
}

export async function listPausedRuns(prisma: PrismaClient, accountId?: string) {
  return prisma.automationRun.findMany({
    where: { status: 'PAUSED', accountId },
    select: {
      accountId: true,
      id: true,
      flowId: true,
      completedStepIds: true,
      skippedStepIds: true,
      cursorStepId: true,
      activeWaitStepId: true,
      stepOccurrence: true,
      pauseReason: true,
      pausedAt: true,
    },
    orderBy: [{ pausedAt: 'asc' }, { id: 'asc' }],
  })
}

export async function resumePausedRun(
  { prisma, boss, flows }: AutomationContext,
  { accountId, runId, occurrence, stepId, expectedCursorStepId }: ResumeRun,
): Promise<boolean> {
  const where = runWhere({ accountId, runId })
  const original = await prisma.automationRun.findUnique({ where })
  if (!original) {
    return false
  }

  return inConversation(prisma, original, async tx => {
    const run = await tx.automationRun.findUniqueOrThrow({ where })
    if (run.status !== 'PAUSED' || run.stepOccurrence !== occurrence ||
        (expectedCursorStepId !== undefined && run.cursorStepId !== expectedCursorStepId)) {
      return false
    }

    const flow = flows.find(candidate => candidate.id === run.flowId)
    if (!flow || run.completedStepIds.includes(stepId)) {
      return false
    }
    const replacementIndex = flow.steps.findIndex(step => step.id === stepId)
    if (replacementIndex < 0) {
      return false
    }
    const replacement = flow.steps[replacementIndex]
    const skippedStepIds = flow.steps.slice(0, replacementIndex)
      .filter(step => !run.completedStepIds.includes(step.id))
      .map(step => step.id)

    const ambiguous = await tx.outboundAction.findFirst({
      where: {
        accountId, runId, stepOccurrence: { not: REPEAT_COMMENT_OCCURRENCE },
        state: { in: ['SENDING', 'UNCERTAIN'] },
      },
      select: { stepOccurrence: true },
    })
    if (ambiguous) {
      return false
    }

    const preserveInput = replacement.kind === 'waitForEmail' && Boolean(run.activeWaitId)
    await tx.automationRun.update({
      where,
      data: {
        cursorStepId: replacement.id,
        cursorKind: replacement.kind,
        cursorPinned: true,
        skippedStepIds,
        status: 'RUNNING',
        stepOccurrence: { increment: 1 },
        activeWaitId: preserveInput ? run.activeWaitId : null,
        activeWaitStepId: preserveInput ? replacement.id : null,
        activeWaitSince: preserveInput ? run.activeWaitSince : null,
        pauseReason: null,
        pausedAt: null,
      },
    })
    await enqueueJob(boss, tx, AUTOMATION_QUEUES.run, { accountId, runId })
    await queueDeferredRepeatReplies(boss, tx, { accountId, runId })
    return true
  })
}
