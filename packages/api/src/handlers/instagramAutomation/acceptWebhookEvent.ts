import type { InstagramEvent } from '../../contracts'
import { inConversation } from '../../db/runs'
import { enqueueJob } from '../../queue/jobs/instagramAutomation/enqueueJob'
import { AUTOMATION_QUEUES } from '../../queue/jobs/instagramAutomation/jobs'
import type { AutomationContext } from './context'
import { handleComment } from './handleComment'

export async function acceptWebhookEvent(context: AutomationContext, event: InstagramEvent): Promise<void> {
  const { prisma, boss, now } = context
  const { accountId, senderId, kind, text, occurredAt } = event
  const isComment = kind === 'COMMENT'
  const key = isComment ? `comment/${event.commentId}` : `dm/${event.messageId}`

  await inConversation(prisma, event, async tx => {
    const account = await tx.instagramAccount.findUnique({ where: { id: accountId } })
    if (!account) {
      return
    }

    const { count } = await tx.instagramEvent.createMany({
      data: {
        accountId,
        key,
        senderId,
        kind,
        text,
        occurredAt,
        receivedAt: now(),
        postId: isComment ? event.postId : undefined,
        replyToMid: isComment ? undefined : event.replyToMid,
        routedAt: isComment ? now() : undefined,
      },
      skipDuplicates: true,
    })
    if (!count) {
      return
    }

    if (isComment) {
      await handleComment(context, tx, event, key)
    } else {
      await enqueueJob(boss, tx, AUTOMATION_QUEUES.routeDm, { accountId, eventKey: key })
    }
  })
}
