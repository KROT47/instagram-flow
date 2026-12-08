import { z } from 'zod'

const environmentSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(?:ql)?$/ }),
  INSTAGRAM_APP_SECRET: z.string().min(1),
  INSTAGRAM_VERIFY_TOKEN: z.string().min(1),
  INSTAGRAM_GRAPH_VERSION: z.string().regex(/^v\d+\.\d+$/).default('v26.0'),
  BACKEND_PORT: z.coerce.number().int().min(1).max(65535).default(3000),
})

export function readEnvironment(env: NodeJS.ProcessEnv = process.env) {
  const result = environmentSchema.safeParse(env)

  if (!result.success) {
    const invalidFields = result.error.issues.map(issue => issue.path.join('.')).join(', ')
    throw new Error(`Invalid environment settings: ${invalidFields}`)
  }

  return result.data
}
