// 11) الإدارة: المستخدمون والأدوار، المستهدفات والأوزان والعتبات، الهيكل، السياسات، التكاملات، التفويضات، وسجل التدقيق.
import { sectorTargetsOverview } from './sectortargets.js';
import { codesEditor } from './codes.js';
import { api, qs, esc, num, fmtDT, badge, modal, toast, emptyState, options } from '../ui.js';
import { S, can, setTitle, sectorName, centerName, teamName, stageLabel } from '../app.js';

const TABS = [
  { k: 'users', label: 'المستخدمون', perm: () => can('users.manage') },
  { k: 'roles', label: 'الأدوار والصلاحيات', perm: () => can('users.manage') || can('audit.view') },
  { k: 'targets', label: 'المستهدفات والأوزان والعتبات', perm: () => can('settings.targets') },
  { k: 'codes', label: 'ترميز البلاغات والملاحظات', perm: () => can('settings.targets') },
  { k: 'structure', label: 'القطاعات والمراكز والفرق', perm: () => can('settings.structure') || can('structure.sector') },
  { k: 'policy', label: 'الخصوصية والاحتفاظ والجلسات', perm: () => can('settings.policy') },
  { k: 'integrations', label: 'التكاملات', perm: () => can('integrations.manage') },
  { k: 'delegations', label: 'التفويضات الموثقة', perm: () => can('delegation.manage') },
  { k: 'audit', label: 'سجل التدقيق', perm: () => can('audit.view') },
];

export async function render(root, { params }) {
  setTitle('الإدارة والصلاحيات');
  const tabs = TABS.filter(t => t.perm());
  if (!tabs.length) { root.innerHTML = '<div class="empty">لا تملك صلاحية الوصول إلى الإدارة</div>'; return; }
  const cur = tabs.find(t => t.k === params.tab) ? params.tab : tabs[0]?.k;
  root.innerHTML = `<div class="seg-tabs wide">${tabs.map(t => `<a href="#/admin?tab=${t.k}" class="${t.k === cur ? 'on' : ''}">${esc(t.label)}</a>`).join('')}</div><div id="tab"></div>`;
  const box = root.querySelector('#tab');
  await ({ users, roles, targets, codes: codesEditor, structure, policy, integrations, delegations, audit })[cur]?.(box);
}

function scopeFields(u = {}) {
  return `<div class="row2"><label>الدور<select name="role" required>${options(Object.entries(S._roles.roles).map(([k, r]) => ({ value: k, label: r.label })), u.role)}</select></label>
    <label>القطاع<select name="sectorId">${options(S.structure.sectors, u.sectorId, { empty: '—' })}</select></label></div>
    <div class="row2"><label>المركز (اختياري لتضييق النطاق)<select name="centerId">${options(S.structure.centers.map(c => ({ value: c.id, label: `${c.name}` })), u.centerId, { empty: '—' })}</select></label>
    <label>الفرقة (للمسعف)<select name="teamId">${options(S.structure.teams.map(t => ({ value: t.id, label: `${t.name} — ${t.code}` })), u.teamId, { empty: '—' })}</select></label></div>
    <label>القسم (لمسؤول الصيانة/التموين)<input name="department" value="${esc(u.department || '')}" list="depts"><datalist id="depts">${S.structure.maintenanceDepartments.map(d => `<option value="${esc(d)}">`).join('')}</datalist></label>
    <p class="muted small">النطاق يُطبَّق على الخادم: القطاع لمشرف القطاع، والفرقة للمسعف، والقسم لمسؤولي الصيانة والتموين.</p>`;
}

// رابط التطبيق للموظفين: يُسلَّم مع اسم المستخدم عبر قنوات الجهة المعتمدة (التطبيق لا يرسله خارجيًا)
function appLinkCard() {
  const url = location.origin + '/';
  return `<section class="card app-link"><header class="card-h"><h3>رابط التطبيق للموظفين</h3></header>
    <div class="row-flex"><code dir="ltr" id="appUrl">${esc(url)}</code><button type="button" class="btn sm" id="copyUrl">نسخ الرابط</button></div>
    <p class="muted small">يفتح الموظف الرابط ويدخل بحسابه، ثم يثبّته على جواله: أندرويد ← زر «تثبيت التطبيق»، آيفون ← Safari ثم المشاركة ثم «إضافة إلى الشاشة الرئيسية».
    سلّم الرابط وبيانات الدخول عبر قنوات الجهة المعتمدة فقط؛ التطبيق لا يرسل رسائل خارجية.${location.protocol !== 'https:' && !/^(localhost|127\.)/.test(location.hostname) ? ' <b>تنبيه:</b> الرابط ليس HTTPS، والتثبيت يتطلب HTTPS.' : ''}</p></section>`;
}
function bindAppLink(box) {
  box.querySelector('#copyUrl')?.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(box.querySelector('#appUrl').textContent); toast('تم نسخ الرابط'); }
    catch { toast('تعذر النسخ — انسخ الرابط يدويًا', 'err'); }
  });
}

