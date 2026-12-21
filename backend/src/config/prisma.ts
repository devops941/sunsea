import { AsyncLocalStorage } from 'async_hooks';
import { PrismaClient } from '@prisma/client';

export interface RestoreContext {
  restoreId: string;
  schemaName: string;
}

export const restoreContextStorage = new AsyncLocalStorage<RestoreContext | null>();

export const livePrisma = new PrismaClient({
  transactionOptions: {
    maxWait: 10000,
    timeout: 30000,
  },
});

const MAX_SCHEMA_CLIENTS = 6;
const schemaClients = new Map<string, PrismaClient>();

function buildSchemaDatabaseUrl(schemaName: string): string {
  const rawUrl = process.env.DATABASE_URL;
  if (!rawUrl) {
    throw new Error('DATABASE_URL is not defined');
  }
  const url = new URL(rawUrl);
  url.searchParams.set('schema', schemaName);
  return url.toString();
}

export function getSchemaPrisma(schemaName: string): PrismaClient {
  const existing = schemaClients.get(schemaName);
  if (existing) {
    // Refresh LRU order
    schemaClients.delete(schemaName);
    schemaClients.set(schemaName, existing);
    return existing;
  }

  if (schemaClients.size >= MAX_SCHEMA_CLIENTS) {
    const oldestKey = schemaClients.keys().next().value;
    if (oldestKey) {
      const oldestClient = schemaClients.get(oldestKey);
      schemaClients.delete(oldestKey);
      oldestClient?.$disconnect().catch(() => {});
    }
  }

  const client = new PrismaClient({
    datasources: {
      db: {
        url: buildSchemaDatabaseUrl(schemaName),
      },
    },
    transactionOptions: {
      maxWait: 10000,
      timeout: 30000,
    },
  });

  schemaClients.set(schemaName, client);
  return client;
}

export async function dropSchemaPrisma(schemaName: string): Promise<void> {
  const existing = schemaClients.get(schemaName);
  if (existing) {
    schemaClients.delete(schemaName);
    await existing.$disconnect().catch(() => {});
  }
}

export function getRestoreContext(): RestoreContext | null {
  return restoreContextStorage.getStore() ?? null;
}

export function isRestoreContext(): boolean {
  return Boolean(restoreContextStorage.getStore());
}

export function runWithRestoreSchema<T>(ctx: RestoreContext, fn: () => T): T {
  return restoreContextStorage.run(ctx, fn);
}

function getActivePrisma(): PrismaClient {
  const ctx = restoreContextStorage.getStore();
  if (ctx?.schemaName) {
    return getSchemaPrisma(ctx.schemaName);
  }
  return livePrisma;
}

export const prisma: PrismaClient = new Proxy(livePrisma, {
  get(_target, prop) {
    const client = getActivePrisma();
    const value = Reflect.get(client, prop, client);
    if (typeof value === 'function') {
      return value.bind(client);
    }
    return value;
  },
});
