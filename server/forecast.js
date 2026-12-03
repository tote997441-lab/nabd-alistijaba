// وحدة التنبؤ بالذروة لكل قطاع.
// النموذج الافتراضي: نموذج سلاسل زمنية موسمي (ساعة × يوم الأسبوع) بأوزان أُسّية للأسابيع الأحدث،
// مع تصحيح بحسب حجم البلاغات الحالي، ومجال عدم يقين (80%)، ودرجة ثقة مبنية على كفاية البيانات
// والثبات واختبار رجعي (backtest) على الأسبوع الأخير. الواجهة ForecastProvider تسمح باستبدال
// النموذج لاحقًا بنموذج تعلم آلي خارجي معتمد دون تغيير بقية التطبيق.
// التطبيق لا ينفذ أي توزيع أو تغيير تغطية تلقائيًا: التوصية تبقى مقترحة بانتظار قرار بشري مخوّل.

const H = 3600000, W = 7 * 24 * H;

export const ForecastProvider = {
  name: 'seasonal-hour-of-week-v1',
  label: 'نموذج موسمي (ساعة × يوم) مع تصحيح الحمل الحالي واختبار رجعي',
};

function profile(times, now, weeks) {
  // times: أرقام ms للبلاغات قبل now. يعيد لكل ساعة من الأسبوع: متوسط موزون وتباين
  const counts = Array.from({ length: 168 }, () => new Array(weeks).fill(0));
  for (const t of times) {
    const ago = now - t;
    const w = Math.floor(ago / W);
    if (w < 0 || w >= weeks) continue;
    const d = new Date(t);
    counts[d.getDay() * 24 + d.getHours()][w]++;
  }
  const weights = Array.from({ length: weeks }, (_, i) => Math.pow(0.8, i));
  const sw = weights.reduce((a, b) => a + b, 0);
  return counts.map(arr => {
    const mean = arr.reduce((a, c, i) => a + c * weights[i], 0) / sw;
    const v = arr.reduce((a, c, i) => a + weights[i] * (c - mean) ** 2, 0) / sw;
    return { mean, var: v };
  });
}

const how = t => { const d = new Date(t); return d.getDay() * 24 + d.getHours(); };

