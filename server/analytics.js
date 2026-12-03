// تجميع المؤشرات للعرض: المؤشر العام، القطاع، المركز، الفرقة، الترتيب، والمقارنة العادلة.
import { store } from './store.js';
import { STAGES, allStageStats, stageStats, trend, dailySeries, buildFairBaseline, fairIndex, periodRange, shiftOf } from './kpi.js';

export function correctionsMap() {
  const m = new Map();
  for (const c of store.data.corrections) { if (!m.has(c.incidentId)) m.set(c.incidentId, []); m.get(c.incidentId).push(c); }
  return m;
}

export function filterIncidents(list, { from, to, shift, sectorId, centerId, teamId, type, priority }) {
  const f = from?.getTime(), t = to?.getTime();
  return list.filter(i => {
    const r = new Date(i.times.received_at).getTime();
    if (f && r < f) return false;
    if (t && r >= t) return false;
    if (shift && shiftOf(i.times.received_at) !== shift) return false;
    if (sectorId && i.sectorId !== sectorId) return false;
    if (centerId && i.centerId !== centerId) return false;
    if (teamId && i.teamId !== teamId) return false;
    if (type && i.type !== type) return false;
    if (priority && i.priority !== priority) return false;
    return true;
  });
}

const KEY_STAGES = ['response', 'departure', 'travel', 'handover', 'turnaround'];

// ملخص مجموعة: الحجم + إحصاءات المراحل + الاتجاه
export function summarize(cur, ref, settings, corr, stageKeys = STAGES.map(s => s.key)) {
  const stats = {}, trends = {};
  for (const k of stageKeys) {
    const a = stageStats(cur, k, settings, corr), b = stageStats(ref, k, settings, corr);
    stats[k] = a;
    trends[k] = {
      mean: trend(a.mean, b.mean, 'time', settings),
      p90: trend(a.p90, b.p90, 'time', settings),
      compliance: trend(a.compliance, b.compliance, 'compliance', settings),
      score: trend(a.score, b.score, 'score', settings),
      refMean: b.mean, refCompliance: b.compliance, refScore: b.score,
    };
  }
  return {
    volume: cur.length,
    volumeTrend: trend(cur.length, ref.length, 'volume', settings),
    refVolume: ref.length,
    stats, trends,
    breaches: Object.values(stats).reduce((a, s) => a + (s.stage === 'response' ? s.breaches : 0), 0),
  };
}

export function parseFilters(q) {
  const p = periodRange(q);
  return { ...p, shift: q.shift || '', sectorId: q.sectorId || '', centerId: q.centerId || '', teamId: q.teamId || '', type: q.type || '', priority: q.priority || '', stage: STAGES.some(s => s.key === q.stage) ? q.stage : 'response' };
}

export function overview(q, viewer) {
  const settings = store.settings, corr = correctionsMap();
  const F = parseFilters(q);
  const base = { shift: F.shift, centerId: F.centerId, teamId: F.teamId, type: F.type, priority: F.priority };
  const all = store.data.incidents;
  const sectors = store.data.sectors.filter(s => !F.sectorId || s.id === F.sectorId).map(s => {
    const cur = filterIncidents(all, { ...base, from: F.from, to: F.to, sectorId: s.id });
    const ref = filterIncidents(all, { ...base, from: F.refFrom, to: F.refTo, sectorId: s.id });
    return { id: s.id, name: s.name, ...summarize(cur, ref, settings, corr, KEY_STAGES.includes(F.stage) ? KEY_STAGES : [...KEY_STAGES, F.stage]) };
  });
  const curAll = filterIncidents(all, { ...base, from: F.from, to: F.to, sectorId: F.sectorId });
  const refAll = filterIncidents(all, { ...base, from: F.refFrom, to: F.refTo, sectorId: F.sectorId });
  const total = summarize(curAll, refAll, settings, corr, [F.stage]);
  const rankings = teamRankings(curAll, refAll, settings, corr, F, viewer);
  return {
    period: { from: F.from, to: F.to, refFrom: F.refFrom, refTo: F.refTo }, filters: F,
    sectors, total, rankings, settingsStatus: settings.approvalStatus,
  };
}

export function teamRankings(cur, ref, settings, corr, F, viewer) {
  const teams = store.data.teams.filter(t => (!F.sectorId || t.sectorId === F.sectorId) && (!F.centerId || t.centerId === F.centerId));
  const baseline = buildFairBaseline(cur, settings, corr);
  const minN = settings.ranking.minIncidents ?? 0;
  const byTeam = new Map(teams.map(t => [t.id, []]));
  for (const i of cur) byTeam.get(i.teamId)?.push(i);
  const refByTeam = new Map(teams.map(t => [t.id, 0]));
  for (const i of ref) if (refByTeam.has(i.teamId)) refByTeam.set(i.teamId, refByTeam.get(i.teamId) + 1);
  const rows = teams.map(t => {
    const list = byTeam.get(t.id) || [];
    const m = {};
    for (const k of KEY_STAGES) {
      const st = stageStats(list, k, settings, corr);
      const fair = fairIndex(list, k, baseline, settings, corr);
      m[k] = { mean: st.mean, compliance: st.compliance, score: st.score, fair: fair.index, coverage: fair.coverage, factors: fair.factors, n: st.n };
    }
    return { teamId: t.id, name: t.name, sectorId: t.sectorId, centerId: t.centerId, volume: list.length, volumeTrend: trend(list.length, refByTeam.get(t.id), 'volume', settings), metrics: m, eligible: list.length >= minN };
  });
  // سياسة إظهار أسماء الفرق الأخرى للمسعفين
  const anonymize = viewer && viewer.role === 'paramedic' && settings.ranking.peerVisibility === 'anonymized';
  const label = (r, idx) => anonymize && r.teamId !== viewer.teamId ? { ...r, name: `فرقة #${idx + 1}`, teamId: null, centerId: null } : r;
  const volume = [...rows].sort((a, b) => b.volume - a.volume).map(label);
  const best = {};
  for (const k of KEY_STAGES) {
    best[k] = rows.filter(r => r.eligible && (r.metrics[k].fair != null || r.metrics[k].compliance != null))
      .sort((a, b) => (b.metrics[k].fair ?? 0) - (a.metrics[k].fair ?? 0) || (b.metrics[k].compliance ?? 0) - (a.metrics[k].compliance ?? 0))
      .slice(0, 10).map(label);
  }
  return { volume: volume.slice(0, 15), best, minIncidents: minN, fairnessFactors: settings.fairness, anonymized: anonymize };
}

