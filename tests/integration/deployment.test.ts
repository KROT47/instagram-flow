import { AUTOMATION_QUEUES, type AutomationFlow, type AutomationStep } from '@my/api'
import { config } from '@my/config'
import { makeCommentEvent } from '../instagramEventsMock/makeCommentEvent'
import { makeDirectMessageEvent } from '../instagramEventsMock/makeDirectMessageEvent'
import { startTestBackend, type TestBackend } from '../support/startTestBackend'
import { waitFor } from '../support/waitFor'

const pricing = config.flows.find(flow => flow.id === 'pricing')!
const followUp = { id: 'thanks', kind: 'directMessage', text: 'Thanks for your interest!' } as const

jest.setTimeout(30_000)

let backend: TestBackend

afterEach(async () => {
  await backend?.stop()
})

test('a waiting run sees the latest link and remaining step order after a deployment', async () => {
  backend = await startTestBackend({ flows: [{ ...pricing, steps: [...pricing.steps, followUp] }] })
  const { accountId, instagram, prisma } = backend
  expect((await backend.post(makeCommentEvent(accountId))).statusCode).toBe(200)
  const waiting = await backend.waitForRunStatus('comment-1', 'WAITING')

  const newLink = { id: 'link', kind: 'directMessage', text: 'New pricing: https://example.com/current' } as const
  const retainedSteps = pricing.steps.filter(step => step.id !== 'link')
  await backend.restart([{ ...pricing, steps: [...retainedSteps, followUp, newLink] }])
  const event = makeDirectMessageEvent(accountId)
  expect((await backend.post(event)).statusCode).toBe(200)
  const completed = await backend.waitForRunStatus('comment-1', 'COMPLETED')
  expect((await backend.post(event)).statusCode).toBe(200)

  expect(completed).toMatchObject({ id: waiting.id, completedStepIds: ['ask', 'ack', 'email', 'thanks', 'link'] })
  expect(instagram.calls.map(({ request }) => request.text)).toEqual([
    'What is your email address?',
    'Sent you a DM!',
    'Thanks for your interest!',
    'New pricing: https://example.com/current',
  ])
  const actions = await prisma.outboundAction.findMany({ where: { accountId, runId: waiting.id } })
  expect(actions.map(action => action.stepId).sort()).toEqual(['ack', 'ask', 'link', 'thanks'])
  expect(actions.every(action => action.state === 'ACCEPTED')).toBe(true)
})

test('restoring a removed flow resumes its original wait across deployments', async () => {
  backend = await startTestBackend({ flows: [pricing] })
  const { accountId, instagram, prisma } = backend
  const quotingCustomer = { id: 'quoted-comment', senderId: 'quoting-customer' }
  expect((await backend.post(makeCommentEvent(accountId), makeCommentEvent(accountId, quotingCustomer))).statusCode).toBe(200)
  const waiting = await backend.waitForRunStatus('comment-1', 'WAITING')
  const quotedWaiting = await backend.waitForRunStatus(quotingCustomer.id, 'WAITING')
  const openingActions = () => prisma.outboundAction.findMany({
    where: { accountId, stepId: { in: ['ask', 'ack'] } },
    orderBy: [{ runId: 'asc' }, { stepOccurrence: 'asc' }],
  })
  const originalActions = await openingActions()
  const prompt = originalActions.find(action => action.runId === quotedWaiting.id && action.stepId === 'ask')!

  await backend.restart([])
  const paused = await backend.waitForRunStatus('comment-1', 'PAUSED')
  const quotedPaused = await backend.waitForRunStatus(quotingCustomer.id, 'PAUSED')
  expect(paused).toMatchObject({ pauseReason: 'flow-removed', pausedAt: expect.any(Date) })
  expect(quotedPaused).toMatchObject({ pauseReason: 'flow-removed', pausedAt: expect.any(Date) })

  await backend.restart([])
  expect(await backend.runByComment('comment-1')).toEqual(paused)
  await backend.restart([{ ...pricing, steps: [{ id: 'email', kind: 'publicReply', text: 'An incompatible step.' }] }])
  expect(await backend.runByComment('comment-1')).toEqual(paused)
  expect(await backend.runByComment(quotingCustomer.id)).toEqual(quotedPaused)

  const eventKey = 'dm/quoted-while-flow-removed'
  const quotedReply = makeDirectMessageEvent(accountId, {
    id: 'quoted-while-flow-removed',
    senderId: quotingCustomer.senderId,
    replyToMid: prompt.providerDmMid!,
    text: 'quoted@example.com',
  })
  expect((await backend.post(quotedReply)).statusCode).toBe(200)
  await backend.waitForRouted('quoted-while-flow-removed')
  const originalAssignment = await prisma.dmAssignment.findFirstOrThrow({ where: { accountId, eventKey } })
  expect(originalAssignment).toMatchObject({ runId: quotedWaiting.id, waitId: quotedWaiting.activeWaitId, processedAt: null })

  await backend.restart([pricing])
  const restored = await backend.waitForRunStatus('comment-1', 'WAITING')
  expect(restored).toEqual(waiting)
  const quotedCompleted = await backend.waitForRunStatus(quotingCustomer.id, 'COMPLETED')
  expect(quotedCompleted).toMatchObject({
    id: quotedWaiting.id,
    variables: { email: 'quoted@example.com' },
    pauseReason: null,
    pausedAt: null,
  })
  expect(await prisma.dmAssignment.findFirstOrThrow({ where: { accountId, eventKey } })).toEqual({
    ...originalAssignment,
    processedAt: expect.any(Date),
  })

  expect((await backend.post(makeDirectMessageEvent(accountId))).statusCode).toBe(200)
  const completed = await backend.waitForRunStatus('comment-1', 'COMPLETED')
  expect(completed).toMatchObject({
    id: waiting.id,
    completedStepIds: ['ask', 'ack', 'email', 'link'],
    variables: { email: 'buyer@example.com' },
  })
  expect(await openingActions()).toEqual(originalActions)
  expect(instagram.calls).toHaveLength(6)
  expect(instagram.calls.slice(-2).map(({ request }) => request.text)).toEqual([
    'Pricing: https://example.com/pricing',
    'Pricing: https://example.com/pricing',
  ])
})

