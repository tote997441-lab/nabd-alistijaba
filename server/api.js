// واجهات API. كل مسار يتحقق من الصلاحية ونطاق السجل على الخادم، وتُصفّى الحقول قبل الإرسال.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { store } from './store.js';
import { config } from './config.js';
import { ROLES, PERMISSIONS, can, assertCan, inScope, scopeLabel, locationFor, effectivePermissions, ForbiddenError } from './rbac.js';
import { login, logout, hashPassword, revokeUserSessions } from './auth.js';
import { EVENTS, STAGES, STAGE_BY_KEY, effectiveTimes, stageDuration, targetFor, SHIFTS } from './kpi.js';
import { overview, competition, sectorDetail, centerDetail, teamDetail, correctionsMap, kpiCsv } from './analytics.js';
import { forecastSector, LEVEL_LABELS, levelRank, ForecastProvider, slimForecast } from './forecast.js';
import { parseFile, validateRows, templateCsv, TEMPLATE_COLUMNS } from './importer.js';
import { isDispatchExport, convertDispatchExport } from './dispatch-export.js';
import { STAGE_KEYS } from './settings.js';
import { recurringProblems } from './insights.js';
import { executiveReport } from './report.js';

export class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = msg => new HttpError(400, msg);
const notFound = () => new HttpError(404, 'غير موجود');
const del = () => store.data.delegations;
const P = (u, p) => can(u, p, del());
const need = (u, p) => assertCan(u, p, del());
const scoped = (u, rec, perm) => inScope(u, rec, del(), perm);
const needScope = (u, rec, perm) => { if (!rec || !scoped(u, rec, perm)) throw new ForbiddenError('السجل خارج نطاق صلاحيتك'); };
const nowIso = () => new Date().toISOString();
const str = (v, max = 2000) => String(v ?? '').trim().slice(0, max);

const routes = [];
const r = (method, path, handler) => {
  const keys = [];
  const re = new RegExp('^' + path.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, handler });
};
export function match(method, pathname) {
  for (const rt of routes) {
    if (rt.method !== method) continue;
    const m = pathname.match(rt.re);
    if (m) return { handler: rt.handler, params: Object.fromEntries(rt.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])) };
  }
  return null;
}

const userName = id => store.data.users.find(u => u.id === id)?.displayName || id;
const usersWhere = fn => store.data.users.filter(u => u.active && fn(u)).map(u => u.id);
const teamMembers = teamId => usersWhere(u => u.teamId === teamId);
const sectorSupervisors = sectorId => usersWhere(u => u.role === 'sector_supervisor' && u.sectorId === sectorId);

// ================= عام / مصادقة =================
r('GET', '/api/meta', () => ({
  appName: 'نبض الاستجابة', mode: config.mode, isDemo: config.isDemo,
  demoAccounts: config.isDemo ? store.data.users.filter(u => u.demo).map(u => ({ username: u.username, role: u.role, roleLabel: ROLES[u.role].label, displayName: u.displayName })) : [],
  demoPassword: config.isDemo ? 'Demo@2026' : undefined,
}));

r('POST', '/api/auth/login', ({ body, ip, setSession }) => {
  const res = login(str(body.username, 100), String(body.password || ''), ip);
  if (res.error) throw new HttpError(res.status, res.error);
  setSession(res.token);
  return { ok: true };
});
r('POST', '/api/auth/logout', ({ user, token, clearSession, ip }) => { if (user) store.audit(user, 'auth.logout', user.id, {}, ip); logout(token); clearSession(); return { ok: true }; });

r('GET', '/api/me', ({ user }) => ({
  id: user.id, username: user.username, displayName: user.displayName, role: user.role, roleLabel: ROLES[user.role].label,
  sectorId: user.sectorId || null, centerId: user.centerId || null, teamId: user.teamId || null, department: user.department || null,
  scopeLabel: scopeLabel(user, store.structure()), scope: ROLES[user.role].scope,
  permissions: [...effectivePermissions(user, del())],
  sessionIdleMinutes: store.settings.policy.sessionIdleMinutes, demo: !!user.demo,
}));

r('GET', '/api/structure', () => ({
  sectors: store.data.sectors.map(s => ({ id: s.id, name: s.name, code: s.code })),
  centers: store.data.centers.map(c => ({ id: c.id, name: c.name, code: c.code, sectorId: c.sectorId, location: c.location || null })),
  teams: store.data.teams.map(t => ({ id: t.id, name: t.name, code: t.code, sectorId: t.sectorId, centerId: t.centerId, unit: t.unit })),
  events: EVENTS, stages: STAGES, shifts: SHIFTS,
  delayReasons: store.settings.delayReasons, incidentTypes: store.settings.incidentTypes, priorities: store.settings.priorities,
  maintenanceDepartments: store.settings.maintenanceDepartments, levelLabels: LEVEL_LABELS,
}));

// إعدادات مقروءة للجميع (المستهدفات تُعرض لتفسير المؤشرات)، والكاملة لأصحاب الصلاحية
r('GET', '/api/settings', ({ user }) => {
  const s = store.settings;
  const pub = { approvalStatus: s.approvalStatus, approvedAt: s.approvedAt, targets: s.targets, trend: s.trend, compositeWeights: s.compositeWeights, ranking: s.ranking, fairness: s.fairness };
  if (P(user, 'settings.targets') || P(user, 'settings.policy')) return { ...s, approvedByName: s.approvedBy ? userName(s.approvedBy) : null };
  return pub;
});

// ================= المؤشرات =================
r('GET', '/api/dashboard/overview', ({ user, query }) => { need(user, 'dashboard.public'); return overview(query, user); });
// تحليل المشاكل المتكررة — للمشرفين والتحكم العملياتي والمدراء فقط
r('GET', '/api/reports/executive', ({ user, query }) => {
  need(user, 'reports.executive');
  if (ROLES[user.role].scope === 'sector' && query.sectorId && query.sectorId !== user.sectorId) throw new ForbiddenError();
  return executiveReport(query, user);
});
r('GET', '/api/insights/recurring', ({ user, query }) => {
  need(user, 'insights.view');
  if (ROLES[user.role]?.scope === 'sector' && query.sectorId && query.sectorId !== user.sectorId) throw new ForbiddenError('خارج نطاق قطاعك');
  return recurringProblems(query, user);
});
// كتالوج ترميز البلاغات والملاحظات
r('GET', '/api/settings/codes', ({ user }) => {
  if (!['insights.view', 'settings.targets', 'data.import'].some(p => P(user, p))) throw new ForbiddenError();
  const s = store.settings;
  return { incidentCodes: s.incidentCodes || [], noteCodes: s.noteCodes || [], insights: s.insights, meta: s.codesMeta, canEdit: P(user, 'settings.targets'),
    stages: STAGES.map(x => ({ key: x.key, label: x.label })), types: s.incidentTypes, delayReasons: s.delayReasons, demo: config.isDemo };
});
r('PUT', '/api/settings/codes', ({ user, body, ip }) => {
  need(user, 'settings.targets');
  const reason = str(body.reason, 300); if (!reason) throw bad('سبب التعديل مطلوب (يُحفظ في سجل التدقيق)');
  const s = store.settings, seen = new Set();
  const codeRe = /^[A-Za-z0-9._-]{1,20}$/;
  const incidentCodes = (Array.isArray(body.incidentCodes) ? body.incidentCodes : s.incidentCodes || []).slice(0, 2000).map(c => {
    const code = String(c.code || '').trim().toUpperCase(); if (!codeRe.test(code)) throw bad(`ترميز غير صالح: ${c.code}`);
    if (seen.has('I' + code)) throw bad(`ترميز مكرر: ${code}`); seen.add('I' + code);
    if (c.priority && !['P1', 'P2', 'P3'].includes(c.priority)) throw bad(`أولوية غير صالحة للترميز ${code}`);
    const targets = {};
    for (const k of STAGE_KEYS) { const v = num(c.targets?.[k], { min: 0.5, max: 600 }); if (v != null) targets[k] = v; }
    return { code, label: str(c.label, 120) || code, type: s.incidentTypes.some(t => t.key === c.type) ? c.type : null, priority: c.priority || null, targets, active: c.active !== false };
  });
  const noteCodes = (Array.isArray(body.noteCodes) ? body.noteCodes : s.noteCodes || []).slice(0, 500).map(c => {
    const code = String(c.code || '').trim().toUpperCase(); if (!codeRe.test(code)) throw bad(`ترميز ملاحظة غير صالح: ${c.code}`);
    if (seen.has('N' + code)) throw bad(`ترميز ملاحظة مكرر: ${code}`); seen.add('N' + code);
    return { code, label: str(c.label, 120) || code, stage: STAGE_KEYS.includes(c.stage) ? c.stage : null, owner: str(c.owner, 120) || null,
      reason: s.delayReasons.some(r => r.key === c.reason) ? c.reason : 'other', active: c.active !== false };
  });
  const before = { incidentCodes: s.incidentCodes?.length || 0, noteCodes: s.noteCodes?.length || 0 };
  s.incidentCodes = incidentCodes; s.noteCodes = noteCodes; // مصفوفات جديدة: يُعاد بناء فهرس الترميز تلقائيًا
  if (body.repeatThreshold != null) { const t = num(body.repeatThreshold, { min: 2, max: 100 }); if (t == null) throw bad('حد التكرار بين 2 و100'); s.insights = { ...(s.insights || {}), repeatThreshold: t }; }
  s.codesMeta = { by: user.id, byRole: user.role, at: nowIso(), reason };
  store.audit(user, 'settings.codes.update', 'codes', { before, after: { incidentCodes: incidentCodes.length, noteCodes: noteCodes.length }, reason }, ip);
  store.save();
  return { ok: true, incidentCodes: incidentCodes.length, noteCodes: noteCodes.length };
});
r('GET', '/api/dashboard/competition', ({ user, query }) => { need(user, 'dashboard.public'); return competition(query, user); });

r('GET', '/api/sectors/:id', ({ user, params, query }) => {
  need(user, 'team.view');
  const s = store.data.sectors.find(x => x.id === params.id); if (!s) throw notFound();
  needScope(user, { sectorId: s.id }, 'team.view');
  return { sector: s, ...sectorDetail(s.id, query) };
});
r('GET', '/api/centers/:id', ({ user, params, query }) => {
  need(user, 'team.view');
  const c = store.data.centers.find(x => x.id === params.id); if (!c) throw notFound();
  needScope(user, { sectorId: c.sectorId, centerId: c.id }, 'team.view');
  return { center: c, ...centerDetail(c.id, query) };
});
r('GET', '/api/teams/:id', ({ user, params, query }) => {
  need(user, 'team.view');
  const t = store.data.teams.find(x => x.id === params.id); if (!t) throw notFound();
  needScope(user, { sectorId: t.sectorId, centerId: t.centerId, teamId: t.id }, 'team.view');
  const d = teamDetail(t.id, query);
  const corr = correctionsMap();
  return {
    team: { id: t.id, name: t.name, code: t.code, sectorId: t.sectorId, centerId: t.centerId, status: t.status, unit: t.unit },
    ...d,
    recent: P(user, 'incident.view') ? d.recent.map(i => sanitizeIncident(i, user, corr)) : [],
    delayNotes: P(user, 'delay.view') ? store.data.delayNotes.filter(n => n.teamId === t.id).slice(-20).reverse().map(n => sanitizeNote(n)) : [],
    // ملاحظات المشرف الخاصة لا تُرسل إطلاقًا لمن لا يملك صلاحيتها (بما في ذلك الفرقة نفسها)
    privateNotes: P(user, 'teamnote.view') ? store.data.teamNotes.filter(n => n.teamId === t.id).reverse().map(n => ({ ...n, byName: userName(n.by) })) : undefined,
  };
});

