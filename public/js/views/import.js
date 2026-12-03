// 10) رفع البيانات والتحقق منها: قالب محدد، معاينة قبل الاعتماد، سجل الدفعات ونتيجة التحقق.
import { api, esc, num, fmtDT, badge, toast, emptyState } from '../ui.js';
import { S, setTitle, sectorName } from '../app.js';

export async function render(root) {
  setTitle('رفع البيانات وتحديث المؤشرات');
  const [cols, codes] = await Promise.all([api('/api/import/columns'), api('/api/settings/codes').catch(() => null)]);
  const draw = async (preview) => {
    const batches = await api('/api/import/batches');
    root.innerHTML = `
      <div class="grid-2-1">
        <section class="card"><header class="card-h"><h3>رفع ملف بيانات البلاغات</h3><span class="btn-row"><a class="btn sm" href="/api/import/template.xlsx">⇩ قالب Excel</a><a class="btn ghost sm" href="/api/import/template">⇩ CSV</a></span></header>
          <form id="up" class="stack">
            <label>الملف (CSV أو Excel ‎.xlsx وفق القالب)<input type="file" name="file" accept=".csv,.xlsx,text/csv" required></label>
            <label>مصدر الملف<input name="source" placeholder="مثال: تصدير معتمد من نظام التحكم — أسبوع 48" required></label>
            <button class="btn primary">تحقق ومعاينة</button>
          </form>
          <p class="muted small">يُرفض أي عمود يحتوي اسم المريض أو هويته أو رقم تواصله أو تشخيصه. ${S.me.role === 'sector_supervisor' ? `تُقبل سجلات قطاع ${esc(sectorName(S.me.sectorId))} فقط.` : ''} عمود <code dir="ltr">notes</code> يجب ألا يحتوي أي بيانات للمريض، وتُحذف منه الأرقام الطويلة تلقائيًا. لا يُستخدم كشط البيانات أو أي ربط غير مصرح به.</p>
        </section>
        <section class="card"><header class="card-h"><h3>أعمدة القالب</h3></header><ul class="cols">${cols.map(c => `<li><code dir="ltr">${esc(c.key)}</code> ${esc(c.label)} ${c.required ? badge('إلزامي', 'warn') : ''}</li>`).join('')}</ul>
          <p class="muted small">صيغة التوقيت: <code dir="ltr">YYYY-MM-DD HH:mm:ss</code> بالتوقيت المحلي أو ISO 8601.</p>
          ${codes ? `<details class="sub"><summary>كتالوج الترميز المعتمد (${num(codes.incidentCodes.length)} ترميز بلاغ · ${num(codes.noteCodes.length)} ترميز ملاحظة)</summary>
            <ul class="cols">${codes.incidentCodes.map(c => `<li><code dir="ltr">${esc(c.code)}</code> ${esc(c.label)} · ${esc(c.priority)}${c.targets?.response ? ` · ${num(c.targets.response)} د` : ''}</li>`).join('')}</ul>
            <ul class="cols">${codes.noteCodes.map(c => `<li><code dir="ltr">${esc(c.code)}</code> ${esc(c.label)}</li>`).join('')}</ul></details>` : ''}</section>
      </div>
      <div id="preview">${preview ? previewHtml(preview) : ''}</div>
      <section class="card"><header class="card-h"><h3>سجل الدفعات</h3></header>
        ${batches.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>الدفعة</th><th>الملف / المصدر</th><th>رفعها</th><th>الوقت</th><th>نتيجة التحقق</th><th>الحالة</th><th>الاعتماد</th><th>تعديلات لاحقة</th></tr></thead><tbody>
          ${batches.map(b => `<tr><td>${esc(b.id)}${b.demo ? ' <span class="tag demo">مثال</span>' : ''}</td><td>${esc(b.filename)}<small class="block muted">${esc(b.source)}</small></td><td>${esc(b.uploadedByName)}</td><td>${fmtDT(b.uploadedAt)}</td>
            <td><small>إجمالي ${num(b.summary.total)} · صالح ${num(b.summary.valid)} · أخطاء ${num(b.summary.errors)} · تحذيرات ${num(b.summary.warnings)} · مكرر ${num(b.summary.duplicates)}</small></td>
            <td>${badge({ pending: 'بانتظار الاعتماد', approved: 'معتمدة', rejected: 'مرفوضة' }[b.status], { pending: 'warn', approved: 'ok', rejected: 'danger' }[b.status])}</td>
            <td>${b.approvedAt ? `${esc(b.approvedByName || '')}<small class="block muted">${fmtDT(b.approvedAt)}${b.addedCount != null ? ` · أضيف ${b.addedCount}` : ''}</small>` : b.status === 'pending' ? `<button class="btn sm primary" data-ap="${b.id}">اعتماد</button> <button class="btn sm ghost" data-rj="${b.id}">رفض</button>` : '—'}</td>
            <td>${b.modifications?.length ? `${b.modifications.length} تصحيح` : '—'}</td></tr>`).join('')}</tbody></table></div>` : emptyState('لا توجد دفعات')}
      </section>`;
    root.querySelector('#up').addEventListener('submit', async e => {
      e.preventDefault();
      const fd = new FormData(e.target), file = fd.get('file');
      try {
        const b64 = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1] || ''); fr.onerror = rej; fr.readAsDataURL(file); });
        const p = await api('/api/import/preview', { method: 'POST', body: { filename: file.name, contentBase64: b64, source: fd.get('source') } });
        toast(p.summary.errors ? 'اكتمل التحقق مع وجود أخطاء' : 'اكتمل التحقق بنجاح', p.summary.errors ? 'warn' : 'ok');
        draw(p);
      } catch (err) { toast(err.message, 'err'); }
    });
    const act = async (id, kind) => {
      if (kind === 'approve' && !confirm('اعتماد الصفوف الصالحة وتحديث المؤشرات والرسوم والبوابة الذاتية للفرق؟')) return;
      try { const r = await api(`/api/import/${id}/${kind}`, { method: 'POST' }); toast(kind === 'approve' ? `تم الاعتماد وإضافة ${r.added} بلاغ` : 'تم رفض الدفعة'); draw(); } catch (e) { toast(e.message, 'err'); }
    };
    root.querySelectorAll('[data-ap]').forEach(b => b.onclick = () => act(b.dataset.ap, 'approve'));
    root.querySelectorAll('[data-rj]').forEach(b => b.onclick = () => act(b.dataset.rj, 'reject'));
  };
  await draw();
}

function previewHtml(p) {
  const s = p.summary;
  const keys = ['incident_ref', 'sector_code', 'center_code', 'team_code', 'type', 'priority', 'received_at', 'on_scene_at', 'available_at'];
  return `<section class="card"><header class="card-h"><h3>معاينة الدفعة ${esc(p.batchId)} قبل الاعتماد</h3>
      ${s.valid ? `<div><button class="btn primary sm" data-ap="${p.batchId}">اعتماد ${num(s.valid)} صف صالح</button> <button class="btn ghost sm" data-rj="${p.batchId}">رفض</button></div>` : ''}</header>
    <div class="mini-kpis"><div><span>إجمالي</span><b>${num(s.total)}</b></div><div><span>صالح</span><b>${num(s.valid)}</b></div><div class="${s.errors ? 'attn' : ''}"><span>أخطاء</span><b>${num(s.errors)}</b></div><div><span>تحذيرات</span><b>${num(s.warnings)}</b></div><div><span>مكرر</span><b>${num(s.duplicates)}</b></div></div>
    ${p.issues.length ? `<details open><summary>نتائج التحقق (${p.issues.length})</summary><div class="tbl-wrap"><table class="tbl compact"><thead><tr><th>السطر</th><th>المستوى</th><th>الحقل</th><th>الملاحظة</th></tr></thead><tbody>
      ${p.issues.slice(0, 150).map(i => `<tr><td>${i.row}</td><td>${badge(i.level === 'error' ? 'خطأ' : 'تحذير', i.level === 'error' ? 'danger' : 'warn')}</td><td><code dir="ltr">${esc(i.field)}</code></td><td>${esc(i.msg)}</td></tr>`).join('')}</tbody></table></div></details>` : ''}
    ${p.preview.length ? `<div class="tbl-wrap"><table class="tbl compact"><thead><tr><th>السطر</th><th>الحالة</th>${keys.map(k => `<th dir="ltr">${k}</th>`).join('')}</tr></thead><tbody>
      ${p.preview.map(r => `<tr class="${r.valid ? '' : 'bad'}"><td>${r.line}</td><td>${r.valid ? badge('صالح', 'ok') : badge('مرفوض', 'danger')}</td>${keys.map(k => `<td dir="ltr">${esc(r[k] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : ''}
    <p class="muted small">بعد الاعتماد تُحدَّث المؤشرات والرسوم والتوقعات والبوابة الذاتية للفرق، ويُسجَّل من اعتمد ووقته في سجل التدقيق.</p></section>`;
}
