// 1) لوحة المؤشر العام للقطاعات — متاحة لجميع المنسوبين (مؤشرات مجمّعة فقط دون تفاصيل بلاغات).
import { api, qs, esc, num, pct, mins, trendBadge, barList, fmtD } from '../ui.js';
import { S, can, setTitle, filtersBar, bindFilters, filterQuery, stageLabel, stageShort, centerName, sectorName } from '../app.js';
import { competitionCard } from './competition.js';

const METRIC_STAGES = ['response', 'departure', 'travel', 'handover', 'turnaround'];

export async function render(root) {
  setTitle('المؤشر العام للقطاعات');
  const draw = async () => {
    const d = await api('/api/dashboard/overview' + qs(filterQuery()));
    const stage = d.filters.stage;
    const T = d.total;
    const st = T.stats[stage], tr = T.trends[stage];
    root.innerHTML = `
      ${filtersBar({ team: false })}
      ${settingsNotice(d.settingsStatus)}
      <p class="period-note">الفترة الحالية: <b>${fmtD(d.period.from)} – ${fmtD(d.period.to)}</b> · ${d.period.refIncomplete ? 'لا مقارنة: البيانات المسجلة لا تغطي فترة سابقة مساوية في الطول' : `الفترة المرجعية للمقارنة: <b>${fmtD(d.period.refFrom)} – ${fmtD(d.period.refTo)}</b> (فترة سابقة مساوية في الطول)`}</p>
      <section class="kpis">
        ${kpi('حجم البلاغات (عبء العمل)', num(T.volume), trendBadge(T.volumeTrend), 'مؤشر عبء عمل — لا يعبّر عن الجودة', 'vol')}
        ${kpi(`الالتزام بالمستهدف — ${stageShort(stage)}`, pct(st.compliance), trendBadge(tr.compliance), st.targetStatus === 'set' ? `${num(st.breaches)} تجاوز من ${num(st.withTarget)}` : 'لم تُحدد المستهدفات')}
        ${kpi(`جودة الاستجابة (مؤشر مركب)`, num(st.score), trendBadge(tr.score), 'التزام + p90 + متوسط بأوزان قابلة للضبط')}
        ${kpi(`متوسط ${stageLabel(stage)}`, mins(st.mean), trendBadge(tr.mean), `الوسيط ${mins(st.median)} · p90 ${mins(st.p90)}`)}
      </section>
      <h2 class="sec-h">القطاعات الأربعة</h2>
      <section class="sector-grid">${d.sectors.map(s => sectorCard(s, stage)).join('')}</section>
      <div id="comp"></div>
      ${positionBanner(d.rankings)}
      <div class="grid-2">
        <section class="card">
          <header class="card-h"><h3>أكثر الفرق مباشرة للبلاغات</h3><small>ترتيب مستقل يوضح حجم العمل فقط — ${num(d.rankings.totalTeams)} فرقة</small></header>
          <div id="volList"></div>
        </section>
        <section class="card">
          <header class="card-h"><h3>أفضل الفرق حسب المؤشر</h3>
            <div class="seg-tabs" role="tablist">${METRIC_STAGES.map((k, i) => `<button role="tab" data-best="${k}" class="${i === 0 ? 'on' : ''}">${esc(stageShort(k))}</button>`).join('')}</div>
          </header>
          <div id="bestList"></div>
          <p class="muted small">المقارنة عادلة ومعدّلة: تُحتسب نسبة الزمن الفعلي إلى زمن متوقع بحسب نوع البلاغ والأولوية والمسافة وظروف الطريق، مع استبعاد انتظار المستشفى من التسليم وحالات عدم جاهزية الفرقة في المركز من التحرك — عند توفر هذه البيانات. 100 = مطابق للمتوقع، أعلى = أفضل. الحد الأدنى للدخول في الترتيب: ${num(d.rankings.minIncidents)} بلاغ.${d.rankings.anonymized ? ' أسماء الفرق الأخرى مخفية وفق سياسة الجهة.' : ''}</p>
        </section>
      </div>`;
    const TOP = 10; const showAll = { vol: false, best: false }; let bestKey = 'response';
    const moreBtn = (n, all, key) => n > TOP ? `<button class="btn ghost sm block" data-more="${key}">${all ? `عرض العشرة الأوائل فقط` : `عرض كل الفرق (${num(n)})`}</button>` : '';
    const showVol = () => {
      const rows = d.rankings.volume, list = showAll.vol ? rows : rows.slice(0, TOP);
      root.querySelector('#volList').innerHTML = barList(list.map(r => ({ label: r.name, sub: r.centerId ? centerName(r.centerId) : '', value: r.volume, mine: r.teamId && r.teamId === S.me.teamId, href: r.teamId && canOpenTeam(r) ? `#/team/${r.teamId}` : null, extra: `<span class="mini-trend">${trendBadge(r.volumeTrend, { compact: true })}</span>` })), { valueFmt: v => `${num(v)} بلاغ` }) + moreBtn(rows.length, showAll.vol, 'vol');
      root.querySelector('[data-more="vol"]')?.addEventListener('click', () => { showAll.vol = !showAll.vol; showVol(); });
    };
    showVol();
    const showBest = k => {
      bestKey = k;
      const all = d.rankings.best[k], rows = showAll.best ? all : all.slice(0, TOP);
      root.querySelector('#bestList').innerHTML = rows.length ? `<table class="tbl"><thead><tr><th>#</th><th>الفرقة</th><th>المؤشر المعدّل</th><th>الالتزام</th><th>المتوسط</th><th>البلاغات</th></tr></thead><tbody>
        ${rows.map((r, i) => `<tr class="${r.teamId && r.teamId === S.me.teamId ? 'mine' : ''}"><td>${i + 1}</td><td>${r.teamId && canOpenTeam(r) ? `<a href="#/team/${r.teamId}">${esc(r.name)}</a>` : esc(r.name)}<small class="block muted">${r.sectorId ? esc(sectorName(r.sectorId)) : ''}</small></td>
        <td><b>${num(r.metrics[k].fair)}</b><small class="muted"> (تغطية ${num(r.metrics[k].coverage)}%)</small></td><td>${pct(r.metrics[k].compliance)}</td><td>${mins(r.metrics[k].mean)}</td><td>${num(r.metrics[k].n)}</td></tr>`).join('')}</tbody></table>`
        + moreBtn(all.length, showAll.best, 'best')
        : '<div class="empty">لا توجد فرق مستوفية للحد الأدنى من البلاغات أو لم تُضبط الإعدادات</div>';
      root.querySelector('[data-more="best"]')?.addEventListener('click', () => { showAll.best = !showAll.best; showBest(bestKey); });
    };
    showBest('response');
    root.querySelectorAll('[data-best]').forEach(b => b.addEventListener('click', () => { root.querySelectorAll('[data-best]').forEach(x => x.classList.toggle('on', x === b)); showBest(b.dataset.best); }));
    bindFilters(root, draw);
    competitionCard(root.querySelector('#comp'));
  };
  await draw();
}

