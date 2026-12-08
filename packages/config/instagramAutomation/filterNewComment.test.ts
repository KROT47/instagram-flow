import type { InstagramComment } from '@my/api'
import { filterNewComment, wholeWordPattern } from './filterNewComment'

const comment: InstagramComment = {
  accountId: 'shop-ig', postId: 'post-42', commentId: 'comment-1', senderId: 'alex',
  text: 'pricing', occurredAt: new Date(),
}

test.each(['Can you send PRICING?', 'pricing-plan'])('matches the keyword in %s', text => {
  expect(filterNewComment('pricing', { ...comment, postId: 'another-post', text })).toBe(true)
})

test.each(['repricing', 'pricing2', 'pricing_plan'])('rejects partial keywords in %s', text => {
  expect(filterNewComment('pricing', { ...comment, text })).toBe(false)
})

test('scopes rules to the post and account', () => {
  expect(filterNewComment('catalog', comment)).toBe(true)
  expect(filterNewComment('catalog', { ...comment, postId: 'another-post' })).toBe(false)
  expect(filterNewComment('pricing', { ...comment, accountId: 'another-account' })).toBe(false)
})

test('matches literal punctuation and Unicode letters', () => {
  expect(wholeWordPattern('price.list').test('price.list!')).toBe(true)
  expect(wholeWordPattern('price.list').test('priceXlist')).toBe(false)
  expect(wholeWordPattern('café').test('Un CAFÉ?')).toBe(true)
  expect(wholeWordPattern('café').test('caféteria')).toBe(false)
})
