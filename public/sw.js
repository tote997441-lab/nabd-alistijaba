// عامل خدمة «نبض الاستجابة»: يحفظ واجهة التطبيق فقط (HTML/CSS/JS/أيقونات) ليفتح بسرعة كتطبيق مثبّت.
// لا يخزّن أي استجابة من /api/ ولا أي بيانات تشغيلية على الجهاز، ولا يعمل دون اتصال بالخادم.
const CACHE = 'nabd-shell-v1';
const SHELL = ['/', '/css/app.css', '/js/app.js', '/js/ui.js', '/manifest.webmanifest', '/favicon.svg', '/icons/icon-192.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/healthz') return; // البيانات دائمًا من الخادم مباشرة
  // الشبكة أولًا (لتصل التحديثات فورًا)، ثم النسخة المحفوظة عند انقطاع الاتصال
  e.respondWith(
    fetch(e.request).then(res => {
      if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request.mode === 'navigate' ? '/' : e.request, copy)); }
      return res;
    }).catch(() => caches.match(e.request.mode === 'navigate' ? '/' : e.request))
  );
});
