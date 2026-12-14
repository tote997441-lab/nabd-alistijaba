// خادم العرض داخل المتصفح: يولّد بيانات العرض التجريبية في ذاكرة الصفحة ويجيب على طلبات /api
// بنفس وحدات الخادم (الصلاحيات، المؤشرات، التنبؤ، التدقيق). لا يرسل شيئًا إلى أي جهة، ولا يحفظ شيئًا.
import { store } from '../server/store.js';
import { getSession } from '../server/auth.js';
import { match, runAlertCycle } from '../server/api.js';
import { seedDemo } from '../server/seed-demo.js';

globalThis.__NABD_BROWSER_DEMO__ = true; // نسخة العرض لا تُثبَّت كتطبيق
seedDemo();
try { runAlertCycle(); } catch (e) { console.error(e); }
setInterval(() => { try { runAlertCycle(); } catch (e) { console.error(e); } }, 10 * 60000);

let token = null;
try { token = sessionStorage.getItem('nbd_demo_token'); } catch { /* التخزين غير متاح */ }
const saveToken = t => { token = t; try { t ? sessionStorage.setItem('nbd_demo_token', t) : sessionStorage.removeItem('nbd_demo_token'); } catch { /* */ } };

const json = (status, obj) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });

async function handle(method, url, headers, rawBody) {
  const m = match(method, url.pathname);
  if (!m) return json(404, { error: 'مسار غير موجود' });
  const isPublic = url.pathname === '/api/meta' || url.pathname === '/api/auth/login' || url.pathname.startsWith('/api/v1/integrations/');
  if (!['GET', 'HEAD'].includes(method) && !url.pathname.startsWith('/api/v1/') && headers['x-requested-with'] !== 'nabd') return json(403, { error: 'طلب مرفوض (CSRF)' });
  let user = null;
  if (!isPublic) {
    const s = getSession(token);
    if (!s || s.expired) { saveToken(null); return json(401, { error: s?.expired ? 'انتهت الجلسة بسبب عدم النشاط. سجّل الدخول مجددًا.' : 'يلزم تسجيل الدخول', expired: !!s?.expired }); }
    user = s.user;
  }
  let body = {};
  if (['POST', 'PUT', 'PATCH'].includes(method) && rawBody) { try { body = JSON.parse(rawBody); } catch { return json(400, { error: 'JSON غير صالح' }); } }
  const ctx = { req: { method, headers, socket: { remoteAddress: 'browser-demo' } }, user, token, body, ip: 'browser-demo', params: m.params,
    query: Object.fromEntries(url.searchParams), setSession: t => saveToken(t), clearSession: () => saveToken(null) };
  try {
    const out = await m.handler(ctx);
    if (out && out.__raw !== undefined) return new Response(out.__raw, { status: 200, headers: { 'Content-Type': out.type, ...(out.filename ? { 'Content-Disposition': `attachment; filename="${out.filename}"` } : {}) } });
    return json(200, out ?? { ok: true });
  } catch (e) {
    const status = e.status || 500;
    if (status >= 500) console.error(e);
    return json(status, { error: status >= 500 ? 'خطأ داخلي' : e.message });
  }
}

const realFetch = window.fetch.bind(window);
window.fetch = (input, init = {}) => {
  const href = typeof input === 'string' ? input : input?.url;
  if (typeof href === 'string' && href.startsWith('/api/')) {
    const url = new URL(href, 'https://demo.local');
    const headers = Object.fromEntries(Object.entries(init.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
    return handle((init.method || 'GET').toUpperCase(), url, headers, init.body);
  }
  return realFetch(input, init);
};

// التنزيلات (CSV، القالب، المرفقات): تُولَّد داخل الصفحة وتُحفظ كملف. إن منعها المتصفح أو الإطار تظهر رسالة.
const notice = text => {
  const t = document.createElement('div');
  t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = text;
  Object.assign(t.style, { position: 'fixed', insetInline: '16px', bottom: '16px', zIndex: 9999, padding: '12px 16px', borderRadius: '10px', background: 'var(--text)', color: 'var(--bg)', textAlign: 'center' });
  document.body.appendChild(t); setTimeout(() => t.remove(), 4500);
};
document.addEventListener('click', async e => {
  const a = e.target.closest?.('a[href^="/api/"]');
  if (!a) return;
  e.preventDefault();
  try {
    const url = new URL(a.getAttribute('href'), 'https://demo.local');
    const res = await handle('GET', url, {}, null);
    if (!res.ok) { notice((await res.json().catch(() => ({}))).error || 'تعذر التنزيل'); return; }
    const blob = await res.blob();
    const name = decodeURIComponent((res.headers.get('Content-Disposition') || '').match(/filename\*?=(?:UTF-8'')?"?([^";]+)/i)?.[1] || '') || url.pathname.split('/').pop() || 'download';
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob); link.download = /\.[a-z]{2,4}$/i.test(name) ? name : name + (blob.type.includes('csv') ? '.csv' : '');
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    notice('تم تجهيز الملف: ' + link.download);
  } catch (err) {
    console.error(err);
    notice('تعذر التنزيل في هذا المتصفح. جرّب فتح الرابط في Safari أو Chrome مباشرة.');
  }
}, true);