r('GET', '/api/export/kpi.csv', ({ user, query, ip }) => {
  need(user, 'export.kpi');
  if (!store.settings.policy.exportRoles.includes(user.role)) throw new ForbiddenError('التصدير غير مسموح لدورك وفق سياسة الجهة');
  if (user.role === 'sector_supervisor') query.sectorId = user.sectorId;
  store.audit(user, 'export.kpi', query.sectorId || 'all', { days: query.days }, ip);
  return { __raw: kpiCsv(query), type: 'text/csv; charset=utf-8', filename: 'kpi-aggregate.csv' };
});

// ================= البلاغات =================
function sanitizeIncident(inc, user, corr) {
  const times = effectiveTimes(inc, corr);
  const out = {
    id: inc.id, ref: inc.ref, demo: !!inc.demo, sectorId: inc.sectorId, centerId: inc.centerId, teamId: inc.teamId,
    type: inc.type, priority: inc.priority, status: inc.status, times,
    corrected: corr.has(inc.id),
    distanceKm: inc.distanceKm, road: inc.road, hospitalWaitMin: inc.hospitalWaitMin, teamReadiness: inc.teamReadiness,
    delayReasons: inc.delayReasons, location: locationFor(user, inc.location, del()),
  };
  // المرجع غير المعرّف للمريض يُتاح فقط لمن يحتاجه لربط ملاحظات التأخير
  if (['paramedic', 'sector_supervisor'].includes(user.role)) out.patientRef = inc.patientRef;
  if (P(user, 'incident.location.exact')) out.hospitalName = inc.hospitalName;
  return out;
}

r('GET', '/api/incidents', ({ user, query }) => {
  need(user, 'incident.view');
  const corr = correctionsMap();
  const from = query.from ? new Date(query.from + 'T00:00:00').getTime() : Date.now() - Number(query.days || 7) * 86400000;
  const to = query.to ? new Date(query.to + 'T23:59:59').getTime() : Infinity;
  let list = store.data.incidents.filter(i => {
    const t = new Date(i.times.received_at).getTime();
    return t >= from && t <= to && scoped(user, i, 'incident.view')
      && (!query.sectorId || i.sectorId === query.sectorId) && (!query.centerId || i.centerId === query.centerId)
      && (!query.teamId || i.teamId === query.teamId) && (!query.status || i.status === query.status)
      && (!query.priority || i.priority === query.priority) && (!query.q || i.ref.includes(query.q));
  });
  const total = list.length;
  list = list.slice(-Math.min(Number(query.limit || 200), 500)).reverse();
  return { total, items: list.map(i => sanitizeIncident(i, user, corr)) };
});

r('GET', '/api/incidents/:id', ({ user, params }) => {
  need(user, 'incident.view');
  const inc = store.data.incidents.find(i => i.id === params.id); if (!inc) throw notFound();
  needScope(user, inc, 'incident.view');
  const corr = correctionsMap();
  const times = effectiveTimes(inc, corr);
  const stages = STAGES.map(s => {
    const d = stageDuration(times, s), tg = targetFor(store.settings, inc, s.key);
    return { key: s.key, label: s.label, duration: d == null ? null : Math.round(d * 10) / 10, target: tg, breach: d != null && tg != null && d > tg, reasons: inc.delayReasons.filter(x => x.stage === s.key).map(x => x.reason) };
  });
  return {
    incident: sanitizeIncident(inc, user, corr),
    originalTimes: inc.times,
    stages,
    corrections: (corr.get(inc.id) || []).map(c => ({ ...c, byName: userName(c.by) })),
    delayNotes: P(user, 'delay.view') ? store.data.delayNotes.filter(n => n.incidentId === inc.id).map(sanitizeNote) : [],
    canCorrect: P(user, 'incident.correct'),
  };
});

// تصحيح موثق: لا يُعدّل الأصل، بل يُضاف سجل تصحيح بسبب إلزامي ويُدقّق
r('POST', '/api/incidents/:id/corrections', ({ user, params, body, ip }) => {
  need(user, 'incident.correct');
  const inc = store.data.incidents.find(i => i.id === params.id); if (!inc) throw notFound();
  needScope(user, inc, 'incident.correct');
  const ev = EVENTS.find(e => e.key === body.event); if (!ev) throw bad('مرحلة غير صالحة');
  const reason = str(body.reason, 1000); if (reason.length < 10) throw bad('سبب التصحيح إلزامي (10 أحرف على الأقل)');
  const nv = new Date(body.newValue); if (isNaN(nv)) throw bad('توقيت غير صالح');
  const corr = correctionsMap();
  const before = effectiveTimes(inc, corr);
  const c = { id: store.nextId('COR'), incidentId: inc.id, event: ev.key, originalValue: inc.times[ev.key], previousEffective: before[ev.key], newValue: nv.toISOString(), reason, by: user.id, byRole: user.role, at: nowIso() };
  // تحقق التسلسل بعد التصحيح
  const after = { ...before, [ev.key]: c.newValue };
  let prev = null;
  for (const e of EVENTS) { const v = after[e.key]; if (!v || e.noSeq) continue; if (prev && new Date(v) < new Date(prev)) throw bad('التصحيح يجعل تسلسل المراحل غير منطقي'); prev = v; }
  store.data.corrections.push(c);
  if (inc.batchId) store.data.importBatches.find(b => b.id === inc.batchId)?.modifications.push({ at: c.at, by: user.id, correctionId: c.id, incidentRef: inc.ref, event: ev.key });
  store.audit(user, 'incident.correction', inc.id, { event: ev.key, from: before[ev.key], to: c.newValue, reason }, ip);
  return c;
});

// ================= ملاحظات التأخير =================
const NOTE_STATUSES = { new: 'جديدة', in_review: 'قيد المراجعة', resolved: 'تمت المعالجة', needs_followup: 'تحتاج متابعة' };
function sanitizeNote(n) {
  return { ...n, createdByName: userName(n.createdBy), createdByRoleLabel: ROLES[n.createdByRole]?.label, replies: n.replies.map(x => ({ ...x, byName: userName(x.by), byRoleLabel: ROLES[x.byRole]?.label })) };
}
r('GET', '/api/delay-notes', ({ user, query }) => {
  need(user, 'delay.view');
  const list = store.data.delayNotes.filter(n => scoped(user, n, 'delay.view')
    && (!query.status || n.status === query.status) && (!query.sectorId || n.sectorId === query.sectorId)
    && (!query.centerId || n.centerId === query.centerId) && (!query.teamId || n.teamId === query.teamId)
    && (!query.stage || n.stage === query.stage) && (!query.reason || n.reason === query.reason));
  const counts = {}; for (const n of list) counts[n.status] = (counts[n.status] || 0) + 1;
  return { statuses: NOTE_STATUSES, counts, items: list.slice().reverse().slice(0, 300).map(sanitizeNote), canReview: P(user, 'delay.review') };
});
r('POST', '/api/delay-notes', ({ user, body, ip }) => {
  need(user, 'delay.create');
  const inc = store.data.incidents.find(i => i.id === body.incidentId || i.ref === body.incidentRef);
  if (!inc) throw bad('البلاغ غير موجود');
  needScope(user, inc, 'delay.create');
  if (!STAGE_BY_KEY[body.stage]) throw bad('مرحلة غير صالحة');
  if (!store.settings.delayReasons.some(x => x.key === body.reason)) throw bad('سبب غير صالح');
  const text = str(body.text, 600); if (text.length < 5) throw bad('الشرح المختصر مطلوب');
  const note = { id: store.nextId('DLY'), demo: config.isDemo, incidentId: inc.id, incidentRef: inc.ref, patientRef: inc.patientRef,
    sectorId: inc.sectorId, centerId: inc.centerId, teamId: inc.teamId, stage: body.stage, reason: body.reason, text,
    createdAt: nowIso(), createdBy: user.id, createdByRole: user.role, status: 'new', replies: [], revisions: [] };
  store.data.delayNotes.push(note);
  if (!inc.delayReasons.some(x => x.stage === body.stage && x.reason === body.reason)) { inc.delayReasons.push({ stage: body.stage, reason: body.reason, noteId: note.id }); store.markDirty('incidents', inc.id); }
  store.notify(sectorSupervisors(inc.sectorId).filter(id => id !== user.id), { kind: 'delay_note', title: 'ملاحظة تأخير جديدة', body: `${inc.ref} — ${STAGE_BY_KEY[body.stage].label}`, link: `#/delays?id=${note.id}` });
  store.audit(user, 'delay.create', note.id, { incident: inc.id, stage: body.stage, reason: body.reason }, ip);
  return sanitizeNote(note);
});
r('PATCH', '/api/delay-notes/:id', ({ user, params, body, ip }) => {
  const n = store.data.delayNotes.find(x => x.id === params.id); if (!n) throw notFound();
  needScope(user, n, 'delay.view');
  const rev = { at: nowIso(), by: user.id, byRole: user.role, before: {} };
  if (body.status !== undefined) {
    need(user, 'delay.review');
    if (!NOTE_STATUSES[body.status]) throw bad('حالة غير صالحة');
    rev.before.status = n.status; n.status = body.status;
  }
  if (body.text !== undefined || body.reason !== undefined) {
    if (n.createdBy !== user.id) throw new ForbiddenError('يمكن لمسجل الملاحظة فقط تعديل نصها');
    if (body.text !== undefined) { rev.before.text = n.text; n.text = str(body.text, 600); }
    if (body.reason !== undefined) { if (!store.settings.delayReasons.some(x => x.key === body.reason)) throw bad('سبب غير صالح'); rev.before.reason = n.reason; n.reason = body.reason; }
  }
  if (!Object.keys(rev.before).length) throw bad('لا تغييرات');
  n.revisions.push(rev); // سجل التعديلات لا يُحذف
  store.audit(user, 'delay.update', n.id, rev.before, ip);
  store.save();
  return sanitizeNote(n);
});
r('POST', '/api/delay-notes/:id/replies', ({ user, params, body, ip }) => {
  need(user, 'delay.review');
  const n = store.data.delayNotes.find(x => x.id === params.id); if (!n) throw notFound();
  needScope(user, n, 'delay.review');
  const text = str(body.text, 1000); if (!text) throw bad('نص الرد مطلوب');
  const reply = { id: store.nextId('RPL'), at: nowIso(), by: user.id, byRole: user.role, text, action: str(body.action, 300) || null };
  n.replies.push(reply);
  if (body.status && NOTE_STATUSES[body.status] && body.status !== n.status) { n.revisions.push({ at: reply.at, by: user.id, byRole: user.role, before: { status: n.status } }); n.status = body.status; }
  store.notify(teamMembers(n.teamId).concat(n.createdBy).filter(id => id !== user.id), { kind: 'delay_reply', title: 'رد على ملاحظة تأخير', body: `${n.incidentRef}: ${text.slice(0, 80)}`, link: `#/delays?id=${n.id}` });
  store.audit(user, 'delay.reply', n.id, { status: n.status }, ip);
  return sanitizeNote(n);
});

