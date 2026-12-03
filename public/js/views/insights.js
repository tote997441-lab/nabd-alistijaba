// المشاكل المتكررة: تحليل ملاحظات البلاغات المرمّزة ونصوصها لتحديد ما يتكرر ومن المسؤول عن معالجته.
// للمشرفين والتحكم العملياتي والمدراء فقط. المعروض مجمّع، بلا مراجع بلاغات ولا بيانات مرضى.
import { api, qs, esc, num, pct, mins, trendBadge, badge, toast, modal, emptyState, fmtD } from '../ui.js';
import { S, can, setTitle, filtersBar, bindFilters, filterQuery, stageLabel, sectorName } from '../app.js';

// «المركز التجريبي 1 — نجران» ← «مركز 1 · نجران» للعرض المختصر
const shortName = n => String(n).replace(/^المركز(?: التجريبي)? /, 'مركز ').replace(' — ', ' · ');
const hours = hs => hs.length ? hs.map(h => `<span class="block" dir="ltr">${String(h).padStart(2, '0')}:00</span>`).join('') : '—';

export async function render(root) {
  setTitle('المشاكل المتكررة من ملاحظات البلاغات');
  const draw = async () => {
    const d = await api('/api/insights/recurring' + qs(filterQuery()));
    const sm = d.summary;
    root.innerHTML = `
      ${filtersBar({ shift: false, team: false, stage: false, sector: S.me.scope !== 'sector' })}
      <p class="period-note">الفترة: <b>${fmtD(d.period.from)} – ${fmtD(d.period.to)}</b>${d.sectorId ? ` · قطاع <b>${esc(sectorName(d.sectorId))}</b>` : ' · كل القطاعات'} ·
        ${d.period.refIncomplete ? 'لا مقارنة (البيانات لا تغطي فترة سابقة مساوية)' : 'المقارنة مع الفترة السابقة المساوية في الطول'} · تُعدّ المشكلة «متكررة» عند ${num(d.threshold)} مرات فأكثر.</p>
      ${sm.catalogReady ? '' : `<div class="alert info">لم يُدخل كتالوج ترميز البلاغات أو ترميز الملاحظات بعد. يدخله المسؤول عن المستهدفات من «الإدارة ← المستهدفات ← الترميز».</div>`}
      <section class="kpis">
        ${kpi('البلاغات في الفترة', num(sm.incidents), `مرمّزة ${num(sm.coded)} · بلا ترميز ${num(sm.uncoded)}`)}
        ${kpi('بلاغات عليها ملاحظات', pct(sm.withNotesPct), `${num(sm.withNotes)} بلاغ`)}
        ${kpi('المشكلة الأكثر تكرارًا', sm.topProblem ? `<span class="kpi-txt">${esc(sm.topProblem.label)}</span>` : '—', sm.topProblem ? `${esc(sm.topProblem.code)} · ${num(sm.topProblem.n)} مرة` : 'لا ملاحظات مرمّزة')}
        ${kpi('مشاكل متكررة لفرق أو مراكز', num(d.repeated.length), 'أعلى بوضوح من معدل النظراء')}
      </section>

      <section class="card"><header class="card-h"><h3>المشاكل حسب ترميز الملاحظة</h3><small>مرتبة بعدد التكرار · نسبة التجاوز = بلاغات تجاوزت مستهدف الاستجابة من بلاغات هذه المشكلة</small></header>
        ${d.codes.length ? `<div class="tbl-wrap"><table class="tbl ins-tbl"><thead><tr><th>المشكلة</th><th>التكرار</th><th>الاتجاه</th><th>تجاوز المستهدف</th><th>متوسط الزيادة</th><th>أوقات الذروة</th><th>الأكثر تأثرًا</th><th>جهة المعالجة المقترحة</th></tr></thead><tbody>
          ${d.codes.map((c, i) => `<tr>
            <td><b>${esc(c.label)}</b><small class="block muted"><code dir="ltr">${esc(c.code)}</code>${c.stage ? ` · ${esc(stageLabel(c.stage))}` : ''}</small></td>
            <td><b>${num(c.n)}</b><small class="block muted">${pct(c.share)} من البلاغات</small></td>
            <td>${trendBadge(c.trend, { compact: true })}</td>
            <td>${barPct(c.breachRate)}</td>
            <td>${c.avgExcess != null ? `+${mins(c.avgExcess)}` : '—'}</td>
            <td><small>${hours(c.peakHours)}</small></td>
            <td class="aff"><small>${c.topCenters.map(x => `<span>${esc(shortName(x.name))} <b>${num(x.n)}</b></span>`).join('')}</small>${c.topIncidentCodes.length ? `<small class="block muted" dir="ltr">${c.topIncidentCodes.map(x => esc(x.id)).join(' · ')}</small>` : ''}</td>
            <td>${c.owner ? badge(c.owner, 'info') : '<span class="muted">غير محددة</span>'}
              ${can('followup.assign') ? `<button class="btn sm assign-btn" data-assign="${i}">تكليف بالمعالجة</button>` : ''}</td>
          </tr>`).join('')}</tbody></table></div>` : emptyState('لا توجد ملاحظات مرمّزة في الفترة')}
      </section>

      <div class="grid-2">
        <section class="card"><header class="card-h"><h3>مشاكل متكررة لفرقة أو مركز</h3><small>نفس المشكلة تكررت ≥ ${num(d.threshold)} مرات وبمعدل أعلى بوضوح من النظراء</small></header>
          ${d.repeated.length ? `<ul class="notes rep-list">${d.repeated.map((r, i) => `<li ${i >= 8 ? 'class="more-row" hidden' : ''}>
            <div><b>${esc(r.name)}</b> ${badge(r.level === 'team' ? 'فرقة' : 'مركز', '')} ${r.sectorId && !d.sectorId ? `<small class="muted">${esc(sectorName(r.sectorId))}</small>` : ''}</div>
            <div>${esc(r.label)} <code dir="ltr">${esc(r.code)}</code> — <b>${num(r.n)} مرة</b> <span class="badge warn">×${num(r.ratio)} من المعدل</span></div>
            ${r.owner ? `<small class="muted">جهة المعالجة المقترحة: ${esc(r.owner)}</small>` : ''}</li>`).join('')}</ul>
            ${d.repeated.length > 8 ? `<button class="btn ghost sm block" data-more-rep>عرض الكل (${num(d.repeated.length)})</button>` : ''}` : emptyState('لا توجد مشاكل متكررة لافتة لفرقة أو مركز')}
        </section>
        <section class="card"><header class="card-h"><h3>عبارات متكررة في نصوص الملاحظات</h3><small>تُستخرج آليًا من النصوص بعد حذف الأرقام</small></header>
          ${d.textPhrases.length ? `<ul class="notes">${d.textPhrases.map(p => `<li><div>«${esc(p.example)}»</div>
            <small class="muted">تكررت ${num(p.n)} مرة لدى ${num(p.teams)} فرقة ${p.code ? `· ترميز ${esc(p.code)}` : ''} · كلمات مفتاحية: ${esc(p.phrase)}</small> ${trendBadge(p.trend, { compact: true })}</li>`).join('')}</ul>` : emptyState('لا توجد عبارات متكررة كافية')}
        </section>
      </div>

      <section class="card"><header class="card-h"><h3>الالتزام حسب ترميز البلاغ</h3><small>الأقل التزامًا بمستهدف الاستجابة أولًا · المستهدف من كتالوج الترميز</small></header>
        ${d.incidentCodes.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>الترميز</th><th>الأولوية</th><th>المستهدف</th><th>البلاغات</th><th>الالتزام</th><th>المتوسط</th><th>p90</th></tr></thead><tbody>
          ${d.incidentCodes.map(c => `<tr><td><code dir="ltr">${esc(c.code)}</code> ${esc(c.label)}${c.inCatalog ? '' : ' ' + badge('خارج الكتالوج', 'warn')}</td><td>${esc(c.priority || '—')}</td><td>${mins(c.target)}</td><td>${num(c.n)}</td><td>${barPct(c.compliance, true)}</td><td>${mins(c.mean)}</td><td>${mins(c.p90)}</td></tr>`).join('')}</tbody></table></div>` : emptyState('لا توجد بلاغات مرمّزة')}
      </section>
      <p class="muted small">التحليل يقترح ولا يقرر: توزيع الفرق وتغيير التغطية وأي إجراء تصحيحي قرار بشري مخوّل. النصوص المعروضة أمثلة قصيرة، ولا تُعرض فيها مراجع البلاغات.</p>`;
    bindFilters(root, draw);
    root.querySelector('[data-more-rep]')?.addEventListener('click', e => { root.querySelectorAll('.more-row').forEach(x => x.hidden = false); e.target.remove(); });
    root.querySelectorAll('[data-assign]').forEach(b => b.addEventListener('click', () => assign(d, d.codes[+b.dataset.assign])));
  };
  await draw();
}

function assign(d, c) {
  const sec = d.sectorId || c.sectors[0]?.id || '';
  const secOpts = S.structure.sectors.map(s => `<option value="${s.id}" ${s.id === sec ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
  modal('تكليف بمعالجة مشكلة متكررة', `
    <label>القطاع<select name="sectorId">${secOpts}</select></label>
    <label>العنوان<input name="title" maxlength="200" required value="${esc(`معالجة مشكلة متكررة: ${c.label} (${c.code})`)}"></label>
    <label>التفاصيل<textarea name="details" rows="5">${esc(`تكررت ${c.n} مرة في الفترة، ونسبة تجاوز مستهدف الاستجابة فيها ${c.breachRate ?? '—'}%.
الأكثر تأثرًا: ${c.topCenters.map(x => `${x.name} (${x.n})`).join('، ')}.
جهة المعالجة المقترحة: ${c.owner || 'غير محددة'}.
المطلوب: تحديد السبب الجذري وخطة المعالجة وموعدها.`)}</textarea></label>
    <label>تاريخ الاستحقاق<input type="date" name="dueAt"></label>`, {
    submitLabel: 'إرسال التكليف',
    onSubmit: async fd => { await api('/api/followups', { method: 'POST', body: Object.fromEntries(fd) }); toast('أُرسل التكليف إلى مشرف القطاع'); },
  });
}

function barPct(v, good = false) {
  if (v == null) return '—';
  const cls = good ? (v >= 80 ? 'ok' : v >= 60 ? 'mid' : 'bad') : (v >= 60 ? 'bad' : v >= 35 ? 'mid' : 'ok');
  return `<span class="pbar ${cls}"><i style="width:${Math.min(100, v)}%"></i></span> <b>${pct(v)}</b>`;
}

function kpi(label, value, sub) {
  return `<article class="kpi"><span class="kpi-l">${esc(label)}</span><b class="kpi-v">${value}</b><small>${sub}</small></article>`;
}

// بطاقة مختصرة لأبرز المشاكل المتكررة تُعرض في شاشتي المشرف ومدير القطاعات
export async function recurringCard(el, query = {}) {
  if (!el) return;
  try {
    const d = await api('/api/insights/recurring' + qs(query));
    el.innerHTML = `<section class="card"><header class="card-h"><h3>أبرز المشاكل المتكررة</h3><a class="btn sm" href="#/insights">التحليل الكامل ←</a></header>
      ${d.codes.length ? `<ul class="notes">${d.codes.slice(0, 4).map(c => `<li><b>${esc(c.label)}</b> <code dir="ltr">${esc(c.code)}</code> — ${num(c.n)} مرة ${trendBadge(c.trend, { compact: true })}
        <small class="block muted">تجاوز المستهدف ${pct(c.breachRate)} · الأكثر تأثرًا: ${esc(c.topCenters[0]?.name || '—')}${c.owner ? ` · المعالجة: ${esc(c.owner)}` : ''}</small></li>`).join('')}</ul>
        ${d.repeated.length ? `<p class="small"><b>${num(d.repeated.length)}</b> مشكلة متكررة لفرق أو مراكز بعينها، أبرزها: ${esc(d.repeated[0].name)} — ${esc(d.repeated[0].label)} (${num(d.repeated[0].n)} مرة)</p>` : ''}` : emptyState('لا توجد ملاحظات مرمّزة في الفترة')}
    </section>`;
  } catch { el.innerHTML = ''; }
}
