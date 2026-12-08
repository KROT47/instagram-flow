import type { AutomationFlow, AutomationStep } from '@my/api'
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
