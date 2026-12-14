// مولّد بيانات العرض التجريبي. كل ما هنا مُختلق لأغراض العرض فقط ويحمل الوسم demo: true.
// لا يُستدعى هذا الملف إطلاقًا في وضع التشغيل (production).
// الإحداثيات تقريبية لمواقع عامة لأغراض العرض، وأسماء المراكز والفرق والمستشفيات وهمية.
import { store } from './store.js';
import { hashPassword } from './auth.js';
import { STAGES, targetFor, stageDuration } from './kpi.js';
import { forecastSector, slimForecast } from './forecast.js';

function rng(seed) {
  return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const R = rng(20261203);
const pick = (arr, w) => {
  if (!w) return arr[Math.floor(R() * arr.length)];
  const s = w.reduce((a, b) => a + b, 0); let x = R() * s;
  for (let i = 0; i < arr.length; i++) { x -= w[i]; if (x <= 0) return arr[i]; }
  return arr[arr.length - 1];
};
const logn = (median, sigma) => median * Math.exp(sigma * gauss());
function gauss() { let u = 0, v = 0; while (!u) u = R(); while (!v) v = R(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
const MIN = 60000;

const SECTORS = [
  { id: 'NJ', name: 'نجران', lat: 17.4930, lng: 44.1270, daily: 100, centers: 8, teamsPer: 5, spread: 0.10, distMed: 7 },
  { id: 'SH', name: 'شرورة', lat: 17.4840, lng: 47.1110, daily: 50, centers: 5, teamsPer: 4, spread: 0.18, distMed: 14 },
  { id: 'HB', name: 'حبونا', lat: 17.8650, lng: 44.4900, daily: 36, centers: 5, teamsPer: 4, spread: 0.16, distMed: 16 },
  { id: 'YD', name: 'يدمة', lat: 18.5000, lng: 44.1900, daily: 38, centers: 5, teamsPer: 4, spread: 0.20, distMed: 18 },
];
const LETTERS = ['أ', 'ب', 'ج', 'د', 'هـ'];
// موسمية شهرية تجريبية (0=يناير): صيف أعلى طلبًا
const MONTH = [0.92, 0.9, 0.95, 1.0, 1.04, 1.1, 1.14, 1.12, 1.03, 0.98, 0.95, 0.94];
export const DEMO_DAYS = 365;
// نمط الساعة (نسبي) ويوم الأسبوع (0=الأحد)
const HOUR = [0.45, 0.35, 0.3, 0.25, 0.25, 0.3, 0.5, 0.75, 0.95, 1.05, 1.15, 1.25, 1.25, 1.15, 1.05, 1.0, 1.05, 1.15, 1.3, 1.45, 1.5, 1.4, 1.1, 0.75];
const DOW = [1.0, 0.95, 0.95, 1.0, 1.15, 1.2, 1.05];
const ROAD_RATE = { normal: 1.15, congested: 1.7, unpaved: 2.1, weather: 1.9 };

export function seedDemo() {
  const d = store.data;
  const now = Date.now();

  // ===== الهيكل =====
  for (const s of SECTORS) {
    d.sectors.push({ id: s.id, name: s.name, code: s.id, demo: true, location: { lat: s.lat, lng: s.lng } });
    for (let c = 1; c <= s.centers; c++) {
      const ang = (c / s.centers) * Math.PI * 2;
      const center = {
        id: `${s.id}-C${c}`, sectorId: s.id, code: `${s.id}-C${c}`, demo: true,
        name: `المركز التجريبي ${c} — ${s.name}`,
        location: { lat: +(s.lat + Math.sin(ang) * s.spread * 0.6).toFixed(5), lng: +(s.lng + Math.cos(ang) * s.spread * 0.6).toFixed(5) },
      };
      d.centers.push(center);
      for (let t = 1; t <= s.teamsPer; t++) {
        d.teams.push({
          id: `${center.id}-T${t}`, code: `${center.id}-T${t}`, sectorId: s.id, centerId: center.id, demo: true,
          name: `فرقة ${s.name.slice(0, 2)}${c}-${LETTERS[t - 1]}`, unit: `وحدة ${s.id}${c}${t}`,
          status: 'available', skill: 0.82 + R() * 0.4, drift: (R() - 0.5) * 0.25,
        });
      }
    }
  }
  const hospitals = {
    NJ: [{ name: 'مستشفى تجريبي (أ) — نجران', lat: 17.515, lng: 44.18 }, { name: 'مستشفى تجريبي (ب) — نجران', lat: 17.47, lng: 44.10 }],
    SH: [{ name: 'مستشفى تجريبي — شرورة', lat: 17.49, lng: 47.12 }],
    HB: [{ name: 'مستشفى تجريبي — حبونا', lat: 17.86, lng: 44.50 }],
    YD: [{ name: 'مستشفى تجريبي — يدمة', lat: 18.49, lng: 44.20 }],
  };

  // ===== المستخدمون التجريبيون =====
  const pw = hashPassword('Demo@2026');
  const U = (id, username, displayName, role, scope = {}) => d.users.push({
    id, username, displayName, role, active: true, demo: true, passwordHash: pw, createdAt: new Date(now - 60 * 86400000).toISOString(), ...scope,
  });
  U('U-001', 'demo.medic', 'مسعف تجريبي — فرقة نج1-أ', 'paramedic', { sectorId: 'NJ', centerId: 'NJ-C1', teamId: 'NJ-C1-T1' });
  U('U-002', 'demo.medic.sh', 'مسعف تجريبي — فرقة شر2-أ', 'paramedic', { sectorId: 'SH', centerId: 'SH-C2', teamId: 'SH-C2-T1' });
  U('U-003', 'demo.supervisor', 'مشرف تجريبي — قطاع نجران', 'sector_supervisor', { sectorId: 'NJ' });
  U('U-004', 'demo.supervisor.sh', 'مشرف تجريبي — قطاع شرورة', 'sector_supervisor', { sectorId: 'SH' });
  U('U-005', 'demo.ops', 'التحكم العملياتي (تجريبي)', 'operations_control');
  U('U-006', 'demo.manager', 'مدير القطاعات (تجريبي)', 'sectors_manager');
  U('U-007', 'demo.maintenance', 'مسؤول صيانة المركبات (تجريبي)', 'maintenance_officer', { department: 'المركبات' });
  U('U-008', 'demo.supply', 'مسؤول التموين الطبي (تجريبي)', 'supply_officer', { department: 'التموين الطبي' });
  U('U-009', 'demo.admin', 'مدير النظام (تجريبي)', 'sysadmin');
  U('U-010', 'demo.supervisor.hb', 'مشرف تجريبي — قطاع حبونا', 'sector_supervisor', { sectorId: 'HB' });
  U('U-011', 'demo.supervisor.yd', 'مشرف تجريبي — قطاع يدمة', 'sector_supervisor', { sectorId: 'YD' });
  U('U-012', 'demo.maintenance.med', 'مسؤول صيانة الأجهزة الطبية (تجريبي)', 'maintenance_officer', { department: 'الأجهزة الطبية' });
  d.meta.seq.U = 12;

  // ===== البلاغات =====
  const settings = store.settings;
  const days = DEMO_DAYS;
  let seq = 0;
  const start = new Date(now - days * 86400000); start.setMinutes(0, 0, 0);
  for (const s of SECTORS) {
    const teams = d.teams.filter(t => t.sectorId === s.id);
    const centers = d.centers.filter(c => c.sectorId === s.id);
    for (let h = start.getTime(); h < now; h += 3600000) {
      const dt = new Date(h);
      const growth = 1 + 0.08 * ((h - start.getTime()) / (now - start.getTime()));
      const lambda = (s.daily / 24) * HOUR[dt.getHours()] * DOW[dt.getDay()] * MONTH[dt.getMonth()] * growth;
      const n = poisson(lambda);
      for (let k = 0; k < n; k++) {
        const recv = h + Math.floor(R() * 3600000);
        if (recv > now - 5 * MIN) continue;
        const center = pick(centers, centers.map((_, i) => i === 0 ? 1.6 : 1));
        const cteams = teams.filter(t => t.centerId === center.id);
        const team = pick(cteams);
        d.incidents.push(makeIncident(++seq, s, center, team, recv, now, hospitals[s.id], settings, start.getTime()));
      }
    }
  }
  d.meta.seq.INC = seq;

  // حالة الفرق من البلاغات النشطة
  for (const inc of d.incidents) if (inc.status !== 'closed') { const t = d.teams.find(x => x.id === inc.teamId); if (t) t.status = 'busy'; }
  for (const t of d.teams) if (t.status === 'available' && R() < 0.12) t.status = 'off_duty';
  for (const t of d.teams) { delete t.skill; delete t.drift; }

  // ===== تصحيح موثق نموذجي =====
  const inc0 = d.incidents.find(i => i.sectorId === 'NJ' && i.status === 'closed' && i.times.on_scene_at && new Date(i.times.received_at) > now - 4 * 86400000);
  if (inc0) {
    const newV = new Date(new Date(inc0.times.on_scene_at).getTime() - 2 * MIN).toISOString();
    d.corrections.push({ id: 'COR-00001', demo: true, incidentId: inc0.id, event: 'on_scene_at', originalValue: inc0.times.on_scene_at, newValue: newV,
      reason: 'تأخر ضغط زر الوصول في جهاز الفرقة؛ تم التحقق من سجل الموقع (مثال تجريبي)', by: 'U-003', byRole: 'sector_supervisor', at: new Date(now - 2 * 86400000).toISOString() });
    d.meta.seq.COR = 1;
  }

  // ===== ملاحظات التأخير =====
  const closedDelayed = d.incidents.filter(i => i.delayReasons.length && i.status === 'closed' && new Date(i.times.received_at) > now - 10 * 86400000);
  const delayed = [];
  for (const s of SECTORS) delayed.push(...closedDelayed.filter(i => i.sectorId === s.id).slice(-24));
  for (const tid of ['NJ-C1-T1', 'SH-C2-T1']) delayed.push(...closedDelayed.filter(i => i.teamId === tid && !delayed.includes(i)).slice(-8));
  const supBySector = { NJ: 'U-003', SH: 'U-004', HB: 'U-010', YD: 'U-011' };
  const medicByTeam = { 'NJ-C1-T1': 'U-001', 'SH-C2-T1': 'U-002' };
  const statuses = ['new', 'new', 'in_review', 'resolved', 'needs_followup'];
  const texts = {
    distance: 'الموقع في أطراف نطاق المركز، والطريق الأقصر غير متاح.',
    traffic: 'ازدحام شديد عند التقاطع الرئيسي وقت خروج المدارس.',
    hospital_wait: 'انتظار توفر سرير في قسم الطوارئ قبل استلام الحالة.',
    vehicle_fault: 'تنبيه حرارة المحرك واستدعى التوقف للتحقق.',
    comms: 'انقطاع مؤقت في الاتصال اللاسلكي أخّر تأكيد الاستلام.',
    weather: 'غبار كثيف وانخفاض الرؤية على الطريق.',
    address: 'العنوان غير واضح واحتاج اتصالًا إضافيًا بالمبلّغ.',
    other: 'سبب تشغيلي آخر موضّح للمشرف.',
  };
  let dn = 0;
  for (const inc of delayed.filter((_, i) => i % 2 === 0)) {
    const r = inc.delayReasons[0];
    const st = pick(statuses);
    const at = new Date(new Date(inc.times.available_at || inc.times.left_scene_at).getTime() + 20 * MIN).toISOString();
    const byRole = medicByTeam[inc.teamId] ? 'paramedic' : 'sector_supervisor';
    const note = {
      id: `DLY-${String(++dn).padStart(5, '0')}`, demo: true, incidentId: inc.id, incidentRef: inc.ref, patientRef: inc.patientRef,
      sectorId: inc.sectorId, centerId: inc.centerId, teamId: inc.teamId, stage: r.stage, reason: r.reason,
      text: texts[r.reason], createdAt: at, createdBy: byRole === 'paramedic' ? medicByTeam[inc.teamId] : supBySector[inc.sectorId], createdByRole: byRole,
      status: st, replies: [], revisions: [],
    };
    if (st !== 'new') note.replies.push({ id: `RPL-${dn}`, at: new Date(new Date(at).getTime() + 5 * 3600000).toISOString(), by: supBySector[inc.sectorId], byRole: 'sector_supervisor',
      text: st === 'resolved' ? 'تمت مراجعة السبب والتنسيق مع الجهة المعنية.' : st === 'needs_followup' ? 'يحتاج متابعة مع إدارة المستشفى بشأن زمن الاستلام.' : 'قيد المراجعة مع قائد المركز.', action: st === 'needs_followup' ? 'متابعة مع المستشفى' : null });
    d.delayNotes.push(note);
  }
  d.meta.seq.DLY = dn;

  // ===== ملاحظات المشرف الخاصة / التشغيلية / التكليفات =====
  d.teamNotes.push(
    { id: 'TNT-00001', demo: true, teamId: 'NJ-C1-T1', sectorId: 'NJ', centerId: 'NJ-C1', by: 'U-003', byRole: 'sector_supervisor', at: new Date(now - 3 * 86400000).toISOString(), kind: 'guidance', text: 'ملاحظة خاصة تجريبية: مراجعة زمن التحرك في المناوبة الليلية مع قائد الفرقة.' },
    { id: 'TNT-00002', demo: true, teamId: 'NJ-C2-T2', sectorId: 'NJ', centerId: 'NJ-C2', by: 'U-003', byRole: 'sector_supervisor', at: new Date(now - 86400000).toISOString(), kind: 'commendation', text: 'ملاحظة خاصة تجريبية: أداء متميز في التسليم خلال ذروة الأسبوع.' },
    { id: 'TNT-00003', demo: true, teamId: 'SH-C2-T1', sectorId: 'SH', centerId: 'SH-C2', by: 'U-004', byRole: 'sector_supervisor', at: new Date(now - 2 * 86400000).toISOString(), kind: 'guidance', text: 'ملاحظة خاصة تجريبية: التأكد من تحديث الحالة فور الوصول.' },
  );
  d.meta.seq.TNT = 3;
  d.opsNotes.push({ id: 'OPS-00001', demo: true, sectorId: 'SH', by: 'U-005', byRole: 'operations_control', at: new Date(now - 6 * 3600000).toISOString(), text: 'ملاحظة تشغيلية تجريبية: ضعف تغطية الاتصال على طريق شرورة الشمالي، يُرجى التأكيد الهاتفي عند الترحيل.' });
  d.meta.seq.OPS = 1;
  d.followups.push(
    { id: 'FUP-00001', demo: true, sectorId: 'NJ', by: 'U-006', at: new Date(now - 2 * 86400000).toISOString(), title: 'مراجعة زمن التسليم في المستشفى التجريبي (أ)', details: 'رصد ارتفاع زمن التسليم خلال المساء. يُرجى التنسيق ورفع ملخص.', dueAt: new Date(now + 3 * 86400000).toISOString(), status: 'open', responses: [] },
    { id: 'FUP-00002', demo: true, sectorId: 'YD', by: 'U-006', at: new Date(now - 6 * 86400000).toISOString(), title: 'خطة تغطية نهاية الأسبوع', details: 'مراجعة توزيع الفرق يومي الخميس والجمعة.', dueAt: new Date(now - 86400000).toISOString(), status: 'done', responses: [{ at: new Date(now - 2 * 86400000).toISOString(), by: 'U-011', text: 'تمت المراجعة واعتماد التوزيع من صاحب الصلاحية.' }] },
  );
  d.meta.seq.FUP = 2;

  // ===== الصيانة =====
  const mItems = [
    ['NJ', 'NJ-C1', 'NJ-C1-T1', 'المركبات', 'تكييف المركبة', 'ضعف التبريد في مقصورة المريض.', 'high', 'in_progress', 30],
    ['NJ', 'NJ-C2', 'NJ-C2-T1', 'الأجهزة الطبية', 'جهاز إزالة الرجفان', 'رسالة خطأ عند الفحص الذاتي اليومي.', 'high', 'waiting_part', 50],
    ['NJ', 'NJ-C3', 'NJ-C3-T2', 'المركبات', 'إطارات', 'تآكل ملحوظ في الإطار الأمامي الأيمن.', 'medium', 'received', 20],
    ['SH', 'SH-C2', 'SH-C2-T1', 'الاتصالات والأنظمة', 'جهاز لاسلكي', 'انقطاع متكرر في الإرسال.', 'medium', 'new', 4],
    ['SH', 'SH-C1', 'SH-C1-T2', 'المركبات', 'الإنارة التحذيرية', 'تعطل الإنارة الخلفية.', 'low', 'done', 120],
    ['HB', 'HB-C1', 'HB-C1-T1', 'المركبات', 'المكابح', 'صوت غير طبيعي عند الكبح.', 'high', 'done', 70],
    ['YD', 'YD-C2', 'YD-C2-T2', 'الأجهزة الطبية', 'جهاز الشفط', 'ضعف قوة الشفط.', 'medium', 'failed', 200],
    ['NJ', 'NJ-C4', 'NJ-C4-T3', 'المركبات', 'البطارية', 'صعوبة التشغيل صباحًا.', 'medium', 'new', 2],
    ['YD', 'YD-C1', 'YD-C1-T1', 'المركبات', 'تكييف المركبة', 'تسرب ماء من وحدة التكييف.', 'low', 'received', 100],
  ];
  const statusFlow = ['new', 'received', 'in_progress', 'waiting_part', 'done'];
  mItems.forEach((m, i) => {
    const createdAt = now - m[8] * 3600000;
    const req = {
      id: `MNT-${String(i + 1).padStart(5, '0')}`, demo: true, sectorId: m[0], centerId: m[1], teamId: m[2], asset: `مركبة ${m[2]}`,
      department: m[3], faultType: m[4], description: m[5], priority: m[6], status: m[7], createdAt: new Date(createdAt).toISOString(),
      createdBy: m[2] === 'NJ-C1-T1' ? 'U-001' : 'U-003', assignee: null, attachment: null, history: [], completion: null,
    };
    req.history.push({ at: req.createdAt, by: req.createdBy, action: 'created', status: 'new' });
    const target = m[7] === 'failed' ? 'in_progress' : m[7];
    const steps = statusFlow.slice(1, statusFlow.indexOf(target) + 1);
    steps.forEach((st, j) => {
      const at = new Date(createdAt + (j + 1) * (m[8] * 3600000) / (steps.length + 1.5)).toISOString();
      if (st === 'received') req.assignee = m[3] === 'المركبات' ? 'فني تجريبي — ورشة المركبات' : 'فني تجريبي — الأجهزة الطبية';
      req.history.push({ at, by: m[3] === 'الأجهزة الطبية' ? 'U-012' : 'U-007', action: 'status', status: st, note: st === 'received' ? `تعيين: ${req.assignee}` : '' });
    });
    if (m[7] === 'failed') req.history.push({ at: new Date(now - 10 * 3600000).toISOString(), by: 'U-012', action: 'status', status: 'failed', note: 'الجهاز يحتاج استبدالًا من المورد' });
    if (m[7] === 'done') req.completion = { confirmed: true, text: 'نعم، انتهت المشكلة', note: 'تم الإصلاح والاختبار (تجريبي).', at: req.history.at(-1).at };
    d.maintenance.push(req);
  });
  d.meta.seq.MNT = mItems.length;

  // ===== المخزون والتموين =====
  const items = [['SUP-001', 'قفازات فحص (علبة)', 'علبة', 120], ['SUP-002', 'شاش معقم', 'عبوة', 300], ['SUP-003', 'محاليل وريدية 500 مل', 'كيس', 80],
    ['SUP-004', 'أقنعة أكسجين', 'قطعة', 60], ['SUP-005', 'جبائر قابلة للتشكيل', 'قطعة', 25], ['SUP-006', 'أقطاب جهاز تخطيط', 'عبوة', 18],
    ['SUP-007', 'كمامات N95', 'علبة', 40], ['SUP-008', 'رباط ضاغط', 'قطعة', 9]];
  for (const [id, name, unit, stock] of items) d.inventory.push({ id, demo: true, name, unit, stock, reorderLevel: 15, updatedAt: new Date(now - 86400000).toISOString() });
  const sItems = [
    ['NJ', 'NJ-C1', 'NJ-C1-T1', 'SUP-003', 10, 'high', 'نفاد بعد مناوبة مزدحمة', 'preparing', 6],
    ['NJ', 'NJ-C2', 'NJ-C2-T3', 'SUP-001', 5, 'medium', 'إعادة تعبئة دورية', 'delivered', 40],
    ['SH', 'SH-C2', 'SH-C2-T1', 'SUP-008', 12, 'high', 'الكمية الحالية لا تكفي', 'received', 3],
    ['HB', 'HB-C2', 'HB-C2-T1', 'SUP-005', 4, 'low', 'استبدال تالف', 'new', 1],
    ['YD', 'YD-C3', 'YD-C3-T2', 'SUP-006', 3, 'medium', 'إعادة تعبئة', 'unavailable', 70],
    ['NJ', 'NJ-C4', 'NJ-C4-T1', 'SUP-004', 8, 'medium', 'إعادة تعبئة دورية', 'new', 30],
  ];
  sItems.forEach((s, i) => {
    const createdAt = now - s[8] * 3600000;
    const item = d.inventory.find(x => x.id === s[3]);
    const req = { id: `SPL-${String(i + 1).padStart(5, '0')}`, demo: true, sectorId: s[0], centerId: s[1], teamId: s[2], itemId: s[3], itemName: item.name, unit: item.unit,
      quantity: s[4], priority: s[5], reason: s[6], status: s[7], createdAt: new Date(createdAt).toISOString(), createdBy: s[2] === 'NJ-C1-T1' ? 'U-001' : 'U-003',
      dispensedQty: null, deliveredAt: null, history: [{ at: new Date(createdAt).toISOString(), by: 'U-001', action: 'created', status: 'new' }] };
    const flow = ['received', 'preparing', 'delivered'];
    const target = s[7] === 'unavailable' ? 'received' : s[7];
    if (target !== 'new') flow.slice(0, flow.indexOf(target) + 1).forEach((st, j) => req.history.push({ at: new Date(createdAt + (j + 1) * 3600000).toISOString(), by: 'U-008', action: 'status', status: st }));
    if (s[7] === 'unavailable') req.history.push({ at: new Date(createdAt + 5 * 3600000).toISOString(), by: 'U-008', action: 'status', status: 'unavailable', note: 'غير متوفر لدى المستودع (تجريبي)' });
    if (s[7] === 'delivered') { req.dispensedQty = s[4]; req.deliveredAt = req.history.at(-1).at; req.history.at(-1).note = `صرف ${s[4]} ${item.unit}`; }
    d.supply.push(req);
  });
  d.meta.seq.SPL = sItems.length;

  // ===== التكاملات (سجل جاهز للربط بعد الموافقات) =====
  const integ = [
    ['INT-CAD', 'نظام التحكم والترحيل (CAD)', 'استقبال البلاغات وتوقيتات المراحل لحظيًا', 'inbound', '/api/v1/integrations/incidents'],
    ['INT-AVL', 'تتبع المركبات (AVL / Telematics)', 'مواقع وحالات الفرق', 'inbound', '/api/v1/integrations/team-status'],
    ['INT-HR', 'نظام الموارد البشرية / الجداول', 'المناوبات وتوزيع الأفراد على الفرق', 'inbound', '/api/v1/integrations/rosters'],
    ['INT-SSO', 'الدخول الموحد المؤسسي (SSO)', 'المصادقة وربط الأدوار', 'auth', 'OIDC / SAML'],
    ['INT-INV', 'نظام المستودعات الطبية', 'أرصدة المخزون', 'inbound', '/api/v1/integrations/inventory'],
    ['INT-CMMS', 'نظام إدارة الصيانة (CMMS)', 'مزامنة أوامر العمل', 'bidirectional', '/api/v1/integrations/work-orders'],
  ];
  for (const [id, name, purpose, direction, endpoint] of integ) d.integrations.push({ id, name, purpose, direction, endpoint, status: 'pending_approval',
    approvals: { owner: null, it: null, cybersecurity: null }, apiKeyHash: null, keyPrefix: null, lastUsedAt: null, notes: 'بانتظار موافقة مالك النظام وتقنية المعلومات والأمن السيبراني' });

  // ===== دفعة رفع سابقة (مثال) =====
  d.importBatches.push({ id: 'IMP-00001', demo: true, filename: 'demo-incidents-week.csv', source: 'رفع يدوي (مثال تجريبي)', uploadedBy: 'U-003', uploadedByRole: 'sector_supervisor',
    uploadedAt: new Date(now - 5 * 86400000).toISOString(), status: 'approved', approvedAt: new Date(now - 5 * 86400000 + 600000).toISOString(), approvedBy: 'U-003',
    summary: { total: 42, valid: 40, errors: 2, warnings: 3, duplicates: 1 }, rows: [], issues: [], modifications: [] });
  d.meta.seq.IMP = 1;

  // ===== تنبيهات تاريخية: تشغيل النموذج بأثر رجعي ومقارنة التوقع بما حدث فعليًا =====
  const byS = {};
  for (const inc of d.incidents) (byS[inc.sectorId] ||= []).push(new Date(inc.times.received_at).getTime());
  let al = 0;
  const ALERTING = ['watch', 'high', 'critical'];
  const fcAt = (s, t) => forecastSector({ sectorId: s.id, incidentTimes: byS[s.id], activeTeams: d.teams.filter(x => x.sectorId === s.id).length - 1, settings, now: t });
  // لكل يوم: الساعة 14:00، ولأي قطاع لم ينتج تنبيهًا خلال الأسبوع نبحث في ساعات أخرى حتى لا يتوقف المثال على وقت تشغيل العرض
  const plan = [];
  for (const s of SECTORS) {
    const mine = [];
    for (let back = 7; back >= 1; back--) {
      const at = new Date(now - back * 86400000); at.setHours(14, 0, 0, 0);
      const f = fcAt(s, at.getTime());
      if (f.status === 'ok' && f.peak && ALERTING.includes(f.level)) mine.push({ s, at, f });
    }
    if (!mine.length) {
      search: for (let back = 7; back >= 1; back--) for (const h of [10, 12, 16, 18, 20, 22, 8]) {
        const at = new Date(now - back * 86400000); at.setHours(h, 0, 0, 0);
        const f = fcAt(s, at.getTime());
        if (f.status === 'ok' && f.peak && ALERTING.includes(f.level)) { mine.push({ s, at, f }); break search; }
      }
    }
    plan.push(...mine);
  }
  plan.sort((a, b) => a.at - b.at || SECTORS.indexOf(a.s) - SECTORS.indexOf(b.s));
  {
    for (const { s, at, f } of plan) {
      const ps = new Date(f.peak.start).getTime(), pe = new Date(f.peak.end).getTime();
      const actual = byS[s.id].filter(t => t >= ps && t < pe).length;
      const recips = d.users.filter(u => (u.role === 'sector_supervisor' && u.sectorId === s.id) || u.role === 'operations_control').map(u => u.id);
      const sentAt = at.getTime();
      d.alerts.push({
        id: `ALR-${String(++al).padStart(5, '0')}`, demo: true, sectorId: s.id, level: f.level, createdAt: at.toISOString(), forecast: slimForecast(f),
        recipients: recips.map((uid, i) => ({ userId: uid, sentAt: at.toISOString(), receivedAt: new Date(sentAt + (1 + i) * 60000).toISOString(), viewedAt: new Date(sentAt + (6 + i * 3) * 60000).toISOString() })),
        actions: [{ at: new Date(sentAt + 25 * 60000).toISOString(), by: recips[0], byRole: 'sector_supervisor', kind: 'action', text: 'تمت مراجعة التوزيع وتنسيق فرقة احتياط بقرار المشرف (تجريبي).' }],
        escalations: [], status: 'closed',
        outcome: { evaluatedAt: new Date(pe + 3600000).toISOString(), predicted: f.peak.expectedTotal, low: f.peak.expectedLow, high: f.peak.expectedHigh, actual,
          errorPct: f.peak.expectedTotal ? +(((actual - f.peak.expectedTotal) / f.peak.expectedTotal) * 100).toFixed(1) : null,
          withinInterval: actual >= f.peak.expectedLow && actual <= f.peak.expectedHigh },
      });
    }
  }
  d.meta.seq.ALR = al;

  // ===== إشعار ترحيبي (مثال) لكل حساب: يوضح ما يصل عبر الجرس =====
  let nt = d.meta.seq.NTF || 0;
  for (const u of d.users) d.notifications.push({ id: `NTF-${String(++nt).padStart(5, '0')}`, demo: true, userId: u.id, kind: 'welcome', at: new Date(now - 3600000).toISOString(), readAt: null, deliveredAt: null,
    title: 'هنا تصلك الإشعارات (مثال تجريبي)', body: 'اعتماد ملف بيانات لنطاقك، تنبيهات الذروة، ملاحظات التأخير والردود، التكليفات وطلبات الصيانة والتموين. رافع الملف لا يصله إشعار عن ملفه.', link: '' });
  d.meta.seq.NTF = nt;
}


function poisson(l) { let L = Math.exp(-l), k = 0, p = 1; do { k++; p *= R(); } while (p > L); return k - 1; }

function makeIncident(seq, s, center, team, recv, now, hospitals, settings, t0) {
  const type = pick(['medical', 'trauma', 'rta', 'cardiac', 'transfer'], [45, 15, 18, 14, 8]);
  // ترميز توضيحي من كتالوج العرض حسب النوع، والأولوية تتبع الترميز
  const codeList = (settings.incidentCodes || []).filter(c => c.type === type);
  const codeObj = codeList.length ? pick(codeList, codeList.map(c => c.priority === 'P1' ? 1 : c.priority === 'P2' ? 1.6 : 1.4)) : null;
  const priority = codeObj ? codeObj.priority : type === 'transfer' ? 'P3' : pick(['P1', 'P2', 'P3'], [22, 48, 30]);
  const pf = priority === 'P1' ? 0.8 : priority === 'P2' ? 1 : 1.3;
  const road = pick(['normal', 'congested', 'unpaved', 'weather'], s.id === 'NJ' ? [62, 28, 6, 4] : [62, 8, 24, 6]);
  const distanceKm = +Math.max(0.8, logn(s.distMed, 0.6)).toFixed(1);
  const readiness = pick(['at_center', 'returning'], [82, 18]);
  const progress = (recv - t0) / (now - t0);
  const q = team.skill * (1 + team.drift * (progress - 0.5) * 2);
  const hr = new Date(recv).getHours();
  const night = hr < 6 ? 1.15 : 1;
  const dur = {
    dispatch: logn(1.6 * pf, 0.45) * (q * 0.5 + 0.5),
    ack: logn(0.7, 0.5) * q * night,
    departure: readiness === 'at_center' ? logn(1.6, 0.45) * q * night : logn(0.4, 0.4),
    travel: distanceKm * ROAD_RATE[road] * logn(1, 0.18) * (q * 0.4 + 0.6) * (readiness === 'returning' ? 1.15 : 1),
    scene: logn(type === 'trauma' || type === 'rta' ? 18 : 14, 0.35) * (q * 0.5 + 0.5),
  };
  const transported = type === 'transfer' || R() < 0.78;
  const hospital = pick(hospitals);
  const hospitalWaitMin = transported ? Math.round(Math.max(0, logn(6, 0.9) + (hr >= 18 && hr <= 23 ? 6 : 0))) : null;
  if (transported) {
    dur.transport = Math.max(4, distanceKm * 0.6 + logn(10, 0.35));
    dur.handover = logn(8, 0.35) * q + hospitalWaitMin;
    dur.turnaround = logn(12, 0.4) * q;
  }
  if (R() < 0.02) dur.travel += 15; // تعطل نادر
  const times = { received_at: new Date(recv).toISOString() };
  const seqKeys = [['dispatched_at', 'dispatch'], ['ack_at', 'ack'], ['departed_at', 'departure'], ['on_scene_at', 'travel'], ['left_scene_at', 'scene']];
  if (transported) seqKeys.push(['at_hospital_at', 'transport'], ['handover_at', 'handover'], ['available_at', 'turnaround']);
  let t = recv, status = 'closed';
  const all = ['dispatched_at', 'ack_at', 'departed_at', 'on_scene_at', 'left_scene_at', 'at_hospital_at', 'handover_at', 'available_at'];
  for (const k of all) times[k] = null;
  for (const [k, d] of seqKeys) {
    t += dur[d] * MIN;
    if (t > now) { status = statusFromTimes(times); break; }
    times[k] = new Date(t).toISOString();
  }
  if (!transported && status === 'closed') times.available_at = new Date(t + logn(6, 0.3) * MIN).toISOString();
  if (status === 'closed' && times.available_at && new Date(times.available_at) > now) { times.available_at = null; status = 'transporting'; }
  if (status === 'closed' && !times.available_at) status = statusFromTimes(times);
  // مباشرة الحالة بعد الوصول والإغلاق في النظام — مشتقة حتميًا من وقت الاستلام كي لا يتغير تسلسل الأرقام العشوائية لبقية البيانات
  const hsh = ((recv / 1000) % 97) / 97;
  times.patient_contact_at = times.on_scene_at ? new Date(Date.parse(times.on_scene_at) + (0.4 + hsh * hsh * 3.2) * MIN).toISOString() : null;
  if (times.patient_contact_at && times.left_scene_at && times.patient_contact_at > times.left_scene_at) times.patient_contact_at = times.left_scene_at;
  if (times.patient_contact_at && Date.parse(times.patient_contact_at) > now) times.patient_contact_at = null;
  times.closed_at = status === 'closed' && times.available_at ? new Date(Date.parse(times.available_at) + 30000).toISOString() : null;

  const inc = {
    id: `INC-${String(seq).padStart(6, '0')}`, ref: `DEMO-${String(100000 + seq)}`, demo: true, source: 'demo',
    sectorId: s.id, centerId: center.id, teamId: team.id, type, priority, status, times,
    distanceKm, road, hospitalWaitMin, teamReadiness: readiness, transported,
    hospitalName: transported ? hospital.name : null,
    location: { lat: +(center.location.lat + (R() - 0.5) * s.spread * Math.min(1.6, distanceKm / s.distMed)).toFixed(5), lng: +(center.location.lng + (R() - 0.5) * s.spread * Math.min(1.6, distanceKm / s.distMed)).toFixed(5) },
    patientRef: 'PR-' + Math.floor(R() * 0xffffff).toString(16).padStart(6, '0').toUpperCase(),
    incidentCode: codeObj ? codeObj.code : null, noteCodes: [], noteText: null,
    delayReasons: [],
  };
  // أسباب تأخير مسجلة عند تجاوز المستهدف (ليست لكل التجاوزات — لمحاكاة الواقع)
  for (const st of STAGES) {
    if (st.key === 'response') continue;
    const dd = stageDuration(times, st), tg = targetFor(settings, inc, st.key);
    if (dd == null || tg == null || dd <= tg || R() > 0.6) continue;
    let reason = 'other';
    if (st.key === 'travel') reason = road === 'congested' ? 'traffic' : road === 'weather' ? 'weather' : distanceKm > s.distMed * 1.5 ? 'distance' : pick(['address', 'vehicle_fault', 'other'], [50, 20, 30]);
    else if (st.key === 'handover') reason = hospitalWaitMin > 12 ? 'hospital_wait' : 'other';
    else if (st.key === 'ack' || st.key === 'dispatch') reason = pick(['comms', 'other'], [70, 30]);
    else if (st.key === 'departure') reason = pick(['vehicle_fault', 'other'], [40, 60]);
    inc.delayReasons.push({ stage: st.key, reason });
  }
  addDemoNotes(inc, s, center, team, settings, hr);
  return inc;
}

// ملاحظات مرمّزة توضيحية: تُشتق من أسباب التأخير مع «مشاكل متكررة» مقصودة في مراكز وفرق محددة
const REASON_TO_NOTE = { distance: 'N01', traffic: 'N02', hospital_wait: 'N03', vehicle_fault: 'N04', comms: 'N05', address: 'N06', weather: 'N07' };
const NOTE_TEXTS = {
  N01: ['البلاغ في أطراف القطاع بعيد عن المركز', 'الموقع خارج نطاق التغطية المعتادة للمركز'],
  N02: ['ازدحام شديد عند الإشارة الرئيسية وقت الذروة', 'ازدحام عند الدوار الرئيسي وقت خروج المدارس'],
  N03: ['انتظار سرير في الطوارئ أكثر من 20 دقيقة', 'تأخر استلام الحالة من طاقم الطوارئ في المستشفى'],
  N04: ['تأخر تشغيل المركبة بسبب البطارية', 'عطل في المكيف والمركبة تحتاج صيانة', 'الإطار الأمامي يحتاج تغيير'],
  N05: ['انقطاع اللاسلكي في المنطقة الجبلية', 'جهاز التابلت لا يستقبل البلاغ إلا بعد إعادة التشغيل'],
  N06: ['البلاغ بدون رقم منزل والموقع غير دقيق', 'العنوان غير واضح وتم التواصل مع المبلّغ لتحديده', 'الموقع المرسل بعيد عن مكان الحالة الفعلي'],
  N07: ['طريق ترابي غير ممهد بعد المزرعة', 'أمطار وسيول على الطريق'],
  N08: ['تأخر استلام البلاغ لعدم وجود الطاقم بجانب المركبة'],
  N09: ['نقص أسطوانة الأكسجين في المركبة', 'نفاد أقنعة التنفس للأطفال'],
};
function addDemoNotes(inc, s, center, team, settings, hr) {
  const codes = new Set();
  for (const d of inc.delayReasons) { const c = REASON_TO_NOTE[d.reason]; if (c) { codes.add(c); d.code = c; } }
  // مشاكل متكررة مقصودة لعرض التحليل (توضيحية)
  if (center.id === 'NJ-C3' && R() < 0.05) codes.add('N04');
  if (team.id === 'SH-C2-T3' && R() < 0.08) codes.add('N05');
  if (center.id === 'YD-C2' && R() < 0.06) codes.add('N06');
  if (s.id === 'NJ' && hr >= 19 && hr <= 23 && inc.transported && R() < 0.07) codes.add('N03');
  if (team.id === 'HB-C1-T2' && R() < 0.05) codes.add('N09');
  if (inc.delayReasons.some(d => d.stage === 'ack') && R() < 0.3) codes.add('N08');
  if (!codes.size) return;
  inc.noteCodes = [...codes];
  if (R() < 0.55) { const c = inc.noteCodes[0], arr = NOTE_TEXTS[c]; inc.noteText = arr[Math.floor(R() * arr.length)]; }
}

function statusFromTimes(t) {
  if (t.handover_at || t.left_scene_at) return 'transporting';
  if (t.on_scene_at) return 'on_scene';
  if (t.departed_at) return 'en_route';
  return 'new';
}
