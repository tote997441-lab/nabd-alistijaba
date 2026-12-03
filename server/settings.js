// الإعدادات القابلة للضبط. في وضع التشغيل تبدأ المستهدفات والسعات فارغة (null)
// ولا يحسب التطبيق نسب الالتزام قبل أن تُدخلها الجهة وتعتمدها.
// في وضع العرض تُستخدم قيم توضيحية موسومة بأنها «غير معتمدة».

export const STAGE_KEYS = ['dispatch', 'ack', 'departure', 'travel', 'contact', 'scene', 'transport', 'handover', 'turnaround', 'response'];
export const PRIORITIES = [
  { key: 'P1', label: 'أولوية 1 — حرجة' },
  { key: 'P2', label: 'أولوية 2 — عاجلة' },
  { key: 'P3', label: 'أولوية 3 — غير عاجلة' },
];
export const INCIDENT_TYPES = [
  { key: 'medical', label: 'حالة مرضية' },
  { key: 'trauma', label: 'إصابة / حادث' },
  { key: 'rta', label: 'حادث مروري' },
  { key: 'cardiac', label: 'قلبية / تنفسية' },
  { key: 'transfer', label: 'نقل بين منشآت' },
];
export const DELAY_REASONS = [
  { key: 'distance', label: 'بعد المسافة' },
  { key: 'traffic', label: 'ازدحام' },
  { key: 'hospital_wait', label: 'انتظار مستشفى' },
  { key: 'vehicle_fault', label: 'تعطل مركبة' },
  { key: 'comms', label: 'ضعف اتصال' },
  { key: 'address', label: 'صعوبة تحديد العنوان' },
  { key: 'weather', label: 'ظروف جوية / طريق' },
  { key: 'other', label: 'سبب آخر' },
];

// ترميز البلاغات: كل ترميز مرتبط بأولوية ومستهدف زمني (الاستجابة غالبًا). القائمة الفعلية تُدخلها الجهة.
// القيم أدناه توضيحية لوضع العرض فقط وليست ترميزًا أو مستهدفات معتمدة لأي جهة.
function demoIncidentCodes() {
  const C = (code, label, type, priority, response) => ({ code, label, type, priority, targets: { response }, active: true });
  return [
    C('C01', 'توقف قلب / تنفس', 'cardiac', 'P1', 14), C('C02', 'ألم صدر', 'cardiac', 'P1', 16), C('C03', 'ضيق تنفس شديد', 'cardiac', 'P2', 25),
    C('M01', 'فقدان وعي', 'medical', 'P1', 16), C('M02', 'اضطراب سكر', 'medical', 'P2', 24), C('M03', 'حالة مرضية عامة', 'medical', 'P3', 40),
    C('T01', 'سقوط من ارتفاع', 'trauma', 'P1', 18), C('T02', 'إصابة طفيفة', 'trauma', 'P3', 40),
    C('R01', 'حادث مروري مع محتجزين', 'rta', 'P1', 18), C('R02', 'حادث مروري بسيط', 'rta', 'P2', 25),
    C('X01', 'نقل مجدول بين منشآت', 'transfer', 'P3', 60),
  ];
}
// ترميز ملاحظات البلاغ: كل ترميز يصف مشكلة، ومرحلة تأثيرها، والجهة المقترحة لمعالجتها. القائمة الفعلية تُدخلها الجهة.
function demoNoteCodes() {
  const N = (code, label, stage, owner, reason) => ({ code, label, stage, owner, reason, active: true });
  return [
    N('N01', 'بعد المسافة عن المركز', 'travel', 'مدير القطاع — توزيع المراكز والتغطية', 'distance'),
    N('N02', 'ازدحام مروري', 'travel', 'التحكم العملياتي — مسارات بديلة', 'traffic'),
    N('N03', 'انتظار استلام في المستشفى', 'handover', 'مدير القطاعات — التنسيق مع المستشفى', 'hospital_wait'),
    N('N04', 'عطل مركبة', 'departure', 'الصيانة — المركبات', 'vehicle_fault'),
    N('N05', 'ضعف اتصال / أجهزة', 'ack', 'تقنية المعلومات والاتصالات', 'comms'),
    N('N06', 'صعوبة تحديد العنوان', 'travel', 'التحكم العملياتي — جمع بيانات الموقع', 'address'),
    N('N07', 'طريق غير ممهد / ظروف جوية', 'travel', 'مدير القطاع', 'weather'),
    N('N08', 'تأخر استلام الفرقة للبلاغ', 'ack', 'مشرف القطاع', 'other'),
    N('N09', 'نقص مستلزمات طبية', 'scene', 'التموين الطبي', 'other'),
  ];
}

