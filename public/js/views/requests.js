// 9) طلبات الصيانة والتموين الطبي: من الرفع حتى الإغلاق، مع سجل الحركة والإشعار الداخلي للفرقة والمشرف.
import { api, qs, esc, num, fmtDT, ago, badge, modal, toast, emptyState, options } from '../ui.js';
import { S, can, setTitle, sectorName, centerName, teamName } from '../app.js';
import { reqStats } from './supervisor.js';

export async function render(root, { name }) {
  const isM = name === 'maintenance';
  setTitle(isM ? 'طلبات الصيانة' : 'طلبات التموين الطبي');
  const f = { status: '', sectorId: '' };
  const draw = async () => {
    const [d, inv] = await Promise.all([api(`/api/${name}` + qs(f)), !isM && can('inventory.view') ? api('/api/inventory') : null]);
    root.innerHTML = `
      ${reqStats(d.stats)}
      <div class="toolbar">
        <div class="seg-tabs">${[['', 'الكل'], ...Object.entries(d.statuses)].map(([k, v]) => `<button data-st="${k}" class="${f.status === k ? 'on' : ''}">${esc(v)}</button>`).join('')}</div>
        ${d.canCreate ? `<button class="btn primary" id="newReq">+ ${isM ? 'طلب صيانة' : 'طلب تموين'}</button>` : ''}
      </div>
      ${d.canManage && isM && S.me.department ? `<p class="muted small">تظهر لك طلبات قسم «${esc(S.me.department)}» فقط، دون أي تفاصيل طبية أو بيانات مرضى أو مؤشرات أداء.</p>` : ''}
      ${d.canManage && !isM ? '<p class="muted small">تظهر طلبات التموين والمخزون فقط، دون تفاصيل البلاغات أو بيانات المرضى.</p>' : ''}
      ${d.items.length ? `<div class="req-list">${d.items.map(r => reqCard(r, isM, d.canManage)).join('')}</div>` : emptyState('لا توجد طلبات')}
      ${inv ? `<section class="card"><header class="card-h"><h3>حالة المخزون</h3>${S.meta.isDemo ? '<span class="tag demo">أرصدة تجريبية</span>' : ''}</header><div class="tbl-wrap"><table class="tbl compact"><thead><tr><th>المادة</th><th>الرصيد</th><th>حد إعادة الطلب</th><th>آخر تحديث</th>${can('inventory.manage') ? '<th></th>' : ''}</tr></thead><tbody>
        ${inv.map(i => `<tr><td>${esc(i.name)}</td><td>${num(i.stock)} ${esc(i.unit)} ${i.low ? badge('منخفض', 'danger') : ''}</td><td>${num(i.reorderLevel)}</td><td>${ago(i.updatedAt)}</td>${can('inventory.manage') ? `<td><button class="btn ghost sm" data-inv="${i.id}">تحديث</button></td>` : ''}</tr>`).join('')}</tbody></table></div></section>` : ''}`;
    root.querySelectorAll('[data-st]').forEach(b => b.onclick = () => { f.status = b.dataset.st; draw(); });
    root.querySelector('#newReq')?.addEventListener('click', () => isM ? newMaintenance(d, draw) : newSupply(d, draw));
    root.querySelectorAll('[data-manage]').forEach(b => b.onclick = () => manage(d.items.find(x => x.id === b.dataset.manage), d, isM, draw));
    root.querySelectorAll('[data-inv]').forEach(b => b.onclick = () => { const i = inv.find(x => x.id === b.dataset.inv); modal(`تحديث رصيد ${i.name}`, `<label>الرصيد الجديد<input type="number" name="stock" min="0" value="${i.stock}" required></label><label>ملاحظة<input name="note"></label>`,
      { onSubmit: async v => { await api(`/api/inventory/${i.id}`, { method: 'PATCH', body: v }); toast('تم التحديث'); draw(); } }); });
  };
  await draw();
}

function reqCard(r, isM, canManage) {
  return `<article class="req-card ${r.overdue ? 'overdue' : ''}">
    <header><b>${esc(r.id)}</b>${r.demo ? ' <span class="tag demo">تجريبي</span>' : ''} ${badge(r.statusLabel, { done: 'ok', delivered: 'ok', failed: 'danger', unavailable: 'danger', new: 'info' }[r.status] || 'warn')} ${badge(`أولوية ${r.priorityLabel}`, r.priority === 'high' ? 'danger' : '')} ${r.overdue ? badge('متأخر', 'danger') : ''}</header>
    <h4>${isM ? `${esc(r.faultType)} — ${esc(r.asset)}` : `${esc(r.itemName)} × ${num(r.quantity)} ${esc(r.unit)}`}</h4>
    <p>${esc(isM ? r.description : r.reason)}</p>
    <div class="meta">${esc(sectorName(r.sectorId))} · ${esc(centerName(r.centerId))} · ${esc(teamName(r.teamId))}${isM ? ` · قسم ${esc(r.department)}` : ''}</div>
    <dl class="dl inline"><dt>رُفع</dt><dd>${fmtDT(r.createdAt)}</dd>${isM && r.assignee ? `<dt>المنفّذ</dt><dd>${esc(r.assignee)}</dd>` : ''}${!isM && r.dispensedQty ? `<dt>المصروف</dt><dd>${num(r.dispensedQty)} — ${fmtDT(r.deliveredAt)}</dd>` : ''}${!isM && r.stock != null ? `<dt>الرصيد</dt><dd>${num(r.stock)}</dd>` : ''}${isM && r.attachment ? `<dt>مرفق</dt><dd><a href="/api/maintenance/${r.id}/attachment" target="_blank" rel="noopener">صورة (${Math.round(r.attachment.size / 1024)} ك.ب)</a></dd>` : ''}</dl>
    ${r.completion ? `<div class="alert ok">✔ ${esc(r.completion.text)} — ${esc(r.completion.note)} <small>${fmtDT(r.completion.at)}</small></div>` : ''}
    <details><summary>سجل الحركة (${r.history.length})</summary><ol class="hist">${r.history.map(h => `<li><b>${esc(h.statusLabel || h.status)}</b> ${h.note ? '— ' + esc(h.note) : ''}<small class="block muted">${esc(h.byName)} · ${fmtDT(h.at)}</small></li>`).join('')}</ol></details>
    ${canManage && r.allowedNext.length ? `<footer><button class="btn sm primary" data-manage="${r.id}">تحديث الحالة</button></footer>` : ''}
  </article>`;
}

