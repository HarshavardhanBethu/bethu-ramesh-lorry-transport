import { config } from './config.js';
import { connectDb, closeDb } from './db/index.js';
import { initializeDatabase } from './db/init.js';
import { createApp } from './app.js';

async function start() {
  await connectDb();
  await initializeDatabase();

  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log(`[API] Bethu Ramesh Lorry Transport server listening on http://localhost:${config.port}`);
    console.log(`[API] Storage driver: ${config.storageDriver} | Env: ${config.nodeEnv}`);
  });

  const shutdown = async () => {
    console.log('\n[API] Shutting down gracefully...');
    server.close(async () => {
      await closeDb();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch((err) => {
  console.error('[API] Failed to start server:', err);
  process.exit(1);
});
