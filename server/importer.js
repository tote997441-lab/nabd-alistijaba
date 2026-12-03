// رفع البيانات: تحليل CSV/Excel وفق القالب، ثم التحقق (حقول ناقصة، تكرار، صيغ التوقيت، تسلسل المراحل،
// قيم غير منطقية، نطاق الصلاحية)، ثم معاينة قبل الاعتماد.
import { readXlsx } from './xlsx.js';
import { EVENTS } from './kpi.js';

export const TEMPLATE_COLUMNS = [
  { key: 'incident_ref', label: 'مرجع البلاغ (غير معرّف)', required: true },
  { key: 'sector_code', label: 'رمز القطاع', required: true },
  { key: 'center_code', label: 'رمز المركز', required: true },
  { key: 'team_code', label: 'رمز الفرقة', required: true },
  { key: 'type', label: 'نوع البلاغ', required: true },
  { key: 'priority', label: 'الأولوية P1/P2/P3', required: true },
  ...EVENTS.map((e, i) => ({ key: e.key, label: e.label, required: i <= 4, time: true })),
  { key: 'distance_km', label: 'المسافة (كم)', required: false, num: [0, 400] },
  { key: 'road_condition', label: 'ظروف الطريق normal/congested/unpaved/weather', required: false },
  { key: 'hospital_wait_min', label: 'انتظار المستشفى (دقيقة)', required: false, num: [0, 600] },
  { key: 'team_readiness', label: 'جاهزية الفرقة at_center/returning', required: false },
  { key: 'lat', label: 'خط العرض', required: false, num: [-90, 90] },
  { key: 'lng', label: 'خط الطول', required: false, num: [-180, 180] },
];
// ممنوع رفع أي معرّفات شخصية للمرضى
const FORBIDDEN = /name|national|id_number|phone|mobile|diagnos|اسم|هوية|جوال|هاتف|تشخيص/i;

export function templateCsv() {
  const head = TEMPLATE_COLUMNS.map(c => c.key).join(',');
  const ex = ['EXT-0001', 'NJ', 'NJ-C1', 'NJ-C1-T1', 'medical', 'P2', '2026-11-30 14:02:10', '2026-11-30 14:03:40', '2026-11-30 14:04:20',
    '2026-11-30 14:05:55', '2026-11-30 14:17:30', '2026-11-30 14:33:00', '2026-11-30 14:48:10', '2026-11-30 15:01:00', '2026-11-30 15:14:00',
    '9.5', 'normal', '4', 'at_center', '17.5012', '44.1403'].join(',');
  return '﻿' + head + '\n' + ex + '\n';
}

export function parseCsv(text) {
  text = text.replace(/^﻿/, '');
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',' || ch === ';' || ch === '\t') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => String(c).trim() !== ''));
}

export function parseFile(filename, buf) {
  if (/\.xlsx$/i.test(filename)) return readXlsx(buf);
  if (/\.(csv|txt)$/i.test(filename)) return parseCsv(buf.toString('utf8'));
  throw new Error('صيغة غير مدعومة. استخدم CSV أو Excel (.xlsx) وفق القالب.');
}

// صيغ التوقيت المقبولة: YYYY-MM-DD HH:mm[:ss] أو ISO 8601
function parseTime(v) {
  const s = String(v).trim();
  if (!s) return null;
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/);
  if (!m) return { error: true };
  const d = m[7] ? new Date(s.replace(' ', 'T')) : new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
  return isNaN(d) ? { error: true } : { value: d.toISOString() };
}

