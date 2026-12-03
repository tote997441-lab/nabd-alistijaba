// التقرير التنفيذي للمدراء: قراءة جاهزة للطباعة (PDF) لأداء الفترة مقابل المستهدفات، بلا بيانات مرضى ولا أسماء موظفين.
import { api, qs, esc, num, pct, fmtD, fmtDT, badge, emptyState, options, barList } from '../ui.js';
import { S, setTitle } from '../app.js';

const R = { months: '6', from: '', to: '', sectorId: '' };
// الأزمنة القصيرة تُعرض بالثواني
const t = v => v == null ? '—' : v < 3 ? `${num(Math.round(v * 60))} ث` : `${num(Math.round(v * 10) / 10)} د`;
const DOT = { g: ['ok', 'ضمن المستهدف'], a: ['mid', 'قريب من المستهدف'], r: ['bad', 'أعلى من المستهدف'] };
const dot = r => r ? `<i class="rag ${DOT[r][0]}" title="${DOT[r][1]}" aria-label="${DOT[r][1]}"></i>` : '';
const DIR = { better: ['ok', '▲ تحسن'], worse: ['danger', '▼ تراجع'], stable: ['', '● مستقر'] };
const AR_MON = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const monLabel = m => { const [y, mo] = m.split('-'); return `${AR_MON[+mo - 1]} ${y}`; };
const LEVEL = { ok: 'ok', warn: 'warn', bad: 'danger', info: 'info' };

export async function render(root) {
  setTitle('التقرير التنفيذي');
  const draw = async () => {
    const q = R.from && R.to ? { from: R.from, to: R.to, sectorId: R.sectorId } : { months: R.months, sectorId: R.sectorId };
    const d = await api('/api/reports/executive' + qs(q));
    root.innerHTML = `${controls(d)}${d.empty ? emptyState('لا توجد بيانات بلاغات ضمن نطاقك بعد. ارفع ملف التصدير من «رفع البيانات».') : body(d)}`;
    bind(root, draw);
  };
  await draw();
}

function controls(d) {
  const sec = S.me.scope !== 'sector';
  return `<form class="filters no-print" id="rf">
    <label>الفترة<select name="months">${options([{ value: '1', label: 'آخر شهر في البيانات' }, { value: '3', label: 'آخر 3 أشهر' }, { value: '6', label: 'آخر 6 أشهر' }, { value: '12', label: 'آخر 12 شهرًا' }, { value: 'custom', label: 'مخصصة…' }], R.from ? 'custom' : R.months)}</select></label>
    <label class="cd" ${R.from ? '' : 'hidden'}>من<input type="date" name="from" value="${esc(R.from)}"></label>
    <label class="cd" ${R.from ? '' : 'hidden'}>إلى<input type="date" name="to" value="${esc(R.to)}"></label>
    ${sec ? `<label>القطاع<select name="sectorId">${options(S.structure.sectors, R.sectorId, { empty: 'كل القطاعات' })}</select></label>` : ''}
    <button type="button" class="btn primary" id="print" ${d.empty ? 'disabled' : ''}>🖨 طباعة / حفظ PDF</button>
  </form>`;
}

function bind(root, draw) {
  const f = root.querySelector('#rf');
  f.addEventListener('change', e => {
    const fd = Object.fromEntries(new FormData(f));
    if (e.target.name === 'months') { const c = fd.months === 'custom'; f.querySelectorAll('.cd').forEach(x => x.hidden = !c); if (c) return; R.months = fd.months; R.from = R.to = ''; }
    else if (e.target.name === 'from' || e.target.name === 'to') { if (!fd.from || !fd.to) return; R.from = fd.from; R.to = fd.to; }
    else R.sectorId = fd.sectorId || '';
    draw();
  });
  root.querySelector('#print')?.addEventListener('click', () => window.print());
  root.querySelector('#allTeams')?.addEventListener('click', e => { root.querySelectorAll('.more-team').forEach(x => x.hidden = false); e.target.remove(); });
}

