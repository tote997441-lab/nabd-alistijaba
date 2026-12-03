// مستهدفات القطاع: يعدّلها مشرف القطاع لقطاعه (أو مدير القطاعات لأي قطاع). الخانة الفارغة = المستهدف العام.
// كل تعديل يتطلب سببًا، ويُسجَّل في التدقيق، ويُشعَر به مدير القطاعات. لا يُعدَّل أي مؤشر محسوب مباشرة.
import { api, esc, num, fmtDT, toast, badge } from '../ui.js';
import { stageLabel } from '../app.js';

const PR = ['P1', 'P2', 'P3'];

export async function sectorTargetsCard(el, sectorId, { onChange } = {}) {
  const d = await api(`/api/settings/sector-targets/${sectorId}`);
  const count = PR.reduce((a, p) => a + Object.keys(d.override[p] || {}).length, 0);
  const cell = (p, k) => {
    const g = d.global[p]?.[k], o = d.override[p]?.[k];
    return `<td><input type="number" step="0.5" min="0.5" max="600" class="num-in ${o != null ? 'set' : ''}" name="t.${p}.${k}" value="${o ?? ''}" placeholder="${g ?? '—'}" ${d.canEdit ? '' : 'disabled'} aria-label="${esc(stageLabel(k))} ${p}"></td>`;
  };
  el.innerHTML = `<section class="card st-card"><header class="card-h"><h3>مستهدفات قطاع ${esc(d.sectorName)} (بالدقائق)</h3>
      ${count ? badge(`${num(count)} مستهدف خاص بالقطاع`, 'info') : badge('يطبّق المستهدفات العامة', '')}</header>
    <p class="muted small">الخانة الفارغة تعني تطبيق المستهدف العام الظاهر بخط باهت. القيمة المُدخلة تُطبَّق على بلاغات هذا القطاع فقط وتغيّر نسب الالتزام فيه من لحظة الحفظ.
      الترتيب العادل ولوحة المنافسة لا يتأثران لأنهما يقارنان بالزمن المتوقع لا بالمستهدف.${d.allowSectorOverrides ? '' : ' <b>أوقف مدير القطاعات تعديل مستهدفات القطاعات مؤقتًا.</b>'}</p>
    <form class="st-form">
      <div class="tbl-wrap"><table class="tbl compact"><thead><tr><th>المرحلة</th>${PR.map(p => `<th>${p}</th>`).join('')}</tr></thead>
        <tbody>${d.stages.map(k => `<tr><th scope="row">${esc(stageLabel(k))}</th>${PR.map(p => cell(p, k)).join('')}</tr>`).join('')}</tbody></table></div>
      ${d.canEdit ? `<label>سبب التعديل (إلزامي — يظهر في سجل التدقيق)<input name="reason" maxlength="300" required placeholder="مثال: طبيعة الطرق الجبلية في القطاع، بقرار رقم …"></label>
        <div class="btn-row"><button class="btn primary">حفظ مستهدفات القطاع</button>${count ? '<button type="button" class="btn ghost" data-clear>العودة إلى المستهدفات العامة</button>' : ''}</div>` : ''}
    </form>
    ${d.meta ? `<p class="muted small">آخر تعديل: ${esc(d.meta.byName)} · ${fmtDT(d.meta.at)} — ${esc(d.meta.reason || '')}</p>` : ''}
  </section>`;
  const form = el.querySelector('form');
  form.onsubmit = async e => {
    e.preventDefault();
    const fd = new FormData(form), targets = {};
    for (const p of PR) for (const k of d.stages) { const v = fd.get(`t.${p}.${k}`); if (v !== '' && v != null) (targets[p] ||= {})[k] = v; }
    try { await api(`/api/settings/sector-targets/${sectorId}`, { method: 'PUT', body: { targets, reason: fd.get('reason') } }); toast('حُفظت مستهدفات القطاع وسُجّلت في التدقيق'); await sectorTargetsCard(el, sectorId, { onChange }); onChange?.(); }
    catch (err) { toast(err.message, 'err'); }
  };
  el.querySelector('[data-clear]')?.addEventListener('click', async () => {
    try { await api(`/api/settings/sector-targets/${sectorId}`, { method: 'DELETE' }); toast('عاد القطاع إلى المستهدفات العامة'); await sectorTargetsCard(el, sectorId, { onChange }); onChange?.(); }
    catch (err) { toast(err.message, 'err'); }
  });
}

// ملخص لمدير القطاعات: مستهدفات القطاعات الأربعة مع إيقاف/تفعيل تعديل المشرفين
export async function sectorTargetsOverview(el) {
  const list = await api('/api/settings/sector-targets');
  const allow = list[0]?.allowSectorOverrides !== false;
  el.innerHTML = `<section class="card"><header class="card-h"><h3>مستهدفات القطاعات الخاصة</h3>
      <label class="check"><input type="checkbox" data-allow ${allow ? 'checked' : ''}> السماح لمشرفي القطاعات بتعديل مستهدفات قطاعاتهم</label></header>
    <div class="tbl-wrap"><table class="tbl compact"><thead><tr><th>القطاع</th><th>مستهدفات خاصة</th><th>آخر تعديل</th><th></th></tr></thead><tbody>
      ${list.map(s => { const n = PR.reduce((a, p) => a + Object.keys(s.override[p] || {}).length, 0); return `<tr><td>${esc(s.sectorName)}</td><td>${n ? num(n) : '<span class="muted">العامة</span>'}</td>
        <td>${s.meta ? `${esc(s.meta.byName)} · ${fmtDT(s.meta.at)}<small class="block muted">${esc(s.meta.reason || '')}</small>` : '—'}</td><td><button class="btn sm" data-sec="${s.sectorId}">عرض / تعديل</button></td></tr>`; }).join('')}
    </tbody></table></div><div id="secEdit"></div></section>`;
  el.querySelector('[data-allow]').onchange = async e => {
    try { await api('/api/settings/sector-targets-policy', { method: 'PUT', body: { allow: e.target.checked } }); toast(e.target.checked ? 'سُمح للمشرفين بالتعديل' : 'أُوقف تعديل المشرفين'); } catch (err) { toast(err.message, 'err'); }
  };
  el.querySelectorAll('[data-sec]').forEach(b => b.onclick = () => sectorTargetsCard(el.querySelector('#secEdit'), b.dataset.sec, { onChange: () => sectorTargetsOverview(el) }));
}
