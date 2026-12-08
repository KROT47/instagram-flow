// Check which run and public reply the simulator reports for a repeat comment.
// Run from the repository root: pnpm test:unit --runInBand cli/tests/report-event.test.cjs
const { reportEvent } = require('../lib/report-event.cjs')

const comment = { accountId: 'shop', eventKey: 'comment/repeat' }
const repeatReply = {
  runId: 'run-1', stepId: 'repeat-comment-reply', stepOccurrence: 0,
  mode: 'PUBLIC_COMMENT_REPLY', state: 'READY', messageText: 'Check your DMs.',
}

afterEach(() => jest.restoreAllMocks())

test('waits for the repeat comment reply even when its owner is already waiting for email', async () => {
  const log = jest.spyOn(console, 'log').mockImplementation(() => {})
  const { prisma, tx } = repeatCommentDatabase('WAITING')
  tx.outboundAction.findMany.mockResolvedValueOnce([repeatReply]).mockResolvedValue([
    { ...repeatReply, state: 'ACCEPTED', providerPublicReplyId: 'reply-1' },
  ])

  await reportEvent(prisma, comment)

  expect(tx.outboundAction.findMany).toHaveBeenCalledTimes(2)
  expect(log).toHaveBeenCalledWith('Run run-1: pricing → WAITING (email)')
  expect(log).toHaveBeenCalledWith('    Public reply ID: reply-1')
})

test('shows a repeat attached to a paused run on the first read', async () => {
  const log = jest.spyOn(console, 'log').mockImplementation(() => {})
  const { prisma, tx } = repeatCommentDatabase('PAUSED')

  await reportEvent(prisma, comment)

  expect(tx.outboundAction.findMany).toHaveBeenCalledTimes(1)
  expect(log).toHaveBeenCalledWith('Run run-1: pricing → PAUSED (email)')
  expect(log).toHaveBeenCalledWith('  repeat-comment-reply | PUBLIC_COMMENT_REPLY | READY | "Check your DMs."')
})

function repeatCommentDatabase(status) {
  const run = { id: 'run-1', flowId: 'pricing', status, cursorStepId: 'email', actions: [] }
  const tx = {
    instagramEvent: { findUnique: async () => ({ kind: 'COMMENT', key: comment.eventKey, routedAt: new Date() }) },
    automationRun: { findUnique: async ({ where }) => where.accountId_id?.id === run.id ? run : null },
    outboundAction: { findMany: jest.fn().mockResolvedValue([repeatReply]) },
  }
  const prisma = { $transaction: async query => query(tx) }
  return { prisma, tx }
}
