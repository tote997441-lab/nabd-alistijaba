// أدوات الواجهة المشتركة: الاستدعاء الآمن للـ API، التنسيق، شارات الاتجاه، الرسوم SVG، النوافذ، والتنبيهات.
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export async function api(path, opts = {}) {
  const res = await fetch(path, {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'nabd' },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    credentials: 'same-origin',
  });
  if (res.status === 401) {
    const j = await res.json().catch(() => ({}));
    window.dispatchEvent(new CustomEvent('nabd:unauth', { detail: j }));
    throw new Error(j.error || 'يلزم تسجيل الدخول');
  }
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('json') ? await res.json() : await res.text();
  if (!res.ok) throw new Error(data.error || 'تعذر تنفيذ الطلب');
  return data;
}

export function qs(obj) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(obj)) if (v !== undefined && v !== null && v !== '') p.set(k, v);
  const s = p.toString();
  return s ? '?' + s : '';
}

const nf = new Intl.NumberFormat('ar-SA-u-nu-latn', { maximumFractionDigits: 1 });
export const num = v => (v == null || Number.isNaN(v) ? '—' : nf.format(v));
export const pct = v => (v == null ? '—' : `${nf.format(v)}%`);
export const mins = v => (v == null ? '—' : `${nf.format(v)} د`);
const dtf = new Intl.DateTimeFormat('ar-SA-u-nu-latn-ca-gregory', { dateStyle: 'medium', timeStyle: 'short' });
const tf = new Intl.DateTimeFormat('ar-SA-u-nu-latn', { hour: '2-digit', minute: '2-digit' });
const df = new Intl.DateTimeFormat('ar-SA-u-nu-latn-ca-gregory', { day: 'numeric', month: 'short' });
export const fmtDT = v => (v ? dtf.format(new Date(v)) : '—');
export const fmtT = v => (v ? tf.format(new Date(v)) : '—');
export const fmtD = v => (v ? df.format(new Date(v)) : '—');
export function ago(v) {
  if (!v) return '—';
  const m = Math.round((Date.now() - new Date(v)) / 60000);
  if (m < 1) return 'الآن';
  if (m < 60) return `قبل ${m} د`;
  const h = Math.round(m / 60);
  if (h < 48) return `قبل ${h} س`;
  return `قبل ${Math.round(h / 24)} يوم`;
}

// شارة الاتجاه: ↑ أخضر تحسن، ↓ أحمر تراجع، → محايد مستقر. (حجم البلاغات عبء عمل: لون محايد دائمًا)
export function trendBadge(t, { compact = false } = {}) {
  if (!t || t.direction === 'na' || t.change == null) return `<span class="trend na" title="لا توجد فترة مرجعية كافية">— لا مقارنة</span>`;
  const sign = t.change > 0 ? '+' : '';
  const val = `${sign}${nf.format(t.change)}${t.unit === '%' ? '%' : ' ' + t.unit}`;
  const map = {
    improved: ['up', '↑', 'تحسن'], declined: ['down', '↓', 'تراجع'], stable: ['flat', '→', 'مستقر'],
    up_neutral: ['vol', '↗', 'ارتفاع'], down_neutral: ['vol', '↘', 'انخفاض'],
  };
  const [cls, arrow, word] = map[t.direction] || ['flat', '→', ''];
  const tip = `${word} مقارنة بالفترة المرجعية (${num(t.reference)} ← ${num(t.current)})`;
  return `<span class="trend ${cls}" title="${esc(tip)}"><b>${arrow}</b> ${compact ? val : `${word} ${val}`}</span>`;
}

export function demoTag(text = 'بيانات تجريبية') { return `<span class="tag demo">${esc(text)}</span>`; }

export function badge(text, kind = '') { return `<span class="badge ${kind}">${esc(text)}</span>`; }

export function toast(msg, kind = 'ok') {
  let box = $('#toasts');
  if (!box) { box = document.createElement('div'); box.id = 'toasts'; document.body.appendChild(box); }
  const t = document.createElement('div');
  t.className = `toast ${kind}`; t.textContent = msg; t.setAttribute('role', 'status');
  box.appendChild(t);
  setTimeout(() => t.remove(), 4500);
}

