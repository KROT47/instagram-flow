import type { Prisma } from './generated/client'
import type { Conversation } from './runs'

export async function findQuotedAction(
  tx: Prisma.TransactionClient,
  { accountId, senderId }: Conversation,
  providerDmMid: string,
) {
  return tx.outboundAction.findFirst({
    where: { accountId, providerDmMid, state: 'ACCEPTED', run: { senderId } },
    include: { run: true },
  })
}

export async function pendingDmReceipt(
  tx: Prisma.TransactionClient,
  { accountId, senderId }: Conversation,
): Promise<boolean> {
  const action = await tx.outboundAction.findFirst({
    where: {
      accountId,
      mode: { not: 'PUBLIC_COMMENT_REPLY' },
      state: { in: ['SENDING', 'UNCERTAIN'] },
      run: { senderId },
    },
    select: { stepOccurrence: true },
  })
  return Boolean(action)
}

export async function nextDm(
  tx: Prisma.TransactionClient,
  { accountId, id, activeWaitId }: { accountId: string; id: string; activeWaitId: string },
) {
  return tx.dmAssignment.findFirst({
    where: { accountId, runId: id, waitId: activeWaitId, processedAt: null },
    orderBy: [{ event: { receivedAt: 'asc' } }, { eventKey: 'asc' }],
    include: { event: true },
  })
}
