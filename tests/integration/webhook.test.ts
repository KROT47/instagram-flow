import { AUTOMATION_QUEUES } from '@my/api'
import { makeCommentEvent } from '../instagramEventsMock/makeCommentEvent'
import { makeDirectMessageEvent } from '../instagramEventsMock/makeDirectMessageEvent'
import { signWebhook } from '../instagramEventsMock/signWebhook'
import { startTestBackend, type TestBackend } from '../support/startTestBackend'

jest.setTimeout(30_000)

let backend: TestBackend

afterEach(async () => {
  await backend?.stop()
})

test('verifies Meta’s challenge and rejects a changed raw body before persisting events', async () => {
  backend = await startTestBackend()
  const { accountId, app, prisma, verifyToken } = backend
  const challenge = '/webhooks/instagram?hub.mode=subscribe&hub.challenge=123456&hub.verify_token='

  const verified = await app.inject({ method: 'GET', url: challenge + verifyToken })
  expect(verified.statusCode).toBe(200)
  expect(verified.body).toBe('123456')
  expect((await app.inject({ method: 'GET', url: challenge + 'wrong' })).statusCode).toBe(403)

  const payload = JSON.stringify({ object: 'instagram', entry: [makeCommentEvent(accountId)] })
  const changed = await app.inject({
    method: 'POST',
    url: '/webhooks/instagram',
    headers: {
      'content-type': 'application/json',
      'x-hub-signature-256': signWebhook(payload, 'integration-app-secret'),
    },
    payload: `${payload}\n`,
  })
  expect([401, 403]).toContain(changed.statusCode)
  expect(await prisma.instagramEvent.count({ where: { accountId } })).toBe(0)
})

test('persists the supported events in a signed batch and preserves unmatched decisions on replay', async () => {
  backend = await startTestBackend()
  const { accountId, prisma } = backend
  const entries = [
    makeCommentEvent(accountId),
    makeCommentEvent(accountId, { id: 'no-match', text: 'repricing' }),
    makeCommentEvent(accountId, { id: 'self-comment', senderId: accountId }),
    makeDirectMessageEvent(accountId, { id: 'dm', senderId: 'other-sender' }),
    makeDirectMessageEvent(accountId, { id: 'echo', echo: true }),
    { id: accountId, time: Date.now(), changes: [{ field: 'mentions', value: { id: 'other' } }] },
  ]
  expect((await backend.post(...entries)).statusCode).toBe(200)

  const events = await prisma.instagramEvent.findMany({
    where: { accountId },
    orderBy: { key: 'asc' },
  })
  expect(events.map(event => event.key)).toEqual(['comment/comment-1', 'comment/no-match', 'dm/dm'])
  expect(events.find(event => event.key === 'comment/no-match')?.routedAt).toEqual(expect.any(Date))

  await backend.waitForRunStatus('comment-1', 'WAITING')
  await backend.waitForRouted('dm')
  expect((await backend.post(...entries)).statusCode).toBe(200)
  expect(await prisma.instagramEvent.count({ where: { accountId } })).toBe(3)
  expect(await prisma.automationRun.count({ where: { accountId } })).toBe(1)
})

test('a failure after pg-boss enqueue rolls the job, comment and run back and allows redelivery', async () => {
  backend = await startTestBackend()
  const { accountId, prisma, boss } = backend
  const comment = makeCommentEvent(accountId)
  const send = boss.send.bind(boss)
  const failAfterEnqueue = jest.spyOn(boss, 'send').mockImplementationOnce(async (name, data, options) => {
    const id = await send(name, data, options)
    if (!id) {
      throw new Error('Expected the first queue insertion to return an ID')
    }
    throw new Error('Simulated failure after enqueue')
  })

  try {
    const rejected = await backend.post(comment)
    expect(rejected.statusCode).toBeGreaterThanOrEqual(500)
    expect(failAfterEnqueue).toHaveBeenCalledWith(AUTOMATION_QUEUES.run, expect.anything(), expect.anything())
    expect(await prisma.instagramEvent.count({ where: { accountId } })).toBe(0)
    expect(await prisma.automationRun.count({ where: { accountId } })).toBe(0)
    const jobs = await prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM pgboss.job WHERE data->>'accountId' = ${accountId}
    `
    expect(jobs).toEqual([])
  } finally {
    failAfterEnqueue.mockRestore()
  }

  expect((await backend.post(comment)).statusCode).toBe(200)
  await backend.waitForRunStatus('comment-1', 'WAITING')
  expect(await prisma.automationRun.count({ where: { accountId } })).toBe(1)
})
