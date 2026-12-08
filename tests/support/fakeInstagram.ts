import { randomUUID } from 'node:crypto'
import type { InstagramClient } from '@my/api'

type InstagramRequest = Parameters<InstagramClient['send']>[0]
type InstagramResult = Awaited<ReturnType<InstagramClient['send']>>
type ResponseHandler = (request: InstagramRequest) => InstagramResult | undefined | Promise<InstagramResult | undefined>

export function createFakeInstagram() {
  const calls: { request: InstagramRequest; result?: InstagramResult }[] = []
  let respond: ResponseHandler | undefined

  return {
    calls,
    respondWith(handler: ResponseHandler) {
      respond = handler
    },
    async send(request: InstagramRequest): Promise<InstagramResult> {
      const call: typeof calls[number] = { request }
      calls.push(call)
      const result = await respond?.(request) ?? { status: 'accepted', id: `fake-${randomUUID()}` }
      call.result = result
      return result
    },
  }
}
