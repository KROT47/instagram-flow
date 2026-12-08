// Check automatic CLI routing when more than one receiving account is configured.
// Run from the repository root: pnpm test:unit --runInBand
const { chooseCommentAccount, resolveConversation } = require('../lib/select-account.cjs')

const shopIds = ['shop-a', 'shop-b']
const comment = { kind: 'COMMENT', postId: 'pricing-post', senderId: 'alex', text: 'pricing' }

test('chooses a matching configured account, breaks ties in config order, and still sends unmatched input', () => {
  const forShopB = { filterNewComment: input => input.accountId === 'shop-b' && input.postId === comment.postId }
  expect(chooseCommentAccount(shopIds, [forShopB], comment)).toBe('shop-b')
  expect(chooseCommentAccount(shopIds, [forShopB, { filterNewComment: () => true }], comment)).toBe('shop-a')
  expect(chooseCommentAccount(shopIds, [forShopB], { ...comment, postId: 'other' })).toBe('shop-a')
})

test('can choose either waiting conversation for the same sender and defaults typed sender to the newest', async () => {
  const recent = [{ senderId: 'alex', accountId: 'shop-b' }, { senderId: 'alex', accountId: 'shop-a' }]
  await expect(resolveConversation({}, shopIds, recent, '#2')).resolves.toEqual(recent[1])
  await expect(resolveConversation({}, shopIds, recent, 'alex')).resolves.toEqual(recent[0])
  await expect(resolveConversation({}, shopIds, recent, '#99')).resolves.toBeNull()
})

test('finds a typed sender outside the displayed waiting list using account-scoped history', async () => {
  const prisma = {
    automationRun: { findFirst: jest.fn().mockResolvedValue(null) },
    instagramEvent: { findFirst: jest.fn().mockResolvedValue({ accountId: 'shop-b', senderId: 'older' }) },
  }
  await expect(resolveConversation(prisma, shopIds, [], 'older')).resolves.toEqual({ accountId: 'shop-b', senderId: 'older' })
  for (const query of [prisma.automationRun.findFirst, prisma.instagramEvent.findFirst]) {
    expect(query).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({
      accountId: { in: shopIds }, senderId: 'older',
    }) }))
  }
})
