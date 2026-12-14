// محوّل ملف التصدير المعتاد من نظام الترحيل (رقم البلاغ، تاريخ البلاغ، نوع البلاغ، الفرقة، الحالة، وقت الارسال،
// القبول / الرفض، التحرك، الوصول، المباشرة، المغادرة، الإغلاق، نوع الفرقة، مرحل الفرقة، سبب الالغاء، سبب الرفض)
// إلى أعمدة قالب «نبض الاستجابة»، ليُرفع الملف كما يُصدَّر دون إعادة ترتيب يدوي.
// لا يُنقل اسم موظف الترحيل («مرحل الفرقة») ولا أي عمود غير معروف: تقييم الأفراد ليس ضمن نطاق المؤشر.

const norm = h => String(h ?? '').toLowerCase().replace(/[ ‏‎]/g, ' ').replace(/[أإآ]/g, 'ا').replace(/ة(?=\s|$|\/)/g, 'ه').replace(/\s+/g, ' ').trim();
const COLS = {
  ref: ['رقم البلاغ'], received: ['تاريخ البلاغ', 'وقت البلاغ'], type: ['نوع البلاغ'], team: ['الفرقه', 'رمز الفرقه'], status: ['الحاله', 'حاله المهمه'],
  dispatched: ['وقت الارسال', 'الارسال'], ack: ['القبول / الرفض', 'القبول/الرفض', 'القبول'], departed: ['التحرك'], onScene: ['الوصول'], contact: ['المباشره'],
  left: ['المغادره'], closed: ['الاغلاق'], cancel: ['سبب الالغاء'], reject: ['سبب الرفض'], priority: ['الاولويه'],
  // موقع البلاغ (اختياري): عمودان منفصلان، أو عمود واحد فيه «خط العرض، خط الطول» أو رابط خرائط Google
  lat: ['خط العرض', 'latitude', 'lat'], lng: ['خط الطول', 'longitude', 'lng', 'lon'],
  coords: ['الاحداثيات', 'احداثيات البلاغ', 'الموقع', 'موقع البلاغ', 'رابط الموقع', 'coordinates', 'location'],
};
// أعمدة معروفة لا تُنقل عمدًا
const DROPPED = ['مرحل الفرقه', 'نوع الفرقه', '#'];

export function isDispatchExport(rows) {
  const h = (rows[0] || []).map(norm);
  return h.includes('رقم البلاغ') && h.includes('الفرقه') && (h.includes('وقت الارسال') || h.includes('التحرك'));
}

const clean = v => String(v ?? '').replace(/[ ‏‎]/g, ' ').replace(/\s+/g, ' ').trim();

// «1/31/2026 3:17:55 PM» ← «2026-01-31 15:17:55». ترتيب اليوم والشهر يُكتشف من الملف كله.
const US = /^(\d{1,2})\/(\d{1,2})\/(\d{4})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm]|ص|م)?$/;
function detectDayFirst(values) {
  for (const v of values) { const m = clean(v).match(US); if (m && +m[1] > 12) return true; if (m && +m[2] > 12) return false; }
  return false; // الافتراضي: شهر/يوم كما يصدّره النظام
}
export function toIsoLocal(v, dayFirst = false) {
  const s = clean(v); if (!s) return '';
  const m = s.match(US);
  if (!m) return s; // صيغة القالب أو تاريخ Excel محوّل مسبقًا: يتحقق منها المدقق
  let [, a, b, y, hh, mm, ss = '0', ap] = m;
  const mon = dayFirst ? b : a, day = dayFirst ? a : b;
  let h = +hh;
  if (ap) { const pm = /p|م/i.test(ap); if (pm && h < 12) h += 12; if (!pm && h === 12) h = 0; }
  const p2 = x => String(x).padStart(2, '0');
  return `${y}-${p2(mon)}-${p2(day)} ${p2(h)}:${p2(mm)}:${p2(ss)}`;
}