function teamPicker() {
  if (S.me.teamId) return `<p>الفرقة: <b>${esc(teamName(S.me.teamId))}</b> — ${esc(centerName(S.me.centerId))} — ${esc(sectorName(S.me.sectorId))}</p>`;
  return `<label>الفرقة<select name="teamId" required>${options(S.structure.teams.filter(t => S.me.scope === 'all' || t.sectorId === S.me.sectorId))}</select></label>`;
}

function newMaintenance(d, done) {
  modal('طلب صيانة جديد', `${teamPicker()}
    <div class="row2"><label>القسم المختص<select name="department" required>${options(S.structure.maintenanceDepartments.map(x => ({ value: x, label: x })))}</select></label>
    <label>الأولوية<select name="priority" required>${options(Object.entries(d.priorities).map(([k, v]) => ({ value: k, label: v })), 'medium')}</select></label></div>
    <label>الأصل / المركبة / الجهاز<input name="asset" maxlength="120" placeholder="مثال: وحدة ${esc(S.me.teamId || '')}"></label>
    <label>نوع العطل<input name="faultType" required maxlength="120"></label>
    <label>الوصف<textarea name="description" rows="3" required></textarea></label>
    ${d.allowAttachments ? `<label>صورة (اختياري، حتى ${d.maxAttachmentKb} ك.ب)<input type="file" name="file" accept="image/png,image/jpeg,image/webp"></label><p class="muted small">لا ترفق صورًا تظهر فيها بيانات مرضى أو أشخاص.</p>` : '<p class="muted small">إرفاق الصور غير مسموح وفق سياسة الجهة.</p>'}`,
  { onSubmit: async (v, form) => {
      const file = form.file?.files?.[0];
      if (file) {
        if (file.size > d.maxAttachmentKb * 1024) throw new Error('حجم الصورة كبير');
        v.attachment = { name: file.name, data: await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(file); }) };
      }
      delete v.file;
      await api('/api/maintenance', { method: 'POST', body: v }); toast('تم رفع الطلب وإشعار مسؤول الصيانة'); done();
    } });
}

function newSupply(d, done) {
  modal('طلب تموين طبي', `${teamPicker()}
    <label>المادة المطلوبة<select name="itemId" required>${options(d.catalog)}</select></label>
    <div class="row2"><label>الكمية<input type="number" name="quantity" min="1" required></label>
    <label>الأولوية<select name="priority">${options(Object.entries(d.priorities).map(([k, v]) => ({ value: k, label: v })), 'medium')}</select></label></div>
    <label>سبب الاحتياج<textarea name="reason" rows="2" required></textarea></label>`,
  { onSubmit: async v => { await api('/api/supply', { method: 'POST', body: v }); toast('تم رفع الطلب وإشعار مسؤول التموين'); done(); } });
}

function manage(r, d, isM, done) {
  const next = r.allowedNext.map(k => ({ value: k, label: d.statuses[k] }));
  modal(`تحديث ${r.id}`, `
    <label>الحالة الجديدة<select name="status" id="stSel">${options(next)}</select></label>
    ${isM ? `<label>الفني / الجهة المنفذة<input name="assignee" value="${esc(r.assignee || '')}"></label>` : ''}
    ${!isM ? `<div class="deliver"><label>الكمية المصروفة<input type="number" name="dispensedQty" min="1" value="${r.quantity}"></label><label>وقت التسليم<input type="datetime-local" name="deliveredAt"></label></div>` : ''}
    ${isM ? `<label class="check done-only"><input type="checkbox" name="confirmed"> نعم، انتهت المشكلة</label>` : ''}
    <label>ملاحظة ${isM ? '(إلزامية عند الإنجاز أو التعذر)' : '(إلزامية عند التعذر)'}<textarea name="note" rows="2"></textarea></label>
    <p class="muted small">يُرسل تحديث الحالة داخل التطبيق إلى الفرقة مقدمة الطلب ومشرف القطاع.</p>`,
  { onSubmit: async v => {
      const body = { status: v.status, note: v.note };
      if (isM) { if (v.assignee !== (r.assignee || '')) body.assignee = v.assignee; body.confirmed = !!v.confirmed; }
      else if (v.status === 'delivered') { body.dispensedQty = v.dispensedQty; if (v.deliveredAt) body.deliveredAt = new Date(v.deliveredAt).toISOString(); }
      await api(`/api/${isM ? 'maintenance' : 'supply'}/${r.id}`, { method: 'PATCH', body }); toast('تم التحديث'); done();
    } });
}
