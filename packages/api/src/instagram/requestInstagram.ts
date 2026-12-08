import { z } from 'zod'
import { replyToComment } from './replyToComment'
import { sendDirectMessage } from './sendDirectMessage'
import { sendPrivateReply } from './sendPrivateReply'

interface InstagramSend {
  accountId: string
  tokenRef: string
  mode: 'PRIVATE_COMMENT_REPLY' | 'PUBLIC_COMMENT_REPLY' | 'DIRECT_MESSAGE'
  recipientId: string
  text: string
}

type InstagramOutcome = { status: 'accepted'; id: string } | { status: 'retryable' | 'rejected' | 'uncertain' }

export interface InstagramClient {
  send(input: InstagramSend): Promise<InstagramOutcome>
}

interface InstagramClientOptions {
  version: string
  resolveToken: (tokenRef: string) => string | undefined
  fetch?: typeof fetch
}

const graphError = z.object({ error: z.object({
  code: z.number().optional(),
  is_transient: z.boolean().optional(),
}) })
const rateLimitCodes = new Set([4, 17, 32, 613])

export function createInstagramClient({ version, resolveToken, fetch: request = fetch }: InstagramClientOptions): InstagramClient {
  return {
    async send(input) {
      const token = resolveToken(input.tokenRef)

      if (!token) {
        return { status: 'rejected' }
      }

      const { path, body, receiptField } = sendRequest(input)
      const url = `https://graph.facebook.com/${version}/${path}`

      try {
        const response = await request(url, {
          method: 'POST',
          headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(10_000),
          redirect: 'error',
        })
        const result: unknown = await response.json().catch(() => undefined)

        if (response.ok) {
          const receipt = z.object({ [receiptField]: z.string().min(1) }).safeParse(result)
          return receipt.success ? { status: 'accepted', id: receipt.data[receiptField] } : { status: 'uncertain' }
        }

        const providerError = graphError.safeParse(result)

        if (response.status === 429) {
          return { status: 'retryable' }
        }

        if (response.status === 408 || response.status >= 500 || !providerError.success) {
          return { status: 'uncertain' }
        }

        const { code, is_transient } = providerError.data.error
        return { status: is_transient || rateLimitCodes.has(code ?? 0) ? 'retryable' : 'rejected' }
      } catch {
        return { status: 'uncertain' }
      }
    },
  }
}

function sendRequest({ mode, accountId, recipientId, text }: InstagramSend) {
  switch (mode) {
    case 'PRIVATE_COMMENT_REPLY':
      return sendPrivateReply(accountId, recipientId, text)
    case 'PUBLIC_COMMENT_REPLY':
      return replyToComment(recipientId, text)
    case 'DIRECT_MESSAGE':
      return sendDirectMessage(accountId, recipientId, text)
  }
}
