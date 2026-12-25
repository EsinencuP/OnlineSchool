import { PrismaPg } from '@prisma/adapter-pg';
import { err, ok } from '@online-school/shared';
import type { Result } from '@online-school/shared';
import type { ClientBase } from 'pg';
import { PrismaClient } from './generated/prisma/client.js';

export { PrismaClient, Prisma } from './generated/prisma/client.js';
export type * from './generated/prisma/models.js';
export type * from './generated/prisma/client.js';
export * from './generated/prisma/enums.js';

export type DatabaseEnvironment = Readonly<{
  DATABASE_URL?: string;
  DIRECT_URL?: string;
  APP_ENV?: string;
}>;

export type DatabaseClientError = {
  code:
    | 'DATABASE_URL_MISSING'
    | 'DATABASE_URL_INVALID'
    | 'DATABASE_ENVIRONMENT_MISMATCH'
    | 'DATABASE_CLIENT_INIT_FAILED';
  variable: 'DATABASE_URL' | 'DIRECT_URL';
};

/** A test environment never opens the working database, and the working one never opens a test base. */
function wrongEnvironment(name: string | undefined, database: string): boolean {
  const testBase = /_(qa|test)(_|$)/.test(database);
  if (name === 'qa' || name === 'test') return !testBase;
  return name === 'production' && testBase;
}

function createClient(
  environment: DatabaseEnvironment,
  variable: DatabaseClientError['variable'],
): Result<PrismaClient, DatabaseClientError> {
  const connectionString = environment[variable];
  if (!connectionString?.trim()) return err({ code: 'DATABASE_URL_MISSING', variable });

  try {
    const url = new URL(connectionString);
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname) {
      return err({ code: 'DATABASE_URL_INVALID', variable });
    }
    if (wrongEnvironment(environment.APP_ENV, decodeURIComponent(url.pathname.slice(1))))
      return err({ code: 'DATABASE_ENVIRONMENT_MISMATCH', variable });
  } catch {
    return err({ code: 'DATABASE_URL_INVALID', variable });
  }

  try {
    const adapter = new PrismaPg({
      connectionString,
      max: variable === 'DIRECT_URL' ? 1 : 10,
      connectionTimeoutMillis: 5_000,
      idleTimeoutMillis: 30_000,
      // Business SQL casts timestamps in the session time zone. The hook is awaited before the
      // connection is handed out, and a failure rejects it, so no query ever runs outside UTC.
      onConnect: async (client: ClientBase) => {
        await client.query("SET TIME ZONE 'UTC'");
      },
    });
    return ok(new PrismaClient({ adapter }));
  } catch {
    // Do not expose driver errors: they may contain connection credentials.
    return err({ code: 'DATABASE_CLIENT_INIT_FAILED', variable });
  }
}

export function createPoolClient(
  environment: DatabaseEnvironment = process.env,
): Result<PrismaClient, DatabaseClientError> {
  return createClient(environment, 'DATABASE_URL');
}

export function createDirectClient(
  environment: DatabaseEnvironment = process.env,
): Result<PrismaClient, DatabaseClientError> {
  return createClient(environment, 'DIRECT_URL');
}
