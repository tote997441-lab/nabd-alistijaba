// المصادقة والجلسات: كلمات مرور بتجزئة scrypt، جلسة بمعرّف عشوائي في ملف تعريف ارتباط HttpOnly + SameSite=Strict،
// انتهاء بعد خمول قابل للضبط وحد أقصى مطلق، وتقييد محاولات الدخول.
// نقطة تكامل مستقبلية: استبدال الدخول المحلي بـ SSO مؤسسي (OIDC / SAML) — راجع docs/INTEGRATIONS.md.
import crypto from 'node:crypto';
import { store } from './store.js';

const sessions = new Map(); // token-hash -> session (لا تُخزن الجلسات على القرص)
const attempts = new Map(); // username -> {count, until}

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export function verifyPassword(pw, stored) {
  const [alg, s, h] = String(stored || '').split('$');
  if (alg !== 'scrypt') return false;
  const hash = crypto.scryptSync(pw, Buffer.from(s, 'base64'), 64, { N: 16384, r: 8, p: 1 });
  const expected = Buffer.from(h, 'base64');
  return expected.length === hash.length && crypto.timingSafeEqual(hash, expected);
}

const tokenHash = t => crypto.createHash('sha256').update(t).digest('hex');

export function login(username, password, ip) {
  const key = String(username || '').toLowerCase();
  const a = attempts.get(key);
  if (a && a.until > Date.now()) return { error: 'تم إيقاف المحاولات مؤقتًا بسبب تكرار الأخطاء. حاول لاحقًا.', status: 429 };
  const user = store.data.users.find(u => u.username.toLowerCase() === key);
  if (!user || !user.active || !verifyPassword(password, user.passwordHash)) {
    const n = (a?.count || 0) + 1;
    attempts.set(key, { count: n, until: n >= 5 ? Date.now() + 5 * 60000 : 0 });
    store.audit(user || { id: 'unknown', role: 'unknown' }, 'auth.login_failed', key, {}, ip);
    return { error: 'بيانات الدخول غير صحيحة', status: 401 };
  }
  attempts.delete(key);
  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  sessions.set(tokenHash(token), { userId: user.id, createdAt: now, lastSeen: now, ip });
  user.lastLoginAt = new Date().toISOString();
  store.audit(user, 'auth.login', user.id, {}, ip);
  return { token, user };
}

export function getSession(token) {
  if (!token) return null;
  const h = tokenHash(token);
  const s = sessions.get(h);
  if (!s) return null;
  const pol = store.settings.policy;
  const now = Date.now();
  if (now - s.lastSeen > pol.sessionIdleMinutes * 60000 || now - s.createdAt > pol.sessionMaxHours * 3600000) {
    sessions.delete(h);
    return { expired: true };
  }
  s.lastSeen = now;
  const user = store.data.users.find(u => u.id === s.userId);
  if (!user || !user.active) { sessions.delete(h); return null; }
  return { user, session: s };
}

export function logout(token) { if (token) sessions.delete(tokenHash(token)); }
export function revokeUserSessions(userId) { for (const [k, s] of sessions) if (s.userId === userId) sessions.delete(k); }
