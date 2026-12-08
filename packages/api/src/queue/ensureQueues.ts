import type { PgBoss } from 'pg-boss'
import { AUTOMATION_QUEUES } from './jobs/instagramAutomation/jobs'

export const ACTION_RETRY_SECONDS = 60
export const ACTION_FURTHER_RETRIES = 4

export async function ensureQueues(boss: PgBoss): Promise<void> {
  const { run, routeDm, retryAction, deadLetter } = AUTOMATION_QUEUES
  await boss.createQueue(deadLetter)
  await boss.createQueue(run, { retryLimit: 5, retryDelay: 5, retryBackoff: true })
  await boss.createQueue(routeDm, { retryLimit: 5, retryDelay: 5, retryBackoff: true })
  await boss.createQueue(retryAction, {
    retryLimit: ACTION_FURTHER_RETRIES,
    retryDelay: ACTION_RETRY_SECONDS,
    retryBackoff: true,
    deadLetter,
  })
}
