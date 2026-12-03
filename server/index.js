// خادم «نبض الاستجابة»: HTTP/HTTPS بلا اعتماديات خارجية، ترويسات أمان، جلسات، تدقيق، وملفات ثابتة.
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { config, ROOT } from './config.js';
import { store } from './store.js';
import { getSession } from './auth.js';
import { match, HttpError, runAlertCycle, runRetention } from './api.js';

// ===== تهيئة البيانات بحسب البيئة =====
if (config.isDemo) {
  const { seedDemo } = await import('./seed-demo.js');
  seedDemo();
  console.log(`[demo] بيانات تجريبية في الذاكرة فقط: ${store.data.incidents.length} بلاغ، ${store.data.teams.length} فرقة`);
} else {
  const loaded = await store.open();
  console.log(`[production] التخزين: ${config.databaseUrl ? 'PostgreSQL (مشفّر لكل سجل)' : 'ملف مشفّر'}`);
  if (store.data.incidents.some(i => i.demo)) throw new Error('Production store contains demo records. Refusing to start.');
  if (!loaded || !store.data.users.length) console.warn('[production] لا يوجد مستخدمون. أنشئ مدير نظام: npm run create-admin');
  // الهيكل الأساسي للقطاعات الأربعة (بدون مراكز أو فرق — تُضاف من الإعدادات المعتمدة)
  if (!store.data.sectors.length) {
    for (const [id, name] of [['NJ', 'نجران'], ['SH', 'شرورة'], ['HB', 'حبونا'], ['YD', 'يدمة']]) store.data.sectors.push({ id, code: id, name });
    await store.flush();
  }
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const PUBLIC = path.join(ROOT, 'public');
const secure = !!(config.tlsCert && config.tlsKey) || config.trustProxyHttps;

const CSP = [
  "default-src 'self'",
  "script-src 'self' https://maps.googleapis.com https://maps.gstatic.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob: https://*.googleapis.com https://*.gstatic.com https://*.google.com https://*.ggpht.com",
  "connect-src 'self' https://*.googleapis.com https://*.gstatic.com",
  "manifest-src 'self'", "worker-src 'self'",
  "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'", "object-src 'none'",
].join('; ');

function setSecurityHeaders(res) {
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(), camera=(), microphone=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  if (secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
}

function parseCookies(h = '') {
  return Object.fromEntries(h.split(';').map(c => c.trim().split('=')).filter(x => x[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
}
const COOKIE = 'nbd_session';
const cookieAttrs = `Path=/; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`;

async function readBody(req, limit = 12 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > limit) { reject(new HttpError(413, 'حجم الطلب كبير')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(new HttpError(400, 'JSON غير صالح')); }
    });
    req.on('error', reject);
  });
}

function send(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

async function handleApi(req, res, url) {
  const ip = req.socket.remoteAddress;
  const m = match(req.method, url.pathname);
  if (!m) return send(res, 404, { error: 'مسار غير موجود' });
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[COOKIE];
  const isPublic = url.pathname === '/api/meta' || url.pathname === '/api/auth/login' || url.pathname.startsWith('/api/v1/integrations/');
  // حماية CSRF: الطلبات المعدِّلة يجب أن تحمل ترويسة مخصصة (لا ترسلها النماذج العابرة للمواقع) + SameSite=Strict
  if (!['GET', 'HEAD'].includes(req.method) && !url.pathname.startsWith('/api/v1/') && req.headers['x-requested-with'] !== 'nabd') {
    return send(res, 403, { error: 'طلب مرفوض (CSRF)' });
  }
  let user = null;
  if (!isPublic) {
    const s = getSession(token);
    if (!s || s.expired) {
      res.setHeader('Set-Cookie', `${COOKIE}=; ${cookieAttrs}; Max-Age=0`);
      return send(res, 401, { error: s?.expired ? 'انتهت الجلسة بسبب عدم النشاط. سجّل الدخول مجددًا.' : 'يلزم تسجيل الدخول', expired: !!s?.expired });
    }
    user = s.user;
  }
  const body = ['POST', 'PUT', 'PATCH'].includes(req.method) ? await readBody(req) : {};
  const ctx = {
    req, user, token, body, ip, params: m.params, query: Object.fromEntries(url.searchParams),
    setSession: t => res.setHeader('Set-Cookie', `${COOKIE}=${t}; ${cookieAttrs}; Max-Age=${store.settings.policy.sessionMaxHours * 3600}`),
    clearSession: () => res.setHeader('Set-Cookie', `${COOKIE}=; ${cookieAttrs}; Max-Age=0`),
  };
  const out = await m.handler(ctx);
  if (out && out.__raw !== undefined) {
    const headers = { 'Content-Type': out.type, 'Cache-Control': 'no-store' };
    if (out.filename) headers['Content-Disposition'] = `attachment; filename="${out.filename}"`;
    res.writeHead(200, headers);
    return res.end(out.__raw);
  }
  send(res, 200, out ?? { ok: true });
}

function serveStatic(req, res, url) {
  let p = decodeURIComponent(url.pathname);
  if (p === '/') p = '/index.html';
  const file = path.normalize(path.join(PUBLIC, p));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      // SPA: أي مسار غير موجود يعيد الصفحة الرئيسية
      if (!path.extname(p)) { res.writeHead(200, { 'Content-Type': MIME['.html'] }); return fs.createReadStream(path.join(PUBLIC, 'index.html')).pipe(res); }
      res.writeHead(404); return res.end('Not found');
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  });
}

async function handler(req, res) {
  setSecurityHeaders(res);
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    if (url.pathname === '/healthz') return send(res, 200, { ok: true, mode: config.mode });
    serveStatic(req, res, url);
  } catch (e) {
    const status = e.status || 500;
    if (status >= 500) console.error(e);
    if (!res.headersSent) send(res, status, { error: status >= 500 ? 'خطأ داخلي في الخادم' : e.message });
  }
}

const server = config.tlsCert && config.tlsKey
  ? https.createServer({ cert: fs.readFileSync(config.tlsCert), key: fs.readFileSync(config.tlsKey), minVersion: 'TLSv1.2' }, handler)
  : http.createServer(handler);

server.listen(config.port, config.host, () => {
  console.log(`نبض الاستجابة — ${config.mode === 'demo' ? 'وضع العرض التجريبي' : 'وضع التشغيل'} — ${config.tlsCert ? 'https' : 'http'}://${config.host}:${config.port}`);
});

// دورات خلفية: التنبيه كل 10 دقائق، الاحتفاظ بالبيانات يوميًا (وضع التشغيل)
setTimeout(() => { try { runAlertCycle(); } catch (e) { console.error(e); } }, 2000);
setInterval(() => { try { runAlertCycle(); } catch (e) { console.error(e); } }, 10 * 60000).unref();
if (!config.isDemo) setInterval(() => { try { runRetention(); } catch (e) { console.error(e); } }, 24 * 3600000).unref();

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, async () => { try { await store.close(); } finally { process.exit(0); } });

