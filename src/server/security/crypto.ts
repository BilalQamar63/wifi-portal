import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';

const BCRYPT_ROUNDS = 10;

// Ephemeral fallback if AUTH_SECRET isn't configured via env
const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function getAuthSecret(): string {
  return process.env.AUTH_SECRET?.trim() || EPHEMERAL_SECRET;
}

function getEncryptionKey(): Buffer {
  const envKey = process.env.ENCRYPTION_KEY?.trim();
  if (envKey && /^[0-9a-fA-F]{64}$/.test(envKey)) {
    return Buffer.from(envKey, 'hex');
  }
  return crypto.createHash('sha256').update(getAuthSecret()).digest();
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function generateSecureToken(bytes: number = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function encryptSensitiveText(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const key = getEncryptionKey();
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('hex')}.${authTag.toString('hex')}.${encrypted.toString('hex')}`;
}

export function decryptSensitiveText(payload: string): string {
  const [ivHex, tagHex, dataHex] = payload.split('.');
  if (!ivHex || !tagHex || !dataHex) {
    throw new Error('Invalid encrypted payload');
  }
  const key = getEncryptionKey();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function createSignedReceiptToken(params: {
  receiptKey: string;
  viewerScope: string;
  ttlSeconds?: number;
}): { exp: number; sig: string } {
  const exp = Math.floor(Date.now() / 1000) + (params.ttlSeconds ?? 300);
  const message = `${params.receiptKey}|${params.viewerScope}|${exp}`;
  const sig = crypto.createHmac('sha256', getAuthSecret()).update(message).digest('hex');
  return { exp, sig };
}

export function verifySignedReceiptToken(params: {
  receiptKey: string;
  viewerScope: string;
  exp: number;
  sig: string;
}): boolean {
  if (!Number.isFinite(params.exp) || params.exp < Math.floor(Date.now() / 1000)) {
    return false;
  }
  const message = `${params.receiptKey}|${params.viewerScope}|${params.exp}`;
  const expected = crypto.createHmac('sha256', getAuthSecret()).update(message).digest('hex');
  const sigBuf = Buffer.from(params.sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}
