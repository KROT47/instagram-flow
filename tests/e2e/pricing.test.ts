import { AUTOMATION_QUEUES } from '@my/api'
import { config } from '@my/config'
import { makeCommentEvent } from '../instagramEventsMock/makeCommentEvent'
import { makeDirectMessageEvent } from '../instagramEventsMock/makeDirectMessageEvent'
import { jobsForRun } from '../support/jobsForRun'
import { startTestBackend, type TestBackend } from '../support/startTestBackend'
import { waitFor } from '../support/waitFor'

jest.setTimeout(30_000)

let backend: TestBackend

afterEach(async () => {
  await backend?.stop()
})

test('one claimed pricing job checkpoints the prompt before acknowledging the comment', async () => {
  backend = await startTestBackend()
  const { accountId, prisma, instagram } = backend
  const snapshots: {
    mode: string
    jobs: Awaited<ReturnType<typeof jobsForRun>>
    receipt: string | null | undefined
  }[] = []
  instagram.respondWith(async request => {
    const run = await backend.runByComment('comment-1')
    if (!run) {
      throw new Error('The run must exist before calling Instagram')
    }

    const action = await prisma.outboundAction.findFirst({ where: { accountId, runId: run.id, stepId: 'ask' } })
    snapshots.push({ mode: request.mode, jobs: await jobsForRun(backend, run.id), receipt: action?.providerDmMid })
    return request.mode === 'PRIVATE_COMMENT_REPLY' ? { status: 'accepted', id: 'initial-prompt' } : undefined
  })

  const response = await backend.post(makeCommentEvent(accountId))
  expect(response.statusCode).toBe(200)
  const waiting = await backend.waitForRunStatus('comment-1', 'WAITING')

  expect(snapshots.map(snapshot => snapshot.mode)).toEqual(['PRIVATE_COMMENT_REPLY', 'PUBLIC_COMMENT_REPLY'])
  expect(snapshots[0].jobs).toEqual([
    expect.objectContaining({ name: AUTOMATION_QUEUES.run, state: 'active' }),
  ])
  expect(snapshots[1].jobs.map(job => job.id)).toEqual(snapshots[0].jobs.map(job => job.id))
  expect(snapshots[1].jobs[0].state).toBe('active')
  expect(snapshots[1].receipt).toBe('initial-prompt')
  expect(waiting.completedStepIds).toEqual(['ask', 'ack'])
  expect(instagram.calls[1].request.text).toBe('Sent you a DM!')
})

test('pricing corrects invalid and non-text input and sends the link after a trimmed valid address', async () => {
  backend = await startTestBackend()
  const { accountId, instagram, prisma } = backend
  expect((await backend.post(makeCommentEvent(accountId))).statusCode).toBe(200)
  await backend.waitForRunStatus('comment-1', 'WAITING')
  await backend.restart()

  expect((await backend.post(makeDirectMessageEvent(accountId, {
    id: 'non-text',
    nonText: true,
  }))).statusCode).toBe(200)
  await waitFor('accepted non-text correction', async () => prisma.outboundAction.findFirst({
    where: { accountId, causeEventKey: 'dm/non-text', state: 'ACCEPTED' },
  }))
  expect((await backend.post(makeDirectMessageEvent(accountId, {
    id: 'invalid',
    text: 'buyer@@example.com',
  }))).statusCode).toBe(200)
  await waitFor('accepted invalid-address correction', async () => prisma.outboundAction.findFirst({
    where: { accountId, causeEventKey: 'dm/invalid', state: 'ACCEPTED' },
  }))
  const valid = makeDirectMessageEvent(accountId, { id: 'valid', text: '  buyer@example.com  ' })
  expect((await backend.post(valid)).statusCode).toBe(200)
  const run = await backend.waitForRunStatus('comment-1', 'COMPLETED')
  expect((await backend.post(valid)).statusCode).toBe(200)

  expect(run.variables).toEqual({ email: 'buyer@example.com' })
  expect(instagram.calls.map(({ request }) => [request.mode, request.text])).toEqual([
    ['PRIVATE_COMMENT_REPLY', 'What is your email address?'],
    ['PUBLIC_COMMENT_REPLY', 'Sent you a DM!'],
    ['DIRECT_MESSAGE', 'Please send a valid email address.'],
    ['DIRECT_MESSAGE', 'Please send a valid email address.'],
    ['DIRECT_MESSAGE', 'Pricing: https://example.com/pricing'],
  ])
})

