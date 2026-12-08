// Prompt for a synthetic Instagram notification and deliver its signed bytes to Fastify.
// From the repository root, use ./cli/comment.sh or ./cli/message.sh with the development stack running.
const { createHmac, randomUUID } = require('node:crypto')
const { createInterface } = require('node:readline')
const { createDatabase } = require('@my/api')
const { config } = require('@my/config')
const { reportEvent } = require('./report-event.cjs')
const { chooseCommentAccount, recentConversations, resolveConversation } = require('./select-account.cjs')

async function main(kind) {
  if (process.env.APP_ENV !== 'development' || process.env.INSTAGRAM_SEND_MODE !== 'simulated') {
    throw new Error('Start the development Compose stack with simulated Instagram sends before using this command.')
  }
  if (kind !== 'comment' && kind !== 'message') {
    throw new Error('Use ./cli/comment.sh or ./cli/message.sh.')
  }

  const backendUrl = `http://127.0.0.1:${process.env.BACKEND_PORT || 3000}`
  const health = await fetch(`${backendUrl}/health`, { signal: AbortSignal.timeout(3000) }).catch(() => null)
  if (!health?.ok) {
    throw new Error('The development backend failed its readiness check. Check its status with ./scripts/deploy/compose.sh ps.')
  }

  const prisma = createDatabase(process.env.DATABASE_URL)
  const input = createInterface({ input: process.stdin, terminal: false, crlfDelay: Infinity })
  const lines = input[Symbol.asyncIterator]()
  const ask = async (label, fallback = '') => {
    process.stderr.write(`${label}${fallback ? ` [${fallback}]` : ''}: `)
    const line = await lines.next()
    if (line.done) throw new Error(`Input ended at “${label}”. Event cancelled.`)
    return line.value.trim() || fallback
  }

  try {
    const accountIds = config.accounts.map(account => account.id)
    if (!accountIds.length) throw new Error('Configure a receiving account in config.ts and restart the backend.')
    const event = kind === 'comment'
      ? await readComment(ask, accountIds)
      : await readMessage(ask, prisma, accountIds)
    const { accountId } = event

    console.log(`Submit ${kind} from ${event.senderId} to ${accountId}: ${JSON.stringify(event.text)}`)
    if (kind === 'comment') console.log(`Post: ${event.postId}`)
    if (event.replyToMid) console.log(`Quoted message: ${event.replyToMid}`)
    if (!/^(y|yes)$/i.test(await ask('Send', 'N'))) {
      console.log('Cancelled.')
      return
    }

    const { eventKey, body } = buildNotification(kind, accountId, event)
    const signature = createHmac('sha256', process.env.INSTAGRAM_APP_SECRET).update(body).digest('hex')
    const response = await fetch(`${backendUrl}/webhooks/instagram`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-hub-signature-256': `sha256=${signature}` },
      body,
      signal: AbortSignal.timeout(10_000),
    })
    console.log(`Webhook HTTP ${response.status}, event ${eventKey}`)
    if (!response.ok) throw new Error('Webhook delivery failed. Check the backend logs.')
    await reportEvent(prisma, { accountId, eventKey })
  } finally {
    input.close()
    await prisma.$disconnect()
  }
}

async function readComment(ask, accountIds) {
  const postId = await ask('Post ID', 'post-1')
  for (;;) {
    const senderId = await ask('Commenter ID', 'alex')
    if (!accountIds.some(id => id !== senderId)) {
      console.error('Choose a commenter other than the receiving account.')
      continue
    }
    const text = await ask('Comment text', 'pricing')
    const comment = {
      kind: 'COMMENT', commentId: randomUUID(), occurredAt: new Date(Math.floor(Date.now() / 1000) * 1000),
      senderId, postId, text,
    }
    return { ...comment, accountId: chooseCommentAccount(accountIds, config.flows, comment) }
  }
}

async function readMessage(ask, prisma, accountIds) {
  const waiting = await recentConversations(prisma, accountIds)
  if (waiting.length) {
    console.log('Recent open conversations:')
    waiting.forEach((run, i) => console.log(`  #${i + 1}  ${JSON.stringify(run.senderId)}  ${run.flowId} on ${run.accountId}`))
  }

  let conversation
  do {
    const answer = await ask('Commenter ID or #conversation', waiting[0]?.senderId || 'alex')
    conversation = await resolveConversation(prisma, accountIds, waiting, answer)
    if (!conversation) console.error('Enter a commenter ID or choose a displayed conversation number.')
  } while (!conversation)
  const { accountId, senderId } = conversation
  const text = await ask('DM text', 'alex@example.com')
  const receipts = await prisma.outboundAction.findMany({
    where: { accountId, run: { senderId }, state: 'ACCEPTED', providerDmMid: { not: null } },
    orderBy: [{ acceptedAt: 'desc' }, { providerDmMid: 'asc' }],
    take: 10,
    select: { stepId: true, providerDmMid: true, run: { select: { flowId: true } } },
  })
  if (receipts.length) {
    console.log('Recent outgoing DMs:')
    receipts.forEach((receipt, i) => console.log(`  #${i + 1}  ${receipt.run.flowId}/${receipt.stepId}  ${receipt.providerDmMid}`))
  }
  for (;;) {
    const quote = await ask('Quote a message ID or #number (Enter for unquoted)')
    if (!/^#\d+$/.test(quote)) return { accountId, senderId, text, replyToMid: quote || undefined }
    const receipt = receipts[Number(quote.slice(1)) - 1]
    if (receipt) return { accountId, senderId, text, replyToMid: receipt.providerDmMid }
    console.error('Choose a displayed number, paste a message ID, or press Enter.')
  }
}

function buildNotification(kind, accountId, { postId, senderId, text, replyToMid, commentId, occurredAt }) {
  const id = commentId ?? randomUUID()
  const timestamp = occurredAt?.getTime() ?? Date.now()
  const entry = { id: accountId, time: Math.floor(timestamp / 1000) }
  if (kind === 'comment') {
    entry.changes = [{
      field: 'comments',
      value: { comment_id: id, from: { id: senderId }, media: { id: postId }, text },
    }]
  } else {
    entry.messaging = [{
      sender: { id: senderId }, recipient: { id: accountId }, timestamp,
      message: { mid: id, text, ...(replyToMid ? { reply_to: { mid: replyToMid } } : {}) },
    }]
  }
  return {
    eventKey: `${kind === 'comment' ? 'comment' : 'dm'}/${id}`,
    body: Buffer.from(JSON.stringify({ object: 'instagram', entry: [entry] })),
  }
}

main(process.argv[2]).catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
