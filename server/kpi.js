// محرك مؤشرات دورة البلاغ: أزمنة المراحل، المتوسط والوسيط وp90، نسبة الالتزام بالمستهدف،
// المؤشر المركب (لا يعتمد على المتوسط وحده)، الاتجاه مقارنة بفترة مرجعية، والمقارنة العادلة المعدّلة.

export const EVENTS = [
  { key: 'received_at', label: 'استلام البلاغ في التحكم العملياتي' },
  { key: 'dispatched_at', label: 'ترحيل البلاغ إلى الفرقة' },
  { key: 'ack_at', label: 'استلام الفرقة للبلاغ' },
  { key: 'departed_at', label: 'تحرك الفرقة من المركز' },
  { key: 'on_scene_at', label: 'وصول الفرقة إلى موقع الحالة' },
  { key: 'left_scene_at', label: 'مغادرة موقع الحالة' },
  { key: 'at_hospital_at', label: 'وصول الفرقة إلى المستشفى' },
  { key: 'handover_at', label: 'تسليم الحالة' },
  { key: 'available_at', label: 'مغادرة المستشفى والعودة للجاهزية' },
];

// كل مرحلة = الزمن بين حدثين متتاليين؛ «response» مرحلة مركبة من الاستلام إلى الوصول
export const STAGES = [
  { key: 'dispatch', from: 0, to: 1, label: 'زمن الترحيل', short: 'الترحيل' },
  { key: 'ack', from: 1, to: 2, label: 'زمن استلام الفرقة', short: 'الاستلام' },
  { key: 'departure', from: 2, to: 3, label: 'زمن التحرك', short: 'التحرك' },
  { key: 'travel', from: 3, to: 4, label: 'زمن الوصول للموقع', short: 'الوصول' },
  { key: 'scene', from: 4, to: 5, label: 'زمن البقاء في الموقع', short: 'الموقع' },
  { key: 'transport', from: 5, to: 6, label: 'زمن النقل للمستشفى', short: 'النقل' },
  { key: 'handover', from: 6, to: 7, label: 'زمن التسليم', short: 'التسليم' },
  { key: 'turnaround', from: 7, to: 8, label: 'زمن العودة للجاهزية', short: 'الجاهزية' },
  { key: 'response', from: 0, to: 4, label: 'زمن الاستجابة الكلي (الاستلام ← الوصول)', short: 'الاستجابة' },
];
export const STAGE_BY_KEY = Object.fromEntries(STAGES.map(s => [s.key, s]));

const MIN = 60000;

// الأوقات الفعّالة = الأصلية + أي تصحيح موثق (الأصل محفوظ دائمًا)
export function effectiveTimes(inc, corrections) {
  const t = { ...inc.times };
  // corrections: Map(incidentId -> [corrections]) أو مصفوفة
  const list = corrections instanceof Map ? corrections.get(inc.id) : corrections?.filter(c => c.incidentId === inc.id);
  if (list) for (const c of list) if (!c.revokedAt) t[c.event] = c.newValue;
  return t;
}

export function stageDuration(times, stage) {
  const a = times[EVENTS[stage.from].key], b = times[EVENTS[stage.to].key];
  if (!a || !b) return null;
  const d = (new Date(b) - new Date(a)) / MIN;
  return Number.isFinite(d) && d >= 0 ? d : null;
}

export function targetFor(settings, inc, stageKey) {
  const bt = settings.targets.byType?.[inc.type]?.[inc.priority]?.[stageKey];
  if (bt != null) return bt;
  const v = settings.targets.byPriority?.[inc.priority]?.[stageKey];
  return v == null || v === '' ? null : Number(v);
}

function quantile(sorted, q) {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}
const round1 = v => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10);

