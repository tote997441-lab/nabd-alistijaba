// 2) التنقل الهرمي: القطاع ← المركز ← الفرقة ← البلاغ، وفق صلاحيات المستخدم (يتحقق الخادم من النطاق).
import { api, qs, esc, num, pct, mins, trendBadge, lineChart, donut, fmtDT, fmtT, ago, badge, modal, options, toast, emptyState } from '../ui.js';
import { S, can, setTitle, filtersBar, bindFilters, filterQuery, stageLabel, stageShort, reasonLabel, typeLabel, prioLabel, sectorName, centerName, teamName } from '../app.js';
import { settingsNotice } from './overview.js';
import { delayNoteForm } from './delays.js';

const GRAN = { day: { adv: 'يوميًا', adj: 'اليومي' }, week: { adv: 'أسبوعيًا', adj: 'الأسبوعي' }, month: { adv: 'شهريًا', adj: 'الشهري' } };
// جدول شهري مختصر يظهر فقط عند التجميع الشهري (فترة سنة مثلًا)
function monthlyTable(series) {
  if (series.granularity !== 'month') return '';
  const rows = series.sector.map((p, i) => ({ ...p, all: series.all[i] })).filter(p => p.n);
  return `<details class="sub"><summary>الأرقام الشهرية</summary><div class="tbl-wrap"><table class="tbl compact"><thead><tr><th>الشهر</th><th>البلاغات</th><th>المتوسط</th><th>الالتزام</th><th>متوسط القطاعات</th></tr></thead><tbody>
    ${rows.map(p => `<tr><td>${esc(p.label)}</td><td>${num(p.n)}</td><td>${mins(p.value)}</td><td>${pct(p.compliance)}</td><td>${mins(p.all?.value)}</td></tr>`).join('')}</tbody></table></div></details>`;
}

export async function render(root, { name, id }) {
  if (name === 'sector') return sectorView(root, id);
  if (name === 'center') return centerView(root, id);
  if (name === 'team') return teamView(root, id);
  if (name === 'incident') return incidentView(root, id);
}

function crumbs(items) {
  return `<nav class="crumbs" aria-label="مسار التنقل">${items.map((c, i) => i < items.length - 1 && c.href ? `<a href="${c.href}">${esc(c.label)}</a>` : `<span>${esc(c.label)}</span>`).join('<i>‹</i>')}</nav>`;
}
const STATUS = { new: ['جديد', 'st-new'], en_route: ['الفرقة في الطريق', 'st-route'], on_scene: ['وصلت للموقع', 'st-scene'], transporting: ['نقل إلى المستشفى', 'st-trans'], closed: ['مغلق', 'st-closed'] };
export const statusBadge = s => `<span class="badge ${STATUS[s]?.[1] || ''}">${esc(STATUS[s]?.[0] || s)}</span>`;

export function stageTable(stats, trends, { sectorStats } = {}) {
  return `<div class="tbl-wrap"><table class="tbl stages"><thead><tr><th>المرحلة</th><th>المتوسط</th><th>الوسيط</th><th>p90</th><th>الالتزام بالمستهدف</th><th>التجاوزات</th>${sectorStats ? '<th>متوسط القطاع</th>' : ''}<th>اتجاه الالتزام</th><th>اتجاه المتوسط</th></tr></thead><tbody>
  ${S.structure.stages.map(s => { const a = stats[s.key], t = trends?.[s.key]; if (!a) return ''; return `<tr class="${s.key === 'response' ? 'em' : ''}">
    <th scope="row">${esc(s.label)}</th><td>${mins(a.mean)}</td><td>${mins(a.median)}</td><td>${mins(a.p90)}</td>
    <td>${a.targetStatus === 'set' ? `<div class="meter"><i style="width:${a.compliance ?? 0}%" class="${a.compliance >= 80 ? 'good' : a.compliance >= 60 ? 'mid' : 'low'}"></i></div>${pct(a.compliance)}` : '<small class="muted">لم يُحدد المستهدف</small>'}</td>
    <td>${num(a.breaches)}${Object.keys(a.delayReasons).length ? `<small class="block muted">${Object.entries(a.delayReasons).sort((x, y) => y[1] - x[1]).slice(0, 2).map(([k, v]) => `${esc(reasonLabel(k))} (${v})`).join('، ')}</small>` : ''}</td>
    ${sectorStats ? `<td>${mins(sectorStats[s.key]?.mean)}</td>` : ''}
    <td>${trendBadge(t?.compliance, { compact: true })}</td><td>${trendBadge(t?.mean, { compact: true })}</td></tr>`; }).join('')}
  </tbody></table></div>
  <p class="muted small">الالتزام = نسبة البلاغات المنجزة ضمن المستهدف المعتمد لنوعها وأولويتها. الاتجاه يُفسَّر بحسب نوع المؤشر: ارتفاع الالتزام تحسن، وانخفاض الزمن تحسن. هامش الاستقرار: ±${num(S.settings.trend.stableMarginPct)}% للأزمنة و±${num(S.settings.trend.stableMarginPoints)} نقطة للالتزام.</p>`;
}

