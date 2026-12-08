import { stableIdSchema } from '@my/api'
import { z } from 'zod'
import type { config } from './config'
import { WATCHING_POSTS } from './constants'
import { validateConfig } from './validateConfig'

const accountsSchema = z.array(z.object({
  id: stableIdSchema,
  customerId: z.string().min(1).refine(id => id === id.trim()),
  tokenRef: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/),
}))

export function validateAutomationConfig({ accounts, flows }: typeof config): void {
  validateConfig(flows)
  const parsed = accountsSchema.safeParse(accounts)
  if (!parsed.success) {
    const field = parsed.error.issues[0].path.join('.')
    throw new Error(`Invalid account configuration at accounts.${field}`)
  }

  const accountIds = new Set<string>()
  for (const { id } of accounts) {
    if (accountIds.has(id)) {
      throw new Error(`Duplicate account ID: ${id}`)
    }
    accountIds.add(id)
  }

  const flowIds = new Set(flows.map(flow => flow.id))
  for (const rule of WATCHING_POSTS) {
    if (!accountIds.has(rule.accountId)) {
      throw new Error(`Watch rule references unknown account: ${rule.accountId}`)
    }
    if (!flowIds.has(rule.flowId)) {
      throw new Error(`Watch rule references unknown flow: ${rule.flowId}`)
    }
  }
}
