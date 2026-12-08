import { randomUUID } from 'node:crypto'
import { AccountOwnershipConflictError, registerConfiguredAccounts } from '@my/api'
import { makeCommentEvent } from '../instagramEventsMock/makeCommentEvent'
import { startTestBackend, type TestBackend } from '../support/startTestBackend'

jest.setTimeout(30_000)

let backend: TestBackend

afterEach(async () => {
  await backend?.stop()
})

test('registers an account before its first signed comment and preserves the run across restart', async () => {
  backend = await startTestBackend()
  const { accountId, prisma } = backend
  expect((await backend.post(makeCommentEvent(accountId))).statusCode).toBe(200)
  const waiting = await backend.waitForRunStatus('comment-1', 'WAITING')
  await backend.restart()
  expect(await prisma.instagramAccount.count({ where: { id: accountId } })).toBe(1)
  expect(await backend.runByComment('comment-1')).toMatchObject({ id: waiting.id, status: 'WAITING' })
})

test('updates a credential reference for the same owner and rolls back the batch on an ownership conflict', async () => {
  backend = await startTestBackend()
  const { accountId, prisma } = backend
  const account = await prisma.instagramAccount.findUniqueOrThrow({ where: { id: accountId } })
  const updated = { ...account, tokenRef: 'ROTATED_TOKEN' }
  await registerConfiguredAccounts(prisma, [updated])
  const additional = { ...account, id: `additional-${randomUUID()}` }
  await expect(registerConfiguredAccounts(prisma, [additional, { ...account, customerId: 'another-owner' }]))
    .rejects.toBeInstanceOf(AccountOwnershipConflictError)
  expect(await prisma.instagramAccount.findUnique({ where: { id: additional.id } })).toBeNull()
  expect(await prisma.instagramAccount.findUnique({ where: { id: accountId } })).toEqual(updated)
})

test('concurrent registration of one ID gives ownership to exactly one customer', async () => {
  backend = await startTestBackend()
  const { prisma } = backend
  const id = `race-${randomUUID()}`
  const contenders = [
    { id, customerId: 'first', tokenRef: 'FIRST_TOKEN' },
    { id, customerId: 'second', tokenRef: 'SECOND_TOKEN' },
  ]
  const results = await Promise.allSettled(contenders.map(account => registerConfiguredAccounts(prisma, [account])))
  expect(results.filter(result => result.status === 'rejected')).toEqual([
    { status: 'rejected', reason: expect.any(AccountOwnershipConflictError) },
  ])
  const winner = contenders[results.findIndex(result => result.status === 'fulfilled')]
  expect(await prisma.instagramAccount.findUniqueOrThrow({ where: { id } })).toEqual(winner)
})