export function sectorDetail(sectorId, q) {
  const settings = store.settings, corr = correctionsMap();
  const F = parseFilters(q);
  const base = { shift: F.shift, type: F.type, priority: F.priority, sectorId };
  const all = store.data.incidents;
  const cur = filterIncidents(all, { ...base, from: F.from, to: F.to }), ref = filterIncidents(all, { ...base, from: F.refFrom, to: F.refTo });
  const centers = store.data.centers.filter(c => c.sectorId === sectorId).map(c => {
    const a = cur.filter(i => i.centerId === c.id), b = ref.filter(i => i.centerId === c.id);
    return { id: c.id, name: c.name, teams: store.data.teams.filter(t => t.centerId === c.id).length, ...summarize(a, b, settings, corr, KEY_STAGES) };
  });
  return { period: F, summary: summarize(cur, ref, settings, corr), centers, delayReasons: reasonBreakdown(cur) };
}

export function centerDetail(centerId, q) {
  const settings = store.settings, corr = correctionsMap();
  const F = parseFilters(q);
  const center = store.data.centers.find(c => c.id === centerId);
  const base = { shift: F.shift, type: F.type, priority: F.priority, centerId };
  const all = store.data.incidents;
  const cur = filterIncidents(all, { ...base, from: F.from, to: F.to }), ref = filterIncidents(all, { ...base, from: F.refFrom, to: F.refTo });
  const sectorCur = filterIncidents(all, { shift: F.shift, sectorId: center.sectorId, from: F.from, to: F.to });
  const teams = store.data.teams.filter(t => t.centerId === centerId).map(t => {
    const a = cur.filter(i => i.teamId === t.id), b = ref.filter(i => i.teamId === t.id);
    return { id: t.id, name: t.name, status: t.status, ...summarize(a, b, settings, corr, KEY_STAGES) };
  });
  return { period: F, summary: summarize(cur, ref, settings, corr), sectorStats: allStageStats(sectorCur, settings, corr), teams, delayReasons: reasonBreakdown(cur) };
}

export function teamDetail(teamId, q) {
  const settings = store.settings, corr = correctionsMap();
  const F = parseFilters(q);
  const team = store.data.teams.find(t => t.id === teamId);
  const all = store.data.incidents;
  const base = { shift: F.shift, type: F.type, priority: F.priority };
  const cur = filterIncidents(all, { ...base, teamId, from: F.from, to: F.to });
  const ref = filterIncidents(all, { ...base, teamId, from: F.refFrom, to: F.refTo });
  const sectorCur = filterIncidents(all, { ...base, sectorId: team.sectorId, from: F.from, to: F.to });
  const baseline = buildFairBaseline(sectorCur, settings, corr);
  const fair = Object.fromEntries(STAGES.map(s => [s.key, fairIndex(cur, s.key, baseline, settings, corr)]));
  const sectorStats = allStageStats(sectorCur, settings, corr);
  const series = {
    team: dailySeries(cur, F.stage, F.from, F.to, settings, corr),
    sector: dailySeries(sectorCur, F.stage, F.from, F.to, settings, corr),
    teamPrevAvg: stageStats(ref, F.stage, settings, corr).mean,
    sectorAvg: sectorStats[F.stage].mean,
    stage: F.stage,
  };
  return { period: F, summary: summarize(cur, ref, settings, corr), sectorStats, fair, series, delayReasons: reasonBreakdown(cur), recent: cur.slice(-40).reverse() };
}

function reasonBreakdown(list) {
  const out = {};
  for (const i of list) for (const r of i.delayReasons || []) out[r.reason] = (out[r.reason] || 0) + 1;
  return out;
}

export function kpiCsv(q) {
  const settings = store.settings, corr = correctionsMap();
  const F = parseFilters(q);
  const cur = filterIncidents(store.data.incidents, { from: F.from, to: F.to, sectorId: F.sectorId, shift: F.shift });
  const lines = [['sector', 'center', 'team', 'incidents', ...KEY_STAGES.flatMap(k => [`${k}_mean_min`, `${k}_p90_min`, `${k}_compliance_pct`])].join(',')];
  for (const t of store.data.teams.filter(t => !F.sectorId || t.sectorId === F.sectorId)) {
    const list = cur.filter(i => i.teamId === t.id);
    const vals = KEY_STAGES.flatMap(k => { const s = stageStats(list, k, settings, corr); return [s.mean ?? '', s.p90 ?? '', s.compliance ?? '']; });
    lines.push([t.sectorId, t.centerId, t.code, list.length, ...vals].join(','));
  }
  return '﻿' + lines.join('\n') + '\n';
}
