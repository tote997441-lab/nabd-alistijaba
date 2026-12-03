// 4) شاشة مشرف القطاع: أداء القطاع والفرق، مراجعة ملاحظات التأخير، الملاحظات الخاصة، التنبيهات، التكليفات، والطلبات.
import { api, qs, esc, num, pct, mins, trendBadge, fmtDT, ago, badge, modal, toast, emptyState, options } from '../ui.js';
import { S, can, setTitle, filtersBar, bindFilters, filterQuery, sectorName, teamName, stageShort, reasonLabel } from '../app.js';
import { noteStatusBadge } from './drill.js';
import { settingsNotice } from './overview.js';
import { recurringCard } from './insights.js';
import { sectorTargetsCard } from './sectortargets.js';

export async function render(root) {
  const sid = S.me.sectorId;
  setTitle(`شاشة مشرف القطاع — ${sectorName(sid)}`);
  const draw = async () => {
    const q = filterQuery({ sectorId: undefined, centerId: undefined, teamId: undefined });
    const [sec, ov, notes, alerts, fups, ops, mnt, spl] = await Promise.all([
      api(`/api/sectors/${sid}` + qs(q)), api('/api/dashboard/overview' + qs({ ...q, sectorId: sid })),
      api('/api/delay-notes'), api('/api/alerts'), api('/api/followups'), api('/api/ops-notes'),
      api('/api/maintenance'), api('/api/supply')]);
    const sm = sec.summary;
    const pending = notes.items.filter(n => n.status === 'new' || n.status === 'needs_followup');
    const openAlerts = alerts.items.filter(a => a.status !== 'closed');
    const teamRows = ov.rankings.volume;
    root.innerHTML = `${filtersBar({ sector: false, center: false, team: false })}${settingsNotice(S.settings.approvalStatus)}
      <section class="kpis">
        <article class="kpi vol"><span class="kpi-l">بلاغات القطاع</span><b class="kpi-v">${num(sm.volume)}</b><div class="kpi-t">${trendBadge(sm.volumeTrend)}</div></article>
        <article class="kpi"><span class="kpi-l">الالتزام — الاستجابة</span><b class="kpi-v">${pct(sm.stats.response.compliance)}</b><div class="kpi-t">${trendBadge(sm.trends.response.compliance)}</div></article>
        <article class="kpi ${pending.length ? 'attn' : ''}"><span class="kpi-l">ملاحظات تأخير بانتظار المراجعة</span><b class="kpi-v">${pending.length}</b><small><a href="#/delays?status=new">فتح السجل</a></small></article>
        <article class="kpi ${openAlerts.length ? 'attn' : ''}"><span class="kpi-l">تنبيهات ذروة مفتوحة</span><b class="kpi-v">${openAlerts.length}</b><small><a href="#/forecast">التوقعات والتنبيهات</a></small></article>
      </section>
      <div class="toolbar end">${can('export.kpi') ? `<a class="btn ghost" href="/api/export/kpi.csv${qs({ ...q, sectorId: sid })}">⇩ تصدير المؤشرات المجمّعة (CSV)</a>` : ''}<a class="btn ghost" href="#/sector/${sid}">تفاصيل القطاع والمراكز ←</a></div>
      <div class="grid-2">
        <section class="card"><header class="card-h"><h3>فرق القطاع</h3><small>اضغط على الفرقة لعرض التفاصيل وإضافة ملاحظة خاصة</small></header>
          <div class="tbl-wrap"><table class="tbl"><thead><tr><th>الفرقة</th><th>البلاغات</th><th>الالتزام (استجابة)</th><th>المعدّل</th><th>التحرك</th><th>التسليم</th><th></th></tr></thead><tbody>
          ${teamRows.map(r => `<tr><td><a href="#/team/${r.teamId}">${esc(r.name)}</a></td><td>${num(r.volume)}</td><td>${pct(r.metrics.response.compliance)}</td><td>${num(r.metrics.response.fair)}</td><td>${mins(r.metrics.departure.mean)}</td><td>${mins(r.metrics.handover.mean)}</td>
            <td><button class="btn ghost sm" data-tnote="${r.teamId}" title="ملاحظة خاصة">✎</button></td></tr>`).join('')}</tbody></table></div></section>
        <section class="card"><header class="card-h"><h3>ملاحظات التأخير بانتظار المراجعة</h3><a class="btn sm" href="#/delays">السجل الكامل</a></header>
          ${pending.length ? `<ul class="notes">${pending.slice(0, 8).map(n => `<li><a href="#/delays?id=${n.id}"><b>${esc(n.incidentRef)}</b> · ${esc(teamName(n.teamId))} · ${esc(stageShort(n.stage))} · ${esc(reasonLabel(n.reason))}</a> ${noteStatusBadge(n.status)}<p>${esc(n.text)}</p><small>${ago(n.createdAt)}</small></li>`).join('')}</ul>` : emptyState('لا توجد ملاحظات معلقة')}</section>
      </div>
      <div class="grid-2">
        <section class="card"><header class="card-h"><h3>تكليفات المتابعة من مدير القطاعات</h3></header>
          ${fups.length ? `<ul class="notes">${fups.map(f => `<li><b>${esc(f.title)}</b> ${badge(f.status === 'done' ? 'منجز' : f.overdue ? 'متأخر' : 'مفتوح', f.status === 'done' ? 'ok' : f.overdue ? 'danger' : 'warn')}<p>${esc(f.details)}</p><small>الاستحقاق ${fmtDT(f.dueAt)}</small>
            ${f.responses.map(x => `<div class="reply">↳ ${esc(x.text)} <small>${esc(x.byName)} · ${ago(x.at)}</small></div>`).join('')}
            ${f.status !== 'done' ? `<button class="btn sm" data-fup="${f.id}">رد / إنجاز</button>` : ''}</li>`).join('')}</ul>` : emptyState('لا توجد تكليفات')}</section>
        <section class="card"><header class="card-h"><h3>الملاحظات التشغيلية والإدارية للقطاع</h3></header>
          ${ops.length ? `<ul class="notes">${ops.slice(0, 6).map(n => `<li>${badge(n.kind === 'administrative' ? 'إدارية' : 'تشغيلية', 'info')} ${esc(n.text)}<small class="block">${esc(n.byRoleLabel)} · ${ago(n.at)}</small></li>`).join('')}</ul>` : emptyState('لا توجد ملاحظات')}</section>
      </div>
      <div class="grid-2">
        <section class="card"><header class="card-h"><h3>طلبات الصيانة في القطاع</h3><a class="btn sm" href="#/maintenance">عرض</a></header>${reqStats(mnt.stats)}</section>
        <section class="card"><header class="card-h"><h3>طلبات التموين في القطاع</h3><a class="btn sm" href="#/supply">عرض</a></header>${reqStats(spl.stats)}</section>
      </div>
      ${can('insights.view') ? '<div id="recur"></div>' : ''}
      ${can('settings.targets.sector') ? '<div id="secTargets"></div>' : ''}`;
    if (can('insights.view')) recurringCard(root.querySelector('#recur'), { days: filterQuery().days, from: filterQuery().from, to: filterQuery().to });
    if (can('settings.targets.sector')) sectorTargetsCard(root.querySelector('#secTargets'), sid, { onChange: async () => { S.settings = await api('/api/settings'); } });
    root.querySelectorAll('[data-tnote]').forEach(b => b.onclick = () => modal(`ملاحظة خاصة — ${teamName(b.dataset.tnote)}`, `
      <label>النوع<select name="kind"><option value="guidance">توجيه</option><option value="commendation">إشادة</option><option value="concern">ملاحظة أداء</option></select></label>
      <label>النص<textarea name="text" rows="4" required></textarea></label><p class="muted small">🔒 لا تظهر للفرقة أو الفرق الأخرى.</p>`,
      { onSubmit: async v => { await api('/api/team-notes', { method: 'POST', body: { ...v, teamId: b.dataset.tnote } }); toast('تم الحفظ'); } }));
    root.querySelectorAll('[data-fup]').forEach(b => b.onclick = () => modal('الرد على التكليف', `<label>الرد<textarea name="text" rows="3" required></textarea></label>
      <label>الحالة<select name="status"><option value="open">ما زال مفتوحًا</option><option value="done">تم الإنجاز</option></select></label>`,
      { onSubmit: async v => { await api(`/api/followups/${b.dataset.fup}/responses`, { method: 'POST', body: v }); toast('تم الإرسال'); draw(); } }));
    bindFilters(root, draw);
  };
  await draw();
}

export const reqStats = s => `<div class="mini-kpis"><div><span>مفتوحة</span><b>${num(s.open)}</b></div><div class="${s.overdue ? 'attn' : ''}"><span>متأخرة</span><b>${s.slaConfigured ? num(s.overdue) : '—'}</b></div><div><span>متوسط المعالجة</span><b>${s.avgHandlingHours == null ? '—' : num(s.avgHandlingHours) + ' س'}</b></div><div><span>الإجمالي</span><b>${num(s.total)}</b></div></div>${s.slaConfigured ? '' : '<p class="muted small">لم تُضبط مدد المعالجة المستهدفة؛ لا يُحسب التأخر.</p>'}`;
