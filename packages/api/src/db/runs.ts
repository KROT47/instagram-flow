import type { Prisma, PrismaClient } from './generated/client'

export type Conversation = { accountId: string; senderId: string }
export type RunKey = { accountId: string; runId: string }

export function runWhere({ accountId, runId }: RunKey) {
  return { accountId_id: { accountId, id: runId } }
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
