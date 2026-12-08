import type { InstagramComment } from '@my/api'
import { WATCHING_POSTS } from './constants'

const rules = WATCHING_POSTS.map(rule => ({
  ...rule,
  patterns: rule.keywords.map(keyword => keyword.trim()).filter(Boolean).map(wholeWordPattern),
}))

export function filterNewComment(flowId: string, { accountId, postId, text }: InstagramComment): boolean {
  return rules.some(rule => rule.accountId === accountId && rule.flowId === flowId &&
    (rule.postId === '*' || rule.postId === postId) && rule.patterns.some(pattern => pattern.test(text)))
}

export function wholeWordPattern(keyword: string): RegExp {
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const wordCharacter = '[\\p{L}\\p{N}\\p{M}_]'
  return new RegExp(`(?<!${wordCharacter})${escaped}(?!${wordCharacter})`, 'iu')
}