// ================= ملاحظات المشرف الخاصة / التشغيلية / الإدارية / التكليفات =================
r('GET', '/api/team-notes', ({ user, query }) => {
  need(user, 'teamnote.view');
  return store.data.teamNotes.filter(n => scoped(user, n, 'teamnote.view') && (!query.teamId || n.teamId === query.teamId)).slice().reverse().map(n => ({ ...n, byName: userName(n.by) }));
});
r('POST', '/api/team-notes', ({ user, body, ip }) => {
  need(user, 'teamnote.write');
  const t = store.data.teams.find(x => x.id === body.teamId); if (!t) throw bad('فرقة غير صالحة');
  needScope(user, { sectorId: t.sectorId, centerId: t.centerId, teamId: t.id }, 'teamnote.write');
  const text = str(body.text, 1000); if (!text) throw bad('النص مطلوب');
  const n = { id: store.nextId('TNT'), teamId: t.id, sectorId: t.sectorId, centerId: t.centerId, by: user.id, byRole: user.role, at: nowIso(), kind: ['guidance', 'commendation', 'concern'].includes(body.kind) ? body.kind : 'guidance', text };
  store.data.teamNotes.push(n);
  store.audit(user, 'teamnote.create', n.id, { teamId: t.id }, ip);
  return n;
});
r('GET', '/api/ops-notes', ({ user, query }) => {
  if (!P(user, 'alert.view') && !P(user, 'opsnote.write') && !P(user, 'adminnote.write')) throw new ForbiddenError();
  return store.data.opsNotes.filter(n => !n.sectorId || scoped(user, n, 'alert.view')).filter(n => !query.sectorId || n.sectorId === query.sectorId)
    .slice().reverse().map(n => ({ ...n, byName: userName(n.by), byRoleLabel: ROLES[n.byRole]?.label }));
});
r('POST', '/api/ops-notes', ({ user, body, ip }) => {
  const kind = body.kind === 'administrative' ? 'administrative' : 'operational';
  need(user, kind === 'administrative' ? 'adminnote.write' : 'opsnote.write');
  const text = str(body.text, 1000); if (!text) throw bad('النص مطلوب');
  const sectorId = store.data.sectors.some(s => s.id === body.sectorId) ? body.sectorId : null;
  const n = { id: store.nextId('OPS'), kind, sectorId, by: user.id, byRole: user.role, at: nowIso(), text };
  store.data.opsNotes.push(n);
  if (sectorId) store.notify(sectorSupervisors(sectorId), { kind: 'ops_note', title: kind === 'administrative' ? 'ملاحظة إدارية' : 'ملاحظة تشغيلية', body: text.slice(0, 100), link: '#/supervisor' });
  store.audit(user, 'note.' + kind, n.id, { sectorId }, ip);
  return n;
});
r('GET', '/api/followups', ({ user }) => {
  if (!P(user, 'followup.assign') && !P(user, 'followup.respond')) throw new ForbiddenError();
  return store.data.followups.filter(f => P(user, 'followup.assign') || scoped(user, f, 'followup.respond')).slice().reverse()
    .map(f => ({ ...f, byName: userName(f.by), overdue: f.status === 'open' && new Date(f.dueAt) < Date.now(), responses: f.responses.map(x => ({ ...x, byName: userName(x.by) })) }));
});
r('POST', '/api/followups', ({ user, body, ip }) => {
  need(user, 'followup.assign');
  if (!store.data.sectors.some(s => s.id === body.sectorId)) throw bad('قطاع غير صالح');
  const title = str(body.title, 200); if (!title) throw bad('العنوان مطلوب');
  const f = { id: store.nextId('FUP'), sectorId: body.sectorId, by: user.id, at: nowIso(), title, details: str(body.details, 2000), dueAt: body.dueAt ? new Date(body.dueAt).toISOString() : new Date(Date.now() + 3 * 86400000).toISOString(), status: 'open', responses: [], alertId: body.alertId || null };
  store.data.followups.push(f);
  store.notify(sectorSupervisors(f.sectorId), { kind: 'followup', title: 'تكليف بمتابعة إجراء', body: title, link: '#/supervisor' });
  store.audit(user, 'followup.assign', f.id, { sectorId: f.sectorId }, ip);
  return f;
});
r('POST', '/api/followups/:id/responses', ({ user, params, body, ip }) => {
  const f = store.data.followups.find(x => x.id === params.id); if (!f) throw notFound();
  if (!P(user, 'followup.assign')) { need(user, 'followup.respond'); needScope(user, f, 'followup.respond'); }
  const text = str(body.text, 1000); if (!text) throw bad('النص مطلوب');
  f.responses.push({ at: nowIso(), by: user.id, text });
  if (body.status === 'done' || body.status === 'open') f.status = body.status;
  store.notify([f.by].filter(id => id !== user.id), { kind: 'followup', title: 'رد على تكليف متابعة', body: f.title, link: '#/manager' });
  store.audit(user, 'followup.respond', f.id, { status: f.status }, ip);
  return f;
});

// ================= التنبؤ والتنبيهات =================
let fcCache = { at: 0, data: null };
export function computeForecasts(force = false) {
  if (!force && fcCache.data && Date.now() - fcCache.at < 5 * 60000) return fcCache.data;
  const out = {};
  for (const s of store.data.sectors) {
    const times = store.data.incidents.filter(i => i.sectorId === s.id).map(i => new Date(i.times.received_at).getTime());
    const activeTeams = store.data.teams.filter(t => t.sectorId === s.id && t.status !== 'off_duty').length;
    out[s.id] = forecastSector({ sectorId: s.id, incidentTimes: times, activeTeams, settings: store.settings });
  }
  fcCache = { at: Date.now(), data: out };
  return out;
}
export function invalidateForecasts() { fcCache = { at: 0, data: null }; }

// دورة التنبيه: تُنشئ تنبيهًا داخل التطبيق فقط (لا قنوات خارجية إلا باعتماد رسمي)
export function runAlertCycle() {
  const fs = store.settings.forecast;
  const fcs = computeForecasts(true);
  for (const [sectorId, f] of Object.entries(fcs)) {
    if (f.status !== 'ok' || !f.peak || fs.minConfidenceForAlert == null || f.confidence < fs.minConfidenceForAlert) continue;
    if (levelRank(f.level) < 1) continue;
    const open = store.data.alerts.find(a => a.sectorId === sectorId && a.status !== 'closed' && new Date(a.forecast.peak?.end) > Date.now());
    if (open && levelRank(open.level) >= levelRank(f.level)) continue;
    const recips = usersWhere(u => (u.role === 'sector_supervisor' && u.sectorId === sectorId) || u.role === 'operations_control');
    const at = nowIso();
    const a = { id: store.nextId('ALR'), demo: config.isDemo, sectorId, level: f.level, createdAt: at, forecast: slimForecast(f),
      recipients: recips.map(uid => ({ userId: uid, sentAt: at, receivedAt: null, viewedAt: null })), actions: [], escalations: [], status: 'open', outcome: null, supersedes: open?.id || null };
    if (open) { open.status = 'closed'; open.actions.push({ at, by: 'system', byRole: 'system', kind: 'superseded', text: `استُبدل بتنبيه أعلى مستوى ${a.id}` }); }
    store.data.alerts.push(a);
    store.notify(recips, { kind: 'alert', title: `تنبيه ذروة متوقعة — ${store.data.sectors.find(s => s.id === sectorId).name} (${LEVEL_LABELS[f.level]})`, body: f.recommendation.text, link: `#/forecast?alert=${a.id}` });
    store.audit(null, 'alert.sent', a.id, { sectorId, level: f.level, confidence: f.confidence, recipients: recips.length });
  }
  // تقييم النتيجة الفعلية بعد انتهاء نافذة التوقع
  for (const a of store.data.alerts) {
    if (a.outcome || !a.forecast.peak) continue;
    const ps = new Date(a.forecast.peak.start).getTime(), pe = new Date(a.forecast.peak.end).getTime();
    if (Date.now() < pe) continue;
    const actual = store.data.incidents.filter(i => i.sectorId === a.sectorId && (t => t >= ps && t < pe)(new Date(i.times.received_at).getTime())).length;
    const p = a.forecast.peak;
    a.outcome = { evaluatedAt: nowIso(), predicted: p.expectedTotal, low: p.expectedLow, high: p.expectedHigh, actual, errorPct: p.expectedTotal ? +(((actual - p.expectedTotal) / p.expectedTotal) * 100).toFixed(1) : null, withinInterval: actual >= p.expectedLow && actual <= p.expectedHigh };
    store.save();
  }
}

r('GET', '/api/forecast', ({ user }) => {
  need(user, 'forecast.view');
  const fcs = computeForecasts();
  const items = store.data.sectors.filter(s => scoped(user, { sectorId: s.id }, 'forecast.view')).map(s => ({ sector: { id: s.id, name: s.name }, ...fcs[s.id] }));
  return { model: ForecastProvider, items, settings: store.settings.forecast, levelLabels: LEVEL_LABELS };
});

function alertView(a, user) {
  const me = a.recipients.find(x => x.userId === user.id);
  return { ...a, sectorName: store.data.sectors.find(s => s.id === a.sectorId)?.name, levelLabel: LEVEL_LABELS[a.level], me: me || null,
    recipients: a.recipients.map(x => ({ ...x, name: userName(x.userId), role: ROLES[store.data.users.find(u => u.id === x.userId)?.role]?.label })),
    actions: a.actions.map(x => ({ ...x, byName: x.by === 'system' ? 'النظام' : userName(x.by) })),
    escalations: a.escalations.map(x => ({ ...x, byName: userName(x.by) })) };
}
r('GET', '/api/alerts', ({ user, query }) => {
  need(user, 'alert.view');
  const list = store.data.alerts.filter(a => scoped(user, a, 'alert.view') && (!query.status || a.status === query.status) && (!query.sectorId || a.sectorId === query.sectorId));
  let changed = false;
  for (const a of list) { const me = a.recipients.find(x => x.userId === user.id); if (me && !me.receivedAt) { me.receivedAt = nowIso(); changed = true; } }
  if (changed) store.save();
  const evaluated = list.filter(a => a.outcome);
  const accuracy = evaluated.length ? {
    count: evaluated.length,
    withinInterval: Math.round(evaluated.filter(a => a.outcome.withinInterval).length / evaluated.length * 100),
    meanAbsErrorPct: Math.round(evaluated.reduce((s, a) => s + Math.abs(a.outcome.errorPct || 0), 0) / evaluated.length),
  } : null;
  return { items: list.slice().reverse().map(a => alertView(a, user)), accuracy, canAck: P(user, 'alert.ack'), canEscalate: P(user, 'alert.escalate'), canAssign: P(user, 'followup.assign') };
});
r('POST', '/api/alerts/:id/view', ({ user, params, ip }) => {
  need(user, 'alert.view');
  const a = store.data.alerts.find(x => x.id === params.id); if (!a) throw notFound();
  needScope(user, a, 'alert.view');
  const me = a.recipients.find(x => x.userId === user.id);
  if (me && !me.viewedAt) { me.receivedAt ||= nowIso(); me.viewedAt = nowIso(); store.audit(user, 'alert.viewed', a.id, {}, ip); }
  return alertView(a, user);
});
r('POST', '/api/alerts/:id/actions', ({ user, params, body, ip }) => {
  need(user, 'alert.ack');
  const a = store.data.alerts.find(x => x.id === params.id); if (!a) throw notFound();
  needScope(user, a, 'alert.ack');
  const kind = ['ack', 'action', 'no_action'].includes(body.kind) ? body.kind : 'ack';
  const text = str(body.text, 1000);
  if (kind !== 'ack' && !text) throw bad('وصف الإجراء مطلوب');
  a.actions.push({ at: nowIso(), by: user.id, byRole: user.role, kind, text: text || 'تم الإقرار بالاطلاع' });
  const me = a.recipients.find(x => x.userId === user.id); if (me && !me.viewedAt) me.viewedAt = nowIso();
  if (body.close) a.status = 'closed'; else if (a.status === 'open') a.status = 'acknowledged';
  store.audit(user, 'alert.' + kind, a.id, { text }, ip);
  return alertView(a, user);
});
r('POST', '/api/alerts/:id/escalate', ({ user, params, body, ip }) => {
  need(user, 'alert.escalate');
  const a = store.data.alerts.find(x => x.id === params.id); if (!a) throw notFound();
  const text = str(body.text, 1000); if (!text) throw bad('سبب التصعيد مطلوب');
  a.escalations.push({ at: nowIso(), by: user.id, text, to: 'sectors_manager' });
  a.status = 'escalated';
  store.notify(usersWhere(u => u.role === 'sectors_manager'), { kind: 'alert', title: 'تصعيد تنبيه ذروة', body: text.slice(0, 100), link: `#/forecast?alert=${a.id}` });
  store.audit(user, 'alert.escalate', a.id, { text }, ip);
  return alertView(a, user);
});

