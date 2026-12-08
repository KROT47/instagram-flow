import { randomUUID } from 'node:crypto'
import type { AutomationFlow } from '../../contracts'
import type { AutomationRun, Prisma } from '../../db/generated/client'
import { nextDm } from '../../db/messages'
import { findReusableRun, inConversation, runWhere, type RunKey } from '../../db/runs'
import { advanceRun } from './advanceRun'
import type { AutomationContext, Step } from './context'
import { handleEmailReply } from './handleEmailReply'
import { actionWhere, checkpointSend, claimSend, type Claim, type PreparedSend, type SendResult } from './outboundAction'
import { pauseIfConfigurationMissing } from './reconcileRuns'

const SEND_MODES = {
  privateReply: 'PRIVATE_COMMENT_REPLY',
  publicReply: 'PUBLIC_COMMENT_REPLY',
  directMessage: 'DIRECT_MESSAGE',
} as const

export async function runFlow(context: AutomationContext, key: RunKey, claim: Claim): Promise<void> {
  const { prisma, instagram } = context
  const original = await prisma.automationRun.findUnique({ where: runWhere(key) })
  if (!original) {
    return
  }

  let retry = claim.retry
  for (;;) {
    const prepared = await inConversation(prisma, original, tx =>
      prepareNext(context, tx, key, { ...claim, retry }),
    )
    retry = undefined
    if (!prepared) {
      return
    }
    if (prepared === 'continue') {
      continue
    }

    const { run, tokenRef, mode, recipientId, text } = prepared
    let result: SendResult
    try {
      result = await instagram.send({ accountId: run.accountId, tokenRef, mode, recipientId, text })
    } catch {
      result = { status: 'uncertain' }
    }

    const outcome = await inConversation(prisma, original, tx => checkpointSend(context, tx, prepared, claim, result))
    if (outcome === 'retry') {
      throw new Error('Instagram temporarily rejected the queued action')
    }
    if (outcome === 'stop') {
      return
    }
  }
}

async function prepareNext(
  context: AutomationContext,
  tx: Prisma.TransactionClient,
  key: RunKey,
  claim: Claim,
): Promise<PreparedSend | 'continue' | null> {
  const where = runWhere(key)
  let run = await tx.automationRun.findUniqueOrThrow({ where })
  if (run.status === 'PAUSED' || run.status === 'COMPLETED') {
    return null
  }

  if (claim.retry) {
    const action = await tx.outboundAction.findUnique({ where: actionWhere(claim.retry) })
    if (!action || action.retryJobId !== claim.jobId ||
        (action.state !== 'ACCEPTED' && (run.stepOccurrence !== action.stepOccurrence || run.cursorStepId !== action.stepId))) {
      return null
    }
    if (action.state === 'FAILED' && action.failureReason === 'retry-exhausted' && run.status === 'FAILED') {
      const { accountId, senderId, flowId, triggerKey } = run
      const flow = context.flows.find(candidate => candidate.id === flowId)
      if (flow?.reuseActiveRun !== false) {
        const { postId } = await tx.instagramEvent.findUniqueOrThrow({
          where: { accountId_key: { accountId, key: triggerKey } },
          select: { postId: true },
        })
        const active = await findReusableRun(tx, { accountId, senderId, flowId, postId })
        if (active) {
          const message = 'Instagram manual retry blocked by an active run'
          context.logger?.warn({ accountId, runId: run.id, activeRunId: active.id }, message)
          throw Object.assign(new Error(message), { activeRunId: active.id })
        }
      }

      run = await tx.automationRun.update({
        where,
        data: { status: run.cursorKind === 'waitForEmail' ? 'WAITING' : 'RUNNING' },
      })
      await tx.outboundAction.update({
        where: actionWhere(claim.retry),
        data: { state: 'READY', failureReason: null },
      })
    }
  }
  if (run.status === 'FAILED' || await pauseIfConfigurationMissing(context, tx, run)) {
    return null
  }

  const flow = context.flows.find(candidate => candidate.id === run.flowId)!
  const step = nextStep(flow, run)
  if (!step) {
    await tx.automationRun.update({
      where,
      data: {
        status: 'COMPLETED', cursorStepId: null, cursorKind: null, cursorPinned: false,
        activeWaitId: null, activeWaitStepId: null, activeWaitSince: null,
      },
    })
    return null
  }
  if (run.cursorStepId !== step.id || run.cursorKind !== step.kind) {
    run = await tx.automationRun.update({
      where,
      data: { cursorStepId: step.id, cursorKind: step.kind, stepOccurrence: { increment: 1 } },
    })
  }

  if (step.kind === 'waitForEmail') {
    const active = await activateWait(context, tx, run, step.id)
    if (active.status !== 'WAITING') {
      await tx.automationRun.update({ where, data: { status: 'WAITING' } })
    }
    const pendingCorrection = await tx.outboundAction.findFirst({
      where: { accountId: run.accountId, runId: run.id, stepOccurrence: run.stepOccurrence },
      select: { causeEventKey: true },
    })
    if (pendingCorrection) {
      return claimSend(context, tx, {
        run: active, flow, step, mode: 'DIRECT_MESSAGE', text: step.invalidText,
        correctionEventKey: pendingCorrection.causeEventKey,
      }, claim)
    }
    const assignment = await nextDm(tx, active)
    if (!assignment) {
      return null
    }

    const email = handleEmailReply(assignment.event.text)
    if (email === null) {
      return claimSend(context, tx, {
        run: active, flow, step, mode: 'DIRECT_MESSAGE', text: step.invalidText,
        correctionEventKey: assignment.eventKey,
      }, claim)
    }

    await tx.dmAssignment.update({
      where: { accountId_eventKey_runId: { accountId: run.accountId, eventKey: assignment.eventKey, runId: run.id } },
      data: { processedAt: context.now() },
    })
    const previous = active.variables as Prisma.InputJsonObject
    await advanceRun(tx, active, flow, step, {
      causeEventKey: assignment.eventKey,
      variables: { ...previous, [step.saveAs]: email },
    })
    return 'continue'
  }

  if (step.kind === 'privateReply' && step.replyFor) {
    run = await activateWait(context, tx, run, step.replyFor)
  }
  return claimSend(context, tx, { run, flow, step, mode: SEND_MODES[step.kind], text: step.text }, claim)
}

function nextStep(flow: AutomationFlow, run: AutomationRun): Step | undefined {
  if (run.cursorPinned || run.status === 'WAITING') {
    return flow.steps.find(step => step.id === run.cursorStepId)
  }
  return flow.steps.find(step =>
    !run.completedStepIds.includes(step.id) && !run.skippedStepIds.includes(step.id),
  )
}

async function activateWait(
  { now }: AutomationContext,
  tx: Prisma.TransactionClient,
  run: AutomationRun,
  stepId: string,
): Promise<AutomationRun & { activeWaitId: string }> {
  if (run.activeWaitId && run.activeWaitStepId === stepId) {
    return { ...run, activeWaitId: run.activeWaitId }
  }

  const activeWaitId = randomUUID()
  const updated = await tx.automationRun.update({
    where: runWhere({ accountId: run.accountId, runId: run.id }),
    data: { activeWaitId, activeWaitStepId: stepId, activeWaitSince: now() },
  })
  return { ...updated, activeWaitId }
}