export function forecastSector({ sectorId, incidentTimes, activeTeams, settings, now = Date.now() }) {
  const fs = settings.forecast;
  const result = {
    sectorId, generatedAt: new Date(now).toISOString(), model: ForecastProvider.label,
    horizonHours: fs.horizonHours, status: 'ok', reasons: [],
  };
  if (!fs.enabled) return { ...result, status: 'disabled', reasons: ['وحدة التنبؤ معطلة من الإعدادات'] };
  if (fs.minHistoryWeeks == null || fs.peakFactor == null) {
    return { ...result, status: 'not_configured', reasons: ['لم تُضبط حدود التنبؤ (الحد الأدنى للبيانات التاريخية ومعامل الذروة) من مسؤول مخوّل'] };
  }
  const past = incidentTimes.filter(t => t < now);
  if (!past.length) return { ...result, status: 'insufficient', reasons: ['لا توجد بيانات تاريخية معتمدة لهذا القطاع'] };
  const earliest = Math.min(...past);
  const weeksAvail = Math.floor((now - earliest) / W);
  result.historyWeeks = weeksAvail;
  if (weeksAvail < fs.minHistoryWeeks) {
    return { ...result, status: 'insufficient', reasons: [`البيانات التاريخية المتاحة ${weeksAvail} أسبوع، والحد الأدنى المطلوب ${fs.minHistoryWeeks} أسابيع — التوقع غير متاح`] };
  }
  const weeks = Math.min(weeksAvail, 8);
  const prof = profile(past, now, weeks);
  const baselineHourly = prof.reduce((a, p) => a + p.mean, 0) / 168;

  // تصحيح الحمل الحالي: آخر 3 ساعات الفعلية مقابل المتوقع لها
  const recentActual = past.filter(t => t >= now - 3 * H).length;
  let recentExpected = 0;
  for (let i = 1; i <= 3; i++) recentExpected += prof[how(now - i * H + 1)].mean;
  const rawRatio = recentExpected > 0.3 ? recentActual / recentExpected : 1;
  const ratio = Math.max(0.7, Math.min(1.5, rawRatio));

  const hours = [];
  const hour0 = Math.floor(now / H) * H; // بداية الساعة الحالية
  for (let h = 0; h < fs.horizonHours; h++) {
    const t = hour0 + h * H;
    const p = prof[how(t)];
    const factor = 1 + (ratio - 1) * Math.exp(-h / 6);
    const mean = p.mean * factor;
    const sd = Math.sqrt(p.var + mean);
    hours.push({ start: new Date(t).toISOString(), v: p.var + mean, predicted: +mean.toFixed(2), low: +Math.max(0, mean - 1.28 * sd).toFixed(2), high: +(mean + 1.28 * sd).toFixed(2) });
  }

  // اختبار رجعي: توقع الأسبوع الأخير من الأسابيع السابقة له ومقارنته بالفعلي (كتل 3 ساعات)
  let mape = null;
  if (weeksAvail >= 2) {
    const btNow = now - W;
    const btProf = profile(past.filter(t => t < btNow), btNow, Math.min(weeksAvail - 1, 8));
    const actual = new Array(56).fill(0), pred = new Array(56).fill(0);
    for (const t of past) if (t >= btNow && t < now) actual[Math.floor((t - btNow) / (3 * H))]++;
    for (let i = 0; i < 168; i++) pred[Math.floor(i / 3)] += btProf[how(btNow + i * H)].mean;
    let errSum = 0, actSum = 0;
    for (let i = 0; i < 56; i++) { errSum += Math.abs(actual[i] - pred[i]); actSum += actual[i]; }
    mape = actSum > 0 ? errSum / actSum : null;
  }

  // الذروة: ساعات متتالية يتجاوز فيها المتوقع خط الأساس × معامل الذروة
  const thr = baselineHourly * fs.peakFactor;
  const peaks = []; let cur = null;
  hours.forEach((x, i) => {
    if (x.predicted >= thr) { if (!cur) cur = { from: i, to: i, sum: 0, max: 0 }; cur.to = i; cur.sum += x.predicted; cur.max = Math.max(cur.max, x.predicted); }
    else if (cur) { peaks.push(cur); cur = null; }
  });
  if (cur) peaks.push(cur);
  peaks.sort((a, b) => b.sum - a.sum);
  const main = peaks[0] || null;

  // الثقة
  const s1 = Math.min(1, weeksAvail / (fs.minHistoryWeeks * 2));
  const window = main ? hours.slice(main.from, main.to + 1) : hours;
  const cv = window.reduce((a, x) => a + (x.predicted > 0 ? (x.high - x.low) / (2.56 * x.predicted) : 1), 0) / window.length;
  const s2 = Math.max(0, 1 - Math.min(1, cv));
  const s3 = mape == null ? 0.3 : Math.max(0, 1 - mape);
  const confidence = +(0.3 * s1 + 0.3 * s2 + 0.4 * s3).toFixed(2);
  const confidenceLabel = confidence >= 0.7 ? 'مرتفعة' : confidence >= 0.45 ? 'متوسطة' : confidence >= 0.3 ? 'منخفضة' : 'غير موثوق';

  // الجاهزية: الطلب المتوقع مقابل السعة المتاحة
  const cap = fs.capacityPerTeamPerHour != null ? activeTeams * fs.capacityPerTeamPerHour : null;
  const peakDemand = main ? main.max : Math.max(...hours.map(x => x.predicted));
  const pressure = cap ? +(peakDemand / cap).toFixed(2) : null;
  const lv = fs.alertLevels;
  let level = 'unknown';
  if (pressure != null && lv.watch != null) {
    level = pressure >= lv.critical ? 'critical' : pressure >= lv.high ? 'high' : pressure >= lv.watch ? 'watch' : 'normal';
  }

  const factors = [
    { key: 'pattern', label: 'نمط اليوم والساعة', detail: `ملف موسمي لـ 168 ساعة أسبوعية؛ متوسط الساعة المرجعي ${baselineHourly.toFixed(2)} بلاغ` },
    { key: 'history', label: 'البيانات التاريخية', detail: `${weeks} أسابيع مستخدمة بأوزان أعلى للأحدث (من ${weeksAvail} متاحة)` },
    { key: 'current', label: 'حجم البلاغات الحالي', detail: `آخر 3 ساعات: ${recentActual} فعلي مقابل ${recentExpected.toFixed(1)} متوقع ← معامل تصحيح ×${ratio.toFixed(2)} يتلاشى خلال الساعات القادمة` },
    { key: 'teams', label: 'الفرق النشطة', detail: cap != null ? `${activeTeams} فرق نشطة × ${fs.capacityPerTeamPerHour} بلاغ/ساعة = سعة ${cap.toFixed(1)} بلاغ/ساعة` : `${activeTeams} فرق نشطة — السعة لكل فرقة غير مضبوطة` },
  ];
  if (mape != null) factors.push({ key: 'backtest', label: 'دقة الاختبار الرجعي', detail: `متوسط الخطأ المطلق النسبي للأسبوع الماضي ${(mape * 100).toFixed(0)}%` });

  const recommendation = buildRecommendation(level, main, hours, cap);

  return {
    ...result,
    status: confidence < 0.3 ? 'unreliable' : 'ok',
    reasons: confidence < 0.3 ? ['درجة الثقة أقل من الحد الأدنى؛ لا يُعتمد على هذا التوقع'] : [],
    baselineHourly: +baselineHourly.toFixed(2),
    peakThreshold: +thr.toFixed(2),
    hours: hours.map(({ v, ...x }) => x),
    peak: main ? {
      start: hours[main.from].start,
      end: new Date(new Date(hours[main.to].start).getTime() + H).toISOString(),
      expectedTotal: +main.sum.toFixed(1),
      // مجال 80% للمجموع: الانحراف المعياري للمجموع = جذر مجموع التباينات
      expectedLow: +Math.max(0, main.sum - 1.28 * Math.sqrt(hours.slice(main.from, main.to + 1).reduce((a, x) => a + x.v, 0))).toFixed(1),
      expectedHigh: +(main.sum + 1.28 * Math.sqrt(hours.slice(main.from, main.to + 1).reduce((a, x) => a + x.v, 0))).toFixed(1),
      maxHourly: +main.max.toFixed(2),
    } : null,
    totalExpected: +hours.reduce((a, x) => a + x.predicted, 0).toFixed(1),
    confidence, confidenceLabel, mape: mape == null ? null : +mape.toFixed(2),
    activeTeams, capacity: cap, pressure, level, factors, recommendation,
  };
}

