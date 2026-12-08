import type { InstagramEvent } from '../../contracts'
import { ACTION_RETRY_SECONDS, ensureQueues } from '../../queue/ensureQueues'
import { registerQueueWorkers } from '../../queue/registerQueueWorkers'
import { acceptWebhookEvent } from './acceptWebhookEvent'
import type { AutomationContext, AutomationOptions } from './context'
import { reconcileRuns } from './reconcileRuns'
import { listPausedRuns, resumePausedRun, type ResumeRun } from './resumePausedRun'

export { createDatabase } from '../../db/client'
export { ensureQueues } from '../../queue/ensureQueues'
export { getPgBoss } from '../../queue/getPgBoss'
export { AUTOMATION_QUEUES } from '../../queue/jobs/instagramAutomation/jobs'
export type { AutomationOptions } from './context'

export function createAutomation(options: AutomationOptions) {
  const context: AutomationContext = {
    ...options,
    now: options.now ?? (() => new Date()),
    retryStartSeconds: options.retryStartSeconds ?? ACTION_RETRY_SECONDS,
    retryDelaySeconds: options.retryDelaySeconds ?? ACTION_RETRY_SECONDS,
  }
  const { prisma, boss, logger } = context
  const reportQueueError = () => logger?.error({}, 'Instagram queue error')

  return {
    async start(): Promise<void> {
      boss.on('error', reportQueueError)
      try {
        await boss.start()
        await ensureQueues(boss)
        await reconcileRuns(context)
        await registerQueueWorkers(context)
      } catch (error) {
        await boss.stop()
        boss.off('error', reportQueueError)
        throw error
      }
    },
    async stop(): Promise<void> {
      await boss.stop()
      boss.off('error', reportQueueError)
    },
    acceptEvent: (event: InstagramEvent) => acceptWebhookEvent(context, event),
    listPausedRuns: (accountId?: string) => listPausedRuns(prisma, accountId),
    resumePausedRun: (input: ResumeRun) => resumePausedRun(context, input),
  }
}
