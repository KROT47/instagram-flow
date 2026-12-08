import { setTimeout } from 'node:timers/promises'

export async function waitFor<T>(
  description: string,
  read: () => Promise<T | false | null | undefined>,
  timeoutMs = 12_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs

  do {
    const value = await read()
    if (value) {
      return value
    }
    await setTimeout(25)
  } while (Date.now() < deadline)

  throw new Error(`Timed out waiting for ${description}`)
}
