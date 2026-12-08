import { automationStepSchema, stableIdSchema } from '@my/api'
import type { AutomationFlow } from '@my/api'
import { z } from 'zod'

export function validateConfig(flows: AutomationFlow[]): void {
  const flowIds = new Set<string>()

  for (const flow of flows) {
    if (!stableIdSchema.safeParse(flow.id).success || typeof flow.filterNewComment !== 'function') {
      throw new Error('Every automation flow requires a stable ID and comment filter')
    }
    if (flowIds.has(flow.id)) {
      throw new Error(`Duplicate flow ID: ${flow.id}`)
    }
    if (flow.reuseActiveRun !== undefined && typeof flow.reuseActiveRun !== 'boolean') {
      throw new Error(`Invalid reuseActiveRun for ${flow.id}: expected a boolean`)
    }
    flowIds.add(flow.id)

    const parsed = z.array(automationStepSchema).min(1).safeParse(flow.steps)
    if (!parsed.success) {
      throw new Error(`Invalid steps for ${flow.id}: ${z.prettifyError(parsed.error)}`)
    }

    const steps = parsed.data
    const stepIds = new Set<string>()
    let hasPrivateReply = false
    let hasEarlierWait = false

    for (const [index, step] of steps.entries()) {
      const location = `${flow.id}/${step.id}`
      if (stepIds.has(step.id)) {
        throw new Error(`Duplicate step ID: ${location}`)
      }
      stepIds.add(step.id)
      validateLinks(step.kind === 'waitForEmail' ? step.invalidText : step.text, location)

      if (step.kind === 'privateReply') {
        if (hasPrivateReply) {
          throw new Error(`${flow.id} can send only one private reply per comment`)
        }

        if (step.replyFor) {
          const nextWait = steps.slice(index + 1).find(candidate => candidate.kind === 'waitForEmail')
          if (nextWait?.id !== step.replyFor) {
            throw new Error(`${location} must target the next email wait`)
          }
        }

        hasPrivateReply = true
      }

      if (step.kind === 'directMessage' && !hasEarlierWait) {
        throw new Error(`${location} requires an earlier wait before sending a follow-up DM`)
      }

      hasEarlierWait ||= step.kind === 'waitForEmail'
    }
  }
}

function validateLinks(text: string, location: string): void {
  for (const [link] of text.matchAll(/\b[a-z][\w+.-]*:\/\/[^\s<>]*/gi)) {
    const url = URL.parse(link.replace(/[),.;!?]+$/, ''))
    if (!url || !['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
      throw new Error(`Invalid URL in ${location}`)
    }
  }
}
