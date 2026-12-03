// لوحة المنافسة الأسبوعية والشهرية بين الفرق: الترتيب بالمؤشر المعدّل العادل، وتغير المركز عن الفترة السابقة،
// وموقع فرقة المستخدم مهما كان ترتيبها. تُستخدم في المؤشر العام ولوحة فرقتي.
import { api, qs, esc, num, pct, mins, fmtD } from '../ui.js';
import { S, stageShort, sectorName } from '../app.js';

const STAGES = ['response', 'departure', 'travel', 'handover'];
const PERIOD = { week: 'هذا الأسبوع', month: 'هذا الشهر' };
const PREV = { week: 'الأسبوع الماضي', month: 'الشهر الماضي' };

export const rankChange = c => c == null ? '<span class="rk-ch new" title="لم تُرتّب في الفترة السابقة">جديد</span>'
  : c > 0 ? `<span class="rk-ch up" title="تقدّم ${c} مركز">↑ ${c}</span>` : c < 0 ? `<span class="rk-ch down" title="تراجع ${-c} مركز">↓ ${-c}</span>` : '<span class="rk-ch same" title="بلا تغيير">—</span>';

export async function competitionCard(el, { compact = false } = {}) {
  const st = { period: 'week', stage: 'response', sectorId: '', all: false };
  const draw = async () => {
    el.innerHTML = '<section class="card comp"><div class="loading"><span></span>جارٍ حساب الترتيب…</div></section>';
    const d = await api('/api/dashboard/competition' + qs({ period: st.period, stage: st.stage, sectorId: st.sectorId }));
    const limit = st.all || compact === false && d.rows.length <= 12 ? d.rows.length : compact ? 5 : 10;
    const m = d.mine;
    el.innerHTML = `<section class="card comp">
      <header class="card-h"><h3>🏆 لوحة المنافسة — ${PERIOD[d.period]}</h3>
        <div class="seg-tabs" role="tablist">${Object.entries(PERIOD).map(([k, v]) => `<button role="tab" data-cp="${k}" class="${k === d.period ? 'on' : ''}">${v}</button>`).join('')}</div></header>
      <div class="comp-tools">
        <div class="seg-tabs sm" role="tablist">${STAGES.map(k => `<button role="tab" data-cs="${k}" class="${k === d.stage ? 'on' : ''}">${esc(stageShort(k))}</button>`).join('')}</div>
        ${compact ? '' : `<select data-csec aria-label="القطاع"><option value="">كل القطاعات (${num(d.total)} فرقة)</option>${S.structure.sectors.map(s => `<option value="${s.id}" ${s.id === d.sectorId ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>`}
      </div>
      ${m ? `<div class="comp-mine ${m.rank && m.rank <= 3 ? 'top' : ''}">
        ${m.rank ? `<div><span>مركز فرقتك</span><b>${num(m.rank)}<small> من ${num(m.of)}</small></b></div><div><span>عن ${PREV[d.period]}</span><b>${rankChange(m.change)}</b></div>
          <div><span>المؤشر المعدّل</span><b>${num(m.fair)}</b></div><div><span>الالتزام</span><b>${pct(m.compliance)}</b></div>`
        : `<div class="wide"><span>فرقتك لم تدخل الترتيب بعد</span><b>${m.needed ? `تحتاج ${num(m.needed)} بلاغ إضافي (الحد ${num(d.minIncidents)})` : 'لا تتوفر بيانات كافية لهذه المرحلة'}</b></div>`}
      </div>` : ''}
      ${d.rows.length ? `<div class="tbl-wrap"><table class="tbl comp-tbl"><thead><tr><th>المركز</th><th>التغير</th><th>الفرقة</th><th>المؤشر المعدّل</th><th>الالتزام</th>${compact ? '' : '<th>المتوسط</th>'}<th>البلاغات</th></tr></thead><tbody>
        ${d.rows.slice(0, limit).map(r => `<tr class="${r.teamId && r.teamId === S.me.teamId ? 'mine' : ''} ${r.rank <= 3 ? 'podium p' + r.rank : ''}"><td><b class="rk">${r.rank <= 3 ? ['🥇', '🥈', '🥉'][r.rank - 1] : num(r.rank)}</b></td><td>${rankChange(r.change)}</td>
          <td>${esc(r.name)}<small class="block muted">${esc(sectorName(r.sectorId))}</small></td><td><b>${num(r.fair)}</b></td><td>${pct(r.compliance)}</td>${compact ? '' : `<td>${mins(r.mean)}</td>`}<td>${num(r.volume)}</td></tr>`).join('')}
      </tbody></table></div>
      ${d.rows.length > limit ? `<button class="btn ghost sm block" data-call>عرض كل الفرق (${num(d.rows.length)})</button>` : st.all && d.rows.length > 10 ? '<button class="btn ghost sm block" data-call>عرض العشرة الأوائل فقط</button>' : ''}`
      : '<div class="empty">لا توجد فرق مستوفية للحد الأدنى من البلاغات في هذه الفترة بعد</div>'}
      ${!compact && d.prevLeaders.length ? `<p class="comp-leaders"><b>أبطال ${PREV[d.period]}:</b> ${d.prevLeaders.map(l => `${esc(sectorName(l.sectorId))}: ${esc(l.name)} (${num(l.fair)})`).join(' · ')}</p>` : ''}
      <p class="muted small">${fmtD(d.from)} – ${fmtD(d.to)} مقارنةً بـ${PREV[d.period]}. الترتيب بالمؤشر المعدّل العادل (100 = مطابق للمتوقع، الأعلى أفضل) بخط أساس موحد للقطاعات الأربعة، ثم الالتزام عند التساوي. الحد الأدنى للدخول ${num(d.minIncidents)} بلاغ ويتناسب مع الأيام المنقضية من الفترة.${d.unrankedCount ? ` ${num(d.unrankedCount)} فرقة لم تبلغ الحد بعد.` : ''}${d.anonymized ? ' أسماء الفرق الأخرى مخفية وفق سياسة الجهة.' : ''}</p>
    </section>`;
    el.querySelectorAll('[data-cp]').forEach(b => b.onclick = () => { st.period = b.dataset.cp; st.all = false; draw(); });
    el.querySelectorAll('[data-cs]').forEach(b => b.onclick = () => { st.stage = b.dataset.cs; draw(); });
    el.querySelector('[data-csec]')?.addEventListener('change', e => { st.sectorId = e.target.value; draw(); });
    el.querySelector('[data-call]')?.addEventListener('click', () => { st.all = !st.all; draw(); });
  };
  await draw();
}
