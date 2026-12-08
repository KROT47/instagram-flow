import { AUTOMATION_QUEUES } from '@my/api'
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
