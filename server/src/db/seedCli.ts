import { connectDb, closeDb } from './index.js';
import { initializeDatabase } from './init.js';
import { seedDemoDataIfEmpty } from './seed.js';

async function main() {
  await connectDb();
  await initializeDatabase();
  if (process.argv.includes('--force')) {
    await seedDemoDataIfEmpty(true);
  }
  await closeDb();
  console.log('[Seed CLI] Complete.');
}

main().catch((err) => {
  console.error('[Seed CLI] Failed:', err);
  process.exit(1);
});
