import type { TestBackend } from './startTestBackend'

export function jobsForRun({ accountId, prisma }: TestBackend, runId: string) {
  return prisma.$queryRaw<{
    id: string
    name: string
    state: string
    retryCount: number
    retryLimit: number
    firstDelaySeconds: number
    retryBackoff: boolean
    data: { causeEventKey?: string; stepOccurrence?: number }
  }[]>`
    SELECT id, name, state::text, data, retry_count AS "retryCount", retry_limit AS "retryLimit",
           EXTRACT(EPOCH FROM start_after - created_on)::float AS "firstDelaySeconds",
           retry_backoff AS "retryBackoff"
    FROM pgboss.job
    WHERE data->>'accountId' = ${accountId} AND data->>'runId' = ${runId}
    ORDER BY created_on, id
  `
}
