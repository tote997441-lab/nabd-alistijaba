// 6) خريطة البلاغات: Google Maps Platform عند ضبط مفتاح مقيّد في بيئة الخادم، وإلا خريطة تخطيطية تجريبية.
// تفاصيل الموقع الدقيقة وروابط خرائط Google للمخوّلين فقط؛ وغيرهم يرون موقعًا تقريبيًا.
import { api, qs, esc, options, fmtT, ago, badge, emptyState, modal, toast } from '../ui.js';
import { S, can, setTitle, sectorName, centerName, teamName, typeLabel } from '../app.js';
import { statusBadge, teamStatus } from './drill.js';

const COLORS = { new: '#d6336c', en_route: '#f08c00', on_scene: '#1c7ed6', transporting: '#7048e8', closed: '#868e96' };
const SHAPES = { new: 'M12 2 L22 20 L2 20 Z', en_route: 'M12 2 L22 12 L12 22 L2 12 Z', on_scene: 'M12 3 A9 9 0 1 0 12.01 3 Z', transporting: 'M4 4 H20 V20 H4 Z', closed: 'M12 6 A6 6 0 1 0 12.01 6 Z' };
const icon = (s, p) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 24 24"><path d="${SHAPES[s]}" fill="${COLORS[s]}" stroke="#fff" stroke-width="2"/>${p === 'P1' ? '<circle cx="12" cy="13" r="2.6" fill="#fff"/>' : ''}</svg>`)}`;
const centerIcon = `data:image/svg+xml;charset=utf-8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24"><rect x="2" y="2" width="20" height="20" rx="5" fill="#0b7285" stroke="#fff" stroke-width="2"/><path d="M12 6v12M6 12h12" stroke="#fff" stroke-width="3"/></svg>')}`;