// إحصاءات مرحلة لمجموعة بلاغات
export function stageStats(incidents, stageKey, settings, corrections) {
  const stage = STAGE_BY_KEY[stageKey];
  const durs = [], ratios = [];
  let withTarget = 0, within = 0, breaches = 0;
  const reasons = {};
  for (const inc of incidents) {
    const d = stageDuration(effectiveTimes(inc, corrections), stage);
    if (d == null) continue;
    durs.push(d);
    const tg = targetFor(settings, inc, stageKey);
    if (tg != null && tg > 0) {
      withTarget++;
      ratios.push(d / tg);
      if (d <= tg) within++;
      else {
        breaches++;
        for (const r of inc.delayReasons || []) if (r.stage === stageKey || stageKey === 'response') reasons[r.reason] = (reasons[r.reason] || 0) + 1;
      }
    }
  }
  durs.sort((a, b) => a - b); ratios.sort((a, b) => a - b);
  const n = durs.length;
  const mean = n ? durs.reduce((a, b) => a + b, 0) / n : null;
  const compliance = withTarget ? (within / withTarget) * 100 : null;
  const w = settings.compositeWeights || {};
  let score = null;
  if (withTarget && w.compliance != null && w.p90 != null && w.mean != null) {
    const p90r = quantile(ratios, 0.9), meanR = ratios.reduce((a, b) => a + b, 0) / ratios.length;
    const p90Score = Math.min(100, 100 / Math.max(p90r, 0.01));
    const meanScore = Math.min(100, 100 / Math.max(meanR, 0.01));
    const sumW = w.compliance + w.p90 + w.mean || 1;
    score = (w.compliance * compliance + w.p90 * p90Score + w.mean * meanScore) / sumW;
  }
  return {
    stage: stageKey, n, withTarget,
    mean: round1(mean), median: round1(quantile(durs, 0.5)), p90: round1(quantile(durs, 0.9)),
    compliance: round1(compliance), breaches, score: round1(score),
    delayReasons: reasons,
    targetStatus: withTarget ? 'set' : 'not_set',
  };
}

export function allStageStats(incidents, settings, corrections) {
  return Object.fromEntries(STAGES.map(s => [s.key, stageStats(incidents, s.key, settings, corrections)]));
}

// اتجاه المؤشر: يُفسَّر بحسب نوعه (الزمن: الانخفاض تحسن؛ الالتزام/الدرجة: الارتفاع تحسن)
export function trend(current, reference, metricKind, settings) {
  if (current == null || reference == null) return { direction: 'na', change: null, unit: null };
  const higherIsBetter = metricKind === 'compliance' || metricKind === 'score' || metricKind === 'volume_neutral';
  let change, unit, margin;
  if (metricKind === 'compliance' || metricKind === 'score') {
    change = current - reference; unit = 'نقطة'; margin = settings.trend.stableMarginPoints;
  } else {
    change = reference === 0 ? 0 : ((current - reference) / reference) * 100; unit = '%'; margin = settings.trend.stableMarginPct;
  }
  change = round1(change);
  if (metricKind === 'volume') {
    // حجم البلاغات مؤشر عبء عمل وليس جودة: يُعرض اتجاهه محايدًا اللون
    return { direction: Math.abs(change) <= margin ? 'stable' : (change > 0 ? 'up_neutral' : 'down_neutral'), change, unit, current, reference };
  }
  if (Math.abs(change) <= margin) return { direction: 'stable', change, unit, current, reference };
  const improved = higherIsBetter ? change > 0 : change < 0;
  return { direction: improved ? 'improved' : 'declined', change, unit, current, reference };
}

// سلسلة يومية لقيمة مرحلة (متوسط) — للرسوم البيانية
export function dailySeries(incidents, stageKey, from, to, settings, corrections, metric = 'mean') {
  const days = [];
  const start = new Date(from); start.setHours(0, 0, 0, 0);
  for (let d = new Date(start); d < to; d.setDate(d.getDate() + 1)) days.push(new Date(d));
  const buckets = new Map(days.map(d => [d.toISOString().slice(0, 10), []]));
  for (const inc of incidents) {
    const key = new Date(inc.times.received_at);
    const k = new Date(key.getFullYear(), key.getMonth(), key.getDate()).toISOString().slice(0, 10);
    if (buckets.has(k)) buckets.get(k).push(inc);
  }
  return [...buckets.entries()].map(([date, list]) => {
    const st = stageStats(list, stageKey, settings, corrections);
    return { date, value: metric === 'compliance' ? st.compliance : st.mean, n: st.n };
  });
}