// ================= الخريطة =================
const STATUS_LABELS = { new: 'جديد', en_route: 'الفرقة في الطريق', on_scene: 'وصلت للموقع', transporting: 'نقل إلى المستشفى', closed: 'مغلق', cancelled: 'سُحبت الفرقة / أُلغي', rejected: 'رُفض' };
r('GET', '/api/map/data', ({ user, query }) => {
  need(user, 'map.view');
  const hours = Math.min(Number(query.hours || 6), 168);
  const since = Date.now() - hours * 3600000;
  const corr = correctionsMap();
  // «آخر ملف معتمد»: بلاغات آخر دفعة رُفعت واعتُمدت، مهما كان تاريخها (الملفات عادة لأيام سابقة)
  const lastBatch = query.batch === 'latest' ? store.data.importBatches.filter(b => b.status === 'approved' && b.addedCount).sort((a, b) => (a.approvedAt < b.approvedAt ? 1 : -1))[0] : null;
  let noLocation = 0, inBatch = 0;
  const incidents = store.data.incidents.filter(i => {
    if (!scoped(user, i, 'incident.view')) return false;
    if (query.batch === 'latest') {
      if (!lastBatch || i.batchId !== lastBatch.id) return false;
      if (query.sectorId && i.sectorId !== query.sectorId) return false;
      if (query.centerId && i.centerId !== query.centerId) return false;
      if (query.priority && i.priority !== query.priority) return false;
      if (query.status && i.status !== query.status) return false;
      inBatch++;
      if (!i.location) { noLocation++; return false; }
      return true;
    }
    if (query.sectorId && i.sectorId !== query.sectorId) return false;
    if (query.centerId && i.centerId !== query.centerId) return false;
    if (query.priority && i.priority !== query.priority) return false;
    if (query.status && i.status !== query.status) return false;
    if (i.status === 'closed') return new Date(i.times.available_at || i.times.received_at).getTime() >= since && query.includeClosed !== '0';
    return new Date(i.times.received_at).getTime() >= since - 6 * 3600000;
  }).map(i => {
    const s = sanitizeIncident(i, user, corr);
    return { id: s.id, ref: s.ref, status: s.status, statusLabel: STATUS_LABELS[s.status], priority: s.priority, type: s.type, sectorId: s.sectorId, centerId: s.centerId, teamId: s.teamId, receivedAt: s.times.received_at, location: s.location, hospitalName: s.hospitalName };
  });
  const visibleSector = s => scoped(user, { sectorId: s }, 'incident.view');
  const centers = store.data.centers.filter(c => visibleSector(c.sectorId) && (!query.sectorId || c.sectorId === query.sectorId)).map(c => {
    const teams = store.data.teams.filter(t => t.centerId === c.id);
    const active = incidents.filter(i => i.centerId === c.id && i.status !== 'closed').length;
    const available = teams.filter(t => t.status === 'available').length;
    return { id: c.id, name: c.name, sectorId: c.sectorId, location: c.location, teams: teams.map(t => ({ id: t.id, name: t.name, status: t.status })), active, available,
      pressure: available ? +(active / available).toFixed(2) : active > 0 ? 9 : 0 };
  });
  return { incidents, centers, statusLabels: STATUS_LABELS, precision: P(user, 'incident.location.exact') ? 'exact' : 'approx', demo: config.isDemo,
    batch: lastBatch ? { id: lastBatch.id, filename: lastBatch.filename, approvedAt: lastBatch.approvedAt, added: inBatch, noLocation } : null };
});
// مفتاح Google Maps يُقرأ من البيئة عند التشغيل فقط ويُرسل للمستخدم المخوّل لعرض الخريطة.
// مفتاح المتصفح مرئي للعميل بطبيعته، لذلك يجب تقييده بالنطاق (HTTP referrer) وبواجهة Maps JavaScript API.
r('GET', '/api/maps/config', ({ user }) => {
  need(user, 'map.view');
  return { enabled: !!config.maps.browserKey, key: config.maps.browserKey || null, mapId: config.maps.mapId || null };
});

// ================= الصيانة =================
const MNT_STATUSES = { new: 'جديد', received: 'تم الاستلام', in_progress: 'قيد العمل', waiting_part: 'بانتظار قطعة', done: 'تم الإنجاز', failed: 'تعذر الإنجاز' };
const MNT_FLOW = { new: ['received', 'failed'], received: ['in_progress', 'waiting_part', 'done', 'failed'], in_progress: ['waiting_part', 'done', 'failed'], waiting_part: ['in_progress', 'done', 'failed'], done: [], failed: [] };
const PRIORITY_LABELS = { high: 'عالية', medium: 'متوسطة', low: 'منخفضة' };

