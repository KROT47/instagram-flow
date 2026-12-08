// Select the receiving account for a CLI comment or DM. The caller supplies configured accounts in order.
// From the repository root, exercise selection with ./cli/comment.sh or ./cli/message.sh.
const openWait = { status: { in: ['RUNNING', 'WAITING'] }, activeWaitId: { not: null } }
const newestRun = [{ startedAt: 'desc' }, { id: 'desc' }]

function chooseCommentAccount(accountIds, flows, comment) {
  const candidates = accountIds.filter(accountId => accountId !== comment.senderId)
  if (candidates.length < 2) return candidates[0]
  return candidates.find(accountId => flows.some(flow => flow.filterNewComment({ ...comment, accountId }))) ?? candidates[0]
}

function recentConversations(prisma, accountIds) {
  return prisma.automationRun.findMany({
    where: { accountId: { in: accountIds }, ...openWait },
    distinct: ['accountId', 'senderId'],
    orderBy: newestRun,
    take: 12,
    select: { accountId: true, senderId: true, flowId: true },
  })
}

async function resolveConversation(prisma, accountIds, recent, answer) {
  if (/^#\d+$/.test(answer)) return recent[Number(answer.slice(1)) - 1] ?? null

  const listed = recent.find(({ senderId }) => senderId === answer)
  if (listed) return listed

  const candidates = accountIds.filter(id => id !== answer)
  if (!candidates.length) return null
  const fallback = { accountId: candidates[0], senderId: answer }
  if (candidates.length === 1) return fallback

  const where = { accountId: { in: candidates }, senderId: answer }
  const select = { accountId: true, senderId: true }
  const waiting = await prisma.automationRun.findFirst({ where: { ...where, ...openWait }, orderBy: newestRun, select })
  if (waiting) return waiting

  const latest = await prisma.instagramEvent.findFirst({
    where, select, orderBy: [{ receivedAt: 'desc' }, { accountId: 'asc' }, { key: 'asc' }],
  })
  return latest ?? fallback
}

module.exports = { chooseCommentAccount, recentConversations, resolveConversation }
