import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trend, stageStats, effectiveTimes } from '../server/kpi.js';
import { defaultSettings } from '../server/settings.js';
import { validateRows, TEMPLATE_COLUMNS, parseCsv } from '../server/importer.js';
import { forecastSector } from '../server/forecast.js';

const demo = defaultSettings('demo'), prod = defaultSettings('production');

test('اتجاه الأزمنة: الانخفاض تحسن والارتفاع تراجع', () => {
  assert.equal(trend(10, 12, 'time', demo).direction, 'improved');
  assert.equal(trend(13, 12, 'time', demo).direction, 'declined');
  assert.equal(trend(12.1, 12, 'time', demo).direction, 'stable');
});
test('اتجاه الالتزام: الارتفاع تحسن بالنقاط', () => {
  const t = trend(85, 80, 'compliance', demo);
  assert.equal(t.direction, 'improved'); assert.equal(t.unit, 'نقطة'); assert.equal(t.change, 5);
  assert.equal(trend(70, 80, 'compliance', demo).direction, 'declined');
});
test('حجم البلاغات مؤشر عبء محايد اللون', () => {
  assert.equal(trend(120, 100, 'volume', demo).direction, 'up_neutral');
});

const mk = (mins, priority = 'P1') => {
  const t0 = new Date('2026-11-01T10:00:00Z').getTime();
  return { id: 'X' + Math.random(), type: 'medical', priority, times: { received_at: new Date(t0).toISOString(), dispatched_at: new Date(t0 + mins * 60000).toISOString() }, delayReasons: [] };
};
test('الالتزام يُحسب من المستهدف وليس من المتوسط وحده', () => {
  const list = [mk(1), mk(1), mk(1), mk(10)]; // المستهدف التجريبي للترحيل P1 = 2 د
  const s = stageStats(list, 'dispatch', demo);
  assert.equal(s.compliance, 75); assert.equal(s.breaches, 1); assert.ok(s.score != null && s.score < 100);
});
test('في وضع التشغيل لا يُحسب الالتزام قبل إدخال المستهدفات', () => {
  const s = stageStats([mk(1)], 'dispatch', prod);
  assert.equal(s.compliance, null); assert.equal(s.targetStatus, 'not_set'); assert.equal(s.score, null);
});
test('التصحيح الموثق يغيّر الوقت الفعّال ولا يغيّر الأصل', () => {
  const inc = mk(5); const orig = inc.times.dispatched_at;
  const t = effectiveTimes(inc, [{ incidentId: inc.id, event: 'dispatched_at', newValue: '2026-11-01T10:01:00.000Z' }]);
  assert.equal(t.dispatched_at, '2026-11-01T10:01:00.000Z'); assert.equal(inc.times.dispatched_at, orig);
});
test('التحقق من الرفع: أعمدة تعريفية ممنوعة، تكرار، تسلسل، وخارج النطاق', () => {
  const structure = { sectors: [{ id: 'NJ', code: 'NJ' }], centers: [{ id: 'NJ-C1', code: 'NJ-C1', sectorId: 'NJ' }], teams: [{ id: 'T1', code: 'T1', centerId: 'NJ-C1' }] };
  const ctx = { structure, existingRefs: new Set(['OLD']), user: {}, inScope: () => true, settings: demo };
  const bad = validateRows([['incident_ref', 'patient_name']], ctx);
  assert.ok(bad.issues.some(i => i.msg.includes('تعريفية')));
  const head = TEMPLATE_COLUMNS.map(c => c.key);
  const row = o => head.map(k => o[k] ?? '');
  const base = { incident_ref: 'A1', sector_code: 'NJ', center_code: 'NJ-C1', team_code: 'T1', type: 'medical', priority: 'P2', received_at: '2026-11-30 10:00:00', dispatched_at: '2026-11-30 10:02:00', ack_at: '2026-11-30 10:03:00', departed_at: '2026-11-30 10:05:00', on_scene_at: '2026-11-30 10:15:00' };
  const v = validateRows([head, row(base), row(base), row({ ...base, incident_ref: 'A2', ack_at: '2026-11-30 09:00:00' }), row({ ...base, incident_ref: 'OLD' }), row({ ...base, incident_ref: 'A3', received_at: '30/11/2026' })], ctx);
  assert.equal(v.summary.valid, 1);
  assert.equal(v.summary.duplicates, 2);
  assert.ok(v.issues.some(i => i.msg.includes('أسبق')));
  assert.ok(v.issues.some(i => i.msg.includes('صيغة توقيت')));
  const out = validateRows([head, row(base)], { ...ctx, inScope: () => false });
  // صف قطاع آخر في الملف الموحد: يُتخطى (لا يُضاف) ولا يُعد خطأ
  assert.ok(out.issues.some(i => i.level === 'skip' && i.msg.includes('قطاعًا آخر')));
  assert.equal(out.summary.valid, 0); assert.equal(out.summary.errors, 0); assert.equal(out.summary.skipped, 1);
  // المرجع الموجود مسبقًا يُتخطى أيضًا ولا يُعد خطأ، والمكرر داخل الملف يبقى خطأ
  assert.ok(v.issues.some(i => i.level === 'skip' && i.msg.includes('موجود مسبقًا')));
  assert.ok(v.issues.some(i => i.level === 'error' && i.msg.includes('مكرر داخل الملف')));
});
test('CSV يدعم الاقتباس و BOM', () => {
  assert.deepEqual(parseCsv('﻿a,b\n"x,1",2\n'), [['a', 'b'], ['x,1', '2']]);
});
test('التوقع غير متاح عند نقص البيانات أو عدم ضبط الحدود', () => {
  const now = Date.now();
  const few = Array.from({ length: 50 }, (_, i) => now - i * 3600000);
  assert.equal(forecastSector({ sectorId: 'NJ', incidentTimes: few, activeTeams: 3, settings: demo, now }).status, 'insufficient');
  assert.equal(forecastSector({ sectorId: 'NJ', incidentTimes: few, activeTeams: 3, settings: prod, now }).status, 'not_configured');
});