function buildRecommendation(level, peak, hours, cap) {
  const base = { status: 'proposed', note: 'توصية للمراجعة فقط — القرار وتنفيذ أي توزيع أو تغيير تغطية لصاحب الصلاحية' };
  if (level === 'unknown') return { ...base, text: 'لا يمكن تقييم الضغط مقابل الجاهزية قبل ضبط السعة لكل فرقة وعتبات التنبيه.' };
  if (!peak && level === 'normal') return { ...base, text: 'لا ذروة متوقعة تتجاوز العتبة خلال فترة التوقع. الاستمرار في المتابعة المعتادة.' };
  const when = peak ? `قبل ${new Date(hours[peak.from].start).toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' })}` : '';
  switch (level) {
    case 'critical': return { ...base, text: `الطلب المتوقع يتجاوز الجاهزية المتاحة بوضوح. مراجعة توزيع الفرق ${when}، والتنسيق مع المراكز المجاورة والتحكم العملياتي لخطة دعم، ومراجعة جاهزية المركبات.` };
    case 'high': return { ...base, text: `الطلب المتوقع يقارب السعة المتاحة أو يتجاوزها. مراجعة توزيع الفرق بين المراكز ${when} والتأكد من سرعة العودة للجاهزية بعد التسليم.` };
    case 'watch': return { ...base, text: `ارتفاع متوقع في الطلب. متابعة مؤشرات العودة للجاهزية وانتظار المستشفيات خلال الفترة، والتنسيق المسبق بين المراكز عند الحاجة.` };
    default: return { ...base, text: 'الطلب المتوقع ضمن الجاهزية المتاحة. لا إجراء إضافي مقترح.' };
  }
}

export const LEVEL_LABELS = { normal: 'طبيعي', watch: 'مراقبة', high: 'مرتفع', critical: 'حرج', unknown: 'غير محدد' };
const LEVEL_ORDER = { normal: 0, unknown: 0, watch: 1, high: 2, critical: 3 };
export const levelRank = l => LEVEL_ORDER[l] ?? 0;

export function slimForecast(f) {
  const { hours, ...rest } = f;
  return { ...rest, hoursSummary: (hours || []).map(h => ({ start: h.start, predicted: h.predicted, low: h.low, high: h.high })) };
}