async function users(box) {
  S._roles ||= await api('/api/admin/roles');
  const list = await api('/api/admin/users');
  box.innerHTML = `${appLinkCard()}<div class="toolbar end"><button class="btn primary" id="addU">+ مستخدم</button></div>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>المستخدم</th><th>الدور</th><th>النطاق</th><th>الحالة</th><th>آخر دخول</th><th></th></tr></thead><tbody>
    ${list.map(u => `<tr><td><b>${esc(u.displayName)}</b><small class="block muted" dir="ltr">${esc(u.username)}</small>${u.demo ? '<span class="tag demo">تجريبي</span>' : ''}</td><td>${esc(u.roleLabel)}</td><td><small>${esc(u.scopeLabel)}</small></td>
      <td>${u.active ? badge('نشط', 'ok') : badge('معطل', 'muted')}</td><td>${fmtDT(u.lastLoginAt)}</td><td><button class="btn ghost sm" data-u="${u.id}">تعديل</button></td></tr>`).join('')}</tbody></table></div>`;
  bindAppLink(box);
  box.querySelector('#addU').onclick = () => modal('مستخدم جديد', `<div class="row2"><label>اسم المستخدم<input name="username" required dir="ltr"></label><label>الاسم المعروض<input name="displayName" required></label></div>
    ${scopeFields()}<label>كلمة مرور مؤقتة<input name="password" type="password" required minlength="10" dir="ltr"></label>`,
    { wide: true, onSubmit: async v => { await api('/api/admin/users', { method: 'POST', body: v }); toast('تم إنشاء المستخدم'); users(box); } });
  box.querySelectorAll('[data-u]').forEach(b => b.onclick = () => { const u = list.find(x => x.id === b.dataset.u); modal(`تعديل ${u.displayName}`, `<label>الاسم المعروض<input name="displayName" value="${esc(u.displayName)}"></label>
    ${scopeFields(u)}<label class="check"><input type="checkbox" name="active" ${u.active ? 'checked' : ''}> الحساب نشط</label>
    <label>إعادة تعيين كلمة المرور (اختياري)<input name="password" type="password" dir="ltr"></label><p class="muted small">أي تعديل يُنهي جلسات المستخدم الحالية ويُسجَّل في التدقيق.</p>`,
    { wide: true, onSubmit: async v => { v.active = !!v.active; if (!v.password) delete v.password; await api(`/api/admin/users/${u.id}`, { method: 'PATCH', body: v }); toast('تم الحفظ'); users(box); } }); });
}

