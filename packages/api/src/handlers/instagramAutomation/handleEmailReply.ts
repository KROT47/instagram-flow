import { z } from 'zod'

const emailSchema = z.string().trim().pipe(z.email())

export function handleEmailReply(text: string | null | undefined): string | null {
  const result = emailSchema.safeParse(text)
  return result.success ? result.data : null
}