// ===== المقارنة العادلة =====
// يُحسب «زمن متوقع» لكل بلاغ ومرحلة من خط أساس مرجعي على مستوى البيانات المتاحة، ضمن طبقات
// (نوع البلاغ × الأولوية)، مع تعديل المسافة وظروف الطريق لمراحل الوصول، واستبعاد انتظار المستشفى
// من زمن التسليم، واستبعاد مرحلة التحرك عند عدم جاهزية الفرقة في المركز. المؤشر = 100 ÷ وسيط (الفعلي/المتوقع).
export function buildFairBaseline(incidents, settings, corrections) {
  const f = settings.fairness;
  const strata = {}; // stage -> stratumKey -> [values]
  const perKm = {}; // road -> [min/km]
  for (const inc of incidents) {
    const t = effectiveTimes(inc, corrections);
    for (const s of STAGES) {
      let d = stageDuration(t, s);
      if (d == null) continue;
      if (s.key === 'handover' && f.hospitalWait && inc.hospitalWaitMin != null) d = Math.max(0, d - inc.hospitalWaitMin);
      const k = stratumKey(inc, f);
      ((strata[s.key] ||= {})[k] ||= []).push(d);
      ((strata[s.key] ||= {}).__all ||= []).push(d);
    }
    const travel = stageDuration(t, STAGE_BY_KEY.travel);
    if (travel != null && inc.distanceKm > 0.5) ((perKm[f.road ? (inc.road || 'normal') : 'all'] ||= [])).push(travel / inc.distanceKm);
  }
  const med = a => { const s = [...a].sort((x, y) => x - y); return quantile(s, 0.5); };
  const base = {};
  for (const [stage, m] of Object.entries(strata)) { base[stage] = {}; for (const [k, v] of Object.entries(m)) base[stage][k] = med(v); }
  const rate = {}; for (const [r, v] of Object.entries(perKm)) rate[r] = med(v);
  return { base, rate };
}

function stratumKey(inc, f) {
  return `${f.type ? inc.type : '*'}|${f.priority ? inc.priority : '*'}`;
}

export function fairIndex(incidents, stageKey, baseline, settings, corrections) {
  const f = settings.fairness, stage = STAGE_BY_KEY[stageKey];
  const ratios = []; let used = 0, total = 0;
  const factors = new Set();
  for (const inc of incidents) {
    const t = effectiveTimes(inc, corrections);
    let d = stageDuration(t, stage);
    if (d == null) continue;
    total++;
    if (stageKey === 'departure' && f.readiness && inc.teamReadiness && inc.teamReadiness !== 'at_center') { factors.add('readiness'); continue; }
    if (stageKey === 'handover' && f.hospitalWait && inc.hospitalWaitMin != null) { d = Math.max(0, d - inc.hospitalWaitMin); factors.add('hospitalWait'); }
    let expected;
    if ((stageKey === 'travel' || stageKey === 'response') && f.distance && inc.distanceKm > 0.5) {
      const r = baseline.rate[f.road ? (inc.road || 'normal') : 'all'] ?? baseline.rate.normal;
      if (r != null) {
        expected = r * inc.distanceKm;
        if (stageKey === 'response') {
          const pre = ['dispatch', 'ack', 'departure'].reduce((a, k) => a + (baseline.base[k]?.[stratumKey(inc, f)] ?? baseline.base[k]?.__all ?? 0), 0);
          expected += pre;
        }
        factors.add('distance'); if (f.road) factors.add('road');
      }
    }
    if (expected == null) expected = baseline.base[stageKey]?.[stratumKey(inc, f)] ?? baseline.base[stageKey]?.__all;
    if (!expected || expected <= 0) continue;
    if (f.type) factors.add('type'); if (f.priority) factors.add('priority');
    ratios.push(d / expected); used++;
  }
  if (!ratios.length) return { index: null, coverage: 0, n: 0, factors: [] };
  ratios.sort((a, b) => a - b);
  const r = quantile(ratios, 0.5);
  return { index: round1(100 / r), ratio: Math.round(r * 100) / 100, coverage: Math.round((used / total) * 100), n: used, factors: [...factors] };
}

export function periodRange(q, now = new Date()) {
  const to = q.to ? new Date(q.to + 'T23:59:59') : now;
  const days = Number(q.days || 14);
  const from = q.from ? new Date(q.from + 'T00:00:00') : new Date(to.getTime() - days * 86400000);
  const len = to - from;
  return { from, to, refFrom: new Date(from - len), refTo: new Date(from) };
}

export function shiftOf(date) {
  const h = new Date(date).getHours();
  if (h >= 7 && h < 15) return 'morning';
  if (h >= 15 && h < 23) return 'evening';
  return 'night';
}
export const SHIFTS = { morning: 'الصباحية (07–15)', evening: 'المسائية (15–23)', night: 'الليلية (23–07)' };
