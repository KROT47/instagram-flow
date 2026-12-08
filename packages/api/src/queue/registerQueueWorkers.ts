import type { AutomationContext } from '../handlers/instagramAutomation/context'
import { handleDeadLetter } from '../handlers/instagramAutomation/handleDeadLetter'
import { handleDirectMessage } from '../handlers/instagramAutomation/handleDirectMessage'
import { REPEAT_COMMENT_OCCURRENCE, sendRepeatCommentReply } from '../handlers/instagramAutomation/repeatCommentReply'
import { runFlow } from '../handlers/instagramAutomation/runFlow'
import { AUTOMATION_QUEUES, retryActionJobSchema, routeDmJobSchema, runJobSchema } from './jobs/instagramAutomation/jobs'

export async function registerQueueWorkers(context: AutomationContext): Promise<void> {
  const { boss, pollingIntervalSeconds } = context
  const options = pollingIntervalSeconds === undefined
    ? { includeMetadata: true as const }
    : { includeMetadata: true as const, pollingIntervalSeconds }
  const { run, routeDm, retryAction, deadLetter } = AUTOMATION_QUEUES

  await boss.work(run, options, async ([job]) => {
    await runFlow(context, runJobSchema.parse(job.data), { jobId: job.id, attempt: job.retryCount })
  })
  await boss.work(routeDm, options, async ([job]) => {
    await handleDirectMessage(context, routeDmJobSchema.parse(job.data))
  })
  await boss.work(retryAction, options, async ([job]) => {
    const retry = retryActionJobSchema.parse(job.data)
    const claim = { jobId: job.id, attempt: job.retryCount }
    if (retry.stepOccurrence === REPEAT_COMMENT_OCCURRENCE) {
      return sendRepeatCommentReply(context, retry, claim)
    }
    await runFlow(context, retry, { ...claim, retry })
  })
  await boss.work(deadLetter, options, async ([job]) => {
    await handleDeadLetter(context, retryActionJobSchema.parse(job.data), job.sourceRetryCount)
  })
}