export function modal(title, bodyHtml, { onSubmit, submitLabel = 'حفظ', wide = false } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'modal-wrap';
  wrap.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <header><h3>${esc(title)}</h3><button class="icon-btn" data-close aria-label="إغلاق">✕</button></header>
    <form class="modal-body">${bodyHtml}
      ${onSubmit ? `<footer><button type="button" class="btn ghost" data-close>إلغاء</button><button class="btn primary" type="submit">${esc(submitLabel)}</button></footer>` : ''}
    </form></div>`;
  document.body.appendChild(wrap);
  const close = () => wrap.remove();
  wrap.addEventListener('click', e => { if (e.target === wrap || e.target.closest('[data-close]')) close(); });
  const form = $('form', wrap);
  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (!onSubmit) return;
    const btn = $('button[type=submit]', form); btn.disabled = true;
    try { const keep = await onSubmit(Object.fromEntries(new FormData(form)), form); if (keep !== true) close(); }
    catch (err) { toast(err.message, 'err'); }
    finally { btn.disabled = false; }
  });
  setTimeout(() => $('input,select,textarea', form)?.focus(), 30);
  return { el: wrap, close };
}

export function options(list, selected, { empty } = {}) {
  return (empty !== undefined ? `<option value="">${esc(empty)}</option>` : '') +
    list.map(o => `<option value="${esc(o.value ?? o.id ?? o.key)}" ${String(o.value ?? o.id ?? o.key) === String(selected ?? '') ? 'selected' : ''}>${esc(o.label ?? o.name)}</option>`).join('');
}

export function emptyState(text) { return `<div class="empty">${esc(text)}</div>`; }

// ===== رسوم SVG =====
// خط زمني: سلسلة الفرقة + خط متوسط القطاع (متقطع) + خط متوسط الفرقة السابق (أفقي)
export function lineChart({ series, hLines = [], height = 220, unit = 'د', yLabel = '' }) {
  const W = 720, H = height, pad = { t: 16, r: 44, b: 28, l: 12 };
  const all = series.flatMap(s => s.points.map(p => p.value)).concat(hLines.map(h => h.value)).filter(v => v != null);
  if (!all.length) return emptyState('لا توجد بيانات كافية للرسم');
  const max = Math.max(...all) * 1.12, min = 0;
  const n = Math.max(...series.map(s => s.points.length));
  const x = i => W - pad.r - (i / Math.max(1, n - 1)) * (W - pad.l - pad.r); // RTL: الأحدث يسارًا
  const y = v => pad.t + (1 - (v - min) / (max - min || 1)) * (H - pad.t - pad.b);
  const grid = [0, 0.25, 0.5, 0.75, 1].map(f => {
    const v = min + f * (max - min);
    return `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${W - pad.r + 6}" y="${y(v) + 4}" class="axis">${num(v)}</text>`;
  }).join('');
  const paths = series.map(s => {
    let d = '', pen = false;
    s.points.forEach((p, i) => { if (p.value == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`; pen = true; });
    const dots = s.dots ? s.points.map((p, i) => p.value == null ? '' : `<circle cx="${x(i)}" cy="${y(p.value)}" r="2.6" class="dot ${s.cls}"><title>${esc(p.label || fmtD(p.date))}: ${num(p.value)} ${unit} (${p.n ?? ''} بلاغ)</title></circle>`).join('') : '';
    return `<path d="${d}" class="line ${s.cls}"/>${dots}`;
  }).join('');
  const hl = hLines.filter(h => h.value != null).map(h => `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(h.value)}" y2="${y(h.value)}" class="hline ${h.cls}"/>`).join('');
  const labels = series[0].points.map((p, i) => (i % Math.ceil(n / 7) === 0 ? `<text x="${x(i)}" y="${H - 8}" class="axis" text-anchor="${x(i) < 70 ? 'start' : x(i) > W - pad.r - 30 ? 'end' : 'middle'}">${esc(p.label || fmtD(p.date))}</text>` : '')).join('');
  const legend = [...series.map(s => `<span class="lg ${s.cls}">${esc(s.label)}</span>`), ...hLines.filter(h => h.value != null).map(h => `<span class="lg ${h.cls}">${esc(h.label)}: ${num(h.value)} ${unit}</span>`)].join('');
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(yLabel)}">${grid}${hl}${paths}${labels}</svg><div class="legend">${legend}</div></div>`;
}

export function barList(rows, { valueFmt = num, max } = {}) {
  if (!rows.length) return emptyState('لا توجد بيانات');
  const m = max ?? Math.max(...rows.map(r => r.value), 1);
  return `<ol class="barlist">${rows.map((r, i) => `<li${r.mine ? ' class="mine"' : ''}>
    <span class="rank">${i + 1}</span><span class="name">${r.href ? `<a href="${r.href}">${esc(r.label)}</a>` : esc(r.label)}${r.sub ? `<small>${esc(r.sub)}</small>` : ''}</span>
    <span class="bar"><i style="width:${Math.max(2, (r.value / m) * 100)}%"></i></span><span class="val">${valueFmt(r.value)}</span>${r.extra || ''}</li>`).join('')}</ol>`;
}

// رسم التوقع: الطلب المتوقع + مجال عدم اليقين + خط السعة + عتبة الذروة
export function forecastChart(hours, { capacity, threshold }) {
  if (!hours?.length) return emptyState('لا يوجد توقع');
  const W = 720, H = 210, pad = { t: 14, r: 40, b: 26, l: 10 };
  const max = Math.max(...hours.map(h => h.high), capacity || 0, threshold || 0) * 1.1 || 1;
  const n = hours.length;
  const x = i => W - pad.r - (i / (n - 1)) * (W - pad.l - pad.r);
  const y = v => pad.t + (1 - v / max) * (H - pad.t - pad.b);
  const band = 'M' + hours.map((h, i) => `${x(i)},${y(h.high)}`).join('L') + 'L' + hours.map((h, i) => `${x(n - 1 - i)},${y(hours[n - 1 - i].low)}`).join('L') + 'Z';
  const line = 'M' + hours.map((h, i) => `${x(i)},${y(h.predicted)}`).join('L');
  const labels = hours.map((h, i) => i % 3 === 0 ? `<text x="${x(i)}" y="${H - 7}" class="axis" text-anchor="middle">${esc(fmtT(h.start))}</text>` : '').join('');
  const cap = capacity ? `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(capacity)}" y2="${y(capacity)}" class="hline cap"/><text x="${pad.l + 4}" y="${y(capacity) - 4}" class="axis cap-t">السعة ${num(capacity)}/س</text>` : '';
  const thr = threshold ? `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(threshold)}" y2="${y(threshold)}" class="hline thr"/>` : '';
  const grid = [0, 0.5, 1].map(f => `<text x="${W - pad.r + 6}" y="${y(f * max) + 4}" class="axis">${num(f * max)}</text><line x1="${pad.l}" x2="${W - pad.r}" y1="${y(f * max)}" y2="${y(f * max)}" class="grid"/>`).join('');
  const dots = hours.map((h, i) => `<circle cx="${x(i)}" cy="${y(h.predicted)}" r="7" class="hit"><title>${esc(fmtT(h.start))}: ${num(h.predicted)} متوقع (المجال ${num(h.low)}–${num(h.high)})</title></circle>`).join('');
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="منحنى الطلب المتوقع">${grid}<path d="${band}" class="band"/>${thr}${cap}<path d="${line}" class="line team"/>${dots}${labels}</svg>
    <div class="legend"><span class="lg team">الطلب المتوقع (بلاغ/ساعة)</span><span class="lg band">مجال عدم اليقين 80%</span>${threshold ? '<span class="lg thr">عتبة الذروة</span>' : ''}${capacity ? '<span class="lg cap">السعة المتاحة</span>' : ''}</div></div>`;
}

export function donut(parts) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  if (!total) return emptyState('لا توجد بيانات');
  let acc = 0;
  const R = 52, C = 2 * Math.PI * R;
  const segs = parts.map(p => { const len = (p.value / total) * C; const s = `<circle r="${R}" cx="70" cy="70" fill="none" stroke-width="22" class="seg s${p.i}" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-acc}"><title>${esc(p.label)}: ${p.value}</title></circle>`; acc += len; return s; }).join('');
  return `<div class="donut"><svg viewBox="0 0 140 140" width="140" height="140" role="img" aria-label="توزيع">${segs}<text x="70" y="76" text-anchor="middle" class="donut-n">${total}</text></svg>
    <ul>${parts.map(p => `<li><i class="s${p.i}"></i>${esc(p.label)} <b>${p.value}</b></li>`).join('')}</ul></div>`;
}
