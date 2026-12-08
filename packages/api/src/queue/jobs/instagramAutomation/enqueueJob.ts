import { fromPrisma, type PgBoss, type SendOptions } from 'pg-boss'
import type { Prisma } from '../../../db/generated/client'
import {
  AUTOMATION_QUEUES,
  runJobSchema, routeDmJobSchema, retryActionJobSchema,
  type RunJob, type RouteDmJob, type RetryActionJob,
} from './jobs'

type Jobs = {
  [AUTOMATION_QUEUES.run]: RunJob
  [AUTOMATION_QUEUES.routeDm]: RouteDmJob
  [AUTOMATION_QUEUES.retryAction]: RetryActionJob
}

const schemas = {
  [AUTOMATION_QUEUES.run]: runJobSchema,
  [AUTOMATION_QUEUES.routeDm]: routeDmJobSchema,
  [AUTOMATION_QUEUES.retryAction]: retryActionJobSchema,
}

export async function enqueueJob<Queue extends keyof Jobs>(
  boss: PgBoss,
  tx: Prisma.TransactionClient,
  queue: Queue,
  data: Jobs[Queue],
  options?: SendOptions,
): Promise<string> {
  const id = await boss.send(queue, schemas[queue].parse(data), { ...options, db: fromPrisma(tx) })
  if (!id) {
    throw new Error(`Could not enqueue ${queue}`)
  }
  return id
}
