import { randomUUID } from 'node:crypto'
import { createAutomation, createDatabase, getPgBoss, registerConfiguredAccounts, type AutomationFlow } from '@my/api'
import { config } from '@my/config'
import { createApp } from '../../apps/backend/src/app'
import { signWebhook } from '../instagramEventsMock/signWebhook'
import { createFakeInstagram } from './fakeInstagram'
import { waitFor } from './waitFor'

const APP_SECRET = 'integration-app-secret'
const VERIFY_TOKEN = 'integration-verify-token'

export async function startTestBackend({
  flows = config.flows,
  now,
}: {
  flows?: ReadonlyArray<AutomationFlow>
  now?: () => Date
} = {}) {
  const databaseUrl = process.env.DATABASE_URL
  if (!databaseUrl) {
    throw new Error('Set DATABASE_URL to the initialized test database')
  }

  const accountId = `test-${randomUUID()}`
  const accountIds = new Set([accountId])
  const prisma = createDatabase(databaseUrl)
  const instagram = createFakeInstagram()
  const accountConfig = (id: string) => ({
    id, customerId: 'integration-customer', tokenRef: 'INSTAGRAM_ACCESS_TOKEN_TEST',
  })
  const runByComment = (commentId: string, ownerId = accountId) => prisma.automationRun.findUnique({
    where: { accountId_triggerKey: { accountId: ownerId, triggerKey: `comment/${commentId}` } },
  })
  const open = async (definitions: ReadonlyArray<AutomationFlow>) => {
    await registerConfiguredAccounts(prisma, Array.from(accountIds, accountConfig))
    const boss = getPgBoss(databaseUrl)
    const automation = createAutomation({
      prisma,
      boss,
      flows: definitions.map(flow => ({
        ...flow,
        filterNewComment(comment) {
          return flow.filterNewComment({
            ...comment,
            accountId: accountIds.has(comment.accountId) ? 'shop-ig' : comment.accountId,
          })
        },
      })),
      instagram,
      now,
      pollingIntervalSeconds: 0.5,
    })
    const app = createApp({ automation, appSecret: APP_SECRET, verifyToken: VERIFY_TOKEN })

    try {
      await app.ready()
    } catch (error) {
      await app.close().catch(() => {})
      throw error
    }

    return { boss, automation, app }
  }
  let backend: Awaited<ReturnType<typeof open>>
  try {
    backend = await open(flows)
  } catch (error) {
    await prisma.$disconnect()
    throw error
  }

  return {
    accountId,
    prisma,
    instagram,
    verifyToken: VERIFY_TOKEN,
    async addAccount() {
      const id = `test-${randomUUID()}`
      await registerConfiguredAccounts(prisma, [accountConfig(id)])
      accountIds.add(id)
      return id
    },
    get app() { return backend.app },
    get boss() { return backend.boss },
    get automation() { return backend.automation },
    async restart(definitions: ReadonlyArray<AutomationFlow> = flows) {
      await backend.app.close()
      backend = await open(definitions)
    },
    async stop() {
      try {
        await backend.app.close()
      } finally {
        await prisma.$disconnect()
      }
    },
    post(...entries: object[]) {
      const payload = JSON.stringify({ object: 'instagram', entry: entries })
      return backend.app.inject({
        method: 'POST',
        url: '/webhooks/instagram',
        headers: {
          'content-type': 'application/json',
          'x-hub-signature-256': signWebhook(payload, APP_SECRET),
        },
        payload,
      })
    },
    runByComment,
    waitForRunStatus(commentId: string, status: string, ownerId = accountId) {
      return waitFor(`comment ${commentId} to reach ${status}`, async () => {
        const run = await runByComment(commentId, ownerId)
        return run?.status === status ? run : undefined
      })
    },
    waitForRouted(messageId: string) {
      const key = `dm/${messageId}`
      return waitFor(`DM ${messageId} to finish routing`, async () => {
        const event = await prisma.instagramEvent.findUnique({
          where: { accountId_key: { accountId, key } },
        })
        return event?.routedAt ? event : undefined
      })
    },
  }
}

export type TestBackend = Awaited<ReturnType<typeof startTestBackend>>
