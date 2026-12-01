import { loadConfig } from '../config/env.ts';
import { PostgresRepository } from './postgres-repository.ts';

async function main() {
  const config = loadConfig();
  if (!config.databaseUrl) {
    throw new Error('DATABASE_URL não configurada.');
  }
  const repo = new PostgresRepository(config.databaseUrl);
  try {
    await repo.migrate();
    console.log('[migrate] Schema 001_init aplicado com sucesso.');
  } finally {
    await repo.close();
  }
}

main().catch((err) => {
  console.error('[migrate] Erro:', err);
  process.exit(1);
});
