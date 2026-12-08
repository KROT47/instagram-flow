import type { InstagramEvent } from '../contracts'
import { instagramCommentSchema } from '../entities/instagram/comment'
import { instagramDirectMessageSchema } from '../entities/instagram/directMessage'
import { commentChangeSchema, messagingSchema, webhookEntrySchema, webhookEnvelopeSchema } from '../entities/instagram/webhook'

export function normalizeWebhook(input: unknown): InstagramEvent[] | null {
  const parsed = webhookEnvelopeSchema.safeParse(input)

  if (!parsed.success) {
    return null
  }

  const envelopes = Array.isArray(parsed.data) ? parsed.data : [parsed.data]
  const events: InstagramEvent[] = []

  for (const { entry } of envelopes) {
    for (const eventEntry of entry) {
      const parsedEntry = webhookEntrySchema.safeParse(eventEntry)

      if (!parsedEntry.success) {
        continue
      }

      const { id: accountId, time, changes, messaging } = parsedEntry.data
      for (const change of changes) {
        const result = commentChangeSchema.safeParse(change)

        if (!result.success || result.data.value.from.id === accountId) {
          continue
        }

        const { value } = result.data
        const comment = instagramCommentSchema.safeParse({
          accountId,
          postId: value.media.id,
          commentId: value.comment_id ?? value.id,
          senderId: value.from.id,
          text: value.text,
          occurredAt: value.timestamp ?? time,
        })

        if (comment.success) {
          events.push({ kind: 'COMMENT', ...comment.data })
        }
      }

      for (const messageEvent of messaging) {
        const result = messagingSchema.safeParse(messageEvent)

        if (!result.success) {
          continue
        }

        const { sender, recipient, timestamp, message } = result.data

        if (recipient.id !== accountId || sender.id === accountId || message.is_echo ||
            message.is_self || message.is_deleted || message.admin_text !== undefined) {
          continue
        }

        const directMessage = instagramDirectMessageSchema.parse({
          accountId,
          messageId: message.mid,
          senderId: sender.id,
          text: message.text,
          replyToMid: message.reply_to?.mid,
          occurredAt: timestamp,
        })

        events.push({ kind: 'DM', ...directMessage })
      }
    }
  }

  return events
}
