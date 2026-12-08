import { watchingPosts } from './constants'
import type { InstagramComment } from '@my/api'

function wholeWordPattern(keyword: string): RegExp {
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`\\b${escaped}\\b`, 'i')
}

const rulesWithPatterns = watchingPosts.map(rule => ({
  ...rule,
  patterns: rule.keywords.map(keyword => keyword.trim()).filter(Boolean).map(wholeWordPattern),
}))
const rulesByPost = Map.groupBy(rulesWithPatterns, rule => rule.postId)

export function filterNewComment(flowId: string, comment: InstagramComment): boolean {
  const rules = [
    ...(rulesByPost.get(comment.postId) ?? []),
    ...(rulesByPost.get('*') ?? []),
  ]
  return rules.some(rule =>
    rule.accountId === comment.accountId &&
    rule.flowId === flowId &&
    rule.patterns.some(pattern => pattern.test(comment.text))
  )
}
