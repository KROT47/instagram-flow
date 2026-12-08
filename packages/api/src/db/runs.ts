import type { Prisma, PrismaClient } from './generated/client'

export type Conversation = { accountId: string; senderId: string }
export type RunKey = { accountId: string; runId: string }
type RunMatch = Conversation & { flowId: string; postId: string | null }

export function runWhere({ accountId, runId }: RunKey) {
  return { accountId_id: { accountId, id: runId } }
}

export async function findReusableRun(tx: Prisma.TransactionClient, { accountId, senderId, flowId, postId }: RunMatch) {
  if (postId === null) {
    return null
  }
  return tx.automationRun.findFirst({
    where: { accountId, senderId, flowId, trigger: { postId }, status: { in: ['RUNNING', 'WAITING', 'PAUSED'] } },
    orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
    select: { id: true, status: true },
  })
}

export function inConversation<T>(
  prisma: PrismaClient,
  { accountId, senderId }: Conversation,
  action: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  const key = JSON.stringify([accountId, senderId])
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${key}, 0))`
    return action(tx)
  })
}
