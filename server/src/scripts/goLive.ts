import fs from 'fs';
import path from 'path';
import { config } from '../config.js';
import { connectDb, closeDb } from '../db/index.js';
import { clearDemoRecordsOnly } from '../utils/clearDemo.js';

async function main() {
  await connectDb();
  const result = await clearDemoRecordsOnly();
  await closeDb();

  // Ensure server/.env sets DEMO_MODE=false and SEED_DEMO_DATA=false
  const envPath = path.join(config.serverRoot, '.env');
  let envText = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf-8') : '';
  const upsert = (content: string, key: string, value: string) => {
    const regex = new RegExp(`^${key}=.*$`, 'm');
    if (regex.test(content)) return content.replace(regex, `${key}=${value}`);
    return `${content.trimEnd()}\n${key}=${value}\n`;
  };
  envText = upsert(envText, 'DEMO_MODE', 'false');
  envText = upsert(envText, 'SEED_DEMO_DATA', 'false');
  fs.writeFileSync(envPath, envText.trimStart());

  console.log('[Go-Live] Demo records removed & real-time LIVE mode enabled!');
  console.log(JSON.stringify(result, null, 2));
}

main().catch((err) => {
  console.error('[Go-Live] Failed:', err);
  process.exit(1);
});
