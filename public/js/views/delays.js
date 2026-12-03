// 8) سجل ملاحظات التأخير: تسجيل ملاحظة مرتبطة بمرحلة، المراجعة، الرد/المتابعة، وسجل التعديلات دون حذف.
import { api, qs, esc, options, modal, toast, fmtDT, ago, emptyState } from '../ui.js';
import { S, can, setTitle, stageLabel, stageShort, reasonLabel, sectorName, centerName, teamName } from '../app.js';
import { noteStatusBadge } from './drill.js';

export async function delayNoteForm({ incident, teamId, onDone }) {
  let incOpts = '';
  if (!incident) {
    const list = await api('/api/incidents' + qs({ teamId: teamId || S.me.teamId, days: 7, limit: 80 }));
    incOpts = list.items.map(i => `<option value="${i.id}">${esc(i.ref)} — ${fmtDT(i.times.received_at)}</option>`).join('');
  }
  modal('تسجيل ملاحظة تأخير', `
    ${incident ? `<input type="hidden" name="incidentId" value="${incident.id}"><p>البلاغ: <b>${esc(incident.ref)}</b>${incident.patientRef ? ` · مرجع المريض غير المعرّف: <code>${esc(incident.patientRef)}</code>` : ''}</p>`
      : `<label>البلاغ (مرجع غير معرّف)<select name="incidentId" required>${incOpts}</select></label>`}
    <p class="muted small">القطاع والمركز والفرقة تُحدد تلقائيًا من البلاغ. لا تُدخل اسم المريض أو هويته أو رقم تواصله أو تشخيصه.</p>
    <div class="row2"><label>مرحلة التأخير<select name="stage" required>${options(S.structure.stages.filter(s => s.key !== 'response').map(s => ({ value: s.key, label: s.label })))}</select></label>
    <label>السبب<select name="reason" required>${options(S.structure.delayReasons)}</select></label></div>
    <label>شرح مختصر<textarea name="text" rows="3" required maxlength="600"></textarea></label>
    <p class="muted small">يُسجّل وقت الملاحظة ودورك (${esc(S.me.roleLabel)}) تلقائيًا.</p>`,
  { submitLabel: 'تسجيل', onSubmit: async v => { await api('/api/delay-notes', { method: 'POST', body: v }); toast('تم تسجيل الملاحظة'); onDone?.(); } });
}

export async function render(root, { params }) {
  setTitle('سجل ملاحظات التأخير');
  const f = { status: params.status || '', stage: '', reason: '' };
  const draw = async () => {
    const d = await api('/api/delay-notes' + qs(f));
    root.innerHTML = `
      <div class="toolbar">
        <div class="seg-tabs">${[['', 'الكل'], ...Object.entries(d.statuses)].map(([k, v]) => `<button data-st="${k}" class="${f.status === k ? 'on' : ''}">${esc(v)}${k && d.counts[k] ? ` <b>${d.counts[k]}</b>` : ''}</button>`).join('')}</div>
        <form class="filters inline" id="nf"><label>المرحلة<select name="stage">${options(S.structure.stages.map(s => ({ value: s.key, label: s.short })), f.stage, { empty: 'الكل' })}</select></label>
        <label>السبب<select name="reason">${options(S.structure.delayReasons, f.reason, { empty: 'الكل' })}</select></label></form>
        ${can('delay.create') ? '<button class="btn primary" id="newNote">+ ملاحظة تأخير</button>' : ''}
      </div>
      ${d.items.length ? `<div class="note-list">${d.items.map(n => noteCard(n, d.canReview, params.id === n.id)).join('')}</div>` : emptyState('لا توجد ملاحظات ضمن نطاقك')}`;
    root.querySelectorAll('[data-st]').forEach(b => b.onclick = () => { f.status = b.dataset.st; draw(); });
    root.querySelector('#nf').onchange = e => { f[e.target.name] = e.target.value; draw(); };
    root.querySelector('#newNote')?.addEventListener('click', () => delayNoteForm({ onDone: draw }));
    root.querySelectorAll('[data-reply]').forEach(b => b.onclick = () => replyForm(d.items.find(n => n.id === b.dataset.reply), d.statuses, draw));
    root.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => editForm(d.items.find(n => n.id === b.dataset.edit), draw));
    root.querySelector('.note-card.focus')?.scrollIntoView({ block: 'center' });
  };
  await draw();
}

function noteCard(n, canReview, focus) {
  return `<article class="note-card ${focus ? 'focus' : ''}">
    <header><div><a href="#/incident/${n.incidentId}"><b>${esc(n.incidentRef)}</b></a> <small class="muted">مرجع المريض: ${esc(n.patientRef || '—')}</small></div>${noteStatusBadge(n.status)}</header>
    <div class="meta">${esc(sectorName(n.sectorId))} · ${esc(centerName(n.centerId))} · ${esc(teamName(n.teamId))}</div>
    <div class="chips"><span class="chip">${esc(stageLabel(n.stage))}</span><span class="chip warn">${esc(reasonLabel(n.reason))}</span></div>
    <p>${esc(n.text)}</p>
    <small class="muted">سجلها: ${esc(n.createdByRoleLabel)} · ${fmtDT(n.createdAt)}</small>
    ${n.replies.length ? `<ul class="replies">${n.replies.map(r => `<li><b>${esc(r.byRoleLabel)}</b>: ${esc(r.text)}${r.action ? `<div class="chip ok">إجراء متابعة: ${esc(r.action)}</div>` : ''}<small class="block muted">${fmtDT(r.at)}</small></li>`).join('')}</ul>` : ''}
    ${n.revisions.length ? `<details><summary>سجل التعديلات (${n.revisions.length})</summary><ul class="revs">${n.revisions.map(r => `<li>${fmtDT(r.at)} — ${Object.entries(r.before).map(([k, v]) => `${esc({ status: 'الحالة', text: 'النص', reason: 'السبب' }[k] || k)} السابق: «${esc(k === 'reason' ? reasonLabel(v) : v)}»`).join('، ')}</li>`).join('')}</ul></details>` : ''}
    <footer>${canReview ? `<button class="btn sm" data-reply="${n.id}">رد / إجراء متابعة</button>` : ''}${n.createdBy === S.me.id ? `<button class="btn ghost sm" data-edit="${n.id}">تعديل</button>` : ''}</footer>
  </article>`;
}

function replyForm(n, statuses, done) {
  modal(`مراجعة ملاحظة ${n.incidentRef}`, `
    <label>الرد<textarea name="text" rows="3" required></textarea></label>
    <label>إجراء المتابعة (اختياري)<input name="action" maxlength="300"></label>
    <label>حالة المراجعة<select name="status">${options(Object.entries(statuses).map(([k, v]) => ({ value: k, label: v })), n.status)}</select></label>`,
  { onSubmit: async v => { await api(`/api/delay-notes/${n.id}/replies`, { method: 'POST', body: v }); toast('تم حفظ الرد وإشعار الفرقة'); done(); } });
}
function editForm(n, done) {
  modal('تعديل الملاحظة', `<label>السبب<select name="reason">${options(S.structure.delayReasons, n.reason)}</select></label>
    <label>الشرح<textarea name="text" rows="3" required>${esc(n.text)}</textarea></label><p class="muted small">يُحفظ النص السابق في سجل التعديلات ولا يُحذف.</p>`,
  { onSubmit: async v => { await api(`/api/delay-notes/${n.id}`, { method: 'PATCH', body: v }); toast('تم التعديل'); done(); } });
}
