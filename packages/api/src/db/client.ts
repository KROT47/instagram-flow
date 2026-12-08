import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from './generated/client'

export function createDatabase(databaseUrl: string): PrismaClient {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) })
}
