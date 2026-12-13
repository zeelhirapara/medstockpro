import crypto from 'node:crypto';
import { neon, Pool } from '@neondatabase/serverless';

let cachedPool = null;

export function hasDatabase() {
  return Boolean(process.env.DATABASE_URL);
}

export function getSql() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not configured.');
  }
  return neon(process.env.DATABASE_URL);
}

export function getPool() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not configured.');
  }
  if (!cachedPool) {
    cachedPool = new Pool({ connectionString: process.env.DATABASE_URL });
  }
  return cachedPool;
}

export function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

export function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(email));
}

export function hashPassword(password, salt) {
  return crypto
    .createHash('sha256')
    .update(`${salt}:${password}`)
    .digest('hex');
}

export function makeSalt() {
  return crypto.randomBytes(16).toString('hex');
}

export async function getBrandConfig(sql) {
  const fallback = {
    brandName: process.env.BRAND_NAME || 'MedStore',
    supportEmail: process.env.SUPPORT_EMAIL || 'hello@medstore.in',
    websiteUrl: process.env.WEBSITE_URL || 'https://medical-app-lake-seven.vercel.app',
    accentTheme: 'teal',
  };
  try {
    const rows = await sql`SELECT value FROM admin_config WHERE key = 'brand_config' LIMIT 1`;
    if (rows.length && rows[0].value) {
      return { ...fallback, ...rows[0].value };
    }
  } catch {
    // fallback if table not seeded yet
  }
  return fallback;
}
