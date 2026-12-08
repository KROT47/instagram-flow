import { inConversation, runWhere } from '../../db/runs'
import type { RetryActionJob } from '../../queue/jobs/instagramAutomation/jobs'
import type { AutomationContext } from './context'
import { actionWhere } from './outboundAction'

export async function handleDeadLetter(
  { prisma, logger }: AutomationContext,
  key: RetryActionJob,
  sourceRetryCount: number | null,
): Promise<void> {
  const original = await prisma.automationRun.findUnique({ where: runWhere(key) })
  if (!original) {
    return
  }

  await inConversation(prisma, original, async tx => {
    const where = actionWhere(key)
    const action = await tx.outboundAction.findUnique({ where })
    if (!action || action.retryJobId !== key.retryJobId ||
        (sourceRetryCount !== null && (action.sendingJobAttempt ?? -1) > sourceRetryCount)) {
      return
    }
    if (action.state === 'SENDING') {
      await tx.outboundAction.update({
        where,
        data: { state: 'UNCERTAIN', failureReason: 'send-interrupted' },
      })
      return
    }
    if (action.state !== 'READY') {
      return
    }

    await tx.outboundAction.update({
      where,
      data: { state: 'FAILED', failureReason: 'retry-exhausted' },
    })
    await tx.automationRun.updateMany({
      where: {
        accountId: key.accountId,
        id: key.runId,
        stepOccurrence: key.stepOccurrence,
        cursorStepId: action.stepId,
        status: { in: ['RUNNING', 'WAITING'] },
      },
      data: { status: 'FAILED' },
    })
    logger?.warn({ accountId: key.accountId, runId: key.runId, stepId: action.stepId }, 'Instagram action exhausted its retries')
  })
}