export function validateRows(rawRows, ctx) {
  const { structure, existingRefs, user, inScope, settings } = ctx;
  const issues = [];
  if (!rawRows.length) return { rows: [], issues: [{ row: 0, level: 'error', field: '', msg: 'الملف فارغ' }], summary: { total: 0, valid: 0, errors: 1, warnings: 0, duplicates: 0 } };
  const header = rawRows[0].map(h => String(h).trim().toLowerCase());
  for (const h of header) if (FORBIDDEN.test(h)) issues.push({ row: 1, level: 'error', field: h, msg: 'عمود يحتوي بيانات تعريفية للمريض غير مسموح برفعه — احذفه من الملف' });
  const missingCols = TEMPLATE_COLUMNS.filter(c => c.required && !header.includes(c.key));
  for (const c of missingCols) issues.push({ row: 1, level: 'error', field: c.key, msg: `عمود إلزامي مفقود: ${c.label}` });
  if (missingCols.length || issues.length) return { rows: [], issues, summary: { total: rawRows.length - 1, valid: 0, errors: issues.length, warnings: 0, duplicates: 0 } };

  const types = new Set(settings.incidentTypes.map(t => t.key));
  const seen = new Set();
  const rows = [];
  let duplicates = 0;
  rawRows.slice(1).forEach((r, i) => {
    const line = i + 2;
    const o = {}; header.forEach((h, j) => { o[h] = String(r[j] ?? '').trim(); });
    const rowIssues = [];
    const err = (field, msg) => rowIssues.push({ row: line, level: 'error', field, msg });
    const warn = (field, msg) => rowIssues.push({ row: line, level: 'warning', field, msg });
    for (const c of TEMPLATE_COLUMNS) if (c.required && !o[c.key]) err(c.key, `حقل إلزامي ناقص: ${c.label}`);
    if (o.incident_ref) {
      if (seen.has(o.incident_ref)) { err('incident_ref', 'مرجع مكرر داخل الملف'); duplicates++; }
      else if (existingRefs.has(o.incident_ref)) { err('incident_ref', 'مرجع موجود مسبقًا في النظام'); duplicates++; }
      seen.add(o.incident_ref);
    }
    const sector = structure.sectors.find(s => s.code === o.sector_code);
    const center = structure.centers.find(c => c.code === o.center_code);
    const team = structure.teams.find(t => t.code === o.team_code);
    if (o.sector_code && !sector) err('sector_code', 'رمز قطاع غير معروف');
    if (o.center_code && (!center || (sector && center.sectorId !== sector.id))) err('center_code', 'رمز مركز غير معروف أو لا يتبع القطاع');
    if (o.team_code && (!team || (center && team.centerId !== center.id))) err('team_code', 'رمز فرقة غير معروف أو لا يتبع المركز');
    if (sector && !inScope({ sectorId: sector.id, centerId: center?.id, teamId: team?.id })) err('sector_code', 'السجل خارج نطاق صلاحيتك');
    if (o.type && !types.has(o.type)) err('type', 'نوع بلاغ غير معروف');
    if (o.priority && !['P1', 'P2', 'P3'].includes(o.priority)) err('priority', 'أولوية غير صالحة');
    const times = {};
    for (const e of EVENTS) {
      if (!o[e.key]) { times[e.key] = null; continue; }
      const p = parseTime(o[e.key]);
      if (p.error) { err(e.key, `صيغة توقيت غير صالحة (المطلوب YYYY-MM-DD HH:mm:ss): ${o[e.key]}`); times[e.key] = null; }
      else times[e.key] = p.value;
    }
    // تسلسل المراحل وقيم غير منطقية
    let prev = null, prevKey = null;
    for (const e of EVENTS) {
      const v = times[e.key]; if (!v) continue;
      if (prev) {
        const diff = (new Date(v) - new Date(prev)) / 60000;
        if (diff < 0) err(e.key, `التوقيت أسبق من المرحلة السابقة (${prevKey})`);
        else if (diff > 360) warn(e.key, `فارق غير معتاد (${Math.round(diff)} دقيقة) عن المرحلة السابقة`);
      }
      prev = v; prevKey = e.key;
    }
    if (times.received_at && new Date(times.received_at) > Date.now() + 5 * 60000) err('received_at', 'توقيت في المستقبل');
    for (const c of TEMPLATE_COLUMNS.filter(c => c.num)) {
      if (o[c.key] === undefined || o[c.key] === '') continue;
      const n = Number(o[c.key]);
      if (!Number.isFinite(n) || n < c.num[0] || n > c.num[1]) err(c.key, `قيمة غير منطقية: ${o[c.key]}`);
    }
    if (o.road_condition && !['normal', 'congested', 'unpaved', 'weather'].includes(o.road_condition)) warn('road_condition', 'قيمة غير معروفة — ستُهمل');
    if (o.team_readiness && !['at_center', 'returning'].includes(o.team_readiness)) warn('team_readiness', 'قيمة غير معروفة — ستُهمل');
    if (!o.distance_km) warn('distance_km', 'المسافة غير متوفرة — ستُستبعد من تعديل المقارنة العادلة');
    issues.push(...rowIssues);
    const valid = !rowIssues.some(x => x.level === 'error');
    rows.push({
      line, valid,
      record: valid ? {
        ref: o.incident_ref, sectorId: sector.id, centerId: center.id, teamId: team.id, type: o.type, priority: o.priority, times,
        distanceKm: o.distance_km ? Number(o.distance_km) : null,
        road: ['normal', 'congested', 'unpaved', 'weather'].includes(o.road_condition) ? o.road_condition : null,
        hospitalWaitMin: o.hospital_wait_min ? Number(o.hospital_wait_min) : null,
        teamReadiness: ['at_center', 'returning'].includes(o.team_readiness) ? o.team_readiness : null,
        location: o.lat && o.lng ? { lat: Number(o.lat), lng: Number(o.lng) } : null,
      } : null,
      preview: o,
    });
  });
  const errors = issues.filter(x => x.level === 'error').length, warnings = issues.filter(x => x.level === 'warning').length;
  return { rows, issues, summary: { total: rows.length, valid: rows.filter(r => r.valid).length, errors, warnings, duplicates } };
}
