import { randomUUID } from 'node:crypto'
import { isWithinWindow } from '@my/utils'
import type { AutomationFlow } from '../../contracts'
import type { AutomationRun, Prisma, SendMode } from '../../db/generated/client'
import { runWhere } from '../../db/runs'
import type { InstagramClient } from '../../instagram/requestInstagram'
import { enqueueJob } from '../../queue/jobs/instagramAutomation/enqueueJob'
import { AUTOMATION_QUEUES, type RetryActionJob } from '../../queue/jobs/instagramAutomation/jobs'
import { advanceRun } from './advanceRun'
import type { AutomationContext, Step } from './context'

const DAY_MS = 24 * 60 * 60 * 1_000
const PRIVATE_REPLY_WINDOW_MS = 7 * DAY_MS
const FOLLOW_UP_WINDOW_MS = DAY_MS

export type Claim = { jobId: string; attempt: number; retry?: RetryActionJob }
export type SendResult = Awaited<ReturnType<InstagramClient['send']>>

type ActionKey = {
  accountId: string
  runId: string
  stepOccurrence: number
  causeEventKey: string
}

export type SendRequest = {
  run: AutomationRun
  flow: AutomationFlow
  step: Step
  mode: SendMode
  text: string
  correctionEventKey?: string
}

export type PreparedSend = SendRequest & {
  key: ActionKey
  tokenRef: string
  recipientId: string
  existingRetryId: string | null
}

export function actionWhere(key: ActionKey) {
  const { accountId, runId, stepOccurrence, causeEventKey } = key
  return { accountId_runId_stepOccurrence_causeEventKey: { accountId, runId, stepOccurrence, causeEventKey } }
}

export async function claimSend(
  { now }: AutomationContext,
  tx: Prisma.TransactionClient,
  request: SendRequest,
  { jobId, attempt }: Claim,
): Promise<PreparedSend | null> {
  const { run, step, mode, correctionEventKey } = request
  const { accountId, senderId, stepOccurrence } = run
  const key = {
    accountId,
    runId: run.id,
    stepOccurrence,
    causeEventKey: correctionEventKey ?? run.causeEventKey ?? run.triggerKey,
  }
  const where = actionWhere(key)
  const existing = await tx.outboundAction.findUnique({ where })

  if (existing?.state === 'SENDING') {
    if (existing.sendingJobId === jobId && existing.sendingJobAttempt !== attempt) {
      await tx.outboundAction.update({
        where,
        data: { state: 'UNCERTAIN', failureReason: 'send-interrupted' },
      })
    }
    return null
  }
  if (existing && (existing.state !== 'READY' || (existing.retryJobId && existing.retryJobId !== jobId))) {
    return null
  }

  const trigger = await tx.instagramEvent.findUniqueOrThrow({
    where: { accountId_key: { accountId, key: run.triggerKey } },
    select: { occurredAt: true },
  })
  const account = await tx.instagramAccount.findUniqueOrThrow({
    where: { id: accountId },
    select: { tokenRef: true },
  })
  const messageText = existing?.messageText ?? request.text
  const replyWaitId = mode !== 'PUBLIC_COMMENT_REPLY' ? run.activeWaitId : null
  const data = { ...key, mode, stepId: step.id, messageText, replyWaitId }
  const timestamp = now()
  const reason = await checkWindow(tx, { accountId, senderId, runId: run.id, mode, triggeredAt: trigger.occurredAt, now: timestamp })
  if (reason) {
    const failure = { state: 'FAILED' as const, failureReason: reason }
    await tx.outboundAction.upsert({ where, create: { ...data, ...failure }, update: failure })
    await tx.automationRun.update({ where: runWhere(key), data: { status: 'FAILED', cursorPinned: true } })
    return null
  }

  const sending = {
    state: 'SENDING' as const,
    sendingJobId: jobId,
    sendingJobAttempt: attempt,
    sendStartedAt: timestamp,
    failureReason: null,
  }
  await tx.outboundAction.upsert({ where, create: { ...data, ...sending }, update: sending })
  await tx.automationRun.update({ where: runWhere(key), data: { cursorPinned: true } })
  return {
    ...request,
    text: messageText,
    key,
    existingRetryId: existing?.retryJobId ?? null,
    tokenRef: account.tokenRef,
    recipientId: mode === 'DIRECT_MESSAGE' ? senderId : run.triggerKey.slice('comment/'.length),
  }
}