// موقع فرقة المستخدم في ترتيب الفترة المختارة، حتى لو كانت خارج العشرة الأوائل
function positionBanner(rk) {
  const p = rk.position; if (!p) return '';
  const r = p.best.response;
  return `<div class="alert info pos-banner">فرقتك في الفترة المختارة: <b>المركز ${num(p.volume.rank)} من ${num(p.volume.of)}</b> في حجم البلاغات ·
    ${r.rank ? `<b>المركز ${num(r.rank)} من ${num(r.of)}</b> في زمن الاستجابة المعدّل` : 'لم تدخل ترتيب الاستجابة (بلاغات أقل من الحد)'}</div>`;
}

function canOpenTeam(r) {
  if (!can('team.view')) return false;
  if (S.me.scope === 'all') return true;
  if (S.me.scope === 'sector') return r.sectorId === S.me.sectorId;
  if (S.me.scope === 'team') return r.teamId === S.me.teamId;
  return false;
}

export function settingsNotice(status) {
  if (status === 'approved') return '';
  const txt = status === 'demo_unapproved'
    ? 'المستهدفات والأوزان المعروضة قيم توضيحية لوضع العرض وليست مستهدفات معتمدة لأي جهة.'
    : status === 'pending_approval' ? 'تم تعديل المستهدفات وهي بانتظار الاعتماد من صاحب الصلاحية.' : 'لم تُدخل الجهة المستهدفات والأوزان بعد؛ لا تُحسب نسب الالتزام قبل إدخالها.';
  return `<div class="alert info">${esc(txt)}</div>`;
}

function kpi(label, value, trend, sub, cls = '') {
  return `<article class="kpi ${cls}"><span class="kpi-l">${esc(label)}</span><b class="kpi-v">${value}</b><div class="kpi-t">${trend}</div><small>${esc(sub)}</small></article>`;
}

function sectorCard(s, stage) {
  const st = s.stats[stage], tr = s.trends[stage];
  const open = can('team.view') && (S.me.scope === 'all' || (S.me.scope === 'sector' && S.me.sectorId === s.id));
  const pill = st.compliance == null ? '' : st.compliance >= 80 ? 'good' : st.compliance >= 60 ? 'mid' : 'low';
  return `<article class="sector-card ${pill}">
    <header><h3>${open ? `<a href="#/sector/${s.id}">${esc(s.name)}</a>` : esc(s.name)}</h3>${open ? `<a class="more" href="#/sector/${s.id}" aria-label="تفاصيل ${esc(s.name)}">التفاصيل ←</a>` : ''}</header>
    <div class="sc-row workload"><span>حجم البلاغات</span><b>${num(s.volume)}</b>${trendBadge(s.volumeTrend, { compact: true })}</div>
    <div class="sc-split">
      <div><span>الالتزام بالمستهدف</span><b>${pct(st.compliance)}</b>${trendBadge(tr.compliance, { compact: true })}<small>مرجعي ${pct(tr.refCompliance)}</small></div>
      <div><span>جودة الاستجابة</span><b>${num(st.score)}</b>${trendBadge(tr.score, { compact: true })}<small>مرجعي ${num(tr.refScore)}</small></div>
      <div><span>المتوسط</span><b>${mins(st.mean)}</b>${trendBadge(tr.mean, { compact: true })}<small>مرجعي ${mins(tr.refMean)}</small></div>
    </div>
    <div class="stage-strip">${['departure', 'travel', 'handover', 'turnaround'].map(k => `<span title="${esc(stageLabel(k))}">${esc(stageShort(k))}<b>${pct(s.stats[k]?.compliance)}</b></span>`).join('')}</div>
    <footer><small>تجاوزات الاستجابة: ${num(s.stats.response?.breaches)}</small></footer>
  </article>`;
}
