// إعدادات التشغيل تُقرأ من البيئة فقط. لا توضع أسرار في الشيفرة.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, '..');

// تحميل .env بسيط (اختياري) دون مكتبات خارجية
const envFile = path.join(ROOT, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const mode = (process.env.APP_MODE || 'demo').toLowerCase();
if (!['demo', 'production'].includes(mode)) throw new Error('APP_MODE must be demo or production');

export const config = {
  mode,
  isDemo: mode === 'demo',
  port: Number(process.env.PORT || 8080),
  host: process.env.HOST || '0.0.0.0',
  // بيانات العرض لا تُكتب على القرص ولا تشارك ملف بيانات التشغيل
  // PostgreSQL (موصى به للتشغيل طويل المدى). عند غيابه يُستخدم الملف المشفّر.
  databaseUrl: mode === 'production' ? (process.env.DATABASE_URL || '') : '',
  databaseSsl: process.env.DATABASE_SSL || '', // require | no-verify | disable
  dataFile: mode === 'production' && !process.env.DATABASE_URL ? path.join(ROOT, 'data', 'production-store.enc') : null,
  legacyDataFile: path.join(ROOT, 'data', 'production-store.enc'),
  encryptionKey: process.env.DATA_ENCRYPTION_KEY ? Buffer.from(process.env.DATA_ENCRYPTION_KEY, 'base64') : null,
  tlsCert: process.env.TLS_CERT_FILE || '',
  tlsKey: process.env.TLS_KEY_FILE || '',
  trustProxyHttps: process.env.TRUST_PROXY_HTTPS === 'true',
  maps: {
    browserKey: process.env.GOOGLE_MAPS_BROWSER_KEY || '',
    mapId: process.env.GOOGLE_MAPS_MAP_ID || '',
  },
};

if (config.mode === 'production') {
  if (!config.encryptionKey || config.encryptionKey.length !== 32) {
    throw new Error('Production mode requires DATA_ENCRYPTION_KEY (32 bytes, base64). Refusing to start.');
  }
}