test('concurrent and repeated pricing comments share one run and receive one reply each', async () => {
  backend = await startTestBackend()
  const { accountId, instagram, prisma } = backend
  const first = makeCommentEvent(accountId)
  const second = makeCommentEvent(accountId, { id: 'comment-2' })
  const deliveries = await Promise.all([backend.post(first), backend.post(second)])
  expect(deliveries.map(response => response.statusCode)).toEqual([200, 200])

  const openRuns = await prisma.automationRun.findMany({ where: { accountId } })
  expect(openRuns).toHaveLength(1)
  const originalId = openRuns[0].triggerKey.slice('comment/'.length)
  const repeatedId = originalId === 'comment-1' ? 'comment-2' : 'comment-1'
  const repeat = originalId === 'comment-1' ? second : first
  const waiting = await backend.waitForRunStatus(originalId, 'WAITING')

  expect((await backend.post(repeat)).statusCode).toBe(200)
  expect((await backend.post(makeCommentEvent(accountId, { id: 'comment-3' }))).statusCode).toBe(200)
  await waitFor('both repeat replies to be accepted', async () => {
    const replies = await prisma.outboundAction.count({
      where: {
        accountId,
        runId: waiting.id,
        causeEventKey: { in: [`comment/${repeatedId}`, 'comment/comment-3'] },
        mode: 'PUBLIC_COMMENT_REPLY',
        state: 'ACCEPTED',
      },
    })
    return replies === 2
  })

  const valid = makeDirectMessageEvent(accountId, { id: 'repeat-email' })
  expect((await backend.post(valid)).statusCode).toBe(200)
  await backend.waitForRunStatus(originalId, 'COMPLETED')
  expect((await backend.post(repeat)).statusCode).toBe(200)

  expect(await prisma.automationRun.count({ where: { accountId } })).toBe(1)
  const sends = instagram.calls.map(({ request }) => [request.mode, request.recipientId, request.text])
  expect(sends).toHaveLength(5)
  expect(sends).toEqual(expect.arrayContaining([
    ['PRIVATE_COMMENT_REPLY', originalId, 'What is your email address?'],
    ['PUBLIC_COMMENT_REPLY', originalId, 'Sent you a DM!'],
    ['PUBLIC_COMMENT_REPLY', repeatedId, 'Check your DMs.'],
    ['PUBLIC_COMMENT_REPLY', 'comment-3', 'Check your DMs.'],
    ['DIRECT_MESSAGE', 'customer-1', 'Pricing: https://example.com/pricing'],
  ]))
})

test('pricing can opt out and open separate runs for distinct comments on the same post', async () => {
  const pricing = config.flows.find(flow => flow.id === 'pricing')!
  backend = await startTestBackend({ flows: [{ ...pricing, reuseActiveRun: false }] })
  const { accountId, instagram, prisma } = backend
  const first = makeCommentEvent(accountId)
  const second = makeCommentEvent(accountId, { id: 'comment-2' })
  const deliveries = await Promise.all([backend.post(first), backend.post(second), backend.post(first)])
  expect(deliveries.map(response => response.statusCode)).toEqual([200, 200, 200])

  await backend.waitForRunStatus('comment-1', 'WAITING')
  await backend.waitForRunStatus('comment-2', 'WAITING')

  expect(await prisma.automationRun.count({ where: { accountId } })).toBe(2)
  const requests = instagram.calls.map(call => call.request)
  const prompts = requests.filter(request => request.mode === 'PRIVATE_COMMENT_REPLY')
  const replies = requests.filter(request => request.mode === 'PUBLIC_COMMENT_REPLY')
  expect(prompts.map(request => request.recipientId).sort()).toEqual(['comment-1', 'comment-2'])
  expect(replies.map(request => request.text)).toEqual(['Sent you a DM!', 'Sent you a DM!'])
})

test('a rejected repeat reply leaves the pricing run waiting for email', async () => {
  backend = await startTestBackend()
  const { accountId, instagram, prisma } = backend
  instagram.respondWith(request => request.recipientId === 'rejected-repeat' ? { status: 'rejected' } : undefined)
  expect((await backend.post(makeCommentEvent(accountId))).statusCode).toBe(200)
  const waiting = await backend.waitForRunStatus('comment-1', 'WAITING')

  const repeat = makeCommentEvent(accountId, { id: 'rejected-repeat' })
  expect((await backend.post(repeat)).statusCode).toBe(200)
  await waitFor('the repeat rejection to be recorded', () => prisma.outboundAction.findFirst({
    where: { accountId, runId: waiting.id, causeEventKey: 'comment/rejected-repeat', state: 'FAILED' },
  }))
  expect(await backend.runByComment('comment-1')).toMatchObject({
    status: 'WAITING',
    cursorStepId: waiting.cursorStepId,
    stepOccurrence: waiting.stepOccurrence,
  })

  expect((await backend.post(makeDirectMessageEvent(accountId))).statusCode).toBe(200)
  await backend.waitForRunStatus('comment-1', 'COMPLETED')
  expect(instagram.calls.filter(({ request }) => request.mode === 'DIRECT_MESSAGE')).toEqual([
    expect.objectContaining({ request: expect.objectContaining({ text: 'Pricing: https://example.com/pricing' }) }),
  ])
})
