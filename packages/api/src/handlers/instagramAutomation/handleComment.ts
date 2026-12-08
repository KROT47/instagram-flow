import type { AutomationFlow, InstagramComment } from '../../contracts'
import type { Prisma } from '../../db/generated/client'
import { findReusableRun } from '../../db/runs'
import { enqueueJob } from '../../queue/jobs/instagramAutomation/enqueueJob'
import { AUTOMATION_QUEUES } from '../../queue/jobs/instagramAutomation/jobs'
import type { AutomationContext } from './context'
import { attachRepeatComment } from './repeatCommentReply'

export async function handleComment(
  { boss, flows }: AutomationContext,
  tx: Prisma.TransactionClient,
  comment: InstagramComment,
  triggerKey: string,
): Promise<void> {
  const flow: AutomationFlow | undefined = flows.find(candidate => candidate.filterNewComment(comment))
  if (!flow) {
    return
  }

  const { accountId, senderId, postId } = comment
  if (flow.reuseActiveRun !== false) {
    const active = await findReusableRun(tx, { accountId, senderId, postId, flowId: flow.id })
    if (active) {
      await attachRepeatComment(boss, tx, { accountId, runId: active.id, causeEventKey: triggerKey }, active.status === 'PAUSED')
      return
    }
  }

  const firstStep = flow.steps[0]
  const run = await tx.automationRun.create({
    data: {
      accountId,
      senderId,
      triggerKey,
      flowId: flow.id,
      cursorStepId: firstStep?.id,
      cursorKind: firstStep?.kind,
    },
  })
  await enqueueJob(boss, tx, AUTOMATION_QUEUES.run, { accountId, runId: run.id })
}
