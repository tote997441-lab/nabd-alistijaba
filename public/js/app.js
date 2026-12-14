// هيكل التطبيق: الجلسة، التنقل بحسب الصلاحيات، شريط المرشحات المشترك، الإشعارات الداخلية.
import { api, esc, $, $$, toast, options, ago } from './ui.js';

export const S = { meta: null, me: null, structure: null, settings: null, filters: { days: '14', shift: '', sectorId: '', centerId: '', teamId: '', stage: 'response', from: '', to: '' } };
export const can = p => !!S.me?.permissions.includes(p);
export const sectorName = id => S.structure.sectors.find(s => s.id === id)?.name || id || '—';
export const centerName = id => S.structure.centers.find(s => s.id === id)?.name || id || '—';
export const teamName = id => S.structure.teams.find(s => s.id === id)?.name || id || '—';
export const stageLabel = k => S.structure.stages.find(s => s.key === k)?.label || k;
export const stageShort = k => S.structure.stages.find(s => s.key === k)?.short || k;
export const reasonLabel = k => S.structure.delayReasons.find(s => s.key === k)?.label || k;
export const typeLabel = k => S.structure.incidentTypes.find(s => s.key === k)?.label || k;
export const prioLabel = k => S.structure.priorities.find(s => s.key === k)?.label || k;

const views = {
  '': () => import('./views/overview.js'),
  sector: () => import('./views/drill.js'),
  center: () => import('./views/drill.js'),
  team: () => import('./views/drill.js'),
  incident: () => import('./views/drill.js'),
  'my-team': () => import('./views/myteam.js'),
  supervisor: () => import('./views/supervisor.js'),
  manager: () => import('./views/manager.js'),
  map: () => import('./views/map.js'),
  forecast: () => import('./views/forecast.js'),
  delays: () => import('./views/delays.js'),
  maintenance: () => import('./views/requests.js'),
  supply: () => import('./views/requests.js'),
  import: () => import('./views/import.js'),
  admin: () => import('./views/admin.js'),
  insights: () => import('./views/insights.js'),
  report: () => import('./views/report.js'),
};

function navItems() {
  const me = S.me;
  return [
    { href: '#/', label: 'المؤشر العام', icon: '◉', show: can('dashboard.public') },
    { href: '#/my-team', label: 'لوحة فرقتي', icon: '◈', show: me.role === 'paramedic' && !!me.teamId },
    { href: '#/supervisor', label: 'شاشة مشرف القطاع', icon: '▣', show: can('teamnote.write') },
    { href: '#/manager', label: 'شاشة مدير القطاعات', icon: '▦', show: can('followup.assign') },
    { href: '#/map', label: 'خريطة البلاغات', icon: '⌖', show: can('map.view') },
    { href: '#/forecast', label: 'توقع الذروة والتنبيهات', icon: '△', show: can('forecast.view') },
    { href: '#/delays', label: 'سجل ملاحظات التأخير', icon: '✎', show: can('delay.view') },
    { href: '#/report', label: 'التقرير التنفيذي', icon: '▤', show: can('reports.executive') },
    { href: '#/insights', label: 'المشاكل المتكررة', icon: '⟲', show: can('insights.view') },
    { href: '#/maintenance', label: 'طلبات الصيانة', icon: '⚙', show: can('maintenance.view') || can('maintenance.manage') || can('maintenance.create') },
    { href: '#/supply', label: 'التموين الطبي', icon: '✚', show: can('supply.view') || can('supply.manage') || can('supply.create') },
    { href: '#/import', label: 'رفع البيانات', icon: '⇪', show: can('data.import') },
    { href: '#/admin', label: 'الإدارة والصلاحيات', icon: '⚑', show: can('users.manage') || can('settings.targets') || can('settings.policy') || can('audit.view') || can('structure.sector') },
  ].filter(x => x.show);
}

function defaultRoute() {
  const r = S.me.role;
  if (r === 'paramedic') return '#/my-team';
  if (r === 'maintenance_officer') return '#/maintenance';
  if (r === 'supply_officer') return '#/supply';
  if (r === 'sysadmin') return '#/admin';
  if (r === 'sector_supervisor') return '#/supervisor';
  if (r === 'sectors_manager') return '#/manager';
  if (r === 'operations_control') return '#/map';
  return '#/';
}

