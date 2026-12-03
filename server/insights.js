// تحليل المشاكل المتكررة من ملاحظات البلاغات المرمّزة ونصوصها — للمشرفين والمدراء فقط.
// المخرجات مجمّعة: لا مراجع بلاغات ولا بيانات مرضى. النصوص المعروضة أمثلة قصيرة حُذفت منها الأرقام عند الرفع.
import { store } from './store.js';
import { ROLES } from './rbac.js';
import { targetFor, incStageDuration, trend, stageStats, codeIndex } from './kpi.js';
import { correctionsMap, filterIncidents, parseFilters } from './analytics.js';

const AR_STOP = new Set(['في', 'من', 'على', 'الى', 'إلى', 'عن', 'مع', 'بعد', 'قبل', 'عند', 'تم', 'او', 'أو', 'ثم', 'كان', 'كانت', 'هذا', 'هذه', 'ذلك', 'التي', 'الذي', 'لا', 'لم', 'لن', 'قد', 'كل', 'غير', 'بسبب', 'اكثر', 'أكثر', 'وقت', 'الى', 'حتى', 'بين', 'فقط', 'جدا', 'جداً', 'يوجد', 'وجود', 'عدم', 'رقم']);
const norm = w => w.replace(/[ً-ْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة\b/g, 'ه').replace(/^و(?=ال)/, '');

function phrases(text) {
  const words = String(text).replace(/\[رقم محذوف\]/g, ' ').split(/[^؀-ۿa-zA-Z]+/).map(norm).filter(w => w.length >= 3 && !AR_STOP.has(w));
  const out = new Set();
  for (let i = 0; i < words.length - 1; i++) out.add(words[i] + ' ' + words[i + 1]);
  return out;
}

// تكرار لافت: أعلى من ضعف معدل النظراء وأعلى من المتوقع بالصدفة (المعدل + 3 انحرافات بتوزيع بواسون)
const notable = (n, avg) => n >= avg * 2 && n >= avg + 3 * Math.sqrt(Math.max(avg, 0.5)) + 1;
const round1 = v => v == null ? null : Math.round(v * 10) / 10;

function responseInfo(inc, settings, corr) {
  const d = incStageDuration(inc, 'response', corr), tg = targetFor(settings, inc, 'response');
  return { d, tg, breach: d != null && tg != null && d > tg, excess: d != null && tg != null && d > tg ? d - tg : 0 };
}

export function recurringProblems(q, viewer) {
  const settings = store.settings, corr = correctionsMap();
  const F = parseFilters(q);
  const sectorId = ROLES[viewer.role]?.scope === 'sector' ? viewer.sectorId : (q.sectorId || '');
  const base = { sectorId, centerId: q.centerId || '' };
  const all = store.data.incidents;
  const cur = filterIncidents(all, { ...base, from: F.from, to: F.to });
  const ref = filterIncidents(all, { ...base, from: F.refFrom, to: F.refTo });
  const threshold = Math.max(2, Number(settings.insights?.repeatThreshold) || 3);
  const noteCat = new Map((settings.noteCodes || []).map(c => [c.code, c]));
  const name = (col, id) => store.data[col].find(x => x.id === id)?.name || id;

  // 1) حسب ترميز الملاحظة
  const byCode = new Map();
  const refCount = new Map();
  for (const i of ref) for (const c of i.noteCodes || []) refCount.set(c, (refCount.get(c) || 0) + 1);
  let withNotes = 0;
  for (const i of cur) {
    const cs = i.noteCodes || [];
    if (cs.length || i.noteText) withNotes++;
    if (!cs.length) continue;
    const ri = responseInfo(i, settings, corr);
    for (const c of cs) {
      if (!byCode.has(c)) byCode.set(c, { code: c, n: 0, breaches: 0, excess: 0, teams: new Map(), centers: new Map(), sectors: new Map(), incCodes: new Map(), hours: new Array(24).fill(0) });
      const g = byCode.get(c);
      g.n++; if (ri.breach) { g.breaches++; g.excess += ri.excess; }
      g.teams.set(i.teamId, (g.teams.get(i.teamId) || 0) + 1);
      g.centers.set(i.centerId, (g.centers.get(i.centerId) || 0) + 1);
      g.sectors.set(i.sectorId, (g.sectors.get(i.sectorId) || 0) + 1);
      if (i.incidentCode) g.incCodes.set(i.incidentCode, (g.incCodes.get(i.incidentCode) || 0) + 1);
      g.hours[new Date(i.times.received_at).getHours()]++;
    }
  }
  const top = (m, k = 3, col) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, k).map(([id, n]) => ({ id, n, name: col ? name(col, id) : id }));
  const peakHours = h => { const idx = h.map((n, i) => [i, n]).sort((a, b) => b[1] - a[1]).slice(0, 3).filter(x => x[1] > 0).map(x => x[0]).sort((a, b) => a - b); return idx; };
  const codes = [...byCode.values()].map(g => {
    const cat = noteCat.get(g.code) || {};
    return {
      code: g.code, label: cat.label || 'ترميز غير معرّف في الكتالوج', stage: cat.stage || null, owner: cat.owner || null,
      n: g.n, share: cur.length ? round1(g.n / cur.length * 100) : null,
      breachRate: round1(g.breaches / g.n * 100), avgExcess: g.breaches ? round1(g.excess / g.breaches) : null,
      trend: trend(g.n, F.refIncomplete ? null : (refCount.get(g.code) || 0), 'volume', settings),
      topTeams: top(g.teams, 3, 'teams'), topCenters: top(g.centers, 3, 'centers'), sectors: top(g.sectors, 4, 'sectors'),
      topIncidentCodes: top(g.incCodes, 3).map(x => ({ ...x, name: codeIndex(settings).get(x.id)?.label || x.id })),
      peakHours: peakHours(g.hours),
    };
  }).sort((a, b) => b.n - a.n);

  // 2) مشاكل متكررة لفرقة أو مركز بعينه (نفس الترميز ≥ الحد)
  const repeated = [];
  for (const g of byCode.values()) {
    const cat = noteCat.get(g.code) || {};
    // تُبرز الفرقة/المركز إذا تجاوز تكرارها الحد وكان أعلى بوضوح من متوسط نظرائها
    const avgTeam = g.n / Math.max(1, store.data.teams.filter(t => !sectorId || t.sectorId === sectorId).length);
    for (const [teamId, n] of g.teams) if (n >= threshold && notable(n, avgTeam)) {
      const t = store.data.teams.find(x => x.id === teamId);
      repeated.push({ level: 'team', id: teamId, name: t?.name || teamId, centerName: name('centers', t?.centerId), sectorId: t?.sectorId, code: g.code, label: cat.label || g.code, owner: cat.owner || null, n, ratio: round1(n / Math.max(0.1, avgTeam)) });
    }
    const avgCenter = g.n / Math.max(1, store.data.centers.filter(c => !sectorId || c.sectorId === sectorId).length);
    for (const [centerId, n] of g.centers) if (n >= threshold && notable(n, avgCenter)) {
      const c = store.data.centers.find(x => x.id === centerId);
      repeated.push({ level: 'center', id: centerId, name: c?.name || centerId, sectorId: c?.sectorId, code: g.code, label: cat.label || g.code, owner: cat.owner || null, n, ratio: round1(n / Math.max(0.1, avgCenter)) });
    }
  }
  repeated.sort((a, b) => b.ratio - a.ratio || b.n - a.n);

  // 3) العبارات المتكررة في نصوص الملاحظات
  const ph = new Map(), refPh = new Map();
  for (const i of ref) if (i.noteText) for (const p of phrases(i.noteText)) refPh.set(p, (refPh.get(p) || 0) + 1);
  for (const i of cur) {
    if (!i.noteText) continue;
    for (const p of phrases(i.noteText)) {
      if (!ph.has(p)) ph.set(p, { phrase: p, n: 0, teams: new Set(), example: i.noteText, codes: new Map() });
      const g = ph.get(p); g.n++; g.teams.add(i.teamId);
      for (const c of i.noteCodes || []) g.codes.set(c, (g.codes.get(c) || 0) + 1);
    }
  }
  // دمج العبارات المتداخلة من النص نفسه: نُبقي الأعلى تكرارًا لكل مثال
  const seenEx = new Set();
  const textPhrases = [...ph.values()].filter(g => g.n >= threshold).sort((a, b) => b.n - a.n)
    .filter(g => { if (seenEx.has(g.example)) return false; seenEx.add(g.example); return true; }).slice(0, 15)
    .map(g => ({ phrase: g.phrase, n: g.n, teams: g.teams.size, example: g.example.slice(0, 140), code: top(g.codes, 1)[0]?.id || null, trend: trend(g.n, F.refIncomplete ? null : (refPh.get(g.phrase) || 0), 'volume', settings) }));

  // 4) ترميزات البلاغ الأقل التزامًا بمستهدفها
  const byInc = new Map();
  let uncoded = 0;
  for (const i of cur) { if (!i.incidentCode) { uncoded++; continue; } if (!byInc.has(i.incidentCode)) byInc.set(i.incidentCode, []); byInc.get(i.incidentCode).push(i); }
  const incidentCodes = [...byInc.entries()].map(([code, list]) => {
    const cat = codeIndex(settings).get(code);
    const st = stageStats(list, 'response', settings, corr);
    return { code, label: cat?.label || 'غير موجود في الكتالوج', priority: cat?.priority || null, target: cat?.targets?.response ?? null, n: list.length, compliance: st.compliance, mean: st.mean, p90: st.p90, inCatalog: !!cat };
  }).sort((a, b) => (a.compliance ?? 101) - (b.compliance ?? 101));

  return {
    period: { from: F.from, to: F.to, refFrom: F.refFrom, refTo: F.refTo, refIncomplete: !!F.refIncomplete },
    sectorId, threshold,
    summary: { incidents: cur.length, withNotes, withNotesPct: cur.length ? round1(withNotes / cur.length * 100) : null, coded: cur.length - uncoded, uncoded, topProblem: codes[0] ? { code: codes[0].code, label: codes[0].label, n: codes[0].n } : null, catalogReady: (settings.noteCodes || []).length > 0 && (settings.incidentCodes || []).length > 0 },
    codes, repeated: repeated.slice(0, 30), textPhrases, incidentCodes,
  };
}