function reasonsDonut(r) {
  const parts = Object.entries(r).sort((a, b) => b[1] - a[1]).map(([k, v], i) => ({ label: reasonLabel(k), value: v, i: i % 8 }));
  return donut(parts);
}

async function sectorView(root, id) {
  const draw = async () => {
    const d = await api(`/api/sectors/${id}` + qs(filterQuery({ sectorId: undefined, centerId: undefined, teamId: undefined })));
    setTitle(`قطاع ${d.sector.name}`);
    const sm = d.summary;
    root.innerHTML = `${crumbs([{ label: 'المؤشر العام', href: '#/' }, { label: `قطاع ${d.sector.name}` }])}
      ${filtersBar({ sector: false, center: false, team: false })}${settingsNotice(S.settings.approvalStatus)}
      <section class="kpis">
        <article class="kpi vol"><span class="kpi-l">حجم البلاغات</span><b class="kpi-v">${num(sm.volume)}</b><div class="kpi-t">${trendBadge(sm.volumeTrend)}</div><small>مرجعي ${num(sm.refVolume)}</small></article>
        <article class="kpi"><span class="kpi-l">الالتزام — الاستجابة</span><b class="kpi-v">${pct(sm.stats.response.compliance)}</b><div class="kpi-t">${trendBadge(sm.trends.response.compliance)}</div><small>مرجعي ${pct(sm.trends.response.refCompliance)}</small></article>
        <article class="kpi"><span class="kpi-l">جودة الاستجابة (مركب)</span><b class="kpi-v">${num(sm.stats.response.score)}</b><div class="kpi-t">${trendBadge(sm.trends.response.score)}</div><small>مرجعي ${num(sm.trends.response.refScore)}</small></article>
        <article class="kpi"><span class="kpi-l">تجاوزات الاستجابة</span><b class="kpi-v">${num(sm.stats.response.breaches)}</b><small>من ${num(sm.stats.response.withTarget)} بلاغ له مستهدف</small></article>
      </section>
      <section class="card"><header class="card-h"><h3>اتجاه ${esc(stageLabel(d.series.stage))} ${GRAN[d.series.granularity].adv}</h3><small>${d.series.granularity === 'month' ? '' : 'اختر «آخر سنة» من الفترة لعرض المنحنى الشهري · '}يُغيَّر المؤشر من «نوع المؤشر»</small></header>
        ${lineChart({ series: [{ label: 'القطاع', cls: 'team', dots: true, points: d.series.sector }, { label: 'متوسط القطاعات الأربعة', cls: 'sector', points: d.series.all }],
          hLines: [{ label: 'متوسط القطاع في الفترة السابقة', cls: 'prev', value: d.series.sectorPrevAvg }], yLabel: stageLabel(d.series.stage) })}
        ${monthlyTable(d.series)}</section>
      <section class="card"><header class="card-h"><h3>مراحل دورة البلاغ — القطاع</h3></header>${stageTable(sm.stats, sm.trends)}</section>
      <div class="grid-2-1">
        <section class="card"><header class="card-h"><h3>المراكز</h3></header><div class="tbl-wrap"><table class="tbl"><thead><tr><th>المركز</th><th>الفرق</th><th>البلاغات</th><th>الالتزام (استجابة)</th><th>المتوسط</th><th>الاتجاه</th></tr></thead><tbody>
          ${d.centers.map(c => `<tr><td><a href="#/center/${c.id}">${esc(c.name)}</a></td><td>${c.teams}</td><td>${num(c.volume)} ${trendBadge(c.volumeTrend, { compact: true })}</td><td>${pct(c.stats.response.compliance)}</td><td>${mins(c.stats.response.mean)}</td><td>${trendBadge(c.trends.response.compliance, { compact: true })}</td></tr>`).join('')}
        </tbody></table></div></section>
        <section class="card"><header class="card-h"><h3>أسباب التأخير المسجلة</h3></header>${reasonsDonut(d.delayReasons)}</section>
      </div>`;
    bindFilters(root, draw);
  };
  await draw();
}