function shell() {
  const app = $('#app');
  const demo = S.meta.isDemo;
  app.innerHTML = `
  ${demo ? `<div class="demo-banner" role="note"><b>وضع العرض التجريبي</b> — جميع الأرقام والبلاغات والمواقع والأسماء مُختلقة لأغراض العرض فقط، والمستهدفات قيم توضيحية غير معتمدة. لا تُعرض أي بيانات تشغيلية حقيقية.</div>` : ''}
  <header class="site-header" id="top">
    <div class="hdr-row">
      <button class="icon-btn menu" id="menuBtn" aria-label="القائمة الرئيسية" aria-controls="mainNav" aria-expanded="false">☰</button>
      <a class="brand" href="${defaultRoute()}" aria-label="نبض الاستجابة — الصفحة الرئيسية"><span class="pulse" aria-hidden="true"></span><div><b>نبض الاستجابة</b><small>لوحة التشغيل الإسعافي</small></div></a>
      <div class="hdr-actions">
        ${demo ? '<span class="tag demo">تجريبي</span>' : ''}
        ${installBtn()}
        <button class="icon-btn bell" id="bell" aria-label="الإشعارات">🔔<span class="dot-n" id="bellN" hidden></span></button>
        <div class="who" title="${esc(S.me.scopeLabel)}"><b>${esc(S.me.displayName)}</b><small>${esc(S.me.roleLabel)}</small></div>
        <button class="btn ghost sm" id="logout">تسجيل الخروج</button>
      </div>
    </div>
    <nav class="main-nav" id="mainNav" aria-label="القائمة الرئيسية">${navItems().map(n => `<a href="${n.href}" data-nav><span class="ni" aria-hidden="true">${n.icon}</span>${esc(n.label)}</a>`).join('')}</nav>
  </header>
  <div id="notifPanel" class="notif-panel" hidden></div>
  <div class="main">
    <div class="page-head"><h1 id="pageTitle">…</h1></div>
    <main id="view" tabindex="-1"></main>
    <div class="page-foot no-print"><button type="button" class="btn" id="backBtn">→ العودة</button></div>
  </div>`;
  bindInstall(app);
  $('#logout').onclick = async () => {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
    // في العرض التجريبي البيانات في ذاكرة الصفحة: الخروج دون إعادة تحميل يبقي ما رُفع لتجربته بحساب آخر
    if (globalThis.__NABD_BROWSER_DEMO__) { clearInterval(pollTimer); window.onhashchange = null; S.me = null; history.replaceState(null, '', location.pathname + location.search); return loginView(); }
    location.hash = ''; location.reload();
  };
  $('#menuBtn').onclick = () => { const n = $('#mainNav'); const o = n.classList.toggle('open'); $('#menuBtn').setAttribute('aria-expanded', o); };
  $('#backBtn').onclick = goBack;
  $('#bell').onclick = toggleNotifs;
  $$('[data-nav]').forEach(a => a.addEventListener('click', () => { $('#mainNav').classList.remove('open'); $('#menuBtn').setAttribute('aria-expanded', 'false'); }));
}

export function setTitle(t) { $('#pageTitle').textContent = t; document.title = `${t} — نبض الاستجابة`; }

// ===== زر العودة أسفل كل صفحة =====
// يعود إلى الصفحة السابقة داخل التطبيق؛ وإن لم توجد يعود إلى الصفحة الرئيسية للدور.
const navHist = [];
function trackNav() {
  const h = location.hash || '#/';
  if (navHist.length > 1 && navHist[navHist.length - 2] === h) navHist.pop();
  else if (navHist[navHist.length - 1] !== h) navHist.push(h);
  const b = $('#backBtn'); if (!b) return;
  const home = (location.hash || '#/') === defaultRoute();
  b.disabled = navHist.length < 2 && home;
  b.textContent = navHist.length < 2 && !home ? '→ العودة إلى الرئيسية' : '→ العودة';
}
function goBack() {
  if (navHist.length > 1) history.back();
  else location.hash = defaultRoute();
}