let gmapsLoading = null;
function loadGoogleMaps(key) {
  if (window.google?.maps) return Promise.resolve();
  gmapsLoading ||= new Promise((res, rej) => {
    window.__nabdMapsReady = res;
    const s = document.createElement('script');
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&callback=__nabdMapsReady&language=ar&region=SA&loading=async`;
    s.async = true; s.onerror = () => rej(new Error('تعذر تحميل Google Maps — تحقق من المفتاح وقيود النطاق'));
    document.head.appendChild(s);
  });
  return gmapsLoading;
}

export async function render(root) {
  setTitle('خريطة البلاغات');
  const cfg = await api('/api/maps/config');
  const f = { sectorId: S.me.scope === 'sector' ? S.me.sectorId : '', centerId: '', status: '', priority: '', hours: '6' };
  const statusOpts = [['new', 'جديد'], ['en_route', 'الفرقة في الطريق'], ['on_scene', 'وصلت للموقع'], ['transporting', 'نقل إلى المستشفى'], ['closed', 'مغلق']];
  root.innerHTML = `
    <form class="filters" id="mf">
      <label>القطاع<select name="sectorId">${options(S.structure.sectors.filter(s => S.me.scope !== 'sector' || s.id === S.me.sectorId), f.sectorId, { empty: S.me.scope === 'sector' ? undefined : 'كل القطاعات' })}</select></label>
      <label>المركز<select name="centerId"></select></label>
      <label>حالة البلاغ<select name="status">${options(statusOpts.map(([v, l]) => ({ value: v, label: l })), '', { empty: 'كل الحالات' })}</select></label>
      <label>الأولوية<select name="priority">${options(S.structure.priorities, '', { empty: 'كل الأولويات' })}</select></label>
      <label>الوقت<select name="hours">${options([{ value: '2', label: 'آخر ساعتين' }, { value: '6', label: 'آخر 6 ساعات' }, { value: '24', label: 'آخر 24 ساعة' }, { value: '168', label: 'آخر 7 أيام' }, { value: 'batch', label: 'آخر ملف معتمد' }], '6')}</select></label>
    </form>
    ${cfg.enabled ? '' : `<div class="alert info">لم يُضبط مفتاح Google Maps في بيئة الخادم، لذا تُعرض <b>خريطة تخطيطية تجريبية</b> بنفس البيانات والفلاتر. لتفعيل Google Maps راجع <code>docs/GOOGLE_MAPS.md</code> (مفتاح مقيّد بالنطاق وبواجهة Maps JavaScript API، يُحفظ في متغيرات البيئة أو مدير الأسرار فقط).</div>`}
    <div id="batchNote"></div>
    <div class="map-layout">
      <div class="map-box"><div id="map" class="map" role="region" aria-label="خريطة البلاغات"></div>
        <div class="map-legend">${statusOpts.map(([k, l]) => `<span><img src="${icon(k)}" alt="" width="16" height="16">${l}</span>`).join('')}<span><img src="${centerIcon}" alt="" width="16" height="16">مركز إسعاف</span><span><i class="pz"></i>منطقة ضغط</span></div>
      </div>
      <aside class="map-side"><div id="detail" class="card"><p class="muted">اختر علامة لعرض التفاصيل.</p></div><div id="side" class="card"></div></aside>
    </div>`;
  const form = root.querySelector('#mf');
  const fillCenters = () => { form.centerId.innerHTML = options(S.structure.centers.filter(c => !f.sectorId || c.sectorId === f.sectorId), f.centerId, { empty: 'كل المراكز' }); };
  fillCenters();
  let gm = null, overlays = [];
  if (cfg.enabled) {
    try {
      await loadGoogleMaps(cfg.key);
      gm = new google.maps.Map(root.querySelector('#map'), { center: { lat: 17.8, lng: 45.3 }, zoom: 7, mapId: cfg.mapId || undefined, gestureHandling: 'cooperative', streetViewControl: false });
    } catch (e) { toast(e.message, 'err'); }
  }
  const draw = async () => {
    const d = await api('/api/map/data' + qs(f.hours === 'batch' ? { ...f, hours: undefined, batch: 'latest' } : f));
    const note = root.querySelector('#batchNote');
    if (note) note.innerHTML = f.hours !== 'batch' ? '' : !d.batch ? '<div class="alert info">لا يوجد ملف معتمد بعد.</div>'
      : `<div class="alert info">آخر ملف معتمد: <b>${esc(d.batch.filename)}</b> — ${d.batch.added} بلاغ.${d.batch.noLocation ? ` منها <b>${d.batch.noLocation}</b> بلا موقع في الملف فلا تظهر على الخريطة. لإظهارها أضف لملف التصدير عمود «الإحداثيات» (مثل 17.49, 44.13) أو عمودي «خط العرض» و«خط الطول».` : ''}</div>`;
    showSide(root, d);
    if (gm) drawGoogle(gm, d, overlays, root); else drawSchematic(root.querySelector('#map'), d, root);
  };
  form.addEventListener('change', e => { f[e.target.name] = e.target.value; if (e.target.name === 'sectorId') { f.centerId = ''; fillCenters(); } draw(); });
  await draw();
}

function detailHtml(i, precision) {
  const exact = i.location?.precision === 'exact';
  return `<header class="card-h"><h3>${esc(i.ref)}</h3>${statusBadge(i.status)}</header>
    <dl class="dl"><dt>النوع</dt><dd>${esc(typeLabel(i.type))} · ${esc(i.priority)}</dd><dt>الفرقة</dt><dd>${esc(teamName(i.teamId))}</dd><dt>المركز</dt><dd>${esc(centerName(i.centerId))}</dd>
    <dt>الاستلام</dt><dd>${fmtT(i.receivedAt)} (${ago(i.receivedAt)})</dd>${i.hospitalName ? `<dt>المستشفى</dt><dd>${esc(i.hospitalName)}</dd>` : ''}
    <dt>الموقع</dt><dd>${i.location ? `${i.location.lat}, ${i.location.lng} <small class="muted">(${exact ? 'دقيق' : 'تقريبي'})</small>` : '—'}</dd></dl>
    ${exact ? `<div class="btn-row"><a class="btn sm" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${i.location.lat},${i.location.lng}">فتح الموقع في خرائط Google</a><a class="btn sm" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${i.location.lat},${i.location.lng}">الاتجاهات</a></div>` : '<p class="muted small">تفاصيل الموقع الدقيقة متاحة للمستخدمين المخولين فقط.</p>'}
    <a class="btn ghost sm" href="#/incident/${i.id}">مراحل البلاغ ←</a>`;
}

function showSide(root, d) {
  const active = d.incidents.filter(i => i.status !== 'closed');
  root.querySelector('#side').innerHTML = `<header class="card-h"><h3>الوضع الحالي</h3>${d.demo ? '<span class="tag demo">مواقع تجريبية</span>' : ''}</header>
    <div class="mini-kpis"><div><span>بلاغات نشطة</span><b>${active.length}</b></div><div><span>فرق متاحة</span><b>${d.centers.reduce((a, c) => a + c.available, 0)}</b></div></div>
    ${can('opsnote.write') ? '<button class="btn sm block" id="opsNote">+ ملاحظة تشغيلية</button>' : ''}
    <h4 class="sub-h">المراكز والفرق</h4>
    <ul class="center-list">${d.centers.map(c => `<li><b>${esc(c.name)}</b> ${badge(`نشط ${c.active} / متاح ${c.available}`, c.pressure >= 2 ? 'danger' : c.pressure >= 1 ? 'warn' : 'ok')}
      <div class="teams">${c.teams.map(t => `<span>${esc(t.name)} ${teamStatus(t.status)}</span>`).join('')}</div></li>`).join('') || '<li class="muted">لا توجد مراكز ضمن النطاق</li>'}</ul>`;
  root.querySelector('#opsNote')?.addEventListener('click', () => modal('ملاحظة تشغيلية', `<label>القطاع<select name="sectorId">${options(S.structure.sectors, '', { empty: 'عامة' })}</select></label><label>النص<textarea name="text" rows="3" required></textarea></label>`,
    { onSubmit: async v => { await api('/api/ops-notes', { method: 'POST', body: v }); toast('تم الحفظ وإشعار مشرف القطاع'); } }));
}

function drawGoogle(gm, d, overlays, root) {
  overlays.forEach(o => o.setMap(null)); overlays.length = 0;
  const bounds = new google.maps.LatLngBounds();
  const info = new google.maps.InfoWindow();
  for (const c of d.centers) {
    if (!c.location) continue;
    const m = new google.maps.Marker({ map: gm, position: c.location, icon: centerIcon, title: c.name, zIndex: 1 });
    overlays.push(m); bounds.extend(c.location);
    if (c.pressure >= 1) overlays.push(new google.maps.Circle({ map: gm, center: c.location, radius: Math.min(9000, 2500 + c.pressure * 1500), strokeColor: '#e03131', strokeOpacity: 0.5, fillColor: '#e03131', fillOpacity: 0.12 }));
    m.addListener('click', () => { info.setContent(`<b>${esc(c.name)}</b><br>نشط: ${c.active} · متاح: ${c.available}`); info.open(gm, m); });
  }
  for (const i of d.incidents) {
    if (!i.location) continue;
    const m = new google.maps.Marker({ map: gm, position: i.location, icon: icon(i.status, i.priority), title: `${i.ref} — ${i.statusLabel}`, zIndex: 5 });
    overlays.push(m); bounds.extend(i.location);
    m.addListener('click', () => { root.querySelector('#detail').innerHTML = detailHtml(i); });
  }
  if (!bounds.isEmpty()) gm.fitBounds(bounds, 40);
}

// خريطة تخطيطية (SVG) تُسقط الإحداثيات خطيًا — للعرض التجريبي عند غياب مفتاح Google Maps
function drawSchematic(el, d, root) {
  const pts = [...d.centers.filter(c => c.location).map(c => c.location), ...d.incidents.filter(i => i.location).map(i => i.location)];
  if (!pts.length) { el.innerHTML = emptyState('لا توجد مواقع ضمن الفلاتر'); return; }
  const W = 800, H = 520, pad = 40;
  let minLat = Math.min(...pts.map(p => p.lat)), maxLat = Math.max(...pts.map(p => p.lat)), minLng = Math.min(...pts.map(p => p.lng)), maxLng = Math.max(...pts.map(p => p.lng));
  const dl = Math.max(0.05, maxLat - minLat), dg = Math.max(0.05, maxLng - minLng);
  minLat -= dl * 0.08; maxLat += dl * 0.08; minLng -= dg * 0.08; maxLng += dg * 0.08;
  const sx = (W - 2 * pad) / (maxLng - minLng), sy = (H - 2 * pad) / (maxLat - minLat), sc = Math.min(sx, sy);
  const X = lng => pad + (lng - minLng) * sc + ((W - 2 * pad) - (maxLng - minLng) * sc) / 2;
  const Y = lat => H - pad - (lat - minLat) * sc - ((H - 2 * pad) - (maxLat - minLat) * sc) / 2;
  const sectorLabels = S.structure.sectors.map(s => { const cs = d.centers.filter(c => c.sectorId === s.id && c.location); if (!cs.length) return ''; const lat = cs.reduce((a, c) => a + c.location.lat, 0) / cs.length, lng = cs.reduce((a, c) => a + c.location.lng, 0) / cs.length; return `<text x="${X(lng)}" y="${Y(lat) - 34}" class="map-sector">${esc(s.name)}</text>`; }).join('');
  const zones = d.centers.filter(c => c.location && c.pressure >= 1).map(c => `<circle cx="${X(c.location.lng)}" cy="${Y(c.location.lat)}" r="${Math.min(46, 16 + c.pressure * 8)}" class="pzone"><title>منطقة ضغط: ${esc(c.name)}</title></circle>`).join('');
  const centers = d.centers.filter(c => c.location).map(c => `<image href="${centerIcon}" x="${X(c.location.lng) - 11}" y="${Y(c.location.lat) - 11}" width="22" height="22"><title>${esc(c.name)} — نشط ${c.active} / متاح ${c.available}</title></image>`).join('');
  const incs = d.incidents.filter(i => i.location).map((i, k) => `<image href="${icon(i.status, i.priority)}" x="${X(i.location.lng) - 10}" y="${Y(i.location.lat) - 10}" width="20" height="20" class="mk" data-i="${k}" tabindex="0" role="button" aria-label="${esc(i.ref)} ${esc(i.statusLabel)}"><title>${esc(i.ref)} — ${esc(i.statusLabel)}</title></image>`).join('');
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" class="schematic"><defs><pattern id="g" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" class="gridp"/></pattern></defs>
    <rect width="${W}" height="${H}" fill="url(#g)"/>${zones}${sectorLabels}${centers}${incs}<text x="${W - 10}" y="${H - 10}" class="axis" text-anchor="end">خريطة تخطيطية تجريبية — ليست خريطة ملاحة</text></svg>`;
  const list = d.incidents.filter(i => i.location);
  el.querySelectorAll('.mk').forEach(m => { const fn = () => { root.querySelector('#detail').innerHTML = detailHtml(list[+m.dataset.i]); }; m.addEventListener('click', fn); m.addEventListener('keydown', e => e.key === 'Enter' && fn()); });
}
