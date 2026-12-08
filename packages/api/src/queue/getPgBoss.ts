import { PgBoss } from "pg-boss";

export function getPgBoss(databaseUrl: string): PgBoss {
  return new PgBoss({
    connectionString: databaseUrl,
    persistQueueStats: true,
  });
}