async function route({ keepFocus = false } = {}) {
  if (!S.me || !$('#view')) return; // شاشة الدخول ظاهرة
  S._viewDirty = false; $('#dataBar')?.remove();
  const raw = location.hash.replace(/^#\/?/, '');
  if (!raw && S.me && !S._landed) { S._landed = true; const d = defaultRoute(); if (d !== '#/') { location.hash = d; return; } }
  S._landed = true;
  const [path, query] = raw.split('?');
  const parts = path.split('/').filter(Boolean);
  const name = parts[0] || '';
  const params = Object.fromEntries(new URLSearchParams(query || ''));
  $$('[data-nav]').forEach(a => { const on = a.getAttribute('href') === '#/' + name; a.classList.toggle('active', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  trackNav();
  const loader = views[name];
  const v = $('#view');
  if (!loader) { v.innerHTML = '<div class="empty">الصفحة غير موجودة</div>'; return; }
  v.innerHTML = '<div class="loading" aria-busy="true"><span></span>جارٍ التحميل…</div>';
  try {
    const mod = await loader();
    await mod.render(v, { name, id: parts[1], params });
  } catch (e) {
    v.innerHTML = `<div class="error-box"><b>تعذر عرض الصفحة</b><p>${esc(e.message)}</p></div>`;
  }
  if (!keepFocus) v.focus({ preventScroll: true });
}

// ===== شريط المرشحات المشترك =====
export function filtersBar(opts = {}) {
  const f = S.filters, st = S.structure;
  const show = { sector: true, center: true, team: true, shift: true, stage: true, ...opts };
  const myScope = S.me.scope;
  const sectors = st.sectors;
  const centers = st.centers.filter(c => !f.sectorId || c.sectorId === f.sectorId);
  const teams = st.teams.filter(t => (!f.sectorId || t.sectorId === f.sectorId) && (!f.centerId || t.centerId === f.centerId));
  return `<form class="filters" id="filters" aria-label="المرشحات">
    <label>الفترة<select name="days">${options([{ value: '7', label: 'آخر 7 أيام' }, { value: '14', label: 'آخر 14 يومًا' }, { value: '28', label: 'آخر 28 يومًا' }, { value: '90', label: 'آخر 3 أشهر (ربع سنة)' }, { value: '365', label: 'آخر سنة' }, { value: 'custom', label: 'مخصصة…' }], f.from ? 'custom' : f.days)}</select></label>
    <label class="custom-d" ${f.from ? '' : 'hidden'}>من<input type="date" name="from" value="${esc(f.from)}"></label>
    <label class="custom-d" ${f.from ? '' : 'hidden'}>إلى<input type="date" name="to" value="${esc(f.to)}"></label>
    ${show.shift ? `<label>المناوبة<select name="shift">${options(Object.entries(st.shifts).map(([k, v]) => ({ value: k, label: v })), f.shift, { empty: 'كل المناوبات' })}</select></label>` : ''}
    ${show.sector ? `<label>القطاع<select name="sectorId">${options(sectors, f.sectorId, { empty: 'كل القطاعات' })}</select></label>` : ''}
    ${show.center ? `<label>المركز<select name="centerId">${options(centers, f.centerId, { empty: 'كل المراكز' })}</select></label>` : ''}
    ${show.team ? `<label>الفرقة<select name="teamId">${options(teams, f.teamId, { empty: 'كل الفرق' })}</select></label>` : ''}
    ${show.stage ? `<label>نوع المؤشر<select name="stage">${options(st.stages.map(s => ({ value: s.key, label: s.label })), f.stage)}</select></label>` : ''}
  </form>`;
}
export function bindFilters(root, onChange) {
  const form = $('#filters', root); if (!form) return;
  form.addEventListener('change', e => {
    const fd = Object.fromEntries(new FormData(form));
    const f = S.filters;
    if (e.target.name === 'days') {
      const custom = fd.days === 'custom';
      $$('.custom-d', form).forEach(x => (x.hidden = !custom));
      if (custom) return;
      f.days = fd.days; f.from = ''; f.to = '';
    } else if (e.target.name === 'from' || e.target.name === 'to') {
      if (!fd.from || !fd.to) return; f.from = fd.from; f.to = fd.to;
    } else {
      f[e.target.name] = fd[e.target.name] || '';
      if (e.target.name === 'sectorId') { f.centerId = ''; f.teamId = ''; }
      if (e.target.name === 'centerId') f.teamId = '';
    }
    onChange();
  });
}
export const filterQuery = (extra = {}) => {
  const f = S.filters;
  return { days: f.from ? undefined : f.days, from: f.from, to: f.to, shift: f.shift, sectorId: f.sectorId, centerId: f.centerId, teamId: f.teamId, stage: f.stage, ...extra };
};

// ===== التحديث التلقائي عند اعتماد بيانات جديدة =====
// الشاشة المفتوحة تُعاد بالأرقام الجديدة دون أن يحدّثها المستخدم، إلا إذا كان يكتب في نموذج أو نافذة مفتوحة.
const NO_AUTO = new Set(['import', 'admin', 'maintenance', 'supply']);
function viewBusy() {
  const name = location.hash.replace(/^#\/?/, '').split(/[/?]/)[0];
  const a = document.activeElement;
  const typing = a && a.matches?.('input, textarea, select') && !a.closest('#filters');
  return NO_AUTO.has(name) || S._viewDirty || typing || !!document.querySelector('.modal-wrap');
}
async function refreshView() {
  const y = scrollY;
  [S.structure, S.settings] = await Promise.all([api('/api/structure'), api('/api/settings')]);
  await route({ keepFocus: true });
  scrollTo(0, y);
}
function dataChanged() {
  if (viewBusy()) {
    let bar = $('#dataBar');
    if (!bar) {
      bar = document.createElement('div'); bar.id = 'dataBar'; bar.className = 'data-bar'; bar.setAttribute('role', 'status');
      bar.innerHTML = '<span>اعتُمدت بيانات جديدة.</span><button class="btn sm primary" type="button">تحديث الشاشة</button>';
      bar.querySelector('button').onclick = async () => { bar.remove(); S._viewDirty = false; await refreshView(); };
      document.body.appendChild(bar);
    }
    return;
  }
  refreshView().then(() => toast('تم تحديث البيانات تلقائيًا بعد اعتماد ملف جديد.')).catch(() => {});
}

// ===== الإشعارات الداخلية (قناة التطبيق فقط) =====
async function pollNotifs() {
  try {
    const n = await api('/api/notifications');
    const b = $('#bellN'); if (!b) return;
    b.hidden = !n.unread; b.textContent = n.unread > 9 ? '9+' : n.unread;
    S._notifs = n.items;
    if (n.dataStamp && S._dataStamp && n.dataStamp !== S._dataStamp) dataChanged();
    if (n.dataStamp) S._dataStamp = n.dataStamp;
  } catch { /* تجاهل */ }
}
function toggleNotifs() {
  const p = $('#notifPanel');
  if (!p.hidden) { p.hidden = true; return; }
  const items = S._notifs || [];
  p.innerHTML = `<header><b>الإشعارات الداخلية</b><button class="btn ghost sm" id="readAll">تعليم الكل كمقروء</button></header>
    ${items.length ? `<ul>${items.map(n => `<li class="${n.readAt ? '' : 'unread'}"><a href="${esc(n.link || '#/')}" data-nid="${n.id}"><b>${esc(n.title)}</b><span>${esc(n.body || '')}</span><small>${ago(n.at)}</small></a></li>`).join('')}</ul>` : '<div class="empty">لا توجد إشعارات</div>'}
    <footer><small>تُرسل الإشعارات داخل التطبيق فقط. القنوات الخارجية معطلة حتى اعتمادها رسميًا.</small></footer>`;
  p.hidden = false;
  $('#readAll', p).onclick = async () => { await api('/api/notifications/read', { method: 'POST', body: {} }); await pollNotifs(); p.hidden = true; };
  $$('[data-nid]', p).forEach(a => a.addEventListener('click', async () => { p.hidden = true; await api('/api/notifications/read', { method: 'POST', body: { id: a.dataset.nid } }); pollNotifs(); }));
}

// ===== الدخول =====
function loginView(msg = '') {
  const m = S.meta;
  $('#app').innerHTML = `
  ${m.isDemo ? `<div class="demo-banner"><b>وضع العرض التجريبي</b> — حسابات وبيانات مُختلقة بالكامل لأغراض العرض.</div>` : ''}
  <header class="site-header"><div class="hdr-row"><span class="brand"><span class="pulse" aria-hidden="true"></span><div><b>نبض الاستجابة</b><small>لوحة التشغيل الإسعافي</small></div></span></div></header>
  <div class="login-wrap">
    <section class="login-card">
      <div class="brand big"><span class="pulse"></span><div><b>نبض الاستجابة</b><small>إدارة مؤشرات التشغيل الإسعافي والفرق والطلبات</small></div></div>
      ${msg ? `<div class="alert warn">${esc(msg)}</div>` : ''}
      <form id="loginForm" autocomplete="on">
        <label>اسم المستخدم<input name="username" required autocomplete="username" dir="ltr"></label>
        <label>كلمة المرور<input name="password" type="password" required autocomplete="current-password" dir="ltr"></label>
        <button class="btn primary block">تسجيل الدخول</button>
      </form>
      ${installBtn()}
      <p class="muted small">تنتهي الجلسة تلقائيًا بعد فترة عدم نشاط تحددها سياسة الجهة. كل دخول مسجّل في سجل التدقيق.</p>
    </section>
    ${m.isDemo ? `<section class="login-card demo-accounts">
      <h3>حسابات العرض التجريبية</h3>
      <p class="muted small">كلمة المرور لجميع الحسابات التجريبية: <code dir="ltr">${esc(m.demoPassword)}</code></p>
      <ul>${m.demoAccounts.map(a => `<li><button class="acct" data-u="${esc(a.username)}"><b>${esc(a.roleLabel)}</b><span>${esc(a.displayName)}</span><code dir="ltr">${esc(a.username)}</code></button></li>`).join('')}</ul>
    </section>` : ''}
  </div>`;
  bindInstall($('#app'));
  const form = $('#loginForm');
  $$('.acct').forEach(b => b.addEventListener('click', () => { form.username.value = b.dataset.u; form.password.value = m.demoPassword; form.requestSubmit(); }));
  form.addEventListener('submit', async e => {
    e.preventDefault();
    try { await api('/api/auth/login', { method: 'POST', body: Object.fromEntries(new FormData(form)) }); await boot(); }
    catch (err) { toast(err.message, 'err'); }
  });
}

// ===== التثبيت كتطبيق (PWA) =====
// يُثبَّت من المتصفح على الجوال أو الكمبيوتر عند فتحه عبر HTTPS من خادم الجهة. لا تُخزَّن بيانات تشغيلية على الجهاز.
let installEvt = null;
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
// في العرض التجريبي لا يوجد عامل خدمة، لكن iPhone يثبّت عبر «إضافة إلى الشاشة الرئيسية» فيظهر الزر مع الإرشاد
const canInstall = () => !standalone() && !!(installEvt || isIOS());
function installBtn() { return `<button type="button" class="btn sm install-app" data-install ${canInstall() ? '' : 'hidden'}>⬇ تثبيت التطبيق</button>`; }
function bindInstall(root) {
  $$('[data-install]', root).forEach(b => b.addEventListener('click', async () => {
    if (installEvt) { installEvt.prompt(); const r = await installEvt.userChoice; if (r.outcome === 'accepted') { installEvt = null; refreshInstall(); } return; }
    if (isIOS()) toast('في Safari: اضغط زر المشاركة ثم «إضافة إلى الشاشة الرئيسية».');
  }));
}
function refreshInstall() { $$('[data-install]').forEach(b => (b.hidden = !canInstall())); }
if (!globalThis.__NABD_BROWSER_DEMO__ && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; refreshInstall(); });
  window.addEventListener('appinstalled', () => { installEvt = null; refreshInstall(); toast('تم تثبيت التطبيق.'); });
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}

let pollTimer = null;
async function boot() {
  S.meta ||= await api('/api/meta');
  try { S.me = await api('/api/me'); }
  catch { return loginView(); }
  [S.structure, S.settings] = await Promise.all([api('/api/structure'), api('/api/settings')]);
  S._landed = false;
  shell();
  window.onhashchange = () => route();
  // أي كتابة داخل الشاشة (خارج المرشحات) تمنع إعادة رسمها تلقائيًا حتى لا يضيع ما كُتب
  $('#view').addEventListener('input', e => { if (!e.target.closest('#filters')) S._viewDirty = true; });
  await route();
  pollNotifs();
  clearInterval(pollTimer); pollTimer = setInterval(pollNotifs, 15000);
  // عند فتح التطبيق المثبّت أو العودة إليه: فحص فوري للبيانات الجديدة
  document.onvisibilitychange = () => { if (document.visibilityState === 'visible' && S.me) pollNotifs(); };
}

window.addEventListener('nabd:unauth', e => { clearInterval(pollTimer); S.me = null; loginView(e.detail?.expired ? e.detail.error : ''); });
boot().catch(e => { $('#app').innerHTML = `<div class="error-box">تعذر تحميل التطبيق: ${esc(e.message)}</div>`; });
