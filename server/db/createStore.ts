import type { AppConfig } from '../config.js';
import type { MatchStore } from './store.js';
import { PostgresStore } from './postgresStore.js';
import { SqliteStore } from './sqliteStore.js';

export async function createStore(config: AppConfig): Promise<{ store: MatchStore; driver: 'postgres' | 'sqlite' }> {
  if (config.databaseUrl) {
    const store = new PostgresStore(config.databaseUrl);
    await store.init();
    return { store, driver: 'postgres' };
  }
  const store = new SqliteStore(config.sqlitePath);
  await store.init();
  return { store, driver: 'sqlite' };
}