test('ملاحظة الرفع: تُحذف الأرقام الطويلة (عربية وإنجليزية) وتبقى الأرقام القصيرة', async () => {
  const { sanitizeNote } = await import('../server/importer.js');
  const a = sanitizeNote('اتصل على ٠٥٥١٢٣٤٥٦٧ ثم انتظار 20 دقيقة');
  assert.ok(a.redacted && !a.text.includes('0551234567') && a.text.includes('20'));
  assert.equal(sanitizeNote('هوية 1012345678').text.includes('1012345678'), false);
  assert.equal(sanitizeNote('x'.repeat(400)).text.length, 300);
});

test('مستهدف ترميز البلاغ يسبق النوع والأولوية، ومستهدف القطاع يسبقه', async () => {
  const { targetFor } = await import('../server/kpi.js');
  const s = defaultSettings('demo');
  const inc = { sectorId: 'NJ', type: 'cardiac', priority: 'P1', incidentCode: 'C01' };
  assert.equal(targetFor(s, inc, 'response'), 14);
  assert.equal(targetFor(s, { ...inc, incidentCode: 'ZZZ' }, 'response'), 15);
  s.targets.bySector = { NJ: { P1: { response: 30 } } };
  assert.equal(targetFor(s, inc, 'response'), 30);
});

test('محوّل التصدير: التاريخ الأمريكي، اليوم أولًا عند الحاجة، وتصنيف النوع', async () => {
  const { toIsoLocal, guessType } = await import('../server/dispatch-export.js');
  assert.equal(toIsoLocal(' 1/31/2026 3:17:55 PM'), '2026-01-31 15:17:55');
  assert.equal(toIsoLocal('1/31/2026 12:05:00 AM'), '2026-01-31 00:05:00');
  assert.equal(toIsoLocal('31/1/2026 13:05', true), '2026-01-31 13:05:00');
  assert.equal(toIsoLocal('2026-01-31 10:00:00'), '2026-01-31 10:00:00');
  assert.equal(guessType('تصادم مروري / حادثة مواصلات'), 'rta');
  assert.equal(guessType('ألم الظهر (غير مرتبط بإصابة)'), 'medical');
  assert.equal(guessType('سقوط'), 'trauma');
});

test('قراءة الإحداثيات: أرقام أو رابط خرائط Google', async () => {
  const { parseCoords } = await import('../server/dispatch-export.js');
  assert.deepEqual(parseCoords('17.4933, 44.1277'), { lat: 17.4933, lng: 44.1277 });
  assert.deepEqual(parseCoords('17.4933،44.1277'), { lat: 17.4933, lng: 44.1277 });
  assert.deepEqual(parseCoords('https://www.google.com/maps/place/x/@17.4933,44.1277,15z'), { lat: 17.4933, lng: 44.1277 });
  assert.deepEqual(parseCoords('https://maps.google.com/?q=17.5,44.13'), { lat: 17.5, lng: 44.13 });
  assert.equal(parseCoords('حي الفيصلية'), null);
  assert.equal(parseCoords('120.5, 44'), null);
});
