import { AUTOMATION_QUEUES } from '@my/api'
import { makeCommentEvent } from '../instagramEventsMock/makeCommentEvent'
import { makeDirectMessageEvent } from '../instagramEventsMock/makeDirectMessageEvent'
import { startTestBackend, type TestBackend } from '../support/startTestBackend'
import { waitFor } from '../support/waitFor'

jest.setTimeout(30_000)

let backend: TestBackend

afterEach(async () => {
  await backend?.stop()
})

test('quotes use prompt and correction receipts and never fall back after the owner completes', async () => {
  backend = await startTestBackend()
  const { accountId, prisma } = backend
  const first = await openPricing('first')
  const second = await openPricing('second', { postId: 'post-2' })
  const prompt = await prisma.outboundAction.findFirstOrThrow({
    where: { accountId, runId: first.id, stepId: 'ask', state: 'ACCEPTED' },
  })

  await sendDm('invalid', { replyToMid: prompt.providerDmMid!, text: 'not an email' })
  const correction = await waitFor('correction receipt', async () => prisma.outboundAction.findFirst({
    where: { accountId, runId: first.id, causeEventKey: 'dm/invalid', state: 'ACCEPTED' },
  }))
  expect(await targets('invalid')).toEqual([first.id])

  const valid = makeDirectMessageEvent(accountId, { id: 'valid', replyToMid: correction.providerDmMid! })
  expect((await backend.post(valid)).statusCode).toBe(200)
  expect((await backend.post(valid)).statusCode).toBe(200)
  await backend.waitForRunStatus('first', 'COMPLETED')
  expect(await targets('valid')).toEqual([first.id])
  expect(await backend.runByComment('second')).toMatchObject({ id: second.id, status: 'WAITING' })

  await sendDm('late', { replyToMid: prompt.providerDmMid! })
  expect(await targets('late')).toEqual([])
  expect(await backend.runByComment('second')).toMatchObject({ status: 'WAITING' })
})

test.each([undefined, 'unknown-quoted-message'])(
  'untargeted input (%s) reaches every eligible run once and keeps the same recipients on replay',
  async replyToMid => {
    backend = await startTestBackend()
    const { accountId, instagram } = backend
    const otherAccount = await backend.addAccount()
    const first = await openPricing('first')
    const second = await openPricing('second', { postId: 'post-2' })
    await openPricing('other-sender', { senderId: 'unrelated-sender' })
    await openPricing('other-account', {}, otherAccount)

    const event = makeDirectMessageEvent(accountId, { id: 'shared', replyToMid })
    const deliveries = await Promise.all([backend.post(event), backend.post(event)])
    expect(deliveries.map(response => response.statusCode)).toEqual([200, 200])
    await backend.waitForRunStatus('first', 'COMPLETED')
    await backend.waitForRunStatus('second', 'COMPLETED')
    const later = await openPricing('later')
    await backend.restart()
    expect((await backend.post(event)).statusCode).toBe(200)

    expect((await targets('shared')).sort()).toEqual([first.id, second.id].sort())
    expect(await backend.runByComment('later')).toMatchObject({ id: later.id, status: 'WAITING' })
    expect(await backend.runByComment('other-sender')).toMatchObject({ status: 'WAITING' })
    expect(await backend.runByComment('other-account', otherAccount)).toMatchObject({ status: 'WAITING' })
    const sends = instagram.calls.filter(({ request }) => request.mode === 'DIRECT_MESSAGE')
    expect(sends.map(({ request }) => [request.accountId, request.recipientId])).toEqual([
      [accountId, 'customer-1'],
      [accountId, 'customer-1'],
    ])
  },
)

test('an early quote waits for an in-flight receipt before selecting a recipient', async () => {
  backend = await startTestBackend()
  const { accountId, prisma, instagram } = backend
  const existing = await openPricing('existing')
  let releaseSend = () => {}
  const sendGate = new Promise<void>(resolve => { releaseSend = resolve })
  instagram.respondWith(async request => {
    if (request.mode === 'PRIVATE_COMMENT_REPLY' && request.recipientId === 'blocked') {
      await sendGate
      return { status: 'accepted', id: 'late-receipt' }
    }
    return undefined
  })

  try {
    expect((await backend.post(makeCommentEvent(accountId, { id: 'blocked', postId: 'post-blocked' }))).statusCode).toBe(200)
    await waitFor('prompt in flight', async () => prisma.outboundAction.findFirst({
      where: { accountId, causeEventKey: 'comment/blocked', state: 'SENDING' },
    }))
    expect((await backend.post(makeDirectMessageEvent(accountId, {
      id: 'early-quote',
      replyToMid: 'late-receipt',
    }))).statusCode).toBe(200)
    await waitFor('route worker to claim the early quote', async () => {
      const rows = await prisma.$queryRaw<{ id: string }[]>`
        SELECT id FROM pgboss.job
        WHERE name = ${AUTOMATION_QUEUES.routeDm}
          AND data->>'accountId' = ${accountId}
          AND data->>'eventKey' = 'dm/early-quote'
          AND state::text IN ('completed', 'retry')
      `
      return rows[0]
    })
    expect(await targets('early-quote')).toEqual([])
    expect(await prisma.instagramEvent.findUnique({
      where: { accountId_key: { accountId, key: 'dm/early-quote' } },
    })).toMatchObject({ routedAt: null })
  } finally {
    releaseSend()
  }

  const target = await backend.waitForRunStatus('blocked', 'COMPLETED')
  expect(await targets('early-quote')).toEqual([target.id])
  expect(await backend.runByComment('existing')).toMatchObject({ id: existing.id, status: 'WAITING' })
})

async function openPricing(id: string, options: Parameters<typeof makeCommentEvent>[1] = {}, accountId = backend.accountId) {
  const response = await backend.post(makeCommentEvent(accountId, { ...options, id }))
  expect(response.statusCode).toBe(200)
  return backend.waitForRunStatus(id, 'WAITING', accountId)
}

async function sendDm(id: string, options: Parameters<typeof makeDirectMessageEvent>[1]) {
  expect((await backend.post(makeDirectMessageEvent(backend.accountId, { ...options, id }))).statusCode).toBe(200)
  await backend.waitForRouted(id)
}

async function targets(messageId: string) {
  const assignments = await backend.prisma.dmAssignment.findMany({
    where: { accountId: backend.accountId, eventKey: `dm/${messageId}` },
    select: { runId: true },
  })
  return assignments.map(assignment => assignment.runId)
}
