// 7) توقع الذروة والتنبيهات: لكل قطاع على حدة، مع الثقة وعدم اليقين والعوامل والجاهزية والتوصية القابلة للمراجعة،
// ودورة حياة التنبيه (إرسال، استلام، اطلاع، إجراء، نتيجة فعلية).
import { api, esc, num, fmtT, fmtDT, ago, badge, forecastChart, modal, toast, emptyState, options } from '../ui.js';
import { S, can, setTitle, sectorName } from '../app.js';

const LV = { critical: 'danger', high: 'danger', watch: 'warn', normal: 'ok', unknown: 'muted' };

export async function render(root, { params }) {
  setTitle('توقع الذروة والتنبيهات');
  const draw = async () => {
    const [fc, al] = await Promise.all([api('/api/forecast'), api('/api/alerts')]);
    root.innerHTML = `
      <div class="alert info"><b>كيف يعمل التوقع:</b> ${esc(fc.model.label)}. يُحدّث كل 10 دقائق. درجة الثقة تجمع كفاية البيانات التاريخية وثبات النمط ودقة الاختبار الرجعي. <b>التوصيات للمراجعة فقط</b> — توزيع الفرق وتغيير التغطية قرار بشري مخوّل، والتطبيق لا ينفذ أي إجراء تلقائيًا. التنبيهات داخل التطبيق فقط.</div>
      <section class="fc-grid">${fc.items.map(f => fcCard(f, fc.levelLabels)).join('')}</section>
      <section class="card"><header class="card-h"><h3>سجل التنبيهات</h3>${al.accuracy ? `<small>مقارنة التوقع بما حدث: ${al.accuracy.count} تنبيه مُقيّم · ضمن مجال عدم اليقين ${al.accuracy.withinInterval}% · متوسط الخطأ المطلق ${al.accuracy.meanAbsErrorPct}%</small>` : ''}</header>
        ${al.items.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>التنبيه</th><th>القطاع</th><th>المستوى</th><th>نافذة الذروة</th><th>متوقع (مجال)</th><th>فعلي</th><th>الإرسال/الاطلاع</th><th>الإجراء</th><th>الحالة</th><th></th></tr></thead><tbody>
          ${al.items.map(a => { const p = a.forecast.peak; const o = a.outcome; const viewed = a.recipients.filter(r => r.viewedAt).length; return `<tr class="${params.alert === a.id ? 'mine' : ''}"><td>${esc(a.id)}${a.demo ? ' <span class="tag demo">تجريبي</span>' : ''}</td><td>${esc(a.sectorName)}</td><td>${badge(a.levelLabel, LV[a.level])}</td>
            <td>${p ? `${fmtDT(p.start)} – ${fmtT(p.end)}` : '—'}</td><td>${p ? `${num(p.expectedTotal)} <small class="muted">(${num(p.expectedLow)}–${num(p.expectedHigh)})</small>` : '—'}</td>
            <td>${o ? `<b>${num(o.actual)}</b> ${badge(o.withinInterval ? 'ضمن المجال' : `خطأ ${num(o.errorPct)}%`, o.withinInterval ? 'ok' : 'warn')}` : '<small class="muted">بعد انتهاء النافذة</small>'}</td>
            <td><small>${fmtT(a.createdAt)} · اطلع ${viewed}/${a.recipients.length}</small></td><td><small>${a.actions.filter(x => x.kind !== 'superseded').length ? esc(a.actions.at(-1).text).slice(0, 60) : '—'}</small></td>
            <td>${badge({ open: 'مفتوح', acknowledged: 'تم الإقرار', escalated: 'مصعّد', closed: 'مغلق' }[a.status], a.status === 'open' ? 'danger' : a.status === 'escalated' ? 'warn' : '')}</td>
            <td><button class="btn sm" data-alert="${a.id}">التفاصيل</button></td></tr>`; }).join('')}</tbody></table></div>` : emptyState('لا توجد تنبيهات ضمن نطاقك')}
      </section>`;
    root.querySelectorAll('[data-alert]').forEach(b => b.onclick = () => openAlert(al.items.find(a => a.id === b.dataset.alert), al, draw));
    if (params.alert) { const a = al.items.find(x => x.id === params.alert); if (a) { params.alert = null; openAlert(a, al, draw); } }
  };
  await draw();
}

function fcCard(f, labels) {
  if (f.status !== 'ok') {
    return `<article class="card fc-card na"><header class="card-h"><h3>${esc(f.sector.name)}</h3>${badge(f.status === 'unreliable' ? 'غير موثوق' : 'غير متاح', 'muted')}</header>
      <div class="alert warn">${esc((f.reasons || []).join(' — '))}</div>${f.status === 'unreliable' ? `<small class="muted">الثقة ${Math.round(f.confidence * 100)}%</small>` : ''}</article>`;
  }
  return `<article class="card fc-card lvl-${f.level}">
    <header class="card-h"><h3>${esc(f.sector.name)}</h3>${badge(`مستوى الضغط: ${labels[f.level]}`, LV[f.level])}</header>
    <div class="fc-head">
      <div><span>الذروة المتوقعة</span><b>${f.peak ? `${fmtT(f.peak.start)} – ${fmtT(f.peak.end)}` : 'لا ذروة فوق العتبة'}</b></div>
      <div><span>البلاغات المتوقعة في الذروة</span><b>${f.peak ? `${num(f.peak.expectedTotal)}` : '—'}</b>${f.peak ? `<small>المجال 80%: ${num(f.peak.expectedLow)}–${num(f.peak.expectedHigh)}</small>` : ''}</div>
      <div><span>درجة الثقة</span><b>${esc(f.confidenceLabel)}</b><div class="meter"><i style="width:${Math.round(f.confidence * 100)}%" class="${f.confidence >= 0.7 ? 'good' : f.confidence >= 0.45 ? 'mid' : 'low'}"></i></div><small>${Math.round(f.confidence * 100)}%${f.mape != null ? ` · خطأ رجعي ${Math.round(f.mape * 100)}%` : ''}</small></div>
      <div><span>الطلب مقابل الجاهزية</span><b>${f.pressure != null ? `${num(f.pressure * 100)}% من السعة` : 'السعة غير مضبوطة'}</b><small>ذروة الطلب ${num(f.peak?.maxHourly ?? Math.max(...f.hours.map(h => h.predicted)))} بلاغ/س</small><small>السعة ${f.capacity != null ? num(f.capacity) + ' بلاغ/س' : '—'} · ${f.activeTeams} فرق نشطة</small></div>
    </div>
    <p class="muted small">يغطي التوقع ${f.horizonHours} ساعة من ${fmtDT(f.hours[0].start)} · إجمالي متوقع ${num(f.totalExpected)} بلاغ</p>
    ${forecastChart(f.hours, { capacity: f.capacity, threshold: f.peakThreshold })}
    <details><summary>العوامل التي ساهمت في التوقع</summary><ul class="factors">${f.factors.map(x => `<li><b>${esc(x.label)}</b><span>${esc(x.detail)}</span></li>`).join('')}</ul></details>
    <div class="reco"><b>توصية تشغيلية قابلة للمراجعة</b><p>${esc(f.recommendation.text)}</p><small>${esc(f.recommendation.note)}</small></div>
  </article>`;
}

async function openAlert(a, al, done) {
  if (a.me && !a.me.viewedAt) { try { a = await api(`/api/alerts/${a.id}/view`, { method: 'POST' }); } catch { /* */ } }
  const f = a.forecast, p = f.peak;
  const m = modal(`تنبيه ${a.id} — ${a.sectorName}`, `
    <div class="fc-head">
      <div><span>المستوى</span><b>${esc(a.levelLabel)}</b></div><div><span>الذروة</span><b>${p ? `${fmtDT(p.start)} – ${fmtT(p.end)}` : '—'}</b></div>
      <div><span>المتوقع</span><b>${p ? num(p.expectedTotal) : '—'}</b><small>${p ? `${num(p.expectedLow)}–${num(p.expectedHigh)}` : ''}</small></div><div><span>الثقة</span><b>${esc(f.confidenceLabel)} (${Math.round(f.confidence * 100)}%)</b></div>
    </div>
    <div class="reco"><b>التوصية (للمراجعة)</b><p>${esc(f.recommendation?.text || '')}</p></div>
    ${a.outcome ? `<div class="alert ${a.outcome.withinInterval ? 'ok' : 'warn'}">النتيجة الفعلية: ${num(a.outcome.actual)} بلاغ مقابل ${num(a.outcome.predicted)} متوقع (${a.outcome.withinInterval ? 'ضمن مجال عدم اليقين' : `خطأ ${num(a.outcome.errorPct)}%`}) — قُيّمت ${fmtDT(a.outcome.evaluatedAt)}</div>` : ''}
    <h4 class="sub-h">المستلمون</h4>
    <table class="tbl compact"><thead><tr><th>المستلم</th><th>الإرسال</th><th>الاستلام</th><th>الاطلاع</th></tr></thead><tbody>${a.recipients.map(r => `<tr><td>${esc(r.name)}<small class="block muted">${esc(r.role || '')}</small></td><td>${fmtT(r.sentAt)}</td><td>${fmtT(r.receivedAt)}</td><td>${fmtT(r.viewedAt)}</td></tr>`).join('')}</tbody></table>
    <h4 class="sub-h">الإجراءات والتصعيد</h4>
    <ul class="notes">${[...a.actions.map(x => ({ ...x, t: 'إجراء' })), ...a.escalations.map(x => ({ ...x, t: 'تصعيد', kind: 'escalation' }))].sort((x, y) => new Date(x.at) - new Date(y.at)).map(x => `<li>${badge({ ack: 'إقرار بالاطلاع', action: 'إجراء', no_action: 'لا إجراء', escalation: 'تصعيد', superseded: 'استبدال' }[x.kind] || x.t, x.kind === 'escalation' ? 'warn' : 'info')} ${esc(x.text)}<small class="block muted">${esc(x.byName)} · ${fmtDT(x.at)}</small></li>`).join('') || '<li class="muted">لا توجد إجراءات</li>'}</ul>
    ${a.status !== 'closed' && al.canAck ? `<h4 class="sub-h">تسجيل</h4>
      <label>النوع<select name="kind"><option value="ack">إقرار بالاطلاع</option><option value="action">إجراء متخذ (بقرار بشري)</option><option value="no_action">لا يلزم إجراء — مع السبب</option></select></label>
      <label>الوصف<textarea name="text" rows="2"></textarea></label><label class="check"><input type="checkbox" name="close"> إغلاق التنبيه</label>
      ${al.canEscalate ? '<label class="check"><input type="checkbox" name="escalate"> تصعيد إلى مدير القطاعات (الوصف = سبب التصعيد)</label>' : ''}` : ''}
    ${al.canAssign ? `<p><button type="button" class="btn ghost sm" id="assignF">تكليف القطاع بمتابعة إجراء</button></p>` : ''}`,
  { wide: true, submitLabel: 'حفظ', onSubmit: a.status !== 'closed' && al.canAck ? async v => {
      if (v.escalate) await api(`/api/alerts/${a.id}/escalate`, { method: 'POST', body: { text: v.text } });
      else await api(`/api/alerts/${a.id}/actions`, { method: 'POST', body: { kind: v.kind, text: v.text, close: !!v.close } });
      toast('تم التسجيل'); done();
    } : null });
  m.el.querySelector('#assignF')?.addEventListener('click', () => { m.close(); modal('تكليف بمتابعة إجراء', `<label>العنوان<input name="title" required value="متابعة تنبيه ذروة ${esc(a.id)}"></label><label>التفاصيل<textarea name="details" rows="3">${esc(f.recommendation?.text || '')}</textarea></label><label>الاستحقاق<input type="date" name="dueAt" required></label>`,
    { onSubmit: async v => { await api('/api/followups', { method: 'POST', body: { ...v, sectorId: a.sectorId, alertId: a.id } }); toast('تم التكليف'); } }); });
}
