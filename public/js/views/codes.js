// كتالوج الترميز: ترميز البلاغات (أولوية ومستهدف زمني لكل ترميز) وترميز الملاحظات (المشكلة، المرحلة، جهة المعالجة).
// يعدّله المسؤول عن المستهدفات فقط، مع سبب إلزامي يُسجّل في التدقيق. يمكن لصق الصفوف مباشرة من Excel.
import { api, esc, num, fmtDT, toast, badge } from '../ui.js';

const PR = ['P1', 'P2', 'P3'];

export async function codesEditor(el) {
  const d = await api('/api/settings/codes');
  let inc = d.incidentCodes.map(c => ({ ...c, response: c.targets?.response ?? '' }));
  let notes = d.noteCodes.map(c => ({ ...c }));
  const ro = d.canEdit ? '' : 'disabled';
  const sel = (name, list, v, empty) => `<select name="${name}" ${ro}>${empty ? `<option value="">${empty}</option>` : ''}${list.map(o => `<option value="${esc(o.value)}" ${String(o.value) === String(v ?? '') ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>`;
  const stages = d.stages.map(s => ({ value: s.key, label: s.label })), types = d.types.map(t => ({ value: t.key, label: t.label }));
  const reasons = d.delayReasons.map(r => ({ value: r.key, label: r.label }));

  const draw = () => {
    el.innerHTML = `<section class="card"><header class="card-h"><h3>ترميز البلاغات ومستهدف الاستجابة</h3>${badge(`${num(inc.length)} ترميز`, 'info')}</header>
      <p class="muted small">كل ترميز مرتبط بأولوية ومستهدف لزمن الاستجابة الكلي (بالدقائق). عند رفع البيانات تُستنتج الأولوية من الترميز إن تُركت فارغة، ويُحسب الالتزام بمستهدف الترميز.
        ترتيب التطبيق: مستهدف القطاع (إن ضبطه المشرف) ← مستهدف الترميز ← نوع البلاغ ← الأولوية العامة.${d.demo ? ' <b>القائمة الحالية توضيحية لوضع العرض وليست ترميز أي جهة.</b>' : ''}</p>
      <div class="tbl-wrap"><table class="tbl compact codes-tbl" id="incT"><thead><tr><th>الترميز</th><th>الوصف</th><th>نوع البلاغ</th><th>الأولوية</th><th>مستهدف الاستجابة (د)</th><th>فعّال</th><th></th></tr></thead><tbody>
        ${inc.map((c, i) => `<tr data-i="${i}"><td><input name="code" value="${esc(c.code)}" dir="ltr" maxlength="20" ${ro}></td><td><input name="label" value="${esc(c.label)}" maxlength="120" ${ro}></td>
          <td>${sel('type', types, c.type, '—')}</td><td>${sel('priority', PR.map(p => ({ value: p, label: p })), c.priority, '—')}</td>
          <td><input type="number" name="response" min="0.5" max="600" step="0.5" value="${esc(c.response)}" class="num-in" ${ro}></td>
          <td><input type="checkbox" name="active" ${c.active !== false ? 'checked' : ''} ${ro}></td><td>${d.canEdit ? `<button type="button" class="btn ghost sm" data-del-inc="${i}" aria-label="حذف">✕</button>` : ''}</td></tr>`).join('')}
      </tbody></table></div>
      ${d.canEdit ? `<div class="btn-row"><button type="button" class="btn sm" id="addInc">+ ترميز</button>
        <details class="sub"><summary>لصق من Excel</summary><p class="muted small">انسخ الأعمدة بالترتيب: الترميز، الوصف، الأولوية (P1/P2/P3 أو فارغ)، مستهدف الاستجابة بالدقائق، نوع البلاغ (اختياري). كل صف في سطر.</p>
          <textarea id="pasteInc" rows="4" dir="auto" placeholder="C01	توقف قلب	P1	14"></textarea><button type="button" class="btn sm" id="doPasteInc">إضافة الصفوف</button></details></div>` : ''}
    </section>
    <section class="card"><header class="card-h"><h3>ترميز ملاحظات البلاغ (المشاكل)</h3>${badge(`${num(notes.length)} ترميز`, 'info')}</header>
      <p class="muted small">ترميز الملاحظة يصف المشكلة التي أثرت على البلاغ، والمرحلة التي أثرت فيها، والجهة المقترحة لمعالجتها. يُستخدم في شاشة «المشاكل المتكررة» وفي أسباب التأخير.</p>
      <div class="tbl-wrap"><table class="tbl compact codes-tbl" id="noteT"><thead><tr><th>الترميز</th><th>المشكلة</th><th>المرحلة المتأثرة</th><th>تصنيف سبب التأخير</th><th>جهة المعالجة المقترحة</th><th>فعّال</th><th></th></tr></thead><tbody>
        ${notes.map((c, i) => `<tr data-i="${i}"><td><input name="code" value="${esc(c.code)}" dir="ltr" maxlength="20" ${ro}></td><td><input name="label" value="${esc(c.label)}" maxlength="120" ${ro}></td>
          <td>${sel('stage', stages, c.stage, '—')}</td><td>${sel('reason', reasons, c.reason)}</td><td><input name="owner" value="${esc(c.owner || '')}" maxlength="120" ${ro}></td>
          <td><input type="checkbox" name="active" ${c.active !== false ? 'checked' : ''} ${ro}></td><td>${d.canEdit ? `<button type="button" class="btn ghost sm" data-del-note="${i}" aria-label="حذف">✕</button>` : ''}</td></tr>`).join('')}
      </tbody></table></div>
      ${d.canEdit ? `<div class="btn-row"><button type="button" class="btn sm" id="addNote">+ ترميز ملاحظة</button>
        <details class="sub"><summary>لصق من Excel</summary><p class="muted small">الأعمدة بالترتيب: الترميز، المشكلة، جهة المعالجة (اختياري).</p>
          <textarea id="pasteNote" rows="4" dir="auto" placeholder="N01	بعد المسافة	مدير القطاع"></textarea><button type="button" class="btn sm" id="doPasteNote">إضافة الصفوف</button></details></div>` : ''}
    </section>
    ${d.canEdit ? `<section class="card"><form id="saveCodes" class="stack">
      <label>حد التكرار لاعتبار المشكلة «متكررة» لفرقة أو مركز<input type="number" name="repeatThreshold" min="2" max="100" value="${esc(d.insights?.repeatThreshold ?? 3)}" class="num-in"></label>
      <label>سبب التعديل (إلزامي — يظهر في سجل التدقيق)<input name="reason" maxlength="300" required placeholder="مثال: اعتماد قائمة الترميز المحدثة بقرار رقم …"></label>
      <div class="btn-row"><button class="btn primary">حفظ الكتالوج</button></div></form>
      ${d.meta ? `<p class="muted small">آخر تعديل: ${fmtDT(d.meta.at)} — ${esc(d.meta.reason || '')}</p>` : ''}</section>` : ''}`;
    bind();
  };

  const collect = () => {
    const rows = (id, fields) => [...el.querySelectorAll(`#${id} tbody tr`)].map(tr => Object.fromEntries(fields.map(f => { const x = tr.querySelector(`[name=${f}]`); return [f, x.type === 'checkbox' ? x.checked : x.value]; })));
    inc = rows('incT', ['code', 'label', 'type', 'priority', 'response', 'active']);
    notes = rows('noteT', ['code', 'label', 'stage', 'reason', 'owner', 'active']);
  };
  const parse = txt => txt.split(/\r?\n/).map(l => l.split(/\t|,/).map(x => x.trim())).filter(r => r[0]);

  function bind() {
    if (!d.canEdit) return;
    el.querySelector('#addInc').onclick = () => { collect(); inc.push({ code: '', label: '', priority: '', response: '', active: true }); draw(); };
    el.querySelector('#addNote').onclick = () => { collect(); notes.push({ code: '', label: '', reason: 'other', active: true }); draw(); };
    el.querySelectorAll('[data-del-inc]').forEach(b => b.onclick = () => { collect(); inc.splice(+b.dataset.delInc, 1); draw(); });
    el.querySelectorAll('[data-del-note]').forEach(b => b.onclick = () => { collect(); notes.splice(+b.dataset.delNote, 1); draw(); });
    el.querySelector('#doPasteInc').onclick = () => {
      collect();
      for (const [code, label, priority, response, type] of parse(el.querySelector('#pasteInc').value)) {
        const row = { code: code.toUpperCase(), label: label || code, priority: PR.includes((priority || '').toUpperCase()) ? priority.toUpperCase() : '', response: response || '', type: types.find(t => t.value === type || t.label === type)?.value || '', active: true };
        const at = inc.findIndex(x => x.code === row.code); if (at >= 0) inc[at] = row; else inc.push(row);
      }
      draw(); toast('أُضيفت الصفوف — راجعها ثم احفظ');
    };
    el.querySelector('#doPasteNote').onclick = () => {
      collect();
      for (const [code, label, owner] of parse(el.querySelector('#pasteNote').value)) {
        const row = { code: code.toUpperCase(), label: label || code, owner: owner || '', reason: 'other', stage: '', active: true };
        const at = notes.findIndex(x => x.code === row.code); if (at >= 0) notes[at] = { ...notes[at], ...row }; else notes.push(row);
      }
      draw(); toast('أُضيفت الصفوف — راجعها ثم احفظ');
    };
    el.querySelector('#saveCodes').onsubmit = async e => {
      e.preventDefault(); collect();
      const fd = Object.fromEntries(new FormData(e.target));
      try {
        const r = await api('/api/settings/codes', { method: 'PUT', body: {
          incidentCodes: inc.filter(c => c.code).map(c => ({ code: c.code, label: c.label, type: c.type || null, priority: c.priority || null, targets: c.response ? { response: Number(c.response) } : {}, active: c.active })),
          noteCodes: notes.filter(c => c.code).map(c => ({ code: c.code, label: c.label, stage: c.stage || null, reason: c.reason, owner: c.owner, active: c.active })),
          repeatThreshold: fd.repeatThreshold, reason: fd.reason } });
        toast(`حُفظ الكتالوج: ${r.incidentCodes} ترميز بلاغ، ${r.noteCodes} ترميز ملاحظة`);
        codesEditor(el);
      } catch (err) { toast(err.message, 'err'); }
    };
  }
  draw();
}
