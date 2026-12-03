// التقرير التنفيذي للمدراء: قراءة مختصرة لأداء الفترة مقابل المستهدفات المعتمدة، مقارنة بفترة سابقة (أو بنصفي الفترة
// عند عدم توفر بيانات سابقة)، جدول شهري بالإشارات اللونية، أنواع البلاغات، سحب الفرق وأسبابه، الذروة، الفرق، جودة البيانات،
// وملاحظات وتوصيات مولّدة من البيانات. المخرجات مجمّعة: بلا بيانات مرضى ولا أسماء موظفين.
// التحليل يقترح ولا يقرر: أي إجراء على التوزيع أو التغطية قرار بشري مخوّل.
import { store } from './store.js';
import { ROLES } from './rbac.js';
import { stageStats, targetFor, incStageDuration, codeIndex, STAGE_BY_KEY } from './kpi.js';
import { correctionsMap, filterIncidents } from './analytics.js';

const DAY = 86400000;
const REPORT_STAGES = ['dispatch', 'ack', 'departure', 'travel', 'contact', 'response'];
// المراحل التي تُعرض في البطاقات والجدول الشهري (مقاييس الأداء الميداني المعتادة)
const HEAD_STAGES = ['departure', 'travel', 'contact'];
const NON_DEMAND = /تمركز|مشاركة|بلاغ مبدئي|اختبار/;
const r2 = v => v == null || !Number.isFinite(v) ? null : Math.round(v * 100) / 100;
const r1 = v => v == null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10;
const pctOf = (a, b) => b ? r1(a / b * 100) : null;
const ymKey = d => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`; };
const isDone = i => i.status !== 'cancelled' && i.status !== 'rejected';
const AR_DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

function scopeOf(q, viewer) {
  const sectorId = ROLES[viewer.role]?.scope === 'sector' ? viewer.sectorId : (q.sectorId || '');
  return { sectorId, centerId: q.centerId || '' };
}

// الفترة: من/إلى صريحة، أو عدد أشهر ينتهي بآخر بلاغ مسجل ضمن النطاق (البيانات التاريخية قد تكون قديمة)
function periodOf(q, list) {
  let latest = 0, earliest = Infinity;
  for (const i of list) { const t = Date.parse(i.times.received_at); if (t > latest) latest = t; if (t < earliest) earliest = t; }
  if (!latest) return null;
  let from, to;
  if (q.from && q.to) { from = new Date(q.from + 'T00:00:00'); to = new Date(q.to + 'T23:59:59'); }
  else {
    const months = Math.min(24, Math.max(1, Number(q.months) || 6));
    to = new Date(latest); to.setHours(23, 59, 59, 999);
    from = new Date(to.getFullYear(), to.getMonth() - months + 1, 1);
  }
  const len = to - from;
  const refFrom = new Date(from - len), refTo = new Date(from);
  const hasRef = earliest <= refFrom.getTime() + DAY;
  return { from, to, refFrom, refTo, hasRef, earliest: new Date(earliest), latest: new Date(latest), days: Math.round(len / DAY) };
}

function stageBlock(list, k, settings, corr) {
  const s = stageStats(list, k, settings, corr);
  // المستهدف المعروض: إن كان واحدًا لكل البلاغات يُعرض رقمه، وإلا «حسب الأولوية/الترميز»
  const tg = new Set(); for (const i of list.slice(0, 2000)) tg.add(targetFor(settings, i, k));
  const t = [...tg].filter(x => x != null);
  return { key: k, label: STAGE_BY_KEY[k].label, short: STAGE_BY_KEY[k].short, n: s.n, mean: r2(s.mean), median: r2(s.median), p90: r2(s.p90), compliance: r1(s.compliance),
    target: t.length === 1 && !tg.has(null) ? t[0] : null, targetMixed: t.length > 1 || (t.length === 1 && tg.has(null)), hasTarget: t.length > 0 };
}

function counts(list) {
  const uniq = new Set(list.map(i => i.incidentNo || i.ref));
  const withdrawn = list.filter(i => i.status === 'cancelled').length, rejected = list.filter(i => i.status === 'rejected').length;
  return { dispatches: list.length, incidents: uniq.size, completed: list.length - withdrawn - rejected, withdrawn, rejected, withdrawnPct: pctOf(withdrawn, list.length),
    multiUnit: list.length - uniq.size };
}

function summary(list, settings, corr) {
  const done = list.filter(isDone);
  return { ...counts(list), stages: Object.fromEntries(REPORT_STAGES.map(k => [k, stageBlock(k === 'departure' || k === 'dispatch' || k === 'ack' ? list : done, k, settings, corr)])),
    teamsActive: new Set(list.map(i => i.teamId)).size };
}

// تغيّر مؤشر بين فترتين: للأزمنة الانخفاض تحسن، وللالتزام الارتفاع تحسن
function delta(cur, ref, kind) {
  if (cur == null || ref == null) return null;
  const margin = store.settings.trend?.[kind === 'compliance' ? 'stableMarginPoints' : 'stableMarginPct'] ?? 0;
  const change = kind === 'compliance' || kind === 'pct' ? r1(cur - ref) : ref ? r1((cur - ref) / ref * 100) : null;
  if (change == null) return null;
  const better = kind === 'compliance' ? change > 0 : change < 0;
  return { change, unit: kind === 'compliance' || kind === 'pct' ? 'نقطة' : '%', dir: Math.abs(change) <= margin ? 'stable' : better ? 'better' : 'worse', ref };
}

function rag(stage, settings) {
  // أخضر: المتوسط ضمن المستهدف · أصفر: حتى (معامل التحذير × المستهدف) · أحمر: أعلى من ذلك. بلا مستهدف: بلا لون
  const f = Number(settings.report?.amberFactor) || 1.2;
  if (stage.mean == null || stage.target == null) return null;
  return stage.mean <= stage.target ? 'g' : stage.mean <= stage.target * f ? 'a' : 'r';
}

export function executiveReport(q, viewer) {
  const settings = store.settings, corr = correctionsMap();
  const scope = scopeOf(q, viewer);
  const all = filterIncidents(store.data.incidents, scope);
  const P = periodOf(q, all);
  const name = (col, id) => store.data[col].find(x => x.id === id)?.name || id;
  if (!P) return { empty: true, scope, sectorName: scope.sectorId ? name('sectors', scope.sectorId) : null };
  const cur = filterIncidents(all, { from: P.from, to: P.to });
  // المقارنة: فترة سابقة مساوية إن غطتها البيانات، وإلا نصفا الفترة نفسها (مع توضيح ذلك)
  let cmp;
  if (P.hasRef) cmp = { mode: 'previous', label: 'الفترة السابقة المساوية', aLabel: 'الفترة السابقة', bLabel: 'الفترة الحالية', a: filterIncidents(all, { from: P.refFrom, to: P.refTo }), b: cur };
  else {
    const mid = new Date((P.from.getTime() + P.to.getTime()) / 2);
    cmp = { mode: 'halves', label: 'النصف الأول مقابل النصف الثاني من الفترة (لا تتوفر بيانات فترة سابقة مساوية)', aLabel: 'النصف الأول', bLabel: 'النصف الثاني',
      a: cur.filter(i => new Date(i.times.received_at) < mid), b: cur.filter(i => new Date(i.times.received_at) >= mid) };
  }
  const S = summary(cur, settings, corr);
  const SA = summary(cmp.a, settings, corr), SB = summary(cmp.b, settings, corr);
  const comparison = [
    { label: 'البلاغات (فريدة)', a: SA.incidents, b: SB.incidents, d: delta(SB.incidents, SA.incidents, 'volume'), kind: 'volume' },
    ...HEAD_STAGES.flatMap(k => [
      { label: `متوسط ${STAGE_BY_KEY[k].label}`, stage: k, a: SA.stages[k].mean, b: SB.stages[k].mean, d: delta(SB.stages[k].mean, SA.stages[k].mean, 'time'), kind: 'time' },
      ...(S.stages[k].hasTarget ? [{ label: `الالتزام بمستهدف ${STAGE_BY_KEY[k].short}`, stage: k, a: SA.stages[k].compliance, b: SB.stages[k].compliance, d: delta(SB.stages[k].compliance, SA.stages[k].compliance, 'compliance'), kind: 'compliance' }] : []),
    ]),
    { label: 'متوسط زمن الاستجابة الكلي', stage: 'response', a: SA.stages.response.mean, b: SB.stages.response.mean, d: delta(SB.stages.response.mean, SA.stages.response.mean, 'time'), kind: 'time' },
    { label: 'نسبة سحب الفرق', a: SA.withdrawnPct, b: SB.withdrawnPct, d: delta(SB.withdrawnPct, SA.withdrawnPct, 'pct') && { ...delta(SB.withdrawnPct, SA.withdrawnPct, 'pct'), dir: Math.abs(SB.withdrawnPct - SA.withdrawnPct) < 1 ? 'stable' : SB.withdrawnPct < SA.withdrawnPct ? 'better' : 'worse' }, kind: 'pct' },
  ];

  // شهريًا
  const byMonth = new Map();
  for (const i of cur) { const k = ymKey(i.times.received_at); if (!byMonth.has(k)) byMonth.set(k, []); byMonth.get(k).push(i); }
  const monthly = [...byMonth.entries()].sort().map(([month, list]) => {
    const s = summary(list, settings, corr);
    const st = Object.fromEntries(HEAD_STAGES.map(k => [k, { mean: s.stages[k].mean, compliance: s.stages[k].compliance, target: s.stages[k].target, rag: rag(s.stages[k], settings) }]));
    return { month, incidents: s.incidents, dispatches: s.dispatches, withdrawnPct: s.withdrawnPct, teams: s.teamsActive, stages: st, response: s.stages.response.mean };
  });

  // أنواع البلاغات (حسب الترميز) مع فصل البلاغات غير الإسعافية (تمركز، مشاركة، بلاغ مبدئي)
  const cat = codeIndex(settings);
  const types = new Map();
  const seenInc = new Set();
  for (const i of cur) {
    const key = i.incidentNo || i.ref; if (seenInc.has(key)) continue; seenInc.add(key);
    const code = i.incidentCode || '—';
    const label = cat.get(code)?.label || i.incidentLabel || (settings.incidentTypes.find(t => t.key === i.type)?.label ?? code);
    const g = types.get(code) || { code, label, n: 0, nonDemand: NON_DEMAND.test(label), list: [] }; g.n++; types.set(code, g);
  }
  for (const i of cur.filter(isDone)) types.get(i.incidentCode || '—')?.list.push(i);
  const typeRows = [...types.values()].sort((a, b) => b.n - a.n).map(g => {
    const tr = stageStats(g.list, 'travel', settings, corr), dp = stageStats(g.list, 'departure', settings, corr);
    return { code: g.code, label: g.label, n: g.n, share: pctOf(g.n, S.incidents), nonDemand: g.nonDemand, departure: r1(dp.mean), travel: r1(tr.mean), travelCompliance: r1(tr.compliance) };
  });
  const nonDemandN = typeRows.filter(t => t.nonDemand).reduce((a, t) => a + t.n, 0);

  // سحب الفرق وأسبابه
  const reasons = new Map();
  for (const i of cur.filter(x => x.status === 'cancelled' || x.status === 'rejected')) { const k = i.cancelReason || 'غير موثق'; reasons.set(k, (reasons.get(k) || 0) + 1); }
  const withdrawals = [...reasons.entries()].sort((a, b) => b[1] - a[1]).map(([reason, n]) => ({ reason, n, share: pctOf(n, S.withdrawn + S.rejected) }));
  // متوسط مدة المهمة المسحوبة حتى الإغلاق: مؤشر على الوقت المستهلك من الفرق في مهام لم تكتمل
  const wd = cur.filter(i => i.status === 'cancelled' && i.times.closed_at).map(i => (Date.parse(i.times.closed_at) - Date.parse(i.times.dispatched_at || i.times.received_at)) / 60000).filter(x => x >= 0);
  const withdrawnBusyMin = wd.length ? r1(wd.reduce((a, b) => a + b, 0) / wd.length) : null;

  // الذروة: البلاغات الفريدة حسب الساعة واليوم
  const hours = new Array(24).fill(0), days = new Array(7).fill(0);
  const seen2 = new Set();
  for (const i of cur) { const k = i.incidentNo || i.ref; if (seen2.has(k)) continue; seen2.add(k); const d = new Date(i.times.received_at); hours[d.getHours()]++; days[d.getDay()]++; }
  let bestBlock = { start: 0, n: -1 };
  for (let h = 0; h < 24; h++) { let n = 0; for (let j = 0; j < 6; j++) n += hours[(h + j) % 24]; if (n > bestBlock.n) bestBlock = { start: h, n }; }
  const peak = { hours, days: days.map((n, i) => ({ day: AR_DAYS[i], n })), topHour: hours.indexOf(Math.max(...hours)), block: { from: bestBlock.start, to: (bestBlock.start + 6) % 24, n: bestBlock.n, share: pctOf(bestBlock.n, S.incidents) } };

  // الفرق: مقارنة عادلة نسبيًا (حد أدنى من المهام)، وتحسن/تراجع بين نصفي/فترتي المقارنة
  const minN = Math.max(5, Number(settings.ranking?.minIncidents) || 0);
  const byTeam = new Map(); for (const i of cur) { if (!byTeam.has(i.teamId)) byTeam.set(i.teamId, []); byTeam.get(i.teamId).push(i); }
  const teamStat = (list) => { const done = list.filter(isDone); const dp = stageStats(list, 'departure', settings, corr), tr = stageStats(done, 'travel', settings, corr), ct = stageStats(done, 'contact', settings, corr);
    return { n: list.length, completed: done.length, withdrawnPct: pctOf(list.length - done.length, list.length), departure: r1(dp.mean), departureCompliance: r1(dp.compliance), travel: r1(tr.mean), travelCompliance: r1(tr.compliance), contact: r1(ct.mean), contactCompliance: r1(ct.compliance) }; };
  const teams = [...byTeam.entries()].map(([id, list]) => {
    const t = store.data.teams.find(x => x.id === id);
    const a = teamStat(cmp.a.filter(i => i.teamId === id)), b = teamStat(cmp.b.filter(i => i.teamId === id));
    const ok = a.n >= minN && b.n >= minN;
    return { id, name: t?.name || id, center: name('centers', t?.centerId), sectorId: t?.sectorId, ...teamStat(list), enough: list.length >= minN,
      departureChange: ok ? delta(b.departure, a.departure, 'time') : null, travelChange: ok ? delta(b.travel, a.travel, 'time') : null };
  }).sort((x, y) => y.n - x.n);
  const movers = (key) => { const c = teams.filter(t => t[key]?.change != null); return { improved: [...c].sort((a, b) => a[key].change - b[key].change).filter(t => t[key].change < 0).slice(0, 3), declined: [...c].sort((a, b) => b[key].change - a[key].change).filter(t => t[key].change > 0).slice(0, 3) }; };

  // القطاعات (عند عرض كل القطاعات)
  const sectors = scope.sectorId ? [] : store.data.sectors.map(s => { const list = cur.filter(i => i.sectorId === s.id); if (!list.length) return null; const x = summary(list, settings, corr);
    return { id: s.id, name: s.name, incidents: x.incidents, withdrawnPct: x.withdrawnPct, teams: x.teamsActive, ...Object.fromEntries(HEAD_STAGES.map(k => [k, { mean: x.stages[k].mean, compliance: x.stages[k].compliance }])) }; }).filter(Boolean);

  // جودة البيانات
  const done = cur.filter(isDone);
  const quickTravel = done.filter(i => { const d = incStageDuration(i, 'travel', corr); return d != null && d < 0.5; }).length;
  const quickDep = cur.filter(i => { const d = incStageDuration(i, 'departure', corr); return d != null && d < 5 / 60; }).length;
  const quality = [
    { key: 'noDeparture', label: 'مهام مكتملة بلا توقيت تحرك', n: done.filter(i => !i.times.departed_at).length, of: done.length, impact: 'تُستبعد من قياس زمن التحرك' },
    { key: 'noArrival', label: 'مهام مكتملة بلا توقيت وصول', n: done.filter(i => !i.times.on_scene_at).length, of: done.length, impact: 'تُستبعد من زمن الوصول والاستجابة' },
    { key: 'noContact', label: 'مهام مكتملة بلا توقيت مباشرة', n: done.filter(i => i.times.on_scene_at && !i.times.patient_contact_at).length, of: done.length, impact: 'تُستبعد من زمن المباشرة' },
    { key: 'quickTravel', label: 'وصول خلال أقل من 30 ثانية من التحرك', n: quickTravel, of: done.length, impact: 'يُرجّح تسجيل الحالة متأخرًا (ضغط الأزرار دفعة واحدة) — يخفض المتوسط بشكل غير حقيقي' },
    { key: 'quickDeparture', label: 'تحرك خلال أقل من 5 ثوانٍ من القبول', n: quickDep, of: cur.length, impact: 'قد يدل على تسجيل التحرك قبل التحرك الفعلي أو بعده دفعة واحدة' },
    { key: 'noCode', label: 'مهام بلا ترميز بلاغ', n: cur.filter(i => !i.incidentCode).length, of: cur.length, impact: 'تضعف تحليل أنواع البلاغات ومستهدفات الترميز' },
    { key: 'noReason', label: 'سحب أو رفض بلا سبب موثق', n: cur.filter(i => !isDone(i) && !i.cancelReason).length, of: S.withdrawn + S.rejected, impact: 'يضعف تحليل أسباب السحب' },
  ].map(x => ({ ...x, pct: pctOf(x.n, x.of) }));

  const findings = buildFindings({ small: Math.min(SA.dispatches, SB.dispatches) < 30, S, SA, SB, cmp, comparison, withdrawals, withdrawnBusyMin, peak, teams, quality, typeRows, nonDemandN, minN, settings });

  return {
    scope, sectorName: scope.sectorId ? name('sectors', scope.sectorId) : null,
    period: { from: P.from, to: P.to, days: P.days, dataFrom: P.earliest, dataTo: P.latest, months: monthly.length },
    comparison: { mode: cmp.mode, label: cmp.label, smallSample: Math.min(SA.dispatches, SB.dispatches) < 30 ? { a: SA.dispatches, b: SB.dispatches } : null, aLabel: cmp.aLabel, bLabel: cmp.bLabel, rows: comparison },
    summary: S, monthly, types: typeRows.slice(0, 15), typesTotal: typeRows.length, nonDemandN, withdrawals, withdrawnBusyMin, peak,
    teams: teams.slice(0, 200), minTeamN: minN, movers: { departure: movers('departureChange'), travel: movers('travelChange') }, sectors, quality, findings,
    settingsStatus: settings.approvalStatus, amberFactor: Number(settings.report?.amberFactor) || 1.2,
    generatedAt: new Date().toISOString(),
  };
}

// ملاحظات وتوصيات مولّدة آليًا من البيانات. صياغتها «مرجّحة» وتحتاج تأكيدًا ميدانيًا قبل أي قرار.
function buildFindings({ small, S, SB, cmp, comparison, withdrawals, withdrawnBusyMin, peak, teams, quality, nonDemandN, minN }) {
  const out = [], recs = [];
  const fmt = v => v == null ? '—' : v < 3 ? `${Math.round(v * 60)} ث` : `${r1(v)} د`;
  for (const k of HEAD_STAGES) {
    const st = S.stages[k];
    if (st.mean == null) continue;
    const row = comparison.find(r => r.stage === k && r.kind === 'time');
    const tr = row?.d ? (small ? ` (مقارنة ${cmp.aLabel} و${cmp.bLabel} غير موثوقة لصغر عينة إحداهما)` : row.d.dir === 'better' ? ` وتحسّن بنسبة ${Math.abs(row.d.change)}% بين ${cmp.aLabel} و${cmp.bLabel}` : row.d.dir === 'worse' ? ` وتراجع بنسبة ${Math.abs(row.d.change)}% بين ${cmp.aLabel} و${cmp.bLabel}` : ' ومستقر بين فترتي المقارنة') : '';
    if (st.compliance != null) {
      const level = st.compliance >= 85 ? 'ok' : st.compliance >= 65 ? 'warn' : 'bad';
      out.push({ level, text: `متوسط ${st.label} ${fmt(st.mean)}${st.target != null ? ` مقابل مستهدف ${fmt(st.target)}` : ''}، والالتزام بالمستهدف ${st.compliance}% (الوسيط ${fmt(st.median)}، و90% من المهام خلال ${fmt(st.p90)})${tr}.` });
      if (level !== 'ok') recs.push({ priority: level === 'bad' ? 'عالية' : 'متوسطة', action: `مراجعة أسباب تجاوز مستهدف ${st.short} في المهام الأطول (أعلى 10%) وتحديد السبب الغالب`, owner: k === 'departure' ? 'مشرف القطاع' : k === 'travel' ? 'مدير القطاع / التحكم العملياتي' : 'مشرف القطاع / الجودة الإكلينيكية', impact: `رفع الالتزام بمستهدف ${st.short}` });
    } else out.push({ level: 'info', text: `متوسط ${st.label} ${fmt(st.mean)} (الوسيط ${fmt(st.median)})${tr}. لا يوجد مستهدف معتمد لهذه المرحلة بعد — يدخله المسؤول عن المستهدفات.` });
  }
  if (S.withdrawn) {
    const top = withdrawals[0];
    out.push({ level: S.withdrawnPct >= 20 ? 'warn' : 'info', text: `سُحبت الفرقة في ${S.withdrawn} مهمة من ${S.dispatches} (${S.withdrawnPct}%)${top ? `، أكثر أسبابها «${top.reason}» (${top.share}%)` : ''}${withdrawnBusyMin != null ? `، واستغرقت المهمة المسحوبة في المتوسط ${r1(withdrawnBusyMin)} دقيقة من وقت الفرقة` : ''}.` });
    if (top && /عدم الحاجة|لعدم الحاجه/.test(top.reason)) recs.push({ priority: 'متوسطة', action: 'مراجعة معايير إرسال أكثر من فرقة للبلاغ نفسه والتحقق قبل الإرسال، لأن السحب «لعدم الحاجة إليها» هو السبب الغالب', owner: 'التحكم العملياتي', impact: 'تقليل الوقت المهدر وزيادة الفرق المتاحة' });
  }
  if (S.multiUnit > 0) out.push({ level: 'info', text: `أُرسلت أكثر من فرقة لبعض البلاغات: ${S.dispatches} مهمة لـ ${S.incidents} بلاغ فريد.` });
  if (peak.block.n > 0) {
    const h = x => `${String(x).padStart(2, '0')}:00`;
    out.push({ level: 'info', text: `أعلى كثافة للبلاغات بين ${h(peak.block.from)} و${h(peak.block.to)} (${peak.block.share}% من البلاغات)، وأعلى ساعة ${h(peak.topHour)}.` });
    recs.push({ priority: 'عالية', action: `تعزيز الجاهزية والمتابعة قبل ${h(peak.block.from)} ومراجعة توزيع المناوبات على فترة الذروة`, owner: 'مدير القطاع / التحكم العملياتي (قرار بشري)', impact: 'خفض الضغط وقت الذروة' });
  }
  const slow = teams.filter(t => t.enough && t.departureCompliance != null).sort((a, b) => a.departureCompliance - b.departureCompliance).slice(0, 2);
  if (slow.length && slow[0].departureCompliance < 70) out.push({ level: 'warn', text: `أقل الفرق التزامًا بمستهدف التحرك (من ${minN} مهام فأكثر): ${slow.map(t => `${t.name} (${t.departureCompliance}%)`).join('، ')} — تحتاج متابعة لفهم السبب قبل أي حكم.` });
  if (nonDemandN) out.push({ level: 'info', text: `بلاغات التمركز والمشاركة والبلاغات المبدئية: ${nonDemandN}؛ تُفصل عن الطلب الإسعافي الفعلي في جدول الأنواع.` });
  for (const q of quality.filter(x => x.n && x.pct >= 5 && ['quickTravel', 'noArrival', 'noContact', 'noReason'].includes(x.key))) {
    out.push({ level: 'warn', text: `جودة البيانات: ${q.label} — ${q.n} (${q.pct}%). ${q.impact}.` });
  }
  if (quality.some(x => x.key === 'quickTravel' && x.pct >= 5)) recs.push({ priority: 'متوسطة', action: 'توعية الفرق بتسجيل الوصول والمباشرة لحظة حدوثها، ومراجعة المهام التي سُجل فيها الوصول بعد التحرك بثوانٍ', owner: 'مشرف القطاع', impact: 'دقة قياس زمن الوصول' });
  if (quality.some(x => (x.key === 'noArrival' || x.key === 'noContact') && x.pct >= 5)) recs.push({ priority: 'متوسطة', action: 'إلزام تعبئة توقيتات الوصول والمباشرة قبل إغلاق المهمة في نظام الترحيل', owner: 'التحكم العملياتي / الدعم التقني', impact: 'اكتمال المؤشرات' });
  return { items: out, recommendations: recs, note: 'الملاحظات مولّدة آليًا من البيانات وتبقى تفسيرات مرجّحة تحتاج تأكيدًا ميدانيًا. أي إجراء على التوزيع أو التغطية قرار بشري مخوّل.' };
}
