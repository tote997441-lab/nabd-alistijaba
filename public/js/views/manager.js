// 5) شاشة مدير القطاعات: مقارنة القطاعات والفترات، مناطق الضغط، توقعات الذروة، التكليفات والملاحظات الإدارية.
import { api, qs, esc, num, pct, mins, trendBadge, fmtDT, fmtT, ago, badge, modal, toast, emptyState, options, fmtD } from '../ui.js';
import { S, setTitle, filtersBar, bindFilters, filterQuery, sectorName, stageShort } from '../app.js';
import { settingsNotice } from './overview.js';
import { recurringCard } from './insights.js';

export async function render(root) {
  setTitle('شاشة مدير القطاعات');
  const draw = async () => {
    const q = filterQuery();
    const [ov, fc, map, fups, alerts] = await Promise.all([api('/api/dashboard/overview' + qs(q)), api('/api/forecast'), api('/api/map/data'), api('/api/followups'), api('/api/alerts')]);
    const stage = ov.filters.stage;
    const escalated = alerts.items.filter(a => a.status === 'escalated');
    root.innerHTML = `${filtersBar({ team: false })}${settingsNotice(ov.settingsStatus)}<div id="recur"></div>
      <section class="card"><header class="card-h"><h3>مقارنة القطاعات — ${esc(stageShort(stage))}</h3><small>الفترة ${fmtD(ov.period.from)}–${fmtD(ov.period.to)} مقابل ${fmtD(ov.period.refFrom)}–${fmtD(ov.period.refTo)}</small></header>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>القطاع</th><th>البلاغات (عبء)</th><th>الحالي: الالتزام</th><th>المرجعي</th><th>الاتجاه</th><th>المتوسط</th><th>المرجعي</th><th>الاتجاه</th><th>المركب</th><th>التجاوزات</th></tr></thead><tbody>
        ${ov.sectors.map(s => { const st = s.stats[stage], t = s.trends[stage]; return `<tr><td><a href="#/sector/${s.id}">${esc(s.name)}</a></td><td>${num(s.volume)} <small class="muted">(${num(s.refVolume)})</small> ${trendBadge(s.volumeTrend, { compact: true })}</td>
          <td><b>${pct(st.compliance)}</b></td><td>${pct(t.refCompliance)}</td><td>${trendBadge(t.compliance, { compact: true })}</td><td>${mins(st.mean)}</td><td>${mins(t.refMean)}</td><td>${trendBadge(t.mean, { compact: true })}</td><td>${num(st.score)}</td><td>${num(st.breaches)}</td></tr>`; }).join('')}
        </tbody></table></div></section>
      <div class="grid-2">
        <section class="card"><header class="card-h"><h3>مناطق الضغط الآن</h3><a class="btn sm" href="#/map">الخريطة</a></header>
          <div class="tbl-wrap"><table class="tbl compact"><thead><tr><th>المركز</th><th>القطاع</th><th>بلاغات نشطة</th><th>فرق متاحة</th><th>الضغط</th></tr></thead><tbody>
          ${map.centers.slice().sort((a, b) => b.pressure - a.pressure).slice(0, 8).map(c => `<tr><td>${esc(c.name)}</td><td>${esc(sectorName(c.sectorId))}</td><td>${c.active}</td><td>${c.available}</td><td>${badge(c.pressure >= 2 ? 'مرتفع' : c.pressure >= 1 ? 'متوسط' : 'منخفض', c.pressure >= 2 ? 'danger' : c.pressure >= 1 ? 'warn' : 'ok')}</td></tr>`).join('')}</tbody></table></div></section>
        <section class="card"><header class="card-h"><h3>توقعات الذروة للقطاعات الأربعة</h3><a class="btn sm" href="#/forecast">التفاصيل</a></header>
          <ul class="fc-mini">${fc.items.map(f => `<li class="lvl-${f.level || 'na'}"><b>${esc(f.sector.name)}</b>${f.status === 'ok'
            ? `<span>${f.peak ? `ذروة ${fmtT(f.peak.start)}–${fmtT(f.peak.end)} · ≈${num(f.peak.expectedTotal)} بلاغ` : 'لا ذروة متوقعة'}</span><span>${badge(fc.levelLabels[f.level], { critical: 'danger', high: 'danger', watch: 'warn', normal: 'ok' }[f.level] || 'muted')} ثقة ${esc(f.confidenceLabel)} (${Math.round(f.confidence * 100)}%)</span>`
            : `<span class="muted">${esc(f.reasons?.[0] || 'غير متاح')}</span>`}</li>`).join('')}</ul></section>
      </div>
      <div class="grid-2">
        <section class="card"><header class="card-h"><h3>تكليفات المتابعة</h3><button class="btn primary sm" id="newFup">+ تكليف قطاع</button></header>
          ${fups.length ? `<ul class="notes">${fups.map(f => `<li><b>${esc(sectorName(f.sectorId))}</b>: ${esc(f.title)} ${badge(f.status === 'done' ? 'منجز' : f.overdue ? 'متأخر' : 'مفتوح', f.status === 'done' ? 'ok' : f.overdue ? 'danger' : 'warn')}
            <small class="block muted">الاستحقاق ${fmtDT(f.dueAt)}</small>${f.responses.map(x => `<div class="reply">↳ ${esc(x.text)} <small>${esc(x.byName)} · ${ago(x.at)}</small></div>`).join('')}</li>`).join('')}</ul>` : emptyState('لا توجد تكليفات')}</section>
        <section class="card"><header class="card-h"><h3>تنبيهات مصعّدة</h3><button class="btn sm" id="adminNote">+ ملاحظة إدارية</button></header>
          ${escalated.length ? `<ul class="notes">${escalated.map(a => `<li><a href="#/forecast?alert=${a.id}"><b>${esc(a.sectorName)}</b> — ${esc(a.levelLabel)}</a><p>${esc(a.escalations.at(-1)?.text || '')}</p><small>${ago(a.escalations.at(-1)?.at)}</small></li>`).join('')}</ul>` : emptyState('لا توجد تنبيهات مصعّدة')}</section>
      </div>`;
    root.querySelector('#newFup').onclick = () => modal('تكليف قطاع بمتابعة إجراء', `
      <label>القطاع<select name="sectorId" required>${options(S.structure.sectors)}</select></label>
      <label>العنوان<input name="title" required maxlength="200"></label>
      <label>التفاصيل<textarea name="details" rows="3"></textarea></label>
      <label>تاريخ الاستحقاق<input type="date" name="dueAt" required></label>`,
      { onSubmit: async v => { await api('/api/followups', { method: 'POST', body: v }); toast('تم التكليف وإشعار مشرف القطاع'); draw(); } });
    root.querySelector('#adminNote').onclick = () => modal('ملاحظة إدارية', `<label>القطاع<select name="sectorId">${options(S.structure.sectors, '', { empty: 'عامة' })}</select></label><label>النص<textarea name="text" rows="3" required></textarea></label>`,
      { onSubmit: async v => { await api('/api/ops-notes', { method: 'POST', body: { ...v, kind: 'administrative' } }); toast('تم الحفظ'); } });
    bindFilters(root, draw);
    recurringCard(root.querySelector('#recur'), filterQuery());
  };
  await draw();
}
