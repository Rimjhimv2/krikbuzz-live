import { loadConfig } from './config.js';
import { createKrikbuzzApp } from './app.js';

async function main() {
  const config = loadConfig();
  const runtime = await createKrikbuzzApp(config);

  runtime.server.listen(config.port, '0.0.0.0', () => {
    console.log(
      `[Krikbuzz Live] listening on :${config.port} (instance=${config.instanceId}, redis=${runtime.broker.isRedisConnected()}, llm=${runtime.llm.getProviderLabel()})`,
    );
  });

  const shutdown = async (signal: string) => {
    console.log(`[Krikbuzz Live] received ${signal}, shutting down...`);
    await runtime.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[Krikbuzz Live] fatal startup error:', err);
  process.exit(1);
});
