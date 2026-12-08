import { randomUUID } from 'node:crypto'
import type { InstagramClient } from './requestInstagram'

export function createSimulatedInstagramClient(): InstagramClient {
  return {
    async send() {
      return { status: 'accepted', id: `simulated-${randomUUID()}` }
    },
  }
}