test('restoring a removed flow retries an action whose job completed during the pause', async () => {
  backend = await startTestBackend({ flows: [pricing] })
  const { accountId, instagram, prisma } = backend
  instagram.respondWith(request => request.mode === 'DIRECT_MESSAGE' ? { status: 'retryable' } : undefined)
  expect((await backend.post(makeCommentEvent(accountId))).statusCode).toBe(200)
  const waiting = await backend.waitForRunStatus('comment-1', 'WAITING')
  const linkAction = { accountId, runId: waiting.id, stepId: 'link' }
  expect((await backend.post(makeDirectMessageEvent(accountId))).statusCode).toBe(200)
  const pending = await waitFor('a scheduled link retry', () => prisma.outboundAction.findFirst({
    where: { ...linkAction, state: 'READY', retryJobId: { not: null } },
  }))
  const retryJobId = pending.retryJobId!

  await backend.restart([])
  const paused = await backend.waitForRunStatus('comment-1', 'PAUSED')
  expect(paused).toMatchObject({ pauseReason: 'flow-removed', cursorStepId: 'link', stepOccurrence: pending.stepOccurrence })
  expect(await prisma.$executeRaw`
    UPDATE pgboss.job SET start_after = now()
    WHERE name = ${AUTOMATION_QUEUES.retryAction} AND id = ${retryJobId}::uuid
      AND data->>'accountId' = ${accountId} AND state = 'created'
  `).toBe(1)
  await waitFor('the original retry job to finish during the pause', async () => {
    const [job] = await backend.boss.findJobs(AUTOMATION_QUEUES.retryAction, { id: retryJobId })
    return job?.state === 'completed'
  })
  expect(await prisma.outboundAction.findFirstOrThrow({ where: linkAction })).toEqual(pending)
  expect(instagram.calls).toHaveLength(3)

  instagram.respondWith(() => undefined)
  const updatedPricing = {
    ...pricing,
    steps: pricing.steps.map(step => step.id === 'link' && step.kind === 'directMessage'
      ? { ...step, text: 'New pricing: https://example.com/current' }
      : step),
  }
  await backend.restart([updatedPricing])
  await backend.waitForRunStatus('comment-1', 'COMPLETED')

  const recovered = await prisma.outboundAction.findMany({ where: linkAction })
  expect(recovered).toEqual([expect.objectContaining({
    state: 'ACCEPTED',
    stepOccurrence: pending.stepOccurrence,
    causeEventKey: pending.causeEventKey,
    messageText: 'Pricing: https://example.com/pricing',
  })])
  expect(recovered[0].retryJobId).not.toBe(retryJobId)
  expect(await backend.boss.findJobs(AUTOMATION_QUEUES.retryAction, { id: recovered[0].retryJobId! })).toEqual([
    expect.objectContaining({ retryLimit: 4 }),
  ])
  expect(instagram.calls.map(({ request }) => request.text)).toEqual([
    'What is your email address?',
    'Sent you a DM!',
    'Pricing: https://example.com/pricing',
    'Pricing: https://example.com/pricing',
  ])
})

