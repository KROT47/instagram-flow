import type { PrismaClient } from './generated/client'

export interface ConfiguredInstagramAccount {
  id: string
  customerId: string
  tokenRef: string
}

export class AccountOwnershipConflictError extends Error {
  constructor(accountId: string) {
    super(`Configured Instagram account ${accountId} already belongs to a different customer`)
    this.name = 'AccountOwnershipConflictError'
  }
}

export async function registerConfiguredAccounts(
  prisma: PrismaClient,
  accounts: readonly ConfiguredInstagramAccount[],
): Promise<void> {
  // Every startup takes row locks in the same order, even during a rolling config change.
  const ordered = [...accounts].sort((left, right) => left.id.localeCompare(right.id))
  await prisma.$transaction(async tx => {
    for (const account of ordered) {
      const stored = await tx.instagramAccount.upsert({
        where: { id: account.id },
        create: account,
        update: { tokenRef: account.tokenRef },
        select: { customerId: true },
      })
      if (stored.customerId !== account.customerId) {
        throw new AccountOwnershipConflictError(account.id)
      }
    }
  })
}
