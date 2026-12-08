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

test('each action gets five retries and native dead lettering records the exhausted acknowledgment', async () => {
  backend = await startTestBackend()
  const { accountId, instagram, prisma } = backend
  let privateAttempts = 0
  instagram.respondWith(request => {
    if (request.mode === 'PRIVATE_COMMENT_REPLY' && ++privateAttempts === 6) {
      return { status: 'accepted', id: 'accepted-on-last-retry' }
    }
    return { status: 'retryable' }
  })

  expect((await backend.post(makeCommentEvent(accountId))).statusCode).toBe(200)
  const run = await waitFor('accepted comment', () => backend.runByComment('comment-1'))
  const promptRetry = await waitFor('the prompt retry job', async () => {
    const jobs = await jobsForRun(backend, run.id)
    return jobs.find(job => job.name === AUTOMATION_QUEUES.retryAction)
  })
  expect(promptRetry).toMatchObject({ state: 'created', retryLimit: 4, retryBackoff: true })
  expect(promptRetry.firstDelaySeconds).toBeGreaterThan(59)
  expect(promptRetry.firstDelaySeconds).toBeLessThan(61)

  const ackRetry = await waitFor('an independent retry job for the acknowledgment', async () => {
    await expediteRetries(run.id, promptRetry.id)
    const jobs = await jobsForRun(backend, run.id)
    return jobs.find(job => job.name === AUTOMATION_QUEUES.retryAction && job.id !== promptRetry.id)
  })
  expect(ackRetry).toMatchObject({ retryLimit: 4, retryBackoff: true })
  expect(ackRetry.firstDelaySeconds).toBeGreaterThan(59)
  expect(ackRetry.firstDelaySeconds).toBeLessThan(61)
  expect(ackRetry.data.stepOccurrence).not.toBe(promptRetry.data.stepOccurrence)

  await waitFor('an exhausted acknowledgment', async () => {
    await expediteRetries(run.id)
    const current = await backend.runByComment('comment-1')
    return current?.status === 'FAILED'
  })

  const jobs = await jobsForRun(backend, run.id)
  expect(jobs.filter(job => job.name === AUTOMATION_QUEUES.retryAction)).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: promptRetry.id, state: 'completed', retryCount: 4 }),
    expect.objectContaining({ id: ackRetry.id, state: 'failed', retryCount: 4 }),
  ]))
  expect(jobs.filter(job => job.name === AUTOMATION_QUEUES.retryAction)).toHaveLength(2)
  expect(jobs.filter(job => job.name === AUTOMATION_QUEUES.deadLetter)).toEqual([
    expect.objectContaining({ data: expect.objectContaining(ackRetry.data) }),
  ])
  expect(instagram.calls.map(({ request }) => request.mode)).toEqual([
    ...Array(6).fill('PRIVATE_COMMENT_REPLY'),
    ...Array(6).fill('PUBLIC_COMMENT_REPLY'),
  ])
  expect(await prisma.outboundAction.findMany({ where: { accountId, runId: run.id } })).toEqual(expect.arrayContaining([
    expect.objectContaining({ stepId: 'ask', state: 'ACCEPTED', providerDmMid: 'accepted-on-last-retry' }),
    expect.objectContaining({ stepId: 'ack', state: 'FAILED' }),
  ]))
})

test('a reply during an acknowledgment retry buffers once and never repeats the confirmed prompt', async () => {
  backend = await startTestBackend()
  const { accountId, instagram, prisma } = backend
  let acknowledgmentAttempts = 0
  instagram.respondWith(request => {
    if (request.mode === 'PUBLIC_COMMENT_REPLY' && ++acknowledgmentAttempts === 1) {
      return { status: 'retryable' }
    }
    return undefined
  })
  const comment = makeCommentEvent(accountId)
  expect((await backend.post(comment)).statusCode).toBe(200)
  const run = await waitFor('accepted comment', () => backend.runByComment('comment-1'))
  await waitFor('the acknowledgment retry job', async () => {
    const jobs = await jobsForRun(backend, run.id)
    return jobs.find(job => job.name === AUTOMATION_QUEUES.retryAction)
  })

  const reply = makeDirectMessageEvent(accountId, { id: 'buffered' })
  expect((await backend.post(reply)).statusCode).toBe(200)
  expect((await backend.post(reply, comment)).statusCode).toBe(200)
  await backend.waitForRouted('buffered')
  expect(await prisma.dmAssignment.findMany({ where: { accountId, runId: run.id } })).toEqual([
    expect.objectContaining({ eventKey: 'dm/buffered', processedAt: null }),
  ])
  expect(instagram.calls).toHaveLength(2)

  await backend.restart()
  await expediteRetries(run.id)
  await backend.waitForRunStatus('comment-1', 'COMPLETED')

  expect(instagram.calls.map(({ request }) => request.mode)).toEqual([
    'PRIVATE_COMMENT_REPLY', 'PUBLIC_COMMENT_REPLY', 'PUBLIC_COMMENT_REPLY', 'DIRECT_MESSAGE',
  ])
  expect(await prisma.dmAssignment.findMany({ where: { accountId, runId: run.id } })).toEqual([
    expect.objectContaining({ eventKey: 'dm/buffered', processedAt: expect.any(Date) }),
  ])
})

