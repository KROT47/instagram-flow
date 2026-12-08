import { randomUUID } from 'node:crypto'
import type { PgBoss } from 'pg-boss'
import type { Prisma } from '../../db/generated/client'
import { inConversation, runWhere, type RunKey } from '../../db/runs'
import { enqueueJob } from '../../queue/jobs/instagramAutomation/enqueueJob'
import { AUTOMATION_QUEUES, type RetryActionJob } from '../../queue/jobs/instagramAutomation/jobs'
import type { AutomationContext } from './context'
import { actionWhere, type Claim, type SendResult } from './outboundAction'

// Flow steps start at 1. A repeat reply has its own receipt and never changes the flow cursor.
export const REPEAT_COMMENT_OCCURRENCE = 0
const STEP_ID = 'repeat-comment-reply'
const MESSAGE = 'Check your DMs.'
const MODE = 'PUBLIC_COMMENT_REPLY'

type RepeatCommentKey = RunKey & { causeEventKey: string }

export async function attachRepeatComment(
  boss: PgBoss, tx: Prisma.TransactionClient, key: RepeatCommentKey, paused: boolean,
): Promise<void> {
  await tx.outboundAction.create({
    data: { ...key, stepOccurrence: REPEAT_COMMENT_OCCURRENCE, stepId: STEP_ID, mode: MODE, messageText: MESSAGE },
  })
  if (!paused) {
    await enqueueReply(boss, tx, key)
  }
}

export async function queueDeferredRepeatReplies(boss: PgBoss, tx: Prisma.TransactionClient, key: RunKey): Promise<void> {
  const deferred = await tx.outboundAction.findMany({
    where: { ...key, stepOccurrence: REPEAT_COMMENT_OCCURRENCE, state: 'READY', retryJobId: null },
    select: { causeEventKey: true },
  })
  for (const { causeEventKey } of deferred) {
    await enqueueReply(boss, tx, { ...key, causeEventKey })
  }
}

export async function sendRepeatCommentReply(
  { prisma, instagram, now, logger }: AutomationContext,
  job: RetryActionJob,
  { jobId, attempt }: Claim,
): Promise<void> {
  const { accountId, runId, causeEventKey, stepOccurrence } = job
  const original = await prisma.automationRun.findUnique({ where: runWhere(job), select: { accountId: true, senderId: true } })
  if (!original) {
    return
  }

  const where = actionWhere(job)
  const tokenRef = await inConversation(prisma, original, async tx => {
    const action = await tx.outboundAction.findUnique({
      where, include: { run: { select: { status: true } } },
    })
    if (!action || action.retryJobId !== jobId) {
      return null
    }
    if (action.state === 'SENDING') {
      if (action.sendingJobAttempt !== attempt) {
        await tx.outboundAction.update({ where, data: { state: 'UNCERTAIN', failureReason: 'send-interrupted' } })
      }
      return null
    }
    if (action.state !== 'READY' && !(action.state === 'FAILED' && action.failureReason === 'retry-exhausted')) {
      return null
    }
    if (action.run.status === 'PAUSED') {
      await tx.outboundAction.update({ where, data: { state: 'READY', retryJobId: null } })
      return null
    }

    const account = await tx.instagramAccount.findUniqueOrThrow({ where: { id: accountId }, select: { tokenRef: true } })
    await tx.outboundAction.update({
      where,
      data: { state: 'SENDING', sendingJobId: jobId, sendingJobAttempt: attempt, sendStartedAt: now(), failureReason: null },
    })
    return account.tokenRef
  })
  if (tokenRef === null) {
    return
  }

  let result: SendResult
  try {
    result = await instagram.send({
      accountId, tokenRef, mode: MODE, recipientId: causeEventKey.slice('comment/'.length), text: MESSAGE,
    })
  } catch {
    result = { status: 'uncertain' }
  }
  const { count } = await inConversation(prisma, original, tx => tx.outboundAction.updateMany({
    where: { accountId, runId, causeEventKey, stepOccurrence, state: 'SENDING', sendingJobId: jobId, sendingJobAttempt: attempt },
    data: replyOutcome(result, now),
  }))
  if (count && result.status === 'retryable') {
    throw new Error('Instagram temporarily rejected the repeat comment reply')
  }
  if (count && result.status === 'uncertain') {
    logger?.warn({ accountId, runId, causeEventKey }, 'Instagram repeat comment reply requires reconciliation')
  }
}

async function enqueueReply(boss: PgBoss, tx: Prisma.TransactionClient, comment: RepeatCommentKey): Promise<void> {
  const key = { ...comment, stepOccurrence: REPEAT_COMMENT_OCCURRENCE }
  const retryJobId = randomUUID()
  await tx.outboundAction.update({ where: actionWhere(key), data: { retryJobId } })
  await enqueueJob(boss, tx, AUTOMATION_QUEUES.retryAction, { ...key, retryJobId }, { id: retryJobId })
}

function replyOutcome(result: SendResult, now: () => Date): Prisma.OutboundActionUpdateManyMutationInput {
  switch (result.status) {
    case 'accepted':
      return { state: 'ACCEPTED', providerPublicReplyId: result.id, acceptedAt: now() }
    case 'retryable':
      return { state: 'READY', failureReason: 'provider-retryable' }
    case 'rejected':
      return { state: 'FAILED', failureReason: 'provider-rejected' }
    case 'uncertain':
      return { state: 'UNCERTAIN', failureReason: 'provider-outcome-uncertain' }
  }
}