async function centerView(root, id) {
  const draw = async () => {
    const d = await api(`/api/centers/${id}` + qs(filterQuery({ sectorId: undefined, centerId: undefined, teamId: undefined })));
    setTitle(d.center.name);
    const sm = d.summary;
    root.innerHTML = `${crumbs([{ label: 'المؤشر العام', href: '#/' }, { label: `قطاع ${sectorName(d.center.sectorId)}`, href: `#/sector/${d.center.sectorId}` }, { label: d.center.name }])}
      ${filtersBar({ sector: false, center: false, team: false })}
      <section class="kpis">
        <article class="kpi vol"><span class="kpi-l">حجم البلاغات</span><b class="kpi-v">${num(sm.volume)}</b><div class="kpi-t">${trendBadge(sm.volumeTrend)}</div></article>
        <article class="kpi"><span class="kpi-l">الالتزام — الاستجابة</span><b class="kpi-v">${pct(sm.stats.response.compliance)}</b><div class="kpi-t">${trendBadge(sm.trends.response.compliance)}</div><small>متوسط القطاع ${pct(d.sectorStats.response.compliance)}</small></article>
        <article class="kpi"><span class="kpi-l">متوسط زمن الاستجابة</span><b class="kpi-v">${mins(sm.stats.response.mean)}</b><div class="kpi-t">${trendBadge(sm.trends.response.mean)}</div><small>متوسط القطاع ${mins(d.sectorStats.response.mean)}</small></article>
      </section>
      <section class="card"><header class="card-h"><h3>مراحل دورة البلاغ — المركز</h3></header>${stageTable(sm.stats, sm.trends, { sectorStats: d.sectorStats })}</section>
      <div class="grid-2-1">
      <section class="card"><header class="card-h"><h3>الفرق</h3></header><div class="tbl-wrap"><table class="tbl"><thead><tr><th>الفرقة</th><th>الحالة</th><th>البلاغات</th><th>الالتزام</th><th>التحرك</th><th>الوصول</th><th>التسليم</th><th>الجاهزية</th></tr></thead><tbody>
        ${d.teams.map(t => `<tr><td><a href="#/team/${t.id}">${esc(t.name)}</a></td><td>${teamStatus(t.status)}</td><td>${num(t.volume)}</td><td>${pct(t.stats.response.compliance)} ${trendBadge(t.trends.response.compliance, { compact: true })}</td><td>${mins(t.stats.departure.mean)}</td><td>${mins(t.stats.travel.mean)}</td><td>${mins(t.stats.handover.mean)}</td><td>${mins(t.stats.turnaround.mean)}</td></tr>`).join('')}
      </tbody></table></div></section>
      <section class="card"><header class="card-h"><h3>أسباب التأخير</h3></header>${reasonsDonut(d.delayReasons)}</section></div>`;
    bindFilters(root, draw);
  };
  await draw();
}

export const teamStatus = s => ({ available: badge('متاحة', 'ok'), busy: badge('في مهمة', 'warn'), off_duty: badge('خارج المناوبة', 'muted') }[s] || badge(s));

export async function teamView(root, id, { selfPortal = false } = {}) {
  const draw = async () => {
    const d = await api(`/api/teams/${id}` + qs(filterQuery({ sectorId: undefined, centerId: undefined, teamId: undefined })));
    const t = d.team, sm = d.summary, stage = d.series.stage;
    setTitle(selfPortal ? `لوحة فرقتي — ${t.name}` : t.name);
    root.innerHTML = `${selfPortal ? '' : crumbs([{ label: 'المؤشر العام', href: '#/' }, { label: `قطاع ${sectorName(t.sectorId)}`, href: can('team.view') && S.me.scope !== 'team' ? `#/sector/${t.sectorId}` : null }, { label: centerName(t.centerId), href: S.me.scope !== 'team' ? `#/center/${t.centerId}` : null }, { label: t.name }])}
      <div class="team-head"><div><h2>${esc(t.name)}</h2><small class="muted">${esc(centerName(t.centerId))} · ${esc(sectorName(t.sectorId))} · ${esc(t.unit || '')}</small></div>${teamStatus(t.status)}</div>
      ${filtersBar({ sector: false, center: false, team: false })}
      <section class="kpis">
        <article class="kpi vol"><span class="kpi-l">البلاغات المباشرة</span><b class="kpi-v">${num(sm.volume)}</b><div class="kpi-t">${trendBadge(sm.volumeTrend)}</div><small>مرجعي ${num(sm.refVolume)}</small></article>
        <article class="kpi"><span class="kpi-l">الالتزام — ${esc(stageShort(stage))}</span><b class="kpi-v">${pct(sm.stats[stage].compliance)}</b><div class="kpi-t">${trendBadge(sm.trends[stage].compliance)}</div><small>القطاع ${pct(d.sectorStats[stage].compliance)}</small></article>
        <article class="kpi"><span class="kpi-l">المتوسط — ${esc(stageShort(stage))}</span><b class="kpi-v">${mins(sm.stats[stage].mean)}</b><div class="kpi-t">${trendBadge(sm.trends[stage].mean)}</div><small>متوسطك السابق ${mins(d.series.teamPrevAvg)} · القطاع ${mins(d.series.sectorAvg)}</small></article>
        <article class="kpi"><span class="kpi-l">المؤشر المعدّل (عادل)</span><b class="kpi-v">${num(d.fair[stage]?.index)}</b><small>تغطية البيانات ${num(d.fair[stage]?.coverage)}% · 100 = مطابق للمتوقع</small></article>
      </section>
      <section class="card"><header class="card-h"><h3>اتجاه ${esc(stageLabel(stage))} ${GRAN[d.series.granularity].adv}</h3><small>يُغيَّر من «نوع المؤشر» في المرشحات</small></header>
        ${lineChart({ series: [{ label: 'الفرقة', cls: 'team', dots: true, points: d.series.team }, { label: `متوسط القطاع ${GRAN[d.series.granularity].adj}`, cls: 'sector', points: d.series.sector }],
          hLines: [{ label: 'متوسط الفرقة في الفترة السابقة', cls: 'prev', value: d.series.teamPrevAvg }, { label: 'متوسط القطاع للفترة', cls: 'sectoravg', value: d.series.sectorAvg }], yLabel: stageLabel(stage) })}
      </section>
      <section class="card"><header class="card-h"><h3>مراحل دورة البلاغ — الفرقة مقابل القطاع</h3></header>${stageTable(sm.stats, sm.trends, { sectorStats: d.sectorStats })}</section>
      <div class="grid-2">
        <section class="card"><header class="card-h"><h3>البلاغات الأخيرة</h3><small>مرجع غير معرّف — دون بيانات مرضى</small></header>${incidentTable(d.recent)}</section>
        <section class="card"><header class="card-h"><h3>ملاحظات التأخير للفرقة</h3>${can('delay.create') ? '<button class="btn sm" id="addDelay">+ ملاحظة تأخير</button>' : ''}</header>
          ${d.delayNotes.length ? `<ul class="notes">${d.delayNotes.slice(0, 8).map(n => `<li><a href="#/delays?id=${n.id}"><b>${esc(n.incidentRef)}</b> · ${esc(stageShort(n.stage))} · ${esc(reasonLabel(n.reason))}</a> ${noteStatusBadge(n.status)}<p>${esc(n.text)}</p><small>${esc(n.createdByRoleLabel)} · ${ago(n.createdAt)}${n.replies.length ? ` · ${n.replies.length} رد` : ''}</small></li>`).join('')}</ul>` : emptyState('لا توجد ملاحظات')}
          <h4 class="sub-h">أسباب التأخير المسجلة</h4>${reasonsDonut(d.delayReasons)}
        </section>
      </div>
      ${d.privateNotes !== undefined ? `<section class="card private"><header class="card-h"><h3>ملاحظات وتوجيهات المشرف الخاصة</h3><small>🔒 لا تظهر للفرق — تظهر لمشرف القطاع ومدير القطاعات فقط</small>${can('teamnote.write') ? '<button class="btn sm" id="addTNote">+ ملاحظة خاصة</button>' : ''}</header>
        ${d.privateNotes.length ? `<ul class="notes">${d.privateNotes.map(n => `<li><b>${esc({ guidance: 'توجيه', commendation: 'إشادة', concern: 'ملاحظة' }[n.kind] || n.kind)}</b> — ${esc(n.text)}<small class="block">${esc(n.byName)} · ${fmtDT(n.at)}</small></li>`).join('')}</ul>` : emptyState('لا توجد ملاحظات خاصة')}</section>` : ''}`;
    root.querySelector('#addDelay')?.addEventListener('click', () => delayNoteForm({ teamId: t.id, onDone: draw }));
    root.querySelector('#addTNote')?.addEventListener('click', () => modal('ملاحظة خاصة على الفرقة', `
      <label>النوع<select name="kind"><option value="guidance">توجيه</option><option value="commendation">إشادة</option><option value="concern">ملاحظة أداء</option></select></label>
      <label>النص<textarea name="text" rows="4" required maxlength="1000"></textarea></label><p class="muted small">ملاحظة خاصة لا تظهر للفرقة ولا للفرق الأخرى.</p>`,
      { onSubmit: async v => { await api('/api/team-notes', { method: 'POST', body: { ...v, teamId: t.id } }); toast('تم حفظ الملاحظة'); draw(); } }));
    bindFilters(root, draw);
  };
  await draw();
}

export const noteStatusBadge = s => badge({ new: 'جديدة', in_review: 'قيد المراجعة', resolved: 'تمت المعالجة', needs_followup: 'تحتاج متابعة' }[s] || s, { new: 'info', in_review: 'warn', resolved: 'ok', needs_followup: 'danger' }[s]);

export function incidentTable(list) {
  if (!list.length) return emptyState('لا توجد بلاغات ضمن نطاقك للفترة');
  return `<div class="tbl-wrap"><table class="tbl compact"><thead><tr><th>المرجع</th><th>الاستلام</th><th>النوع / الأولوية</th><th>الحالة</th><th>الاستجابة</th></tr></thead><tbody>
    ${list.map(i => { const r = i.times.on_scene_at ? (new Date(i.times.on_scene_at) - new Date(i.times.received_at)) / 60000 : null; return `<tr><td><a href="#/incident/${i.id}">${esc(i.ref)}</a>${i.corrected ? ' <span class="tag" title="يوجد تصحيح موثق">مصحح</span>' : ''}</td><td>${fmtDT(i.times.received_at)}</td><td>${esc(typeLabel(i.type))}<small class="block muted">${esc(i.priority)}</small></td><td>${statusBadge(i.status)}</td><td>${mins(r == null ? null : Math.round(r * 10) / 10)}</td></tr>`; }).join('')}
  </tbody></table></div>`;
}

async function incidentView(root, id) {
  const d = await api(`/api/incidents/${id}`);
  const i = d.incident;
  setTitle(`البلاغ ${i.ref}`);
  const draw = () => {
    root.innerHTML = `${crumbs([{ label: 'المؤشر العام', href: '#/' }, { label: sectorName(i.sectorId), href: S.me.scope !== 'team' ? `#/sector/${i.sectorId}` : null }, { label: teamName(i.teamId), href: `#/team/${i.teamId}` }, { label: i.ref }])}
    <div class="team-head"><div><h2>${esc(i.ref)} ${i.demo ? '<span class="tag demo">تجريبي</span>' : ''}</h2><small class="muted">${esc(typeLabel(i.type))} · ${esc(prioLabel(i.priority))} · ${esc(teamName(i.teamId))} · ${esc(centerName(i.centerId))}</small></div>${statusBadge(i.status)}</div>
    <div class="grid-2-1">
      <section class="card"><header class="card-h"><h3>مراحل دورة البلاغ</h3><small>الأوقات الفعّالة بعد أي تصحيح موثق؛ الأصل محفوظ</small></header>
        <ol class="timeline">${S.structure.events.map((e, idx) => { const v = i.times[e.key], o = d.originalTimes[e.key], st = idx > 0 ? d.stages[idx - 1] : null; return `<li class="${v ? 'done' : 'pending'} ${st?.breach ? 'breach' : ''}">
          <span class="tl-n">${idx + 1}</span><div><b>${esc(e.label)}</b><span class="tl-time">${v ? fmtT(v) : 'لم يسجل'}${v && o && v !== o ? ` <s title="الوقت الأصلي">${fmtT(o)}</s> <span class="tag">مصحح</span>` : ''}</span>
          ${st && st.duration != null ? `<small>${esc(stageShort(st.key))}: ${mins(st.duration)}${st.target != null ? ` / المستهدف ${mins(st.target)}` : ''} ${st.breach ? '<span class="badge danger">تجاوز</span>' : st.target != null ? '<span class="badge ok">ضمن المستهدف</span>' : ''}${st.reasons.length ? ` — السبب: ${st.reasons.map(reasonLabel).join('، ')}` : ''}</small>` : ''}</div></li>`; }).join('')}</ol>
        <div class="resp-total">زمن الاستجابة الكلي: <b>${mins(d.stages.find(s => s.key === 'response').duration)}</b>${d.stages.find(s => s.key === 'response').target != null ? ` / المستهدف ${mins(d.stages.find(s => s.key === 'response').target)}` : ''}</div>
      </section>
      <div>
        <section class="card"><header class="card-h"><h3>بيانات التشغيل</h3></header><dl class="dl">
          <dt>المسافة</dt><dd>${i.distanceKm != null ? num(i.distanceKm) + ' كم' : '—'}</dd><dt>ظروف الطريق</dt><dd>${esc({ normal: 'عادية', congested: 'مزدحمة', unpaved: 'غير معبدة', weather: 'ظروف جوية' }[i.road] || '—')}</dd>
          <dt>جاهزية الفرقة</dt><dd>${esc({ at_center: 'في المركز', returning: 'عائدة من مهمة' }[i.teamReadiness] || '—')}</dd><dt>انتظار المستشفى</dt><dd>${i.hospitalWaitMin != null ? mins(i.hospitalWaitMin) : '—'}</dd>
          ${i.hospitalName ? `<dt>المستشفى</dt><dd>${esc(i.hospitalName)}</dd>` : ''}
          ${i.patientRef ? `<dt>مرجع المريض (غير معرّف)</dt><dd><code>${esc(i.patientRef)}</code></dd>` : ''}
          <dt>الموقع</dt><dd>${i.location ? `${i.location.lat}, ${i.location.lng} <small class="muted">(${i.location.precision === 'exact' ? 'دقيق' : 'تقريبي ≈ 1 كم'})</small>${i.location.precision === 'exact' ? `<br><a target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${i.location.lat},${i.location.lng}">فتح في خرائط Google</a>` : ''}` : '<small class="muted">غير متاح لدورك</small>'}</dd>
        </dl></section>
        <section class="card"><header class="card-h"><h3>التصحيحات الموثقة</h3>${d.canCorrect ? '<button class="btn sm" id="addCorr">+ تصحيح موثق</button>' : ''}</header>
          ${d.corrections.length ? `<ul class="notes">${d.corrections.map(c => `<li><b>${esc(S.structure.events.find(e => e.key === c.event)?.label)}</b>: ${fmtT(c.originalValue)} ← ${fmtT(c.newValue)}<p>${esc(c.reason)}</p><small>${esc(c.byName)} · ${fmtDT(c.at)}</small></li>`).join('')}</ul>` : emptyState('لا توجد تصحيحات')}
          <p class="muted small">لا تُعدّل السجلات الأصلية. أي تصحيح يُسجّل بسبب إلزامي ويظهر بجانب الأصل في سجل التدقيق.</p></section>
        <section class="card"><header class="card-h"><h3>ملاحظات التأخير</h3>${can('delay.create') ? '<button class="btn sm" id="addDelay">+ ملاحظة</button>' : ''}</header>
          ${d.delayNotes.length ? `<ul class="notes">${d.delayNotes.map(n => `<li><a href="#/delays?id=${n.id}">${esc(stageShort(n.stage))} · ${esc(reasonLabel(n.reason))}</a> ${noteStatusBadge(n.status)}<p>${esc(n.text)}</p></li>`).join('')}</ul>` : emptyState('لا توجد ملاحظات')}</section>
      </div>
    </div>`;
    root.querySelector('#addDelay')?.addEventListener('click', () => delayNoteForm({ incident: i, onDone: () => incidentView(root, id) }));
    root.querySelector('#addCorr')?.addEventListener('click', () => modal('تصحيح موثق لتوقيت مرحلة', `
      <label>المرحلة<select name="event">${options(S.structure.events.map(e => ({ value: e.key, label: e.label })))}</select></label>
      <label>التوقيت الصحيح<input type="datetime-local" name="newValue" required step="1"></label>
      <label>سبب التصحيح والمرجع<textarea name="reason" rows="3" required minlength="10" placeholder="مثال: تأخر ضغط زر الوصول، تم التحقق من سجل AVL رقم …"></textarea></label>
      <p class="muted small">يبقى التوقيت الأصلي محفوظًا، ويُسجّل التصحيح في سجل التدقيق باسمك.</p>`,
      { onSubmit: async v => { await api(`/api/incidents/${id}/corrections`, { method: 'POST', body: { ...v, newValue: new Date(v.newValue).toISOString() } }); toast('تم تسجيل التصحيح'); incidentView(root, id); } }));
  };
  draw();
}
