import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const serverRoot = path.resolve(__dirname, '..');

dotenv.config({ path: path.join(serverRoot, '.env') });

const isProd = process.env.NODE_ENV === 'production';

if (isProd && (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32)) {
  throw new Error('FATAL: JWT_SECRET must be set to at least 32 characters in production.');
}

export const config = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd,
  port: Number(process.env.PORT || 5000),
  corsOrigins: (process.env.CORS_ORIGIN || 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  jwtSecret: process.env.JWT_SECRET || 'brlt-local-dev-secret-change-in-production-9f8a7c6e5d',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '12h',
  databaseUrl: process.env.DATABASE_URL?.trim() || '',
  pgSsl: process.env.PGSSL === 'true',
  pgliteDir: process.env.PGLITE_DIR || path.join(serverRoot, 'data', 'pgdata'),
  seedDemoData: process.env.SEED_DEMO_DATA !== 'false',
  demoMode: process.env.DEMO_MODE === 'true',
  demoPasswords: {
    owner: process.env.DEMO_OWNER_PASSWORD || 'Owner@2139',
    driver1: process.env.DEMO_DRIVER1_PASSWORD || 'Driver1@2139',
    driver2: process.env.DEMO_DRIVER2_PASSWORD || 'Driver2@2889',
  },
  storageDriver:
    process.env.STORAGE_DRIVER === 's3' ||
    (process.env.S3_BUCKET && process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY)
      ? ('s3' as const)
      : ('local' as const),
  privateUploadsDir: path.resolve(
    serverRoot,
    process.env.PRIVATE_UPLOADS_DIR || './private_uploads'
  ),
  s3: {
    bucket: process.env.S3_BUCKET || '',
    region: process.env.S3_REGION || 'ap-south-1',
    endpoint: process.env.S3_ENDPOINT || undefined,
    accessKeyId: process.env.AWS_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || '',
  },
  maxUploadBytes: Number(process.env.MAX_UPLOAD_SIZE_MB || 10) * 1024 * 1024,
  serverRoot,
};