test('a manual retry reports the newer matching run and keeps the original failed', async () => {
  backend = await startTestBackend()
  const { accountId, boss, instagram, prisma } = backend
  instagram.respondWith(() => ({ status: 'retryable' }))

  expect((await backend.post(makeCommentEvent(accountId))).statusCode).toBe(200)
  const original = await waitFor('accepted comment', () => backend.runByComment('comment-1'))
  const action = await waitFor('exhausted prompt action', async () => {
    await expediteRetries(original.id)
    return prisma.outboundAction.findFirst({
      where: { accountId, runId: original.id, state: 'FAILED', failureReason: 'retry-exhausted' },
    })
  })
  const retryJobId = action.retryJobId!
  instagram.respondWith(() => undefined)
  expect((await backend.post(makeCommentEvent(accountId, { id: 'comment-2' }))).statusCode).toBe(200)
  const active = await backend.waitForRunStatus('comment-2', 'WAITING')
  const callCount = instagram.calls.length

  await boss.retry(AUTOMATION_QUEUES.retryAction, retryJobId)
  const retried = await waitFor('manual retry decision', async () => {
    const [job] = await boss.findJobs(AUTOMATION_QUEUES.retryAction, { id: retryJobId })
    return job && (job.state === 'failed' || job.state === 'completed') && job.retryCount > 4 ? job : null
  })

  expect(retried).toMatchObject({ state: 'failed', output: { activeRunId: active.id } })
  expect(await backend.runByComment('comment-1')).toMatchObject({ status: 'FAILED' })
  expect(instagram.calls).toHaveLength(callCount)
})

test('an uncertain send survives restart and redelivery without submitting again', async () => {
  backend = await startTestBackend()
  const { accountId, instagram, prisma } = backend
  instagram.respondWith(() => ({ status: 'uncertain' }))

  const comment = makeCommentEvent(accountId)
  expect((await backend.post(comment)).statusCode).toBe(200)
  const action = await waitFor('uncertain prompt receipt', async () => prisma.outboundAction.findFirst({
    where: { accountId, causeEventKey: 'comment/comment-1', state: 'UNCERTAIN' },
  }))
  await backend.restart()
  expect((await backend.post(comment)).statusCode).toBe(200)

  const replayId = await backend.boss.send(AUTOMATION_QUEUES.run, { accountId, runId: action.runId })
  await waitFor('replayed run job to settle', async () => {
    const jobs = await jobsForRun(backend, action.runId)
    return jobs.some(job => job.id === replayId && job.state === 'completed')
  })
  expect(instagram.calls.map(({ request }) => request.mode)).toEqual(['PRIVATE_COMMENT_REPLY'])
  expect(await prisma.outboundAction.count({ where: { accountId, state: 'UNCERTAIN' } })).toBe(1)
})

test('a retry rechecks the DM window before submitting a follow-up to Instagram', async () => {
  let now = Date.now()
  backend = await startTestBackend({ now: () => new Date(now) })
  const { accountId, instagram, prisma } = backend
  instagram.respondWith(request => request.mode === 'DIRECT_MESSAGE' ? { status: 'retryable' } : undefined)

  expect((await backend.post(makeCommentEvent(accountId, { timestamp: now }))).statusCode).toBe(200)
  const run = await backend.waitForRunStatus('comment-1', 'WAITING')
  now += 5000
  expect((await backend.post(makeDirectMessageEvent(accountId, { timestamp: now }))).statusCode).toBe(200)
  await waitFor('a scheduled follow-up retry', async () => {
    const jobs = await jobsForRun(backend, run.id)
    return jobs.find(job => job.name === AUTOMATION_QUEUES.retryAction)
  })
  now += 25 * 60 * 60 * 1000
  await expediteRetries(run.id)
  await backend.waitForRunStatus('comment-1', 'FAILED')

  expect(instagram.calls.map(({ request }) => request.mode)).toEqual([
    'PRIVATE_COMMENT_REPLY', 'PUBLIC_COMMENT_REPLY', 'DIRECT_MESSAGE',
  ])
  expect(await prisma.outboundAction.findFirst({
    where: { accountId, runId: run.id, stepId: 'link' },
  })).toMatchObject({ state: 'FAILED', providerDmMid: null })
})

async function expediteRetries(runId: string, jobId: string | null = null) {
  await backend.prisma.$executeRaw`
    UPDATE pgboss.job SET start_after = now()
    WHERE name = ${AUTOMATION_QUEUES.retryAction}
      AND data->>'accountId' = ${backend.accountId} AND data->>'runId' = ${runId}
      AND (${jobId}::uuid IS NULL OR id = ${jobId}::uuid)
      AND state::text IN ('created', 'retry') AND start_after > now()
  `
}
