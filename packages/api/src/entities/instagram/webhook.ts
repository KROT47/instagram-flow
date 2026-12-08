import { z } from 'zod'

const identifier = z.string().min(1)
const profile = z.object({ id: identifier })

const timestamp = z.int().positive().max(8_640_000_000_000_000).transform(value =>
  new Date(value < 100_000_000_000 ? value * 1000 : value),
)

export const webhookEntrySchema = z.object({
  id: identifier,
  time: timestamp.optional(),
  changes: z.array(z.unknown()).default([]),
  messaging: z.array(z.unknown()).default([]),
})

const envelope = z.object({ object: z.literal('instagram'), entry: z.array(z.unknown()) })

export const webhookEnvelopeSchema = z.union([envelope, z.array(envelope)])

export const commentChangeSchema = z.object({
  field: z.literal('comments'),
  value: z.object({
    id: identifier.optional(),
    comment_id: identifier.optional(),
    from: profile,
    media: z.object({ id: identifier }),
    text: z.string().default(''),
    timestamp: timestamp.optional(),
  }),
})

export const messagingSchema = z.object({
  sender: profile,
  recipient: profile,
  timestamp,
  message: z.object({
    mid: identifier,
    text: z.string().optional(),
    reply_to: z.object({ mid: identifier.optional() }).optional(),
    is_echo: z.boolean().optional(),
    is_self: z.boolean().optional(),
    is_deleted: z.boolean().optional(),
    admin_text: z.string().optional(),
  }),
})