function emptyTargets() {
  const t = {};
  for (const p of [...PRIORITIES.map(x => x.key), 'ALL']) { t[p] = {}; for (const s of STAGE_KEYS) t[p][s] = null; }
  return t;
}

// قيم توضيحية لوضع العرض فقط (بالدقائق) — ليست مستهدفات معتمدة لأي جهة
function demoTargets() {
  return {
    P1: { dispatch: 2, ack: 1, departure: 2, travel: 12, contact: 2, scene: 15, transport: 20, handover: 15, turnaround: 20, response: 15 },
    P2: { dispatch: 3, ack: 2, departure: 3, travel: 18, contact: 2, scene: 20, transport: 25, handover: 20, turnaround: 25, response: 22 },
    P3: { dispatch: 5, ack: 3, departure: 5, travel: 30, contact: 3, scene: 25, transport: 30, handover: 25, turnaround: 30, response: 40 },
    ALL: Object.fromEntries(STAGE_KEYS.map(k => [k, null])),
  };
}

export function defaultSettings(mode) {
  const demo = mode === 'demo';
  return {
    approvalStatus: demo ? 'demo_unapproved' : 'not_configured',
    approvedBy: null,
    approvedAt: null,
    targets: {
      byPriority: demo ? demoTargets() : emptyTargets(),
      // استثناءات حسب نوع البلاغ: byType[type][priority][stage]
      byType: demo ? { transfer: { P3: { response: 60, travel: 45 } } } : {},
      // مستهدفات خاصة بقطاع يضبطها مشرف القطاع ضمن نطاقه: bySector[sectorId][priority][stage]
      bySector: {},
      bySectorMeta: {},
      allowSectorOverrides: true,
    },
    incidentCodes: demo ? demoIncidentCodes() : [],
    noteCodes: demo ? demoNoteCodes() : [],
    codesMeta: null,
    // تحليل المشاكل المتكررة: عدد التكرار الذي يجعل المشكلة «متكررة» لفرقة أو مركز (قابل للتعديل)
    insights: { repeatThreshold: 3 },
    trend: { stableMarginPct: 3, stableMarginPoints: 2, referencePeriod: 'previous' },
    // أوزان المؤشر المركب: الالتزام بالمستهدف + p90 + المتوسط (لا يُحسب من المتوسط وحده)
    compositeWeights: demo ? { compliance: 0.6, p90: 0.25, mean: 0.15 } : { compliance: null, p90: null, mean: null },
    ranking: { minIncidents: demo ? 8 : null, peerVisibility: 'named' /* named | anonymized */ },
    fairness: { type: true, priority: true, distance: true, road: true, readiness: true, hospitalWait: true },
    forecast: {
      enabled: true,
      minHistoryWeeks: demo ? 3 : null,
      horizonHours: 24,
      peakFactor: demo ? 1.3 : null,
      alertLevels: demo ? { watch: 0.85, high: 1.0, critical: 1.25 } : { watch: null, high: null, critical: null },
      minConfidenceForAlert: demo ? 0.45 : null,
      capacityPerTeamPerHour: demo ? 0.27 : null,
    },
    maintenanceSlaHours: demo ? { high: 24, medium: 72, low: 168 } : { high: null, medium: null, low: null },
    supplySlaHours: demo ? { high: 12, medium: 48, low: 120 } : { high: null, medium: null, low: null },
    maintenanceDepartments: ['المركبات', 'الأجهزة الطبية', 'الاتصالات والأنظمة'],
    delayReasons: DELAY_REASONS,
    incidentTypes: INCIDENT_TYPES,
    priorities: PRIORITIES,
    policy: {
      sessionIdleMinutes: 15,
      sessionMaxHours: 8,
      retentionDays: { incidents: null, notes: null, requests: null, audit: null, notifications: 90 },
      exportRoles: ['sector_supervisor', 'sectors_manager'],
      exportIncludesIdentifiers: false,
      allowAttachments: true,
      maxAttachmentKb: 400,
      notificationChannels: { inApp: true, email: false, whatsapp: false, sms: false },
      approvedExternalChannels: [],
    },
  };
}
