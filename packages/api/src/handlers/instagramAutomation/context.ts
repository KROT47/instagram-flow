import type { PgBoss } from 'pg-boss'
import type { AutomationFlow } from '../../contracts'
import type { PrismaClient } from '../../db/generated/client'
import type { InstagramClient } from '../../instagram/requestInstagram'

export type AutomationOptions = {
  prisma: PrismaClient
  boss: PgBoss
  flows: readonly AutomationFlow[]
  instagram: InstagramClient
  now?: () => Date
  retryStartSeconds?: number
  retryDelaySeconds?: number
  pollingIntervalSeconds?: number
  logger?: {
    error(fields: object, message: string): void
    warn(fields: object, message: string): void
  }
}

export type AutomationContext = AutomationOptions & {
  now: () => Date
  retryStartSeconds: number
  retryDelaySeconds: number
}

export type Step = AutomationFlow['steps'][number]