export async function checkpointSend(
  { boss, now, retryStartSeconds, retryDelaySeconds, logger }: AutomationContext,
  tx: Prisma.TransactionClient,
  { run, flow, step, mode, correctionEventKey, key, existingRetryId }: PreparedSend,
  { jobId, attempt }: Claim,
  result: SendResult,
): Promise<'continue' | 'retry' | 'stop'> {
  const where = actionWhere(key)
  const current = await tx.automationRun.findUniqueOrThrow({ where: runWhere(key) })
  const action = await tx.outboundAction.findUniqueOrThrow({ where })

  if (action.state !== 'SENDING' || action.sendingJobId !== jobId || action.sendingJobAttempt !== attempt ||
      current.cursorStepId !== step.id || current.stepOccurrence !== key.stepOccurrence) {
    return 'stop'
  }

  if (result.status === 'accepted') {
    const providerId = mode === 'PUBLIC_COMMENT_REPLY'
      ? { providerPublicReplyId: result.id }
      : { providerDmMid: result.id }
    await tx.outboundAction.update({ where, data: { ...providerId, state: 'ACCEPTED', acceptedAt: now() } })
    if (mode !== 'PUBLIC_COMMENT_REPLY') {
      await wakeDeferredQuotes(boss, tx, run)
    }

    if (correctionEventKey) {
      await tx.dmAssignment.update({
        where: { accountId_eventKey_runId: { accountId: run.accountId, runId: run.id, eventKey: correctionEventKey } },
        data: { processedAt: now() },
      })
    }
    if (current.status === 'PAUSED') {
      if (!correctionEventKey) {
        await tx.automationRun.update({
          where: runWhere(key),
          data: { completedStepIds: { push: step.id } },
        })
      }
      return 'stop'
    }
    if (correctionEventKey) {
      await tx.automationRun.update({
        where: runWhere(key),
        data: { status: 'WAITING', stepOccurrence: { increment: 1 } },
      })
    } else {
      await advanceRun(tx, current, flow, step)
    }
    return 'continue'
  }

  if (result.status === 'uncertain') {
    await tx.outboundAction.update({ where, data: { state: 'UNCERTAIN', failureReason: 'provider-outcome-uncertain' } })
    logger?.warn({ accountId: key.accountId, runId: key.runId, stepId: step.id }, 'Instagram send requires reconciliation')
    return 'stop'
  }

  if (mode !== 'PUBLIC_COMMENT_REPLY') {
    await wakeDeferredQuotes(boss, tx, run)
  }
  if (result.status === 'rejected') {
    await tx.outboundAction.update({ where, data: { state: 'FAILED', failureReason: 'provider-rejected' } })
    if (current.status !== 'PAUSED') {
      await tx.automationRun.update({ where: runWhere(key), data: { status: 'FAILED' } })
    }
    return 'stop'
  }

  if (existingRetryId) {
    await tx.outboundAction.update({ where, data: { state: 'READY', failureReason: 'provider-retryable' } })
    return 'retry'
  }

  const retryJobId = randomUUID()
  await tx.outboundAction.update({ where, data: { state: 'READY', retryJobId, failureReason: 'provider-retryable' } })
  await enqueueJob(boss, tx, AUTOMATION_QUEUES.retryAction, { ...key, retryJobId }, {
    id: retryJobId,
    startAfter: retryStartSeconds,
    retryDelay: retryDelaySeconds,
  })
  return 'stop'
}

async function checkWindow(
  tx: Prisma.TransactionClient,
  { accountId, senderId, runId, mode, triggeredAt, now }: {
    accountId: string
    senderId: string
    runId: string
    mode: SendMode
    triggeredAt: Date
    now: Date
  },
): Promise<string | null> {
  if (mode === 'PUBLIC_COMMENT_REPLY') {
    return null
  }
  if (mode === 'PRIVATE_COMMENT_REPLY') {
    const accepted = await tx.outboundAction.findFirst({
      where: { accountId, runId, mode, state: 'ACCEPTED' },
      select: { stepOccurrence: true },
    })
    if (accepted) {
      return 'comment-private-reply-already-sent'
    }
    return isWithinWindow(triggeredAt, now, PRIVATE_REPLY_WINDOW_MS) ? null : 'private-reply-window-closed'
  }
  const latest = await tx.instagramEvent.findFirst({
    where: { accountId, senderId, kind: 'DM', occurredAt: { lte: now } },
    orderBy: { occurredAt: 'desc' },
    select: { occurredAt: true },
  })
  return latest && isWithinWindow(latest.occurredAt, now, FOLLOW_UP_WINDOW_MS)
    ? null
    : 'direct-message-window-closed'
}

async function wakeDeferredQuotes(
  boss: AutomationContext['boss'],
  tx: Prisma.TransactionClient,
  { accountId, senderId }: AutomationRun,
): Promise<void> {
  const events = await tx.instagramEvent.findMany({
    where: { accountId, senderId, kind: 'DM', replyToMid: { not: null }, routedAt: null },
    select: { key: true },
  })
  for (const event of events) {
    await enqueueJob(boss, tx, AUTOMATION_QUEUES.routeDm, { accountId, eventKey: event.key })
  }
}
