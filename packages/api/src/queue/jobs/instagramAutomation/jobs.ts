import { z } from 'zod'

export const AUTOMATION_QUEUES = {
  run: 'instagram.run',
  routeDm: 'instagram.route-dm',
  retryAction: 'instagram.retry-action',
  deadLetter: 'instagram.dead-letter',
} as const

const identifier = z.string().min(1)
export const runJobSchema = z.object({ accountId: identifier, runId: identifier })
export const routeDmJobSchema = z.object({ accountId: identifier, eventKey: identifier })
export const retryActionJobSchema = runJobSchema.extend({
  stepOccurrence: z.number().int().nonnegative(),
  causeEventKey: identifier,
  retryJobId: z.uuid(),
})

export type RunJob = z.infer<typeof runJobSchema>
export type RouteDmJob = z.infer<typeof routeDmJobSchema>
export type RetryActionJob = z.infer<typeof retryActionJobSchema>