function body(d) {
  const s = d.summary, st = s.stages;
  const head = ['departure', 'travel', 'contact'];
  return `<article class="report">
    <header class="rep-head">
      <div><h2>التقرير التنفيذي لأداء البلاغات والفرق الميدانية</h2>
        <p>${d.sectorName ? `قطاع ${esc(d.sectorName)}` : 'كل القطاعات'} · الفترة <b>${fmtD(d.period.from)} – ${fmtD(d.period.to)}</b> · البيانات المتوفرة حتى ${fmtD(d.period.dataTo)}</p></div>
      <div class="rep-meta"><small>أُعد آليًا من «نبض الاستجابة» ${fmtDT(d.generatedAt)}</small>
        ${badge({ approved: 'المستهدفات معتمدة', pending_approval: 'المستهدفات بانتظار الاعتماد', not_configured: 'المستهدفات لم تُدخل', demo_unapproved: 'قيم توضيحية — وضع العرض' }[d.settingsStatus] || '', d.settingsStatus === 'approved' ? 'ok' : 'warn')}</div>
    </header>

    <section class="kpis rep-kpis">
      ${kpi('البلاغات الفريدة', num(s.incidents), `${num(s.dispatches)} مهمة فرقة · ${num(s.teamsActive)} فرقة`)}
      ${head.map(k => kpi(st[k].label.replace(/ \(.*\)$/, ''), t(st[k].mean), st[k].compliance != null ? `الالتزام ${pct(st[k].compliance)} · المستهدف ${t(st[k].target)}` : `الوسيط ${t(st[k].median)} · لا مستهدف معتمد`, st[k].compliance)).join('')}
      ${kpi('سحب الفرق', pct(s.withdrawnPct), `${num(s.withdrawn)} مهمة${d.withdrawnBusyMin != null ? ` · ${t(d.withdrawnBusyMin)} لكل مهمة مسحوبة` : ''}`)}
      ${kpi('زمن الاستجابة الكلي', t(st.response.mean), `من الاستلام إلى الوصول · الوسيط ${t(st.response.median)}`)}
    </section>

    <section class="card"><header class="card-h"><h3>الخلاصة والملاحظات</h3></header>
      <ul class="findings">${d.findings.items.map(f => `<li class="${LEVEL[f.level]}">${esc(f.text)}</li>`).join('')}</ul>
      ${d.findings.recommendations.length ? `<h4 class="sub-h">التوصيات المقترحة</h4><div class="tbl-wrap"><table class="tbl compact"><thead><tr><th>الأولوية</th><th>الإجراء المقترح</th><th>الجهة المقترحة</th><th>الأثر المتوقع</th></tr></thead><tbody>
        ${d.findings.recommendations.map(r => `<tr><td>${badge(r.priority, r.priority === 'عالية' ? 'danger' : 'warn')}</td><td>${esc(r.action)}</td><td>${esc(r.owner)}</td><td>${esc(r.impact)}</td></tr>`).join('')}</tbody></table></div>` : ''}
      <p class="muted small">${esc(d.findings.note)}</p></section>

    <section class="card"><header class="card-h"><h3>المقارنة: ${esc(d.comparison.aLabel)} ← ${esc(d.comparison.bLabel)}</h3><small>${esc(d.comparison.label)}</small></header>
      ${d.comparison.smallSample ? `<div class="alert warn">عينة إحدى الفترتين صغيرة (${num(d.comparison.smallSample.a)} مقابل ${num(d.comparison.smallSample.b)} مهمة) — تُقرأ المقارنة بحذر.</div>` : ''}
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>المؤشر</th><th>${esc(d.comparison.aLabel)}</th><th>${esc(d.comparison.bLabel)}</th><th>التغير</th></tr></thead><tbody>
        ${d.comparison.rows.map(r => `<tr><td>${esc(r.label)}</td><td>${val(r.a, r.kind)}</td><td><b>${val(r.b, r.kind)}</b></td><td>${r.d ? `${r.kind === 'volume' ? badge(`${r.d.change > 0 ? '+' : ''}${num(r.d.change)}%`, '') : badge(`${DIR[r.d.dir][1]} ${num(Math.abs(r.d.change))}${r.d.unit === '%' ? '%' : ' نقطة'}`, DIR[r.d.dir][0])}` : '—'}</td></tr>`).join('')}</tbody></table></div></section>

    <section class="card"><header class="card-h"><h3>الأداء الشهري بالإشارات اللونية</h3><small>أخضر: المتوسط ضمن المستهدف · أصفر: حتى ${num(d.amberFactor)}× المستهدف · أحمر: أعلى</small></header>
      ${monthBars(d.monthly)}
      <div class="tbl-wrap"><table class="tbl compact"><thead><tr><th>الشهر</th><th>البلاغات</th><th>الفرق</th>${head.map(k => `<th>${esc(st[k].short)}</th><th>التزام</th>`).join('')}<th>الاستجابة</th><th>سحب</th></tr></thead><tbody>
        ${d.monthly.map(m => `<tr><td>${monLabel(m.month)}</td><td>${num(m.incidents)}</td><td>${num(m.teams)}</td>${head.map(k => `<td>${dot(m.stages[k].rag)} ${t(m.stages[k].mean)}</td><td>${pct(m.stages[k].compliance)}</td>`).join('')}<td>${t(m.response)}</td><td>${pct(m.withdrawnPct)}</td></tr>`).join('')}</tbody></table></div></section>

    <div class="grid-2">
      <section class="card"><header class="card-h"><h3>أكثر أنواع البلاغات</h3><small>${num(d.typesTotal)} نوعًا · التمركز والمشاركة مفصولة عن الطلب الفعلي</small></header>
        <div class="tbl-wrap"><table class="tbl compact"><thead><tr><th>النوع</th><th>العدد</th><th>النسبة</th><th>الوصول</th><th>التزام الوصول</th></tr></thead><tbody>
          ${d.types.map(x => `<tr><td><code dir="ltr">${esc(x.code)}</code> ${esc(x.label)} ${x.nonDemand ? badge('غير إسعافي', '') : ''}</td><td>${num(x.n)}</td><td>${pct(x.share)}</td><td>${t(x.travel)}</td><td>${pct(x.travelCompliance)}</td></tr>`).join('')}</tbody></table></div></section>
      <section class="card"><header class="card-h"><h3>سحب الفرق وأسبابه</h3><small>${num(s.withdrawn + s.rejected)} مهمة من ${num(s.dispatches)}</small></header>
        ${d.withdrawals.length ? barList(d.withdrawals.map(w => ({ label: w.reason, value: w.n, sub: pct(w.share) }))) : emptyState('لا توجد مهام مسحوبة')}
        ${s.multiUnit ? `<p class="muted small">أُرسلت أكثر من فرقة لبعض البلاغات: ${num(s.dispatches)} مهمة لـ ${num(s.incidents)} بلاغ فريد.</p>` : ''}</section>
    </div>

    <section class="card"><header class="card-h"><h3>أوقات الذروة</h3><small>أعلى 6 ساعات متتالية: ${hh(d.peak.block.from)}–${hh(d.peak.block.to)} (${pct(d.peak.block.share)} من البلاغات)</small></header>
      ${hourBars(d.peak.hours, d.peak.block)}
      <div class="days">${d.peak.days.map(x => `<span><b>${num(x.n)}</b>${esc(x.day)}</span>`).join('')}</div></section>

    ${d.sectors.length > 1 ? `<section class="card"><header class="card-h"><h3>القطاعات</h3></header><div class="tbl-wrap"><table class="tbl compact"><thead><tr><th>القطاع</th><th>البلاغات</th><th>الفرق</th>${head.map(k => `<th>${esc(st[k].short)}</th><th>التزام</th>`).join('')}<th>سحب</th></tr></thead><tbody>
      ${d.sectors.map(x => `<tr><td>${esc(x.name)}</td><td>${num(x.incidents)}</td><td>${num(x.teams)}</td>${head.map(k => `<td>${t(x[k].mean)}</td><td>${pct(x[k].compliance)}</td>`).join('')}<td>${pct(x.withdrawnPct)}</td></tr>`).join('')}</tbody></table></div></section>` : ''}

    <section class="card"><header class="card-h"><h3>أداء الفرق</h3><small>الأكثر مهامًا أولًا · التغير بين ${esc(d.comparison.aLabel)} و${esc(d.comparison.bLabel)} للفرق التي لديها ${num(d.minTeamN)} مهام فأكثر في كلتيهما</small></header>
      <div class="tbl-wrap"><table class="tbl compact"><thead><tr><th>الفرقة</th><th>المهام</th><th>سحب</th><th>التحرك</th><th>التزام</th><th>تغير</th><th>الوصول</th><th>التزام</th><th>تغير</th><th>المباشرة</th></tr></thead><tbody>
        ${d.teams.map((x, i) => `<tr class="${x.enough ? '' : 'muted'}${i >= 15 ? ' more-team' : ''}" ${i >= 15 ? 'hidden' : ''}><td>${esc(x.name)}<small class="block muted">${esc(x.center)}</small></td><td>${num(x.n)}</td><td>${pct(x.withdrawnPct)}</td>
          <td>${t(x.departure)}</td><td>${pct(x.departureCompliance)}</td><td>${chg(x.departureChange)}</td><td>${t(x.travel)}</td><td>${pct(x.travelCompliance)}</td><td>${chg(x.travelChange)}</td><td>${t(x.contact)}</td></tr>`).join('')}</tbody></table></div>
      ${d.teams.length > 15 ? `<button type="button" class="btn ghost sm no-print" id="allTeams">عرض كل الفرق (${num(d.teams.length)})</button>` : ''}
      ${d.movers.departure.improved.length || d.movers.departure.declined.length ? `<p class="small"><b>الأكثر تحسنًا في التحرك:</b> ${d.movers.departure.improved.map(x => esc(x.name)).join('، ') || '—'} · <b>الأكثر تراجعًا:</b> ${d.movers.departure.declined.map(x => esc(x.name)).join('، ') || '—'}</p>` : ''}
      <p class="muted small">عدد المهام وحده لا يعني قصورًا أو تميزًا؛ تُقرأ الأرقام مع المسافات وطبيعة البلاغات والمناوبات قبل أي حكم.</p></section>

    <section class="card"><header class="card-h"><h3>جودة البيانات</h3><small>ما يؤثر على دقة المؤشرات</small></header>
      <div class="tbl-wrap"><table class="tbl compact"><thead><tr><th>البند</th><th>العدد</th><th>النسبة</th><th>الأثر</th></tr></thead><tbody>
        ${d.quality.map(x => `<tr><td>${esc(x.label)}</td><td>${num(x.n)}</td><td>${x.pct != null ? `${x.pct >= 5 ? badge(pct(x.pct), 'warn') : pct(x.pct)}` : '—'}</td><td class="small">${esc(x.impact)}</td></tr>`).join('')}</tbody></table></div></section>

    <footer class="rep-foot muted small">
      <p>المنهجية: زمن التحرك = من قبول الفرقة إلى تحركها؛ زمن الوصول = من التحرك إلى الوصول للموقع؛ زمن المباشرة = من الوصول إلى مباشرة الحالة؛ الاستجابة الكلية = من استلام البلاغ إلى الوصول.
        المستهدفات من إعدادات الجهة (المستهدف العام للمرحلة عند غياب الأولوية في البيانات). المهام المسحوبة تدخل في زمن التحرك فقط.</p>
      <p>لا يتضمن التقرير أسماء مرضى أو أرقام هوية أو تواصل أو تشخيص، ولا أسماء موظفي الترحيل. أي قرار بتوزيع الفرق أو تغيير التغطية قرار بشري مخوّل.</p>
    </footer>
  </article>`;
}