test('removing a wait pauses across restarts and concurrent explicit resumes continue once', async () => {
  backend = await startTestBackend()
  const { accountId, instagram, prisma } = backend
  expect((await backend.post(makeCommentEvent(accountId))).statusCode).toBe(200)
  const waiting = await backend.waitForRunStatus('comment-1', 'WAITING')
  const prompt = await prisma.outboundAction.findFirstOrThrow({
    where: { accountId, runId: waiting.id, stepId: 'ask' },
  })
  const nextPricing: AutomationFlow = {
    ...pricing,
    steps: pricing.steps.flatMap<AutomationStep>(step => {
      if (step.kind === 'waitForEmail') {
        return [
          { id: 'before-replacement', kind: 'publicReply', text: 'Do not send this earlier step.' },
          { ...step, id: 'replacement-email' },
        ]
      }
      return [step.kind === 'privateReply' ? { ...step, replyFor: 'replacement-email' } : step]
    }),
  }

  await backend.restart([nextPricing])
  const paused = await backend.waitForRunStatus('comment-1', 'PAUSED')
  expect(paused).toMatchObject({
    id: waiting.id,
    cursorStepId: waiting.cursorStepId,
    activeWaitId: waiting.activeWaitId,
    stepOccurrence: waiting.stepOccurrence,
    pausedAt: expect.any(Date),
  })
  await backend.restart([nextPricing])
  expect(await backend.automation.listPausedRuns(accountId)).toEqual([
    expect.objectContaining({ id: waiting.id, stepOccurrence: waiting.stepOccurrence }),
  ])

  const repeat = makeCommentEvent(accountId, { id: 'repeat-while-paused' })
  expect((await backend.post(repeat)).statusCode).toBe(200)
  expect((await backend.post(repeat)).statusCode).toBe(200)
  expect(await prisma.automationRun.count({ where: { accountId } })).toBe(1)
  expect(await prisma.outboundAction.findMany({
    where: { accountId, causeEventKey: 'comment/repeat-while-paused' },
  })).toEqual([expect.objectContaining({ runId: paused.id, state: 'READY' })])

  expect((await backend.post(makeDirectMessageEvent(accountId, { id: 'plain-while-paused' }))).statusCode).toBe(200)
  await backend.waitForRouted('plain-while-paused')
  expect((await backend.post(makeDirectMessageEvent(accountId, {
    id: 'quoted-while-paused',
    replyToMid: prompt.providerDmMid!,
  }))).statusCode).toBe(200)
  await backend.waitForRouted('quoted-while-paused')

  expect(await prisma.dmAssignment.findMany({ where: { accountId } })).toEqual([
    expect.objectContaining({ eventKey: 'dm/quoted-while-paused', runId: paused.id, processedAt: null }),
  ])
  expect(await backend.runByComment('comment-1')).toMatchObject({ status: 'PAUSED' })
  expect(instagram.calls).toHaveLength(2)

  const resume = {
    accountId,
    runId: waiting.id,
    occurrence: waiting.stepOccurrence,
    expectedCursorStepId: waiting.cursorStepId!,
    stepId: 'replacement-email',
  }
  const outcomes = await Promise.all([
    backend.automation.resumePausedRun(resume),
    backend.automation.resumePausedRun(resume),
  ])
  expect(outcomes.sort()).toEqual([false, true])
  const completed = await backend.waitForRunStatus('comment-1', 'COMPLETED')
  await waitFor('deferred public reply to be accepted', () => prisma.outboundAction.findFirst({
    where: { accountId, runId: waiting.id, causeEventKey: 'comment/repeat-while-paused', state: 'ACCEPTED' },
  }))

  expect(completed).toMatchObject({
    completedStepIds: ['ask', 'ack', 'replacement-email', 'link'],
    skippedStepIds: ['before-replacement'],
    variables: { email: 'buyer@example.com' },
  })
  const requests = instagram.calls.map(call => call.request)
  const flowRequests = requests.filter(request => request.recipientId !== 'repeat-while-paused')
  const repeatReplies = requests.filter(request => request.recipientId === 'repeat-while-paused')
  expect(flowRequests.map(request => request.text)).toEqual([
    'What is your email address?',
    'Sent you a DM!',
    'Pricing: https://example.com/pricing',
  ])
  expect(repeatReplies.map(request => [request.mode, request.text])).toEqual([['PUBLIC_COMMENT_REPLY', 'Check your DMs.']])
  expect(await prisma.outboundAction.count({ where: {
    accountId, runId: waiting.id, stepId: 'ask', providerDmMid: prompt.providerDmMid,
  } })).toBe(1)
})