function requestVisible(user, req, kind) {
  if (P(user, `${kind}.manage`)) return kind === 'supply' || !user.department || req.department === user.department;
  if (P(user, `${kind}.view`)) return scoped(user, req, `${kind}.view`);
  return false;
}
function requestStats(list, slaKey) {
  const sla = store.settings[slaKey];
  const closedStatuses = ['done', 'failed', 'delivered', 'unavailable'];
  const open = list.filter(x => !closedStatuses.includes(x.status));
  const overdue = open.filter(x => sla[x.priority] != null && Date.now() - new Date(x.createdAt) > sla[x.priority] * 3600000);
  const closed = list.filter(x => closedStatuses.includes(x.status));
  const hrs = closed.map(x => (new Date(x.history.at(-1).at) - new Date(x.createdAt)) / 3600000);
  return { total: list.length, open: open.length, overdue: overdue.length, avgHandlingHours: hrs.length ? +(hrs.reduce((a, b) => a + b, 0) / hrs.length).toFixed(1) : null, slaConfigured: Object.values(sla).some(v => v != null) };
}
function mntView(m, user) {
  const sla = store.settings.maintenanceSlaHours[m.priority];
  const open = !['done', 'failed'].includes(m.status);
  return { ...m, statusLabel: MNT_STATUSES[m.status], priorityLabel: PRIORITY_LABELS[m.priority], createdByName: userName(m.createdBy),
    overdue: open && sla != null && Date.now() - new Date(m.createdAt) > sla * 3600000,
    attachment: m.attachment ? { name: m.attachment.name, size: m.attachment.size } : null,
    history: m.history.map(h => ({ ...h, byName: userName(h.by), statusLabel: MNT_STATUSES[h.status] })),
    allowedNext: P(user, 'maintenance.manage') ? MNT_FLOW[m.status] : [] };
}
r('GET', '/api/maintenance', ({ user, query }) => {
  if (!P(user, 'maintenance.manage') && !P(user, 'maintenance.view')) throw new ForbiddenError();
  const list = store.data.maintenance.filter(m => requestVisible(user, m, 'maintenance') && (!query.status || m.status === query.status) && (!query.sectorId || m.sectorId === query.sectorId));
  return { statuses: MNT_STATUSES, priorities: PRIORITY_LABELS, stats: requestStats(list, 'maintenanceSlaHours'), items: list.slice().reverse().map(m => mntView(m, user)),
    canCreate: P(user, 'maintenance.create'), canManage: P(user, 'maintenance.manage'), allowAttachments: store.settings.policy.allowAttachments, maxAttachmentKb: store.settings.policy.maxAttachmentKb };
});
r('POST', '/api/maintenance', ({ user, body, ip }) => {
  need(user, 'maintenance.create');
  const team = store.data.teams.find(t => t.id === (user.teamId || body.teamId)); if (!team) throw bad('الفرقة مطلوبة');
  needScope(user, { sectorId: team.sectorId, centerId: team.centerId, teamId: team.id }, 'maintenance.create');
  if (!store.settings.maintenanceDepartments.includes(body.department)) throw bad('القسم غير صالح');
  if (!PRIORITY_LABELS[body.priority]) throw bad('الأولوية غير صالحة');
  const faultType = str(body.faultType, 120), description = str(body.description, 1500);
  if (!faultType || !description) throw bad('نوع العطل ووصفه مطلوبان');
  let attachment = null;
  if (body.attachment) {
    const pol = store.settings.policy;
    if (!pol.allowAttachments) throw new ForbiddenError('إرفاق الصور غير مسموح وفق سياسة الجهة');
    const m = String(body.attachment.data || '').match(/^data:(image\/(png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
    if (!m) throw bad('صيغة الصورة غير مدعومة (PNG/JPEG/WEBP)');
    const size = Math.floor(m[3].length * 3 / 4);
    if (size > pol.maxAttachmentKb * 1024) throw bad(`حجم الصورة يتجاوز ${pol.maxAttachmentKb} كيلوبايت`);
    attachment = { name: str(body.attachment.name, 100) || 'image', mime: m[1], size, data: m[3] };
  }
  const at = nowIso();
  const req = { id: store.nextId('MNT'), demo: config.isDemo, sectorId: team.sectorId, centerId: team.centerId, teamId: team.id, asset: str(body.asset, 120) || `مركبة ${team.code}`,
    department: body.department, faultType, description, priority: body.priority, status: 'new', createdAt: at, createdBy: user.id, assignee: null, attachment,
    history: [{ at, by: user.id, action: 'created', status: 'new' }], completion: null };
  store.data.maintenance.push(req);
  store.notify(usersWhere(u => u.role === 'maintenance_officer' && (!u.department || u.department === req.department)), { kind: 'maintenance', title: 'طلب صيانة جديد', body: `${req.id} — ${faultType}`, link: '#/maintenance' });
  store.audit(user, 'maintenance.create', req.id, { department: req.department, priority: req.priority }, ip);
  return mntView(req, user);
});
r('PATCH', '/api/maintenance/:id', ({ user, params, body, ip }) => {
  need(user, 'maintenance.manage');
  const m = store.data.maintenance.find(x => x.id === params.id); if (!m) throw notFound();
  if (!requestVisible(user, m, 'maintenance')) throw new ForbiddenError('الطلب ليس ضمن قسمك');
  const note = str(body.note, 600);
  const entry = { at: nowIso(), by: user.id, action: 'status', status: m.status, note };
  if (body.assignee !== undefined) { m.assignee = str(body.assignee, 120); entry.action = 'assign'; entry.note = `تعيين: ${m.assignee}${note ? ' — ' + note : ''}`; }
  if (body.status && body.status !== m.status) {
    if (!MNT_FLOW[m.status].includes(body.status)) throw bad(`لا يمكن الانتقال من «${MNT_STATUSES[m.status]}» إلى «${MNT_STATUSES[body.status] || body.status}»`);
    if (body.status === 'done') {
      if (!body.confirmed) throw bad('يجب تأكيد «نعم، انتهت المشكلة» عند الإنجاز');
      if (!note) throw bad('ملاحظة الإنجاز مطلوبة');
      m.completion = { confirmed: true, text: 'نعم، انتهت المشكلة', note, at: entry.at, by: user.id };
    }
    if (body.status === 'failed' && !note) throw bad('سبب تعذر الإنجاز مطلوب');
    m.status = body.status; entry.status = m.status; entry.action = 'status';
  }
  m.history.push(entry);
  store.notify([m.createdBy, ...teamMembers(m.teamId), ...sectorSupervisors(m.sectorId)].filter(id => id !== user.id), { kind: 'maintenance', title: `تحديث طلب الصيانة ${m.id}`, body: `${MNT_STATUSES[m.status]}${note ? ' — ' + note.slice(0, 60) : ''}`, link: '#/maintenance' });
  store.audit(user, 'maintenance.' + (m.status === 'done' ? 'close' : 'update'), m.id, { status: m.status, assignee: m.assignee }, ip);
  return mntView(m, user);
});
r('GET', '/api/maintenance/:id/attachment', ({ user, params }) => {
  const m = store.data.maintenance.find(x => x.id === params.id); if (!m || !m.attachment) throw notFound();
  if (!requestVisible(user, m, 'maintenance')) throw new ForbiddenError();
  return { __raw: Buffer.from(m.attachment.data, 'base64'), type: m.attachment.mime };
});

// ================= التموين الطبي =================
const SPL_STATUSES = { new: 'جديد', received: 'تم الاستلام', preparing: 'قيد التجهيز', delivered: 'تم التسليم', unavailable: 'تعذر التوفير' };
const SPL_FLOW = { new: ['received', 'unavailable'], received: ['preparing', 'unavailable'], preparing: ['delivered', 'unavailable'], delivered: [], unavailable: [] };
function splView(s, user) {
  const sla = store.settings.supplySlaHours[s.priority];
  const open = !['delivered', 'unavailable'].includes(s.status);
  const item = store.data.inventory.find(i => i.id === s.itemId);
  return { ...s, statusLabel: SPL_STATUSES[s.status], priorityLabel: PRIORITY_LABELS[s.priority], createdByName: userName(s.createdBy),
    overdue: open && sla != null && Date.now() - new Date(s.createdAt) > sla * 3600000,
    stock: P(user, 'inventory.view') ? item?.stock ?? null : undefined,
    history: s.history.map(h => ({ ...h, byName: userName(h.by), statusLabel: SPL_STATUSES[h.status] })),
    allowedNext: P(user, 'supply.manage') ? SPL_FLOW[s.status] : [] };
}
r('GET', '/api/supply', ({ user, query }) => {
  if (!P(user, 'supply.manage') && !P(user, 'supply.view')) throw new ForbiddenError();
  const list = store.data.supply.filter(s => requestVisible(user, s, 'supply') && (!query.status || s.status === query.status) && (!query.sectorId || s.sectorId === query.sectorId));
  return { statuses: SPL_STATUSES, priorities: PRIORITY_LABELS, stats: requestStats(list, 'supplySlaHours'), items: list.slice().reverse().map(s => splView(s, user)),
    catalog: store.data.inventory.map(i => ({ id: i.id, name: i.name, unit: i.unit })), canCreate: P(user, 'supply.create'), canManage: P(user, 'supply.manage') };
});
r('POST', '/api/supply', ({ user, body, ip }) => {
  need(user, 'supply.create');
  const team = store.data.teams.find(t => t.id === (user.teamId || body.teamId)); if (!team) throw bad('الفرقة مطلوبة');
  needScope(user, { sectorId: team.sectorId, centerId: team.centerId, teamId: team.id }, 'supply.create');
  const item = store.data.inventory.find(i => i.id === body.itemId); if (!item) throw bad('المادة غير موجودة في القائمة');
  const qty = Number(body.quantity); if (!Number.isInteger(qty) || qty < 1 || qty > 10000) throw bad('الكمية غير صالحة');
  if (!PRIORITY_LABELS[body.priority]) throw bad('الأولوية غير صالحة');
  const reason = str(body.reason, 600); if (!reason) throw bad('سبب الاحتياج مطلوب');
  const at = nowIso();
  const s = { id: store.nextId('SPL'), demo: config.isDemo, sectorId: team.sectorId, centerId: team.centerId, teamId: team.id, itemId: item.id, itemName: item.name, unit: item.unit,
    quantity: qty, priority: body.priority, reason, status: 'new', createdAt: at, createdBy: user.id, dispensedQty: null, deliveredAt: null, history: [{ at, by: user.id, action: 'created', status: 'new' }] };
  store.data.supply.push(s);
  store.notify(usersWhere(u => u.role === 'supply_officer'), { kind: 'supply', title: 'طلب تموين جديد', body: `${s.id} — ${item.name} × ${qty}`, link: '#/supply' });
  store.audit(user, 'supply.create', s.id, { itemId: item.id, qty }, ip);
  return splView(s, user);
});
r('PATCH', '/api/supply/:id', ({ user, params, body, ip }) => {
  need(user, 'supply.manage');
  const s = store.data.supply.find(x => x.id === params.id); if (!s) throw notFound();
  const note = str(body.note, 600);
  if (!body.status || body.status === s.status) throw bad('الحالة الجديدة مطلوبة');
  if (!SPL_FLOW[s.status].includes(body.status)) throw bad(`لا يمكن الانتقال من «${SPL_STATUSES[s.status]}» إلى «${SPL_STATUSES[body.status] || body.status}»`);
  const entry = { at: nowIso(), by: user.id, action: 'status', status: body.status, note };
  if (body.status === 'delivered') {
    const q = Number(body.dispensedQty);
    if (!Number.isInteger(q) || q < 1) throw bad('الكمية المصروفة مطلوبة');
    const item = store.data.inventory.find(i => i.id === s.itemId);
    if (item && item.stock < q) throw bad(`الرصيد المتاح (${item.stock}) أقل من الكمية المصروفة`);
    if (item) { item.stock -= q; item.updatedAt = entry.at; }
    s.dispensedQty = q; s.deliveredAt = body.deliveredAt ? new Date(body.deliveredAt).toISOString() : entry.at;
    entry.note = `صرف ${q} ${s.unit}${note ? ' — ' + note : ''}`;
  }
  if (body.status === 'unavailable' && !note) throw bad('سبب تعذر التوفير مطلوب');
  s.status = body.status; s.history.push(entry);
  store.notify([s.createdBy, ...teamMembers(s.teamId), ...sectorSupervisors(s.sectorId)].filter(id => id !== user.id), { kind: 'supply', title: `تحديث طلب التموين ${s.id}`, body: `${SPL_STATUSES[s.status]} — ${s.itemName}`, link: '#/supply' });
  store.audit(user, 'supply.' + (['delivered', 'unavailable'].includes(s.status) ? 'close' : 'update'), s.id, { status: s.status, dispensedQty: s.dispensedQty }, ip);
  return splView(s, user);
});
r('GET', '/api/inventory', ({ user }) => { need(user, 'inventory.view'); return store.data.inventory.map(i => ({ ...i, low: i.stock <= i.reorderLevel })); });
r('PATCH', '/api/inventory/:id', ({ user, params, body, ip }) => {
  need(user, 'inventory.manage');
  const i = store.data.inventory.find(x => x.id === params.id); if (!i) throw notFound();
  const n = Number(body.stock); if (!Number.isInteger(n) || n < 0) throw bad('رصيد غير صالح');
  const before = i.stock; i.stock = n; i.updatedAt = nowIso();
  store.audit(user, 'inventory.update', i.id, { before, after: n, note: str(body.note, 200) }, ip);
  return i;
});

// ================= الإشعارات الداخلية =================
r('GET', '/api/notifications', ({ user }) => {
  const list = store.data.notifications.filter(n => n.userId === user.id);
  let ch = false; for (const n of list) if (!n.deliveredAt) { n.deliveredAt = nowIso(); ch = true; }
  if (ch) store.save();
  // ختم البيانات: يتغيّر عند اعتماد دفعة جديدة أو وصول بلاغات، فتحدّث الواجهات المفتوحة نفسها
  return { unread: list.filter(n => !n.readAt).length, items: list.slice(-50).reverse(), dataStamp: dataStamp() };
});
r('POST', '/api/notifications/read', ({ user, body }) => {
  for (const n of store.data.notifications) if (n.userId === user.id && !n.readAt && (!body.id || n.id === body.id)) n.readAt = nowIso();
  store.save(); return { ok: true };
});

// ================= رفع البيانات =================
// العرض التجريبي فقط: ملف بصيغة تصدير نظام الترحيل لبلاغات أمس، لفرق ضمن نطاق المستخدم — لتجربة الرفع والاعتماد من الجوال.
// بيانات مختلقة بالكامل. غير متاح في وضع التشغيل.
r('GET', '/api/import/sample.csv', ({ user }) => {
  need(user, 'data.import');
  if (!config.isDemo) throw notFound();
  const teams = [];
  for (const s of store.data.sectors) teams.push(...store.data.teams.filter(t => t.sectorId === s.id && t.active !== false && scoped(user, { sectorId: t.sectorId, centerId: t.centerId, teamId: t.id }, 'incident.view')).slice(0, 2));
  const centerOf = id => store.data.centers.find(c => c.id === id);
  const types = ['26 شخص مريض', '29 تصادم مروري / حادثة مواصلات', '10 ألم الصدر', '17 السقوط'];
  const y = new Date(Date.now() - 86400000);
  const fmt = d => `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()} ${((d.getHours() + 11) % 12) + 1}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')} ${d.getHours() < 12 ? 'AM' : 'PM'}`;
  const seed = Date.now() % 100000;
  const rows = ['#,رقم البلاغ,تاريخ البلاغ,نوع البلاغ,الفرقة,الحالة,وقت الارسال,القبول / الرفض,التحرك,الوصول,المباشرة,المغادرة,الإغلاق,نوع الفرقة,مرحل الفرقة,سبب الالغاء,سبب الرفض,الموقع'];
  let n = 0;
  teams.forEach((t, ti) => {
    for (let k = 0; k < 3; k++) {
      const base = new Date(y); base.setHours(7 + ti % 12 + k * 4, (ti * 7 + k * 13) % 60, 0, 0);
      const at = m => fmt(new Date(base.getTime() + m * 60000));
      const resp = 6 + ((ti * 5 + k * 3) % 14); // دقائق حتى الوصول
      const c = centerOf(t.centerId)?.location || store.data.sectors.find(s => s.id === t.sectorId)?.location;
      const loc = c ? `"${(c.lat + ((k - 1) * 0.01)).toFixed(4)}, ${(c.lng + ((ti % 3 - 1) * 0.01)).toFixed(4)}"` : '';
      const cancelled = (ti + k) % 9 === 4;
      n++;
      rows.push([n, `S${seed}${n}`, at(0), types[(ti + k) % types.length], t.code, cancelled ? 'سحب الفريق' : 'إغلاق المهمة', at(0.5), at(0.8),
        cancelled ? '' : at(2), cancelled ? '' : at(resp), cancelled ? '' : at(resp + 1), cancelled ? '' : at(resp + 15), at(cancelled ? 3 : resp + 35),
        'اسعاف', 'موظف تجريبي', cancelled ? 'لعدم الحاجة إليها' : '', '', cancelled ? '' : loc].join(','));
    }
  });
  return { __raw: '\ufeff' + rows.join('\n') + '\n', type: 'text/csv; charset=utf-8', filename: 'demo-dispatch-export.csv' };
});
r('GET', '/api/import/template', ({ user }) => { need(user, 'data.import'); return { __raw: templateCsv(), type: 'text/csv; charset=utf-8', filename: 'nabd-incidents-template.csv' }; });
const XLSX_TEMPLATE = fileURLToPath(new URL('../templates/nabd-import-template.xlsx', import.meta.url));
r('GET', '/api/import/template.xlsx', ({ user }) => { need(user, 'data.import'); return { __raw: fs.readFileSync(XLSX_TEMPLATE), type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', filename: 'nabd-import-template.xlsx' }; });
r('GET', '/api/import/columns', ({ user }) => { need(user, 'data.import'); return TEMPLATE_COLUMNS; });
r('GET', '/api/import/batches', ({ user }) => {
  need(user, 'data.import');
  return store.data.importBatches.filter(b => P(user, 'settings.targets') || user.role === 'sectors_manager' || b.uploadedBy === user.id || (b.sectorId && b.sectorId === user.sectorId))
    .slice().reverse().map(({ rows, ...b }) => ({ ...b, uploadedByName: userName(b.uploadedBy), approvedByName: b.approvedBy ? userName(b.approvedBy) : null, issues: b.issues?.slice(0, 200) }));
});
r('POST', '/api/import/preview', ({ user, body, ip }) => {
  need(user, 'data.import');
  const filename = str(body.filename, 200);
  const buf = Buffer.from(String(body.contentBase64 || ''), 'base64');
  if (!buf.length) throw bad('الملف فارغ');
  if (buf.length > 8 * 1024 * 1024) throw bad('حجم الملف يتجاوز 8 ميغابايت');
  let raw; try { raw = parseFile(filename, buf); } catch (e) { throw bad(e.message); }
  // ملف التصدير المعتاد من نظام الترحيل يُحوَّل تلقائيًا إلى أعمدة القالب
  let format = null;
  if (isDispatchExport(raw)) { const c = convertDispatchExport(raw, { structure: store.structure(), settings: store.settings }); raw = c.rows; format = c.info; }
  const v = validateRows(raw, { structure: store.structure(), existingRefs: new Set(store.data.incidents.map(i => i.ref)), user, settings: store.settings, quietCodes: !!format,
    inScope: rec => scoped(user, rec, 'data.import') || ['sectors_manager'].includes(user.role) });
  const b = { id: store.nextId('IMP'), filename, source: str(body.source, 200) || 'رفع يدوي', uploadedBy: user.id, uploadedByRole: user.role, uploadedAt: nowIso(),
    sectorId: user.role === 'sector_supervisor' ? user.sectorId : null, status: 'pending', summary: v.summary, issues: v.issues, rows: v.rows.filter(x => x.valid).map(x => x.record), modifications: [],
    fileHash: crypto.createHash('sha256').update(buf).digest('hex') };
  store.data.importBatches.push(b);
  if (format) b.format = format.format;
  store.audit(user, 'import.upload', b.id, { filename, ...v.summary, fileHash: b.fileHash, format: format?.format || 'template' }, ip);
  return { batchId: b.id, summary: v.summary, format, canEditCodes: P(user, 'settings.targets'), issues: v.issues.slice(0, 300), preview: v.rows.slice(0, 50).map(x => ({ line: x.line, valid: x.valid, skipped: x.skipped, ...x.preview })) };
});
r('POST', '/api/import/:id/approve', ({ user, params, ip }) => {
  need(user, 'data.import');
  const b = store.data.importBatches.find(x => x.id === params.id); if (!b) throw notFound();
  if (b.uploadedBy !== user.id && user.role !== 'sectors_manager') throw new ForbiddenError();
  if (b.status !== 'pending') throw bad('الدفعة ليست بانتظار الاعتماد');
  if (!b.rows.length) throw bad('لا توجد صفوف صالحة للاعتماد');
  const refs = new Set(store.data.incidents.map(i => i.ref));
  let added = 0;
  for (const rec of b.rows) {
    if (refs.has(rec.ref)) continue;
    const t = rec.times;
    const status = rec.status === 'cancelled' || rec.status === 'rejected' ? rec.status : t.available_at || t.closed_at ? 'closed' : t.left_scene_at ? 'transporting' : t.on_scene_at ? 'on_scene' : t.departed_at ? 'en_route' : 'new';
    store.data.incidents.push({ id: store.nextId('INC'), ref: rec.ref, incidentNo: rec.incidentNo || null, incidentLabel: rec.incidentLabel || null, cancelReason: rec.cancelReason || null, demo: config.isDemo, source: 'import', batchId: b.id, sectorId: rec.sectorId, centerId: rec.centerId, teamId: rec.teamId,
      type: rec.type, priority: rec.priority, status, times: t, distanceKm: rec.distanceKm, road: rec.road, hospitalWaitMin: rec.hospitalWaitMin, teamReadiness: rec.teamReadiness,
      transported: !!t.at_hospital_at, hospitalName: null, location: rec.location, patientRef: 'PR-' + crypto.randomBytes(3).toString('hex').toUpperCase(),
      incidentCode: rec.incidentCode || null, noteCodes: rec.noteCodes || [], noteText: rec.noteText || null,
      // ترميز الملاحظة يُترجم إلى سبب تأخير في مرحلته ليظهر في تحليل أسباب التأخير
      delayReasons: (rec.noteCodes || []).map(c => noteCodeMap().get(c)).filter(Boolean).map(nc => ({ stage: nc.stage || 'response', reason: nc.reason || 'other', code: nc.code })) });
    added++;
  }
  b.status = 'approved'; b.approvedAt = nowIso(); b.approvedBy = user.id; b.addedCount = added; b.rows = [];
  invalidateForecasts();
  // إشعار داخل التطبيق فقط لكل من تقع البلاغات الجديدة ضمن نطاقه (دون أي قناة خارجية)
  if (added) {
    const fresh = store.data.incidents.filter(i => i.batchId === b.id);
    for (const u of store.data.users) {
      if (!u.active || u.id === user.id) continue;
      const n = fresh.filter(i => scoped(u, i, 'incident.view')).length;
      if (n) store.notify([u.id], { kind: 'data_update', title: 'بيانات جديدة معتمدة', body: `أُضيف ${n} بلاغ ضمن نطاقك`, link: '#/' });
    }
  }
  store.audit(user, 'import.approve', b.id, { added }, ip);
  return { ok: true, added };
});
function dataStamp() {
  let last = '';
  for (const b of store.data.importBatches) if (b.status === 'approved' && b.approvedAt > last) last = b.approvedAt;
  return `${store.data.incidents.length}:${last}`;
}
function noteCodeMap() { return new Map((store.settings.noteCodes || []).map(c => [c.code, c])); }
r('POST', '/api/import/:id/reject', ({ user, params, ip }) => {
  need(user, 'data.import');
  const b = store.data.importBatches.find(x => x.id === params.id); if (!b) throw notFound();
  if (b.uploadedBy !== user.id && user.role !== 'sectors_manager') throw new ForbiddenError();
  if (b.status !== 'pending') throw bad('الدفعة ليست بانتظار الاعتماد');
  b.status = 'rejected'; b.rows = [];
  store.audit(user, 'import.reject', b.id, {}, ip);
  return { ok: true };
});

// ================= الإدارة =================
const safeUser = u => { const { passwordHash, ...rest } = u; return { ...rest, roleLabel: ROLES[u.role]?.label, scopeLabel: scopeLabel(u, store.structure()) }; };
function validateUserScope(body) {
  if (!ROLES[body.role]) throw bad('دور غير صالح');
  const sc = ROLES[body.role].scope;
  const out = { sectorId: null, centerId: null, teamId: null, department: null };
  if (sc === 'sector' || sc === 'team') {
    if (!store.data.sectors.some(s => s.id === body.sectorId)) throw bad('القطاع مطلوب لهذا الدور');
    out.sectorId = body.sectorId;
    if (body.centerId) { const c = store.data.centers.find(x => x.id === body.centerId); if (!c || c.sectorId !== body.sectorId) throw bad('المركز لا يتبع القطاع'); out.centerId = c.id; }
  }
  if (sc === 'team') {
    const t = store.data.teams.find(x => x.id === body.teamId);
    if (!t || t.sectorId !== out.sectorId) throw bad('الفرقة مطلوبة وتتبع القطاع');
    out.teamId = t.id; out.centerId = t.centerId;
  }
  if (sc === 'department') out.department = str(body.department, 100) || null;
  return out;
}
function checkPassword(pw) { if (String(pw || '').length < 10 || !/[A-Za-z]/.test(pw) || !/\d/.test(pw)) throw bad('كلمة المرور: 10 أحرف على الأقل وتتضمن حروفًا وأرقامًا'); }
r('GET', '/api/admin/users', ({ user }) => { need(user, 'users.manage'); return store.data.users.map(safeUser); });
r('POST', '/api/admin/users', ({ user, body, ip }) => {
  need(user, 'users.manage');
  const username = str(body.username, 60).toLowerCase(); if (!/^[a-z0-9._-]{3,60}$/.test(username)) throw bad('اسم مستخدم غير صالح');
  if (store.data.users.some(u => u.username === username)) throw bad('اسم المستخدم موجود');
  checkPassword(body.password);
  const u = { id: store.nextId('U'), username, displayName: str(body.displayName, 120) || username, role: body.role, active: true, demo: config.isDemo, passwordHash: hashPassword(body.password), createdAt: nowIso(), ...validateUserScope(body) };
  store.data.users.push(u);
  store.audit(user, 'user.create', u.id, { role: u.role, sectorId: u.sectorId, teamId: u.teamId }, ip);
  return safeUser(u);
});
r('PATCH', '/api/admin/users/:id', ({ user, params, body, ip }) => {
  need(user, 'users.manage');
  const u = store.data.users.find(x => x.id === params.id); if (!u) throw notFound();
  const before = { role: u.role, active: u.active, sectorId: u.sectorId, centerId: u.centerId, teamId: u.teamId, department: u.department };
  if (body.role !== undefined || body.sectorId !== undefined || body.teamId !== undefined || body.centerId !== undefined || body.department !== undefined) {
    const merged = { role: body.role ?? u.role, sectorId: body.sectorId ?? u.sectorId, centerId: body.centerId ?? u.centerId, teamId: body.teamId ?? u.teamId, department: body.department ?? u.department };
    Object.assign(u, validateUserScope(merged)); u.role = merged.role;
  }
  if (body.displayName !== undefined) u.displayName = str(body.displayName, 120);
  if (body.active !== undefined) { if (u.id === user.id && !body.active) throw bad('لا يمكنك تعطيل حسابك'); u.active = !!body.active; }
  if (body.password) { checkPassword(body.password); u.passwordHash = hashPassword(body.password); }
  revokeUserSessions(u.id);
  store.audit(user, 'user.update', u.id, { before, after: { role: u.role, active: u.active, sectorId: u.sectorId, centerId: u.centerId, teamId: u.teamId, department: u.department }, passwordReset: !!body.password }, ip);
  return safeUser(u);
});
r('GET', '/api/admin/roles', ({ user }) => {
  if (!P(user, 'users.manage') && !P(user, 'audit.view')) throw new ForbiddenError();
  return { roles: ROLES, permissions: PERMISSIONS };
});

function num(v, { min = 0, max = 100000, allowNull = true } = {}) {
  if (v === null || v === '' || v === undefined) { if (allowNull) return null; throw bad('قيمة مطلوبة'); }
  const n = Number(v); if (!Number.isFinite(n) || n < min || n > max) throw bad(`قيمة خارج النطاق: ${v}`); return n;
}
r('PUT', '/api/settings/operational', ({ user, body, ip }) => {
  need(user, 'settings.targets');
  const s = store.settings;
  const before = JSON.parse(JSON.stringify({ targets: s.targets, compositeWeights: s.compositeWeights, trend: s.trend, ranking: s.ranking, fairness: s.fairness, forecast: s.forecast, maintenanceSlaHours: s.maintenanceSlaHours, supplySlaHours: s.supplySlaHours }));
  if (body.targets?.byPriority) {
    for (const p of ['P1', 'P2', 'P3', 'ALL']) { s.targets.byPriority[p] ||= {}; for (const k of STAGE_KEYS) s.targets.byPriority[p][k] = num(body.targets.byPriority?.[p]?.[k], { max: 1440 }); }
  }
  if (body.targets?.byType) {
    const bt = {};
    for (const [type, pr] of Object.entries(body.targets.byType)) {
      if (!s.incidentTypes.some(t => t.key === type)) continue;
      for (const [p, stages] of Object.entries(pr || {})) for (const [k, v] of Object.entries(stages || {})) {
        if (!STAGE_KEYS.includes(k) || !['P1', 'P2', 'P3'].includes(p)) continue;
        const n = num(v, { max: 1440 }); if (n != null) ((bt[type] ||= {})[p] ||= {})[k] = n;
      }
    }
    s.targets.byType = bt;
  }
  if (body.compositeWeights) for (const k of ['compliance', 'p90', 'mean']) s.compositeWeights[k] = num(body.compositeWeights[k], { max: 1 });
  if (body.trend) { s.trend.stableMarginPct = num(body.trend.stableMarginPct, { max: 50, allowNull: false }); s.trend.stableMarginPoints = num(body.trend.stableMarginPoints, { max: 50, allowNull: false }); }
  if (body.ranking) { s.ranking.minIncidents = num(body.ranking.minIncidents, { max: 1000 }); if (['named', 'anonymized'].includes(body.ranking.peerVisibility)) s.ranking.peerVisibility = body.ranking.peerVisibility; }
  if (body.fairness) for (const k of Object.keys(s.fairness)) if (body.fairness[k] !== undefined) s.fairness[k] = !!body.fairness[k];
  if (body.forecast) {
    const f = body.forecast;
    if (f.enabled !== undefined) s.forecast.enabled = !!f.enabled;
    s.forecast.minHistoryWeeks = num(f.minHistoryWeeks, { min: 1, max: 52 });
    s.forecast.horizonHours = num(f.horizonHours, { min: 6, max: 72, allowNull: false });
    s.forecast.peakFactor = num(f.peakFactor, { min: 1, max: 5 });
    s.forecast.minConfidenceForAlert = num(f.minConfidenceForAlert, { max: 1 });
    s.forecast.capacityPerTeamPerHour = num(f.capacityPerTeamPerHour, { max: 10 });
    for (const k of ['watch', 'high', 'critical']) s.forecast.alertLevels[k] = num(f.alertLevels?.[k], { max: 10 });
    const L = s.forecast.alertLevels;
    if (L.watch != null && L.high != null && L.critical != null && !(L.watch < L.high && L.high < L.critical)) throw bad('عتبات التنبيه يجب أن تكون تصاعدية: مراقبة < مرتفع < حرج');
  }
  for (const key of ['maintenanceSlaHours', 'supplySlaHours']) if (body[key]) for (const p of ['high', 'medium', 'low']) s[key][p] = num(body[key][p], { max: 2000 });
  // أي تعديل يُعيد الإعدادات إلى حالة «غير معتمدة» حتى يعتمدها صاحب الصلاحية
  s.approvalStatus = config.isDemo ? 'demo_unapproved' : 'pending_approval'; s.approvedBy = null; s.approvedAt = null;
  invalidateForecasts();
  store.audit(user, 'settings.operational.update', 'settings', { before }, ip);
  store.save();
  return s;
});
// ===== مستهدفات القطاع: يضبطها مشرف القطاع لقطاعه، ومدير القطاعات لأي قطاع =====
function sectorTargetsView(user, sectorId) {
  const s = store.settings; const t = s.targets;
  const canAll = P(user, 'settings.targets');
  const canEdit = canAll || (P(user, 'settings.targets.sector') && scoped(user, { sectorId }, 'settings.targets.sector') && t.allowSectorOverrides !== false);
  const meta = (t.bySectorMeta || {})[sectorId] || null;
  return { sectorId, sectorName: store.data.sectors.find(x => x.id === sectorId)?.name, global: t.byPriority, override: (t.bySector || {})[sectorId] || {},
    meta: meta ? { ...meta, byName: userName(meta.by) } : null, canEdit, canClear: canAll || canEdit, allowSectorOverrides: t.allowSectorOverrides !== false, stages: STAGE_KEYS };
}
function sectorTargetsAccess(user, sectorId) {
  if (!store.data.sectors.some(x => x.id === sectorId)) throw notFound();
  if (P(user, 'settings.targets')) return;
  need(user, 'settings.targets.sector');
  needScope(user, { sectorId }, 'settings.targets.sector');
}
r('GET', '/api/settings/sector-targets', ({ user }) => {
  if (!P(user, 'settings.targets') && !P(user, 'settings.targets.sector')) throw new ForbiddenError();
  return store.data.sectors.filter(x => P(user, 'settings.targets') || scoped(user, { sectorId: x.id }, 'settings.targets.sector')).map(x => sectorTargetsView(user, x.id));
});
r('GET', '/api/settings/sector-targets/:sectorId', ({ user, params }) => { sectorTargetsAccess(user, params.sectorId); return sectorTargetsView(user, params.sectorId); });
r('PUT', '/api/settings/sector-targets/:sectorId', ({ user, params, body, ip }) => {
  sectorTargetsAccess(user, params.sectorId);
  const t = store.settings.targets;
  if (t.allowSectorOverrides === false && !P(user, 'settings.targets')) throw new ForbiddenError('أوقف مدير القطاعات تعديل مستهدفات القطاعات مؤقتًا');
  t.bySector ||= {}; t.bySectorMeta ||= {};
  const before = JSON.parse(JSON.stringify(t.bySector[params.sectorId] || {}));
  const next = {};
  for (const p of ['P1', 'P2', 'P3']) for (const k of STAGE_KEYS) {
    const v = num(body.targets?.[p]?.[k], { min: 0.5, max: 600 });
    if (v != null) (next[p] ||= {})[k] = v;
  }
  const reason = str(body.reason, 300);
  if (!reason) throw bad('سبب التعديل مطلوب (يُحفظ في سجل التدقيق)');
  if (Object.keys(next).length) t.bySector[params.sectorId] = next; else delete t.bySector[params.sectorId];
  t.bySectorMeta[params.sectorId] = { by: user.id, byRole: user.role, at: nowIso(), reason };
  store.audit(user, 'settings.sector_targets.update', params.sectorId, { before, after: next, reason }, ip);
  if (user.role !== 'sectors_manager') store.notify(usersWhere(u => u.role === 'sectors_manager'), { kind: 'settings', title: 'تعديل مستهدفات قطاع', body: `${store.data.sectors.find(x => x.id === params.sectorId)?.name}: ${reason}`, link: '#/admin' });
  store.save();
  return sectorTargetsView(user, params.sectorId);
});
r('DELETE', '/api/settings/sector-targets/:sectorId', ({ user, params, ip }) => {
  sectorTargetsAccess(user, params.sectorId);
  const t = store.settings.targets; t.bySector ||= {}; t.bySectorMeta ||= {};
  const before = t.bySector[params.sectorId] || {};
  delete t.bySector[params.sectorId];
  t.bySectorMeta[params.sectorId] = { by: user.id, byRole: user.role, at: nowIso(), reason: 'العودة إلى المستهدفات العامة' };
  store.audit(user, 'settings.sector_targets.clear', params.sectorId, { before }, ip);
  store.save();
  return sectorTargetsView(user, params.sectorId);
});
r('PUT', '/api/settings/sector-targets-policy', ({ user, body, ip }) => {
  need(user, 'settings.targets');
  store.settings.targets.allowSectorOverrides = !!body.allow;
  store.audit(user, 'settings.sector_targets.policy', 'settings', { allow: !!body.allow }, ip);
  store.save();
  return { allowSectorOverrides: !!body.allow };
});

r('POST', '/api/settings/approve', ({ user, body, ip }) => {
  need(user, 'settings.targets');
  if (config.isDemo) throw bad('لا يمكن اعتماد إعدادات في وضع العرض التجريبي');
  const ref = str(body.reference, 200); if (!ref) throw bad('مرجع قرار الاعتماد مطلوب');
  const s = store.settings;
  // يكفي مستهدف واحد على الأقل لكل مرحلة تُقاس؛ المرحلة الفارغة في كل الصفوف تعني «لا تُقاس» وتظهر كذلك
  const anyTarget = ['P1', 'P2', 'P3', 'ALL'].some(p => STAGE_KEYS.some(k => s.targets.byPriority[p]?.[k] != null));
  if (!anyTarget || Object.values(s.compositeWeights).some(v => v == null)) throw bad('لا يمكن الاعتماد: لم تُدخل أي مستهدفات أو أن أوزان المؤشر المركب ناقصة');
  s.approvalStatus = 'approved'; s.approvedBy = user.id; s.approvedAt = nowIso(); s.approvalReference = ref;
  store.audit(user, 'settings.approve', 'settings', { reference: ref }, ip);
  return s;
});
r('PUT', '/api/settings/policy', ({ user, body, ip }) => {
  need(user, 'settings.policy');
  const p = store.settings.policy; const before = JSON.parse(JSON.stringify(p));
  if (body.sessionIdleMinutes !== undefined) p.sessionIdleMinutes = num(body.sessionIdleMinutes, { min: 5, max: 240, allowNull: false });
  if (body.sessionMaxHours !== undefined) p.sessionMaxHours = num(body.sessionMaxHours, { min: 1, max: 24, allowNull: false });
  if (body.retentionDays) for (const k of Object.keys(p.retentionDays)) if (body.retentionDays[k] !== undefined) p.retentionDays[k] = num(body.retentionDays[k], { min: 1, max: 36500 });
  if (Array.isArray(body.exportRoles)) p.exportRoles = body.exportRoles.filter(r => ROLES[r] && ROLES[r].perms.includes('export.kpi'));
  if (body.allowAttachments !== undefined) p.allowAttachments = !!body.allowAttachments;
  if (body.maxAttachmentKb !== undefined) p.maxAttachmentKb = num(body.maxAttachmentKb, { min: 50, max: 5000, allowNull: false });
  if (body.notificationChannels) {
    for (const ch of ['email', 'whatsapp', 'sms']) {
      if (body.notificationChannels[ch] && !p.approvedExternalChannels.includes(ch)) throw bad(`لا يمكن تفعيل قناة ${ch} قبل تسجيل اعتمادها الرسمي من الجهة`);
      if (body.notificationChannels[ch] !== undefined) p.notificationChannels[ch] = !!body.notificationChannels[ch];
    }
  }
  store.audit(user, 'settings.policy.update', 'policy', { before }, ip);
  store.save();
  return p;
});
r('POST', '/api/admin/retention/run', ({ user, ip }) => { need(user, 'settings.policy'); const res = runRetention(); store.audit(user, 'retention.run', 'policy', res, ip); return res; });

export function runRetention() {
  const rd = store.settings.policy.retentionDays, d = store.data, now = Date.now();
  const res = {};
  const cut = days => days == null ? null : now - days * 86400000;
  const purge = (col, days, dateOf) => { const c = cut(days); if (c == null) { res[col] = 'غير مضبوط — لا حذف'; return; } const n = d[col].length; d[col] = d[col].filter(x => new Date(dateOf(x)).getTime() >= c); res[col] = n - d[col].length; };
  purge('incidents', rd.incidents, x => x.times.received_at);
  purge('delayNotes', rd.notes, x => x.createdAt);
  purge('teamNotes', rd.notes, x => x.at);
  purge('maintenance', rd.requests, x => x.createdAt);
  purge('supply', rd.requests, x => x.createdAt);
  purge('notifications', rd.notifications, x => x.at);
  res.audit = 'سجل التدقيق لا يُحذف آليًا من التطبيق؛ يُؤرشف وفق سياسة الجهة';
  store.save();
  return res;
}

// الهيكل: القطاعات (تعديل الاسم)، المراكز، الفرق
// مدير النظام على كل القطاعات؛ مشرف القطاع يضيف ويعدّل مراكز وفرق قطاعه فقط.
// نقل الفرق بين القطاعات وإيقافها وإعادة تسمية القطاع لمدير النظام وحده.
function needStructure(user, sectorId) {
  if (P(user, 'settings.structure')) return;
  if (P(user, 'structure.sector') && sectorId && user.sectorId === sectorId) return;
  throw new ForbiddenError();
}
r('POST', '/api/admin/centers', ({ user, body, ip }) => {
  needStructure(user, body.sectorId);
  if (!store.data.sectors.some(s => s.id === body.sectorId)) throw bad('قطاع غير صالح');
  const name = str(body.name, 120), code = str(body.code, 30).toUpperCase(); if (!name || !/^[A-Z0-9-]{2,30}$/.test(code)) throw bad('الاسم والرمز مطلوبان');
  if (store.data.centers.some(c => c.code === code)) throw bad('الرمز مستخدم');
  const lat = num(body.lat, { min: -90, max: 90 }), lng = num(body.lng, { min: -180, max: 180 });
  const c = { id: code, code, name, sectorId: body.sectorId, location: lat != null && lng != null ? { lat, lng } : null, demo: config.isDemo };
  store.data.centers.push(c);
  store.audit(user, 'structure.center.create', c.id, { name, sectorId: c.sectorId }, ip);
  return c;
});
r('PATCH', '/api/admin/centers/:id', ({ user, params, body, ip }) => {
  const c = store.data.centers.find(x => x.id === params.id); if (!c) throw notFound();
  needStructure(user, c.sectorId);
  const before = { name: c.name, location: c.location };
  if (body.name) c.name = str(body.name, 120);
  if (body.lat !== undefined && body.lng !== undefined) c.location = { lat: num(body.lat, { min: -90, max: 90, allowNull: false }), lng: num(body.lng, { min: -180, max: 180, allowNull: false }) };
  store.audit(user, 'structure.center.update', c.id, { before }, ip);
  return c;
});
r('POST', '/api/admin/teams', ({ user, body, ip }) => {
  const c = store.data.centers.find(x => x.id === body.centerId); if (!c) throw bad('مركز غير صالح');
  needStructure(user, c.sectorId);
  const name = str(body.name, 120), code = str(body.code, 30).toUpperCase(); if (!name || !/^[A-Z0-9-]{2,30}$/.test(code)) throw bad('الاسم والرمز مطلوبان');
  if (store.data.teams.some(t => t.code === code)) throw bad('الرمز مستخدم');
  const t = { id: code, code, name, sectorId: c.sectorId, centerId: c.id, unit: str(body.unit, 60), status: 'available', demo: config.isDemo };
  store.data.teams.push(t);
  store.audit(user, 'structure.team.create', t.id, { name, centerId: c.id }, ip);
  return t;
});
r('PATCH', '/api/admin/teams/:id', ({ user, params, body, ip }) => {
  const t = store.data.teams.find(x => x.id === params.id); if (!t) throw notFound();
  needStructure(user, t.sectorId);
  const before = { name: t.name, unit: t.unit, status: t.status };
  if (body.name) t.name = str(body.name, 120);
  if (body.unit !== undefined) t.unit = str(body.unit, 60);
  if (['available', 'busy', 'off_duty'].includes(body.status)) t.status = body.status;
  store.audit(user, 'structure.team.update', t.id, { before }, ip);
  return t;
});
r('PATCH', '/api/admin/sectors/:id', ({ user, params, body, ip }) => {
  need(user, 'settings.structure');
  const s = store.data.sectors.find(x => x.id === params.id); if (!s) throw notFound();
  const before = s.name; if (body.name) s.name = str(body.name, 60);
  store.audit(user, 'structure.sector.update', s.id, { before }, ip);
  return s;
});

// التكاملات: لا تُفعّل إلا بعد موافقة مالك النظام + تقنية المعلومات + الأمن السيبراني
r('GET', '/api/admin/integrations', ({ user }) => { need(user, 'integrations.manage'); return store.data.integrations.map(({ apiKeyHash, ...i }) => i); });
r('POST', '/api/admin/integrations/:id/approve', ({ user, params, body, ip }) => {
  need(user, 'integrations.manage');
  const i = store.data.integrations.find(x => x.id === params.id); if (!i) throw notFound();
  if (!['owner', 'it', 'cybersecurity'].includes(body.kind)) throw bad('نوع موافقة غير صالح');
  const approver = str(body.approver, 120), reference = str(body.reference, 200);
  if (!approver || !reference) throw bad('اسم المعتمد ومرجع الموافقة مطلوبان');
  i.approvals[body.kind] = { approver, reference, at: nowIso(), recordedBy: user.id };
  store.audit(user, 'integration.approval', i.id, { kind: body.kind, approver, reference }, ip);
  return i;
});
r('POST', '/api/admin/integrations/:id/enable', ({ user, params, ip }) => {
  need(user, 'integrations.manage');
  const i = store.data.integrations.find(x => x.id === params.id); if (!i) throw notFound();
  if (!i.approvals.owner || !i.approvals.it || !i.approvals.cybersecurity) throw bad('لا يمكن التفعيل قبل اكتمال الموافقات الثلاث');
  const key = 'nbd_' + crypto.randomBytes(24).toString('base64url');
  i.apiKeyHash = crypto.createHash('sha256').update(key).digest('hex'); i.keyPrefix = key.slice(0, 8); i.status = 'enabled'; i.enabledAt = nowIso();
  store.audit(user, 'integration.enable', i.id, { keyPrefix: i.keyPrefix }, ip);
  return { ...i, apiKeyHash: undefined, apiKey: key, note: 'يُعرض المفتاح مرة واحدة فقط. خزّنه في مدير الأسرار لدى النظام المصدر.' };
});
r('POST', '/api/admin/integrations/:id/disable', ({ user, params, ip }) => {
  need(user, 'integrations.manage');
  const i = store.data.integrations.find(x => x.id === params.id); if (!i) throw notFound();
  i.status = 'disabled'; i.apiKeyHash = null;
  store.audit(user, 'integration.disable', i.id, {}, ip);
  return i;
});

// التفويض الموثق: يمنح صلاحية محددة لمستخدم محدد لفترة محددة بحاجة عمل ومرجع اعتماد
r('GET', '/api/admin/delegations', ({ user }) => { need(user, 'delegation.manage'); return store.data.delegations.slice().reverse().map(d => ({ ...d, userName: userName(d.userId), byName: userName(d.by), active: !d.revokedAt && new Date(d.expiresAt) > Date.now() })); });
r('POST', '/api/admin/delegations', ({ user, body, ip }) => {
  need(user, 'delegation.manage');
  const target = store.data.users.find(u => u.id === body.userId); if (!target) throw bad('المستخدم غير موجود');
  if (target.id === user.id) throw bad('لا يمكن تفويض نفسك');
  const perms = (body.perms || []).filter(p => PERMISSIONS[p] && !['users.manage', 'delegation.manage', 'integrations.manage', 'settings.policy'].includes(p));
  if (!perms.length) throw bad('حدد صلاحية واحدة على الأقل');
  const reason = str(body.reason, 500), approvedBy = str(body.approvedBy, 120), reference = str(body.reference, 200);
  if (reason.length < 10 || !approvedBy || !reference) throw bad('حاجة العمل والمعتمد ومرجع التفويض مطلوبة');
  const hours = num(body.hours, { min: 1, max: 168, allowNull: false });
  const scope = body.scope === 'all' ? 'all' : 'sector';
  if (scope === 'sector' && !store.data.sectors.some(s => s.id === body.sectorId)) throw bad('القطاع مطلوب');
  const d = { id: store.nextId('DLG'), userId: target.id, perms, scope, sectorId: scope === 'sector' ? body.sectorId : null, reason, approvedBy, reference, by: user.id, startsAt: nowIso(), expiresAt: new Date(Date.now() + hours * 3600000).toISOString(), revokedAt: null };
  store.data.delegations.push(d);
  store.audit(user, 'delegation.grant', d.id, { userId: target.id, perms, scope, sectorId: d.sectorId, hours, reference }, ip);
  return d;
});
r('POST', '/api/admin/delegations/:id/revoke', ({ user, params, ip }) => {
  need(user, 'delegation.manage');
  const d = store.data.delegations.find(x => x.id === params.id); if (!d) throw notFound();
  d.revokedAt = nowIso();
  store.audit(user, 'delegation.revoke', d.id, {}, ip);
  return d;
});

r('GET', '/api/admin/audit', ({ user, query }) => {
  need(user, 'audit.view');
  let list = store.data.audit;
  if (query.action) list = list.filter(a => a.action.startsWith(query.action));
  if (query.actor) list = list.filter(a => a.actorId === query.actor);
  return { chain: store.verifyAuditChain(), total: list.length, items: list.slice(-300).reverse().map(a => ({ ...a, actorName: a.actorId === 'system' ? 'النظام' : userName(a.actorId), actorRoleLabel: ROLES[a.actorRole]?.label || a.actorRole })) };
});

// ================= واجهات التكامل المستقبلية (v1) =================
// تتطلب تكاملًا مفعّلًا بعد الموافقات + مفتاح Bearer. لا كشط ولا ربط غير مصرح.
function integrationAuth(req, id) {
  const i = store.data.integrations.find(x => x.id === id);
  if (!i || i.status !== 'enabled' || !i.apiKeyHash) throw new HttpError(503, 'التكامل غير مفعّل — بانتظار الموافقات الرسمية');
  const m = String(req.headers.authorization || '').match(/^Bearer (.+)$/);
  const h = m ? crypto.createHash('sha256').update(m[1]).digest('hex') : '';
  if (!h || !crypto.timingSafeEqual(Buffer.from(h), Buffer.from(i.apiKeyHash))) throw new HttpError(401, 'مفتاح غير صالح');
  i.lastUsedAt = nowIso();
  return i;
}
r('POST', '/api/v1/integrations/incidents', ({ req, body, ip }) => {
  const integ = integrationAuth(req, 'INT-CAD');
  const records = Array.isArray(body.records) ? body.records : [];
  if (!records.length || records.length > 5000) throw bad('records مطلوبة (1–5000)');
  const header = TEMPLATE_COLUMNS.map(c => c.key);
  const rows = [header, ...records.map(r => header.map(k => r[k] ?? ''))];
  const v = validateRows(rows, { structure: store.structure(), existingRefs: new Set(store.data.incidents.map(i => i.ref)), user: null, settings: store.settings, inScope: () => true });
  const b = { id: store.nextId('IMP'), filename: `${integ.id} API`, source: integ.name, uploadedBy: 'system', uploadedByRole: 'integration', uploadedAt: nowIso(), status: 'pending', summary: v.summary, issues: v.issues, rows: v.rows.filter(x => x.valid).map(x => x.record), modifications: [] };
  store.data.importBatches.push(b);
  store.audit(null, 'integration.incidents.received', b.id, { integration: integ.id, ...v.summary }, ip);
  return { batchId: b.id, summary: v.summary, note: 'استُلمت الدفعة وهي بانتظار اعتماد مشرف مخوّل' };
});
for (const [path, id] of [['team-status', 'INT-AVL'], ['rosters', 'INT-HR'], ['inventory', 'INT-INV'], ['work-orders', 'INT-CMMS']]) {
  r('POST', `/api/v1/integrations/${path}`, ({ req }) => { integrationAuth(req, id); throw new HttpError(501, 'نقطة التكامل محجوزة؛ يُحدد مخطط البيانات بعد اتفاق مالك النظام'); });
}
