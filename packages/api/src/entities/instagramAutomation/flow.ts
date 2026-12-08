import { z } from 'zod'
import type { InstagramComment } from '../instagram/comment'

export const stableIdSchema = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/)
const text = z.string().refine(value => value.trim().length > 0)

export const automationStepSchema = z.discriminatedUnion('kind', [
  z.strictObject({ id: stableIdSchema, kind: z.literal('privateReply'), text, replyFor: stableIdSchema.optional() }),
  z.strictObject({ id: stableIdSchema, kind: z.literal('publicReply'), text }),
  z.strictObject({ id: stableIdSchema, kind: z.literal('waitForEmail'), saveAs: stableIdSchema, invalidText: text }),
  z.strictObject({ id: stableIdSchema, kind: z.literal('directMessage'), text }),
])

export type AutomationStep = z.infer<typeof automationStepSchema>

export interface AutomationFlow {
  id: string
  filterNewComment: (comment: InstagramComment) => boolean
  reuseActiveRun?: boolean
  steps: AutomationStep[]
}
