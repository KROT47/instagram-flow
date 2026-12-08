import { config } from '@my/config'
import { makeCommentEvent } from '../instagramEventsMock/makeCommentEvent'
import { makeDirectMessageEvent } from '../instagramEventsMock/makeDirectMessageEvent'
import { startTestBackend, type TestBackend } from '../support/startTestBackend'

jest.setTimeout(30_000)

let backend: TestBackend

afterEach(async () => {
  await backend?.stop()
})

test('an overlapping post-specific catalog flow wins once and keeps its original choice on redelivery', async () => {
  backend = await startTestBackend()
  const { accountId, instagram, prisma } = backend
  const comment = makeCommentEvent(accountId, { postId: 'post-42' })
  const deliveries = await Promise.all([backend.post(comment), backend.post(comment)])
  expect(deliveries.map(response => response.statusCode)).toEqual([200, 200])

  const catalog = await backend.waitForRunStatus('comment-1', 'COMPLETED')
  expect(catalog.flowId).toBe('catalog')
  expect(catalog.completedStepIds).toEqual(['catalog-link'])
  expect(instagram.calls.map(({ request }) => [request.mode, request.text])).toEqual([
    ['PRIVATE_COMMENT_REPLY', 'Catalog: https://example.com/catalog'],
  ])

  await backend.restart([...config.flows].reverse())
  expect((await backend.post(comment)).statusCode).toBe(200)
  expect((await backend.post(makeCommentEvent(accountId, {
    id: 'fresh-comment',
    postId: 'post-42',
    senderId: 'other-customer',
  }))).statusCode).toBe(200)
  const pricing = await backend.waitForRunStatus('fresh-comment', 'WAITING')

  expect(pricing.flowId).toBe('pricing')
  expect(await backend.runByComment('comment-1')).toMatchObject({ id: catalog.id, flowId: 'catalog' })
  expect(await prisma.automationRun.count({ where: { accountId } })).toBe(2)
  expect(instagram.calls).toHaveLength(3)

  expect((await backend.post(makeDirectMessageEvent(accountId))).statusCode).toBe(200)
  await backend.waitForRouted('message-1')
  expect(await prisma.dmAssignment.count({ where: { accountId, eventKey: 'dm/message-1' } })).toBe(0)
  expect(instagram.calls).toHaveLength(3)
})