const hh = h => `${String(h).padStart(2, '0')}:00`;
function val(v, kind) { if (v == null) return '—'; if (kind === 'time') return t(v); if (kind === 'compliance' || kind === 'pct') return pct(v); return num(v); }
function chg(c) { if (!c) return '<span class="muted">—</span>'; return badge(`${c.dir === 'better' ? '▲' : c.dir === 'worse' ? '▼' : '●'} ${num(Math.abs(c.change))}%`, DIR[c.dir][0]); }
function kpi(label, value, sub, compliance) {
  const cls = compliance == null ? '' : compliance >= 85 ? 'good' : compliance >= 65 ? 'mid' : 'bad';
  return `<article class="kpi ${cls}"><span class="kpi-l">${esc(label)}</span><b class="kpi-v">${value}</b><small>${esc(sub)}</small></article>`;
}
function monthBars(ms) {
  if (ms.length < 2) return '';
  const max = Math.max(...ms.map(m => m.incidents), 1);
  return `<div class="colbars" role="img" aria-label="البلاغات شهريًا">${ms.map(m => `<div><span class="v">${num(m.incidents)}</span><i style="height:${Math.max(3, m.incidents / max * 100)}%"></i><span class="l">${esc(monLabel(m.month).split(' ')[0])}</span></div>`).join('')}</div>`;
}
function hourBars(hours, block) {
  const max = Math.max(...hours, 1);
  const inBlock = h => ((h - block.from + 24) % 24) < 6;
  return `<div class="colbars hours" role="img" aria-label="البلاغات حسب الساعة">${hours.map((n, h) => `<div class="${inBlock(h) ? 'pk' : ''}"><span class="v">${n || ''}</span><i style="height:${Math.max(2, n / max * 100)}%"></i><span class="l">${h % 3 === 0 ? h : ''}</span></div>`).join('')}</div>`;
}
