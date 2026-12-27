import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { config } from '../config.js';
import { Readable } from 'stream';

export const ALLOWED_MIME_TYPES: Record<string, string[]> = {
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
  'application/pdf': ['.pdf'],
};

let s3Client: S3Client | null = null;

function getS3Client(): S3Client {
  if (!s3Client) {
    s3Client = new S3Client({
      region: config.s3.region,
      endpoint: config.s3.endpoint,
      credentials: {
        accessKeyId: config.s3.accessKeyId,
        secretAccessKey: config.s3.secretAccessKey,
      },
      forcePathStyle: Boolean(config.s3.endpoint),
    });
  }
  return s3Client;
}

export function validateMagicBytes(buffer: Buffer, mimeType: string): boolean {
  if (buffer.length < 4) return false;
  if (mimeType === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  if (mimeType === 'application/pdf') {
    return buffer.subarray(0, 4).toString('ascii') === '%PDF';
  }
  if (mimeType === 'image/webp') {
    return (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

export function sanitizeOriginalFilename(name: string): string {
  const base = path.basename(name || 'file');
  return base.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 180) || 'file';
}

export function ensurePrivateUploadDir(): void {
  if (config.storageDriver === 'local') {
    fs.mkdirSync(config.privateUploadsDir, { recursive: true });
  }
}

export interface StoredFileMeta {
  storageKey: string;
  storageDriver: 'local' | 's3';
  sha256: string;
  sizeBytes: number;
}

function safeLocalPath(storageKey: string): string {
  const normalized = path.basename(storageKey);
  const fullPath = path.resolve(config.privateUploadsDir, normalized);
  if (!fullPath.startsWith(path.resolve(config.privateUploadsDir) + path.sep)) {
    throw new Error('Invalid storage key');
  }
  return fullPath;
}

export async function putPrivateFile(
  buffer: Buffer,
  mimeType: string,
  originalFilename: string,
  prefix = 'rcp'
): Promise<StoredFileMeta> {
  const exts = ALLOWED_MIME_TYPES[mimeType];
  if (!exts) {
    throw new Error(`Unsupported file type: ${mimeType}`);
  }
  if (!validateMagicBytes(buffer, mimeType)) {
    throw new Error('File content does not match declared file type.');
  }
  if (buffer.length > config.maxUploadBytes) {
    throw new Error(`File exceeds max allowed size (${config.maxUploadBytes / (1024 * 1024)} MB).`);
  }

  const ext = exts[0];
  const storageKey = `${prefix}_${crypto.randomUUID()}${ext}`;
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');

  if (config.storageDriver === 's3') {
    await getS3Client().send(
      new PutObjectCommand({
        Bucket: config.s3.bucket,
        Key: `private/${storageKey}`,
        Body: buffer,
        ContentType: mimeType,
        Metadata: {
          'original-filename': sanitizeOriginalFilename(originalFilename),
          sha256,
        },
        ServerSideEncryption: 'AES256',
      })
    );
    return {
      storageKey,
      storageDriver: 's3',
      sha256,
      sizeBytes: buffer.length,
    };
  }

  ensurePrivateUploadDir();
  const target = safeLocalPath(storageKey);
  fs.writeFileSync(target, buffer, { mode: 0o600 });
  return {
    storageKey,
    storageDriver: 'local',
    sha256,
    sizeBytes: buffer.length,
  };
}

export async function getPrivateFileBuffer(
  storageKey: string,
  storageDriver: string = config.storageDriver
): Promise<Buffer> {
  if (storageDriver === 's3') {
    const res = await getS3Client().send(
      new GetObjectCommand({
        Bucket: config.s3.bucket,
        Key: `private/${path.basename(storageKey)}`,
      })
    );
    if (!res.Body) {
      throw new Error('Empty S3 object');
    }
    const stream = res.Body as Readable;
    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  }

  const target = safeLocalPath(storageKey);
  if (!fs.existsSync(target)) {
    throw new Error('Stored file not found');
  }
  return fs.readFileSync(target);
}

export async function deletePrivateFile(
  storageKey: string,
  storageDriver: string = config.storageDriver
): Promise<void> {
  try {
    if (storageDriver === 's3') {
      await getS3Client().send(
        new DeleteObjectCommand({
          Bucket: config.s3.bucket,
          Key: `private/${path.basename(storageKey)}`,
        })
      );
      return;
    }
    const target = safeLocalPath(storageKey);
    if (fs.existsSync(target)) {
      fs.unlinkSync(target);
    }
  } catch (err) {
    console.warn('[Storage] Failed to delete file:', storageKey, err);
  }
}