// تصنيف نوع البلاغ من وصف الترميز عند غيابه في الكتالوج (قابل للتعديل من كتالوج الترميز)
export function guessType(label) {
  const t = String(label).replace(/\([^)]*\)/g, ' '); // «(غير مرتبط بإصابة)» لا تجعل البلاغ إصابة
  if (/تصادم|مروري|مواصلات|دهس/.test(t)) return 'rta';
  if (/توقف في القلب|ألم الصدر|الم الصدر|بالقلب|التنفس|اختناق/.test(t)) return 'cardiac';
  if (/سقوط|إصاب|اصاب|نزيف|تمزق|حروق|طعن|اعتداء|حشر|العين|غرق|كهرب|انفجار/.test(t)) return 'trauma';
  if (/نقل/.test(t)) return 'transfer';
  return 'medical';
}
// «17.49, 44.13» أو رابط خرائط Google (…@17.49,44.13… أو ?q=17.49,44.13)
export function parseCoords(v) {
  const s = String(v ?? '').trim(); if (!s) return null;
  const m = s.match(/@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/) || s.match(/[?&](?:q|query|ll|destination)=(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/) || s.match(/^(-?\d{1,2}(?:\.\d+)?)\s*[,،\s]\s*(-?\d{1,3}(?:\.\d+)?)$/);
  if (!m) return null;
  const lat = +m[1], lng = +m[2];
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}
const PRIORITY_WORDS = [[/حرج|خطير|^1$|P1/i, 'P1'], [/متوسط|عاجل|^2$|P2/i, 'P2'], [/مستقر|منخفض|غير عاجل|^3$|P3/i, 'P3']];

export function convertDispatchExport(rows, { structure, settings }) {
  const header = rows[0].map(norm);
  const idx = {};
  for (const [k, names] of Object.entries(COLS)) idx[k] = header.findIndex(h => names.includes(h));
  const unknown = header.filter((h, i) => h && !Object.values(idx).includes(i) && !DROPPED.includes(h));
  // تُعرض أسماء الأعمدة كما وردت في الملف (لا بعد التوحيد الداخلي للحروف)
  const raw = rows[0].map(h => String(h ?? '').trim());
  const dropped = raw.filter((h, i) => DROPPED.includes(header[i]) && header[i] !== '#');
  const get = (r, k) => idx[k] >= 0 ? r[idx[k]] : '';
  const dayFirst = detectDayFirst(rows.slice(1, 400).map(r => get(r, 'received')));
  const catalog = new Map((settings.incidentCodes || []).map(c => [String(c.code).toUpperCase(), c]));
  const teamByCode = new Map(structure.teams.map(t => [t.code.toUpperCase(), t]));
  const codes = new Map(), unknownTeams = new Map();
  const out = [['incident_ref', 'incident_no', 'sector_code', 'center_code', 'team_code', 'type', 'incident_code', 'incident_label', 'priority', 'status', 'cancel_reason',
    'received_at', 'dispatched_at', 'ack_at', 'departed_at', 'on_scene_at', 'patient_contact_at', 'left_scene_at', 'closed_at', 'lat', 'lng']];
  let located = 0;
  const locOf = r => {
    const c = parseCoords(get(r, 'coords')) || parseCoords(`${clean(get(r, 'lat'))},${clean(get(r, 'lng'))}`);
    if (c) located++;
    return c ? [String(c.lat), String(c.lng)] : ['', ''];
  };
  for (const r of rows.slice(1)) {
    const received = toIsoLocal(get(r, 'received'), dayFirst);
    const team = clean(get(r, 'team')).toUpperCase();
    const no = clean(get(r, 'ref'));
    const typeTxt = clean(get(r, 'type'));
    const m = typeTxt.match(/^(\d{1,4}[A-Z]?)\s*[-–]?\s*(.*)$/i);
    const code = m ? m[1].toUpperCase() : '';
    const label = m ? m[2] : typeTxt;
    if (code) { const c = codes.get(code) || { code, label, n: 0, inCatalog: catalog.has(code) }; c.n++; codes.set(code, c); }
    const cat = catalog.get(code);
    const st = clean(get(r, 'status'));
    const cancel = clean(get(r, 'cancel')), reject = clean(get(r, 'reject'));
    const status = /رفض/.test(st) || reject ? 'rejected' : /سحب|الغاء|إلغاء|ملغ/.test(st) || cancel ? 'cancelled' : 'completed';
    const pr = clean(get(r, 'priority'));
    const priority = pr ? (PRIORITY_WORDS.find(([re]) => re.test(pr))?.[1] || pr) : '';
    const t = teamByCode.get(team);
    if (team && !t) unknownTeams.set(team, (unknownTeams.get(team) || 0) + 1);
    const ym = received.slice(0, 7).replace('-', '');
    // رقم البلاغ في النظام يتكرر بين الأشهر، وقد تُرسل أكثر من فرقة للبلاغ نفسه
    const incNo = no && ym ? `${ym}-${no}` : no;
    // المرجع = الشهر + رقم البلاغ + الفرقة + وقت الإرسال (قد تُرسل الفرقة نفسها للبلاغ مرتين بعد سحبها)
    const sent = toIsoLocal(get(r, 'dispatched'), dayFirst).replace(/\D/g, '').slice(4, 12);
    out.push([incNo && team ? `${incNo}-${team}${sent ? '-' + sent : ''}` : '', incNo, '', '', team, cat?.type || guessType(label), code, label, priority, status, reject || cancel,
      received, ...['dispatched', 'ack', 'departed', 'onScene', 'contact', 'left', 'closed'].map(k => toIsoLocal(get(r, k), dayFirst)), ...locOf(r)]);
  }
  return {
    rows: out,
    info: {
      format: 'dispatch_export', formatLabel: 'ملف تصدير نظام الترحيل', dayFirst,
      hasLocation: idx.coords >= 0 || (idx.lat >= 0 && idx.lng >= 0), located,
      dropped, ignored: unknown,
      codes: [...codes.values()].sort((a, b) => b.n - a.n),
      unknownTeams: [...unknownTeams.entries()].map(([code, n]) => ({ code, n })).sort((a, b) => b.n - a.n),
    },
  };
}