async function roles(box) {
  const r = await api('/api/admin/roles');
  const keys = Object.keys(r.roles);
  const scopes = { team: 'الفرقة', sector: 'القطاع/المركز', all: 'كل القطاعات', department: 'القسم', none: 'لا اطلاع على البيانات' };
  box.innerHTML = `<p class="muted">مصفوفة الصلاحيات المطبقة على الواجهة والبيانات وواجهات API. أي صلاحية إضافية مؤقتة تُمنح فقط عبر «التفويضات الموثقة».</p>
    <div class="tbl-wrap"><table class="tbl matrix"><thead><tr><th>الصلاحية</th>${keys.map(k => `<th>${esc(r.roles[k].label)}<small class="block muted">${esc(scopes[r.roles[k].scope])}</small></th>`).join('')}</tr></thead><tbody>
    ${Object.entries(r.permissions).map(([p, label]) => `<tr><th scope="row">${esc(label)}<small class="block muted" dir="ltr">${p}</small></th>${keys.map(k => `<td>${r.roles[k].perms.includes(p) ? '<span class="yes" aria-label="نعم">✔</span>' : '<span class="no" aria-label="لا">·</span>'}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

async function targets(box) {
  const s = await api('/api/settings');
  const stages = S.structure.stages;
  const v = x => x == null ? '' : x;
  box.innerHTML = `<form id="tf" class="stack">
    <div class="alert ${s.approvalStatus === 'approved' ? 'ok' : 'warn'}">حالة الاعتماد: <b>${esc({ approved: 'معتمدة', demo_unapproved: 'قيم توضيحية لوضع العرض — غير معتمدة', pending_approval: 'معدّلة وبانتظار الاعتماد', not_configured: 'لم تُدخل بعد' }[s.approvalStatus])}</b>${s.approvedAt ? ` — ${esc(s.approvedByName || '')} ${fmtDT(s.approvedAt)}` : ''}. القيم الفارغة تعني «غير محددة» ولا يُحسب الالتزام لها.</div>
    <section class="card"><header class="card-h"><h3>المستهدفات حسب الأولوية (بالدقائق)</h3></header><div class="tbl-wrap"><table class="tbl compact"><thead><tr><th>المرحلة</th>${S.structure.priorities.map(p => `<th>${esc(p.label)}</th>`).join('')}<th>عام <small class="block muted">عند غياب الأولوية أو عدم تحديدها</small></th></tr></thead><tbody>
      ${stages.map(st => `<tr><th scope="row">${esc(st.label)}</th>${['P1', 'P2', 'P3', 'ALL'].map(p => `<td><input type="number" step="0.05" min="0" name="t.${p}.${st.key}" value="${v(s.targets.byPriority[p]?.[st.key])}" class="num-in"></td>`).join('')}</tr>`).join('')}</tbody></table></div>
      <p class="muted small">القيم بالدقائق (مثال: 60 ثانية = 1، 30 ثانية = 0.5). عمود «عام» يُطبق على البيانات التي لا تتضمن أولوية، مثل ملف تصدير نظام الترحيل.</p>
      <label>استثناءات حسب نوع البلاغ (JSON: النوع ← الأولوية ← المرحلة ← دقائق)<textarea name="byType" rows="3" dir="ltr">${esc(JSON.stringify(s.targets.byType, null, 0))}</textarea></label></section>
    <div class="grid-2">
      <section class="card"><header class="card-h"><h3>أوزان المؤشر المركب</h3></header><div class="row3">
        <label>الالتزام<input type="number" step="0.05" min="0" max="1" name="w.compliance" value="${v(s.compositeWeights.compliance)}"></label>
        <label>p90<input type="number" step="0.05" min="0" max="1" name="w.p90" value="${v(s.compositeWeights.p90)}"></label>
        <label>المتوسط<input type="number" step="0.05" min="0" max="1" name="w.mean" value="${v(s.compositeWeights.mean)}"></label></div>
        <h4 class="sub-h">هامش الاستقرار للاتجاه</h4><div class="row2"><label>للأزمنة (%)<input type="number" step="0.5" name="tr.pct" value="${v(s.trend.stableMarginPct)}"></label><label>للالتزام (نقطة)<input type="number" step="0.5" name="tr.pts" value="${v(s.trend.stableMarginPoints)}"></label></div>
        <h4 class="sub-h">الترتيب والمقارنة العادلة</h4><div class="row2"><label>الحد الأدنى للبلاغات<input type="number" name="rk.min" value="${v(s.ranking.minIncidents)}"></label>
        <label>إظهار أسماء الفرق الأخرى للمسعفين<select name="rk.vis">${options([{ value: 'named', label: 'بالأسماء' }, { value: 'anonymized', label: 'مجهّلة' }], s.ranking.peerVisibility)}</select></label></div>
        <div class="checks">${Object.entries({ type: 'نوع البلاغ', priority: 'الأولوية', distance: 'المسافة', road: 'ظروف الطريق', readiness: 'جاهزية الفرقة', hospitalWait: 'انتظار المستشفى' }).map(([k, l]) => `<label class="check"><input type="checkbox" name="fa.${k}" ${s.fairness[k] ? 'checked' : ''}> ${l}</label>`).join('')}</div></section>
      <section class="card"><header class="card-h"><h3>التنبؤ والتنبيه</h3></header>
        <label class="check"><input type="checkbox" name="fc.enabled" ${s.forecast.enabled ? 'checked' : ''}> تفعيل وحدة التنبؤ</label>
        <div class="row2"><label>الحد الأدنى للبيانات (أسابيع)<input type="number" name="fc.minHistoryWeeks" value="${v(s.forecast.minHistoryWeeks)}"></label><label>أفق التوقع (ساعات)<input type="number" name="fc.horizonHours" value="${v(s.forecast.horizonHours)}"></label></div>
        <div class="row2"><label>معامل الذروة (× خط الأساس)<input type="number" step="0.05" name="fc.peakFactor" value="${v(s.forecast.peakFactor)}"></label><label>أدنى ثقة لإرسال تنبيه (0–1)<input type="number" step="0.05" name="fc.minConfidenceForAlert" value="${v(s.forecast.minConfidenceForAlert)}"></label></div>
        <label>سعة الفرقة (بلاغ/ساعة)<input type="number" step="0.05" name="fc.capacityPerTeamPerHour" value="${v(s.forecast.capacityPerTeamPerHour)}"></label>
        <h4 class="sub-h">عتبات مستوى التنبيه (الطلب ÷ السعة)</h4><div class="row3"><label>مراقبة<input type="number" step="0.05" name="fc.l.watch" value="${v(s.forecast.alertLevels.watch)}"></label><label>مرتفع<input type="number" step="0.05" name="fc.l.high" value="${v(s.forecast.alertLevels.high)}"></label><label>حرج<input type="number" step="0.05" name="fc.l.critical" value="${v(s.forecast.alertLevels.critical)}"></label></div>
        <h4 class="sub-h">مدد المعالجة المستهدفة (ساعات)</h4>
        <div class="row3">${['high', 'medium', 'low'].map(p => `<label>صيانة — ${({ high: 'عالية', medium: 'متوسطة', low: 'منخفضة' })[p]}<input type="number" name="ms.${p}" value="${v(s.maintenanceSlaHours[p])}"></label>`).join('')}</div>
        <div class="row3">${['high', 'medium', 'low'].map(p => `<label>تموين — ${({ high: 'عالية', medium: 'متوسطة', low: 'منخفضة' })[p]}<input type="number" name="ss.${p}" value="${v(s.supplySlaHours[p])}"></label>`).join('')}</div></section>
    </div>
    <div class="toolbar end"><button class="btn primary">حفظ (يعيد الحالة إلى «بانتظار الاعتماد»)</button>${S.meta.isDemo ? '' : '<button type="button" class="btn" id="approve">اعتماد الإعدادات</button>'}</div>
  </form><div id="secOv"></div>`;
  sectorTargetsOverview(box.querySelector('#secOv'));
  const form = box.querySelector('#tf');
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(form), g = k => fd.get(k), body = { targets: { byPriority: { P1: {}, P2: {}, P3: {}, ALL: {} } } };
    for (const st of stages) for (const p of ['P1', 'P2', 'P3', 'ALL']) body.targets.byPriority[p][st.key] = g(`t.${p}.${st.key}`);
    try { body.targets.byType = JSON.parse(g('byType') || '{}'); } catch { return toast('صيغة JSON للاستثناءات غير صالحة', 'err'); }
    body.compositeWeights = { compliance: g('w.compliance'), p90: g('w.p90'), mean: g('w.mean') };
    body.trend = { stableMarginPct: g('tr.pct'), stableMarginPoints: g('tr.pts') };
    body.ranking = { minIncidents: g('rk.min'), peerVisibility: g('rk.vis') };
    body.fairness = Object.fromEntries(['type', 'priority', 'distance', 'road', 'readiness', 'hospitalWait'].map(k => [k, fd.has(`fa.${k}`)]));
    body.forecast = { enabled: fd.has('fc.enabled'), minHistoryWeeks: g('fc.minHistoryWeeks'), horizonHours: g('fc.horizonHours'), peakFactor: g('fc.peakFactor'), minConfidenceForAlert: g('fc.minConfidenceForAlert'), capacityPerTeamPerHour: g('fc.capacityPerTeamPerHour'), alertLevels: { watch: g('fc.l.watch'), high: g('fc.l.high'), critical: g('fc.l.critical') } };
    body.maintenanceSlaHours = { high: g('ms.high'), medium: g('ms.medium'), low: g('ms.low') };
    body.supplySlaHours = { high: g('ss.high'), medium: g('ss.medium'), low: g('ss.low') };
    try { await api('/api/settings/operational', { method: 'PUT', body }); S.settings = await api('/api/settings'); toast('تم الحفظ وتسجيله في التدقيق'); targets(box); } catch (err) { toast(err.message, 'err'); }
  });
  box.querySelector('#approve')?.addEventListener('click', () => modal('اعتماد الإعدادات التشغيلية', '<label>مرجع قرار الاعتماد<input name="reference" required></label>',
    { onSubmit: async v => { await api('/api/settings/approve', { method: 'POST', body: v }); toast('تم الاعتماد'); targets(box); } }));
}

// حقول الموقع: لصق رابط خرائط Google أو «خط العرض، خط الطول» يملأ الإحداثيات تلقائيًا
function locFields(loc) {
  return `<label>رابط الموقع من خرائط Google أو الإحداثيات<input name="gmap" dir="ltr" placeholder="https://maps.google.com/...@17.49,44.13  أو  17.49, 44.13"></label>
    <div class="row2"><label>خط العرض<input name="lat" type="number" step="any" value="${loc ? loc.lat : ''}"></label><label>خط الطول<input name="lng" type="number" step="any" value="${loc ? loc.lng : ''}"></label></div>`;
}
function parseCoords(s) {
  s = String(s || '').trim();
  const m = s.match(/@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/) || s.match(/[?&](?:q|query|ll|destination)=(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/) || s.match(/^(-?\d{1,2}(?:\.\d+)?)\s*[,،\s]\s*(-?\d{1,3}(?:\.\d+)?)$/);
  return m ? { lat: +m[1], lng: +m[2] } : null;
}
function bindLoc() {
  const f = document.querySelector('.modal-wrap form'); if (!f?.gmap) return;
  f.gmap.addEventListener('input', () => { const c = parseCoords(f.gmap.value); if (c) { f.lat.value = c.lat; f.lng.value = c.lng; } });
}

async function structure(box) {
  const full = S.structure = await api('/api/structure');
  // مشرف القطاع يرى قطاعه فقط ويضيف مراكزه وفرقه؛ مدير النظام يرى الكل
  const all = can('settings.structure');
  const st = all ? full : { ...full, sectors: full.sectors.filter(s => s.id === S.me.sectorId), centers: full.centers.filter(c => c.sectorId === S.me.sectorId), teams: full.teams.filter(t => t.sectorId === S.me.sectorId) };
  box.innerHTML = `<div class="toolbar end"><button class="btn" id="addC">+ مركز</button><button class="btn" id="addT">+ فرقة</button></div>
    ${all ? '' : '<div class="alert info">تضيف هنا مراكز وفرق قطاعك وتعدّلها، بالرمز نفسه المستخدم في نظام الترحيل (مثل <code dir="ltr">NP-5-2-1-SNH</code>). نقل فرقة إلى قطاع آخر أو إيقافها يتم عن طريق مدير النظام.</div>'}
    <p class="muted small">موقع كل مركز يظهر على «خريطة البلاغات» ويُحسب منه ضغط المنطقة. يمكن لصق رابط الموقع من خرائط Google بدل كتابة الإحداثيات.</p>
    ${st.sectors.map(s => `<section class="card"><header class="card-h"><h3>قطاع ${esc(s.name)} <small class="muted" dir="ltr">${esc(s.code)}</small></h3>${all ? `<button class="btn ghost sm" data-rs="${s.id}">إعادة تسمية</button>` : ''}</header>
      ${st.centers.filter(c => c.sectorId === s.id).map(c => `<div class="struct-c"><b>${esc(c.name)}</b> <code dir="ltr">${esc(c.code)}</code> ${c.location ? `<small class="muted" dir="ltr">📍 ${c.location.lat}, ${c.location.lng}</small>` : '<small class="warn-t">بلا موقع</small>'} <button class="btn ghost sm" data-ec="${c.id}">تعديل</button>
        <ul>${st.teams.filter(t => t.centerId === c.id).map(t => `<li>${esc(t.name)} <code dir="ltr">${esc(t.code)}</code> <small class="muted">${esc(t.unit || '')}</small> <button class="btn ghost xs" data-et="${t.id}">تعديل</button></li>`).join('') || '<li class="muted">لا توجد فرق</li>'}</ul></div>`).join('') || '<p class="muted">لا توجد مراكز — أضف ثلاثة مراكز على الأقل للقطاع.</p>'}</section>`).join('')}`;
  const reload = async () => { S.structure = await api('/api/structure'); structure(box); };
  box.querySelector('#addC').onclick = () => modal('مركز جديد', `<label>القطاع<select name="sectorId">${options(st.sectors)}</select></label><div class="row2"><label>الاسم<input name="name" required></label><label>الرمز<input name="code" required dir="ltr" placeholder="NJ-C5"></label></div>${locFields(null)}`,
    { onSubmit: async v => { delete v.gmap; await api('/api/admin/centers', { method: 'POST', body: v }); toast('تمت الإضافة'); reload(); } }) && bindLoc();
  box.querySelector('#addT').onclick = () => modal('فرقة جديدة', `<label>المركز<select name="centerId">${options(st.centers)}</select></label><div class="row2"><label>الاسم<input name="name" required></label><label>الرمز<input name="code" required dir="ltr"></label></div><label>الوحدة / المركبة<input name="unit"></label>`,
    { onSubmit: async v => { await api('/api/admin/teams', { method: 'POST', body: v }); toast('تمت الإضافة'); reload(); } });
  box.querySelectorAll('[data-rs]').forEach(b => b.onclick = () => modal('إعادة تسمية القطاع', `<label>الاسم<input name="name" required value="${esc(sectorName(b.dataset.rs))}"></label>`, { onSubmit: async v => { await api(`/api/admin/sectors/${b.dataset.rs}`, { method: 'PATCH', body: v }); reload(); } }));
  box.querySelectorAll('[data-ec]').forEach(b => b.onclick = () => { const c = st.centers.find(x => x.id === b.dataset.ec); modal('تعديل المركز', `<label>الاسم<input name="name" required value="${esc(c.name)}"></label>${locFields(c.location)}`,
    { onSubmit: async v => { delete v.gmap; if (!v.lat || !v.lng) { delete v.lat; delete v.lng; } await api(`/api/admin/centers/${c.id}`, { method: 'PATCH', body: v }); toast('تم الحفظ'); reload(); } }); bindLoc(); });
  box.querySelectorAll('[data-et]').forEach(b => b.onclick = () => { const t = st.teams.find(x => x.id === b.dataset.et); modal('تعديل الفرقة', `<label>الاسم<input name="name" required value="${esc(t.name)}"></label><label>الوحدة<input name="unit" value="${esc(t.unit || '')}"></label><label>الحالة<select name="status">${options([{ value: '', label: 'دون تغيير' }, { value: 'available', label: 'متاحة' }, { value: 'busy', label: 'في مهمة' }, { value: 'off_duty', label: 'خارج المناوبة' }])}</select></label>`,
    { onSubmit: async v => { await api(`/api/admin/teams/${t.id}`, { method: 'PATCH', body: v }); reload(); } }); });
}

async function policy(box) {
  const s = await api('/api/settings'), p = s.policy;
  const v = x => x == null ? '' : x;
  box.innerHTML = `<form id="pf" class="stack"><div class="grid-2">
    <section class="card"><header class="card-h"><h3>الجلسات</h3></header><div class="row2"><label>انتهاء بعد عدم النشاط (دقيقة)<input type="number" name="sessionIdleMinutes" value="${p.sessionIdleMinutes}"></label><label>الحد الأقصى للجلسة (ساعة)<input type="number" name="sessionMaxHours" value="${p.sessionMaxHours}"></label></div></section>
    <section class="card"><header class="card-h"><h3>مدة الاحتفاظ (أيام) — فارغ = غير مضبوط ولا حذف آلي</h3></header><div class="row3">
      ${Object.entries({ incidents: 'البلاغات', notes: 'الملاحظات', requests: 'الطلبات', notifications: 'الإشعارات', audit: 'التدقيق (أرشفة)' }).map(([k, l]) => `<label>${l}<input type="number" name="r.${k}" value="${v(p.retentionDays[k])}"></label>`).join('')}</div>
      <button type="button" class="btn ghost sm" id="runRet">تشغيل سياسة الاحتفاظ الآن</button></section>
    <section class="card"><header class="card-h"><h3>التصدير والمرفقات</h3></header>
      <p class="small">الأدوار المسموح لها بتصدير المؤشرات المجمّعة (دون معرّفات):</p>${['sector_supervisor', 'sectors_manager'].map(r => `<label class="check"><input type="checkbox" name="ex.${r}" ${p.exportRoles.includes(r) ? 'checked' : ''}> ${r === 'sector_supervisor' ? 'مشرف القطاع' : 'مدير القطاعات'}</label>`).join('')}
      <label class="check"><input type="checkbox" name="allowAttachments" ${p.allowAttachments ? 'checked' : ''}> السماح بإرفاق صور في طلبات الصيانة</label><label>الحد الأقصى للصورة (ك.ب)<input type="number" name="maxAttachmentKb" value="${p.maxAttachmentKb}"></label></section>
    <section class="card"><header class="card-h"><h3>قنوات الإشعار</h3></header>
      <label class="check"><input type="checkbox" checked disabled> داخل التطبيق (مفعّلة)</label>
      ${['email', 'whatsapp', 'sms'].map(c => `<label class="check"><input type="checkbox" name="ch.${c}" ${p.notificationChannels[c] ? 'checked' : ''} ${p.approvedExternalChannels.includes(c) ? '' : 'disabled'}> ${({ email: 'بريد خارجي', whatsapp: 'WhatsApp', sms: 'رسائل نصية' })[c]} ${p.approvedExternalChannels.includes(c) ? '' : '<small class="muted">— غير معتمدة رسميًا</small>'}</label>`).join('')}
      <p class="muted small">لا تُفعّل أي قناة خارجية قبل تسجيل اعتمادها الرسمي من الجهة.</p></section>
  </div><div class="toolbar end"><button class="btn primary">حفظ السياسات</button></div></form>`;
  const form = box.querySelector('#pf');
  form.addEventListener('submit', async e => {
    e.preventDefault(); const fd = new FormData(form), g = k => fd.get(k);
    const body = { sessionIdleMinutes: g('sessionIdleMinutes'), sessionMaxHours: g('sessionMaxHours'), retentionDays: Object.fromEntries(['incidents', 'notes', 'requests', 'notifications', 'audit'].map(k => [k, g(`r.${k}`)])),
      exportRoles: ['sector_supervisor', 'sectors_manager'].filter(r => fd.has(`ex.${r}`)), allowAttachments: fd.has('allowAttachments'), maxAttachmentKb: g('maxAttachmentKb'),
      notificationChannels: Object.fromEntries(['email', 'whatsapp', 'sms'].map(c => [c, fd.has(`ch.${c}`)])) };
    try { await api('/api/settings/policy', { method: 'PUT', body }); toast('تم الحفظ'); } catch (err) { toast(err.message, 'err'); }
  });
  box.querySelector('#runRet').onclick = async () => { if (!confirm('تشغيل الحذف وفق مدد الاحتفاظ المضبوطة؟')) return; const r = await api('/api/admin/retention/run', { method: 'POST' }); toast('النتيجة: ' + Object.entries(r).map(([k, v]) => `${k}: ${v}`).join(' · ')); };
}

async function integrations(box) {
  const list = await api('/api/admin/integrations');
  const ap = { owner: 'مالك النظام', it: 'تقنية المعلومات', cybersecurity: 'الأمن السيبراني' };
  box.innerHTML = `<p class="muted">نقاط ربط جاهزة للأنظمة الداخلية. لا تُفعّل إلا بعد تسجيل موافقة مالك النظام وتقنية المعلومات والأمن السيبراني، ويُولَّد مفتاح يُعرض مرة واحدة ويُخزّن مُجزّأً فقط. راجع <code>docs/INTEGRATIONS.md</code>.</p>
    <div class="req-list">${list.map(i => `<article class="req-card"><header><b>${esc(i.name)}</b> ${badge({ pending_approval: 'بانتظار الموافقات', enabled: 'مفعّل', disabled: 'معطل' }[i.status], i.status === 'enabled' ? 'ok' : 'warn')}</header>
      <p>${esc(i.purpose)}</p><div class="meta" dir="ltr">${esc(i.direction)} · ${esc(i.endpoint)}</div>
      <ul class="approvals">${Object.entries(ap).map(([k, l]) => `<li>${i.approvals[k] ? `✔ ${l}: ${esc(i.approvals[k].approver)} <small class="muted">(${esc(i.approvals[k].reference)})</small>` : `○ ${l} <button class="btn ghost xs" data-ap="${i.id}|${k}">تسجيل الموافقة</button>`}</li>`).join('')}</ul>
      ${i.keyPrefix ? `<small class="muted">بادئة المفتاح: <code dir="ltr">${esc(i.keyPrefix)}…</code> · آخر استخدام ${fmtDT(i.lastUsedAt)}</small>` : ''}
      <footer>${i.status !== 'enabled' ? `<button class="btn sm primary" data-en="${i.id}">تفعيل</button>` : `<button class="btn sm" data-dis="${i.id}">تعطيل وإلغاء المفتاح</button>`}</footer></article>`).join('')}</div>`;
  box.querySelectorAll('[data-ap]').forEach(b => b.onclick = () => { const [id, kind] = b.dataset.ap.split('|'); modal(`موافقة ${ap[kind]}`, '<label>اسم المعتمد / الجهة<input name="approver" required></label><label>مرجع الموافقة (رقم خطاب/طلب)<input name="reference" required></label>',
    { onSubmit: async v => { await api(`/api/admin/integrations/${id}/approve`, { method: 'POST', body: { ...v, kind } }); integrations(box); } }); });
  box.querySelectorAll('[data-en]').forEach(b => b.onclick = async () => { try { const r = await api(`/api/admin/integrations/${b.dataset.en}/enable`, { method: 'POST' }); modal('مفتاح التكامل', `<p>${esc(r.note)}</p><code class="secret" dir="ltr">${esc(r.apiKey)}</code>`); integrations(box); } catch (e) { toast(e.message, 'err'); } });
  box.querySelectorAll('[data-dis]').forEach(b => b.onclick = async () => { await api(`/api/admin/integrations/${b.dataset.dis}/disable`, { method: 'POST' }); integrations(box); });
}

async function delegations(box) {
  const [list, us, rl] = await Promise.all([api('/api/admin/delegations'), api('/api/admin/users'), api('/api/admin/roles')]);
  box.innerHTML = `<p class="muted">مدير النظام لا يطّلع على البيانات الحساسة. أي اطلاع إضافي يتم بتفويض موثق لمستخدم محدد، بحاجة عمل ومعتمد ومرجع ومدة محددة، ويُسجّل في التدقيق.</p>
    <div class="toolbar end"><button class="btn primary" id="addD">+ تفويض موثق</button></div>
    ${list.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>المستخدم</th><th>الصلاحيات</th><th>النطاق</th><th>حاجة العمل / المرجع</th><th>المدة</th><th>الحالة</th><th></th></tr></thead><tbody>
      ${list.map(d => `<tr><td>${esc(d.userName)}</td><td><small>${d.perms.map(p => esc(rl.permissions[p])).join('، ')}</small></td><td>${d.scope === 'all' ? 'كل القطاعات' : esc(sectorName(d.sectorId))}</td><td><small>${esc(d.reason)}<br>${esc(d.approvedBy)} — ${esc(d.reference)}</small></td><td><small>${fmtDT(d.startsAt)} ← ${fmtDT(d.expiresAt)}</small></td><td>${d.active ? badge('ساري', 'ok') : badge('منتهٍ/ملغى', 'muted')}</td><td>${d.active ? `<button class="btn ghost sm" data-rv="${d.id}">إلغاء</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : emptyState('لا توجد تفويضات')}`;
  box.querySelector('#addD').onclick = () => modal('تفويض موثق مؤقت', `<label>المستخدم<select name="userId">${options(us.filter(u => u.id !== S.me.id).map(u => ({ value: u.id, label: `${u.displayName} — ${u.roleLabel}` })))}</select></label>
    <fieldset class="checks"><legend>الصلاحيات</legend>${Object.entries(rl.permissions).filter(([p]) => !['users.manage', 'delegation.manage', 'integrations.manage', 'settings.policy'].includes(p)).map(([p, l]) => `<label class="check"><input type="checkbox" name="perm" value="${p}"> ${esc(l)}</label>`).join('')}</fieldset>
    <div class="row2"><label>النطاق<select name="scope"><option value="sector">قطاع محدد</option><option value="all">كل القطاعات</option></select></label><label>القطاع<select name="sectorId">${options(S.structure.sectors)}</select></label></div>
    <label>حاجة العمل<textarea name="reason" rows="2" required></textarea></label><div class="row2"><label>المعتمد<input name="approvedBy" required></label><label>المرجع<input name="reference" required></label></div>
    <label>المدة (ساعات، حد أقصى 168)<input type="number" name="hours" value="8" min="1" max="168"></label>`,
  { wide: true, onSubmit: async (v, form) => { v.perms = [...form.querySelectorAll('[name=perm]:checked')].map(x => x.value); await api('/api/admin/delegations', { method: 'POST', body: v }); toast('تم تسجيل التفويض'); delegations(box); } });
  box.querySelectorAll('[data-rv]').forEach(b => b.onclick = async () => { await api(`/api/admin/delegations/${b.dataset.rv}/revoke`, { method: 'POST' }); delegations(box); });
}

async function audit(box, f = { action: '' }) {
  const d = await api('/api/admin/audit' + qs(f));
  box.innerHTML = `<div class="toolbar"><div class="alert ${d.chain.ok ? 'ok' : 'danger'}">${d.chain.ok ? `✔ سلسلة التدقيق سليمة (${num(d.chain.count)} سجل) — كل سجل مربوط بتجزئة السجل السابق` : `✖ انقطاع في سلسلة التدقيق عند ${esc(d.chain.brokenAt)}`}</div>
    <form class="filters inline" id="af"><label>نوع الحدث<select name="action">${options(['', 'auth', 'incident', 'delay', 'teamnote', 'alert', 'maintenance', 'supply', 'import', 'settings', 'user', 'structure', 'integration', 'delegation', 'export', 'retention'].map(x => ({ value: x, label: x || 'الكل' })), f.action)}</select></label></form></div>
    <div class="tbl-wrap"><table class="tbl compact"><thead><tr><th>الوقت</th><th>المستخدم</th><th>الدور</th><th>الحدث</th><th>الهدف</th><th>تفاصيل</th></tr></thead><tbody>
    ${d.items.map(a => `<tr><td><small>${fmtDT(a.at)}</small></td><td>${esc(a.actorName)}</td><td><small>${esc(a.actorRoleLabel)}</small></td><td><code dir="ltr">${esc(a.action)}</code></td><td dir="ltr"><small>${esc(a.target)}</small></td><td><small dir="ltr" class="mono">${esc(JSON.stringify(a.details)).slice(0, 160)}</small></td></tr>`).join('')}</tbody></table></div>`;
  box.querySelector('#af').onchange = e => audit(box, { action: e.target.value });
}
