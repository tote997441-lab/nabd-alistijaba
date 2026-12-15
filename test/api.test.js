// اختبارات تكامل على خادم العرض: الصلاحيات على مستوى البيانات وواجهات API ومسارات العمل.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

const PORT = 18000 + Math.floor(Math.random() * 1000);
const B = `http://127.0.0.1:${PORT}`;
let srv;
before(async () => {
  srv = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, APP_MODE: 'demo', PORT: String(PORT), HOST: '127.0.0.1' }, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { if ((await fetch(B + '/healthz')).ok) return; } catch {} await new Promise(r => setTimeout(r, 250)); }
  throw new Error('server did not start');
});
after(() => srv.kill());

async function session(username) {
  const r = await fetch(B + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'nabd' }, body: JSON.stringify({ username, password: 'Demo@2026' }) });
  assert.equal(r.status, 200);
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const call = async (path, method = 'GET', body) => {
    const res = await fetch(B + path, { method, headers: { cookie, 'Content-Type': 'application/json', 'X-Requested-With': 'nabd' }, body: body ? JSON.stringify(body) : undefined });
    const ct = res.headers.get('content-type') || '';
    return { status: res.status, body: ct.includes('json') ? await res.json() : await res.text() };
  };
  return call;
}

test('بدون جلسة: 401، والطلبات المعدّلة بلا ترويسة CSRF مرفوضة', async () => {
  assert.equal((await fetch(B + '/api/incidents')).status, 401);
  const r = await fetch(B + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(r.status, 403);
});

test('المسعف: فرقته فقط، بلا ملاحظات المشرف الخاصة، وموقع تقريبي', async () => {
  const m = await session('demo.medic');
  assert.equal((await m('/api/teams/NJ-C2-T1')).status, 403);
  const own = await m('/api/teams/NJ-C1-T1');
  assert.equal(own.status, 200);
  assert.equal(own.body.privateNotes, undefined);
  assert.ok(own.body.recent.every(i => i.teamId === 'NJ-C1-T1' && i.location.precision === 'approx'));
  assert.equal((await m('/api/team-notes')).status, 403);
  const inc = await m('/api/incidents?days=30');
  assert.ok(inc.body.items.every(i => i.teamId === 'NJ-C1-T1'));
  assert.equal((await m(`/api/incidents/${inc.body.items[0].id}/corrections`, 'POST', { event: 'on_scene_at', newValue: new Date().toISOString(), reason: 'xxxxxxxxxxxx' })).status, 403);
  assert.equal((await m('/api/map/data')).status, 403);
  const ov = await m('/api/dashboard/overview');
  assert.equal(ov.status, 200);
  assert.equal(ov.body.sectors.length, 4);
});

test('مشرف القطاع: قطاعه فقط؛ التصحيح الموثق يحفظ الأصل ويُدقّق', async () => {
  const s = await session('demo.supervisor');
  assert.equal((await s('/api/sectors/SH')).status, 403);
  const list = await s('/api/incidents?days=3');
  assert.ok(list.body.items.length && list.body.items.every(i => i.sectorId === 'NJ'));
  const inc = list.body.items.find(i => i.status === 'closed' && i.times.on_scene_at);
  const nv = new Date(new Date(inc.times.on_scene_at).getTime() - 30000).toISOString();
  assert.equal((await s(`/api/incidents/${inc.id}/corrections`, 'POST', { event: 'on_scene_at', newValue: nv, reason: 'قصير' })).status, 400);
  const c = await s(`/api/incidents/${inc.id}/corrections`, 'POST', { event: 'on_scene_at', newValue: nv, reason: 'تأخر ضغط زر الوصول؛ تم التحقق من السجل' });
  assert.equal(c.status, 200);
  const d = await s(`/api/incidents/${inc.id}`);
  assert.equal(d.body.originalTimes.on_scene_at, inc.times.on_scene_at);
  assert.equal(d.body.incident.times.on_scene_at, nv);
});

test('مسؤول الصيانة: قسمه فقط ولا بلاغات أو مؤشرات فرق؛ مسار الإغلاق يتطلب التأكيد', async () => {
  const mo = await session('demo.maintenance');
  assert.equal((await mo('/api/incidents')).status, 403);
  assert.equal((await mo('/api/teams/NJ-C1-T1')).status, 403);
  const medic = await session('demo.medic');
  const created = await medic('/api/maintenance', 'POST', { department: 'المركبات', priority: 'high', faultType: 'اختبار', description: 'وصف اختبار' });
  assert.equal(created.status, 200);
  const id = created.body.id;
  const list = await mo('/api/maintenance');
  assert.ok(list.body.items.every(x => x.department === 'المركبات'));
  assert.equal((await mo(`/api/maintenance/${id}`, 'PATCH', { status: 'done' })).status, 400); // انتقال غير مسموح
  assert.equal((await mo(`/api/maintenance/${id}`, 'PATCH', { status: 'received', assignee: 'فني' })).status, 200);
  assert.equal((await mo(`/api/maintenance/${id}`, 'PATCH', { status: 'done', note: 'تم' })).status, 400); // بلا تأكيد
  const done = await mo(`/api/maintenance/${id}`, 'PATCH', { status: 'done', note: 'تم الإصلاح', confirmed: true });
  assert.equal(done.body.completion.text, 'نعم، انتهت المشكلة');
  const notifs = await medic('/api/notifications');
  assert.ok(notifs.body.items.some(n => n.title.includes(id)));
  const med2 = await session('demo.maintenance.med');
  assert.ok((await med2('/api/maintenance')).body.items.every(x => x.department === 'الأجهزة الطبية'));
});

test('التموين: الصرف ينقص المخزون ولا يتجاوز الرصيد', async () => {
  const medic = await session('demo.medic'), so = await session('demo.supply');
  const inv0 = (await so('/api/inventory')).body.find(i => i.id === 'SUP-002');
  const r = await medic('/api/supply', 'POST', { itemId: 'SUP-002', quantity: 5, priority: 'medium', reason: 'اختبار' });
  for (const st of ['received', 'preparing']) assert.equal((await so(`/api/supply/${r.body.id}`, 'PATCH', { status: st })).status, 200);
  assert.equal((await so(`/api/supply/${r.body.id}`, 'PATCH', { status: 'delivered', dispensedQty: 99999 })).status, 400);
  assert.equal((await so(`/api/supply/${r.body.id}`, 'PATCH', { status: 'delivered', dispensedQty: 5 })).status, 200);
  assert.equal((await so('/api/inventory')).body.find(i => i.id === 'SUP-002').stock, inv0.stock - 5);
  assert.equal((await so('/api/incidents')).status, 403);
});

test('مدير النظام: لا اطلاع على البلاغات إلا بتفويض موثق مؤقت', async () => {
  const a = await session('demo.admin');
  assert.equal((await a('/api/incidents')).status, 403);
  assert.equal((await a('/api/admin/delegations', 'POST', { userId: 'U-009', perms: ['incident.view'], scope: 'all', reason: 'xxxxxxxxxxxx', approvedBy: 'x', reference: 'y', hours: 1 })).status, 400);
  const d = await a('/api/admin/delegations', 'POST', { userId: 'U-007', perms: ['incident.view'], scope: 'sector', sectorId: 'HB', reason: 'تحقيق في حادثة تشغيلية', approvedBy: 'مدير القطاعات', reference: 'REF-1', hours: 1 });
  assert.equal(d.status, 200);
  const mo = await session('demo.maintenance');
  const inc = await mo('/api/incidents?days=2');
  assert.equal(inc.status, 200);
  assert.ok(inc.body.items.every(i => i.sectorId === 'HB'));
  await a(`/api/admin/delegations/${d.body.id}/revoke`, 'POST');
  assert.equal((await mo('/api/incidents')).status, 403);
  const audit = await a('/api/admin/audit?action=delegation');
  assert.ok(audit.body.chain.ok); assert.ok(audit.body.items.length >= 2);
});

test('التكامل لا يُفعّل قبل الموافقات الثلاث، والقنوات الخارجية لا تُفعّل دون اعتماد', async () => {
  const a = await session('demo.admin');
  assert.equal((await a('/api/admin/integrations/INT-CAD/enable', 'POST')).status, 400);
  assert.equal((await fetch(B + '/api/v1/integrations/incidents', { method: 'POST', body: '{}' })).status, 503);
  assert.equal((await a('/api/settings/policy', 'PUT', { notificationChannels: { whatsapp: true } })).status, 400);
  for (const kind of ['owner', 'it', 'cybersecurity']) await a('/api/admin/integrations/INT-CAD/approve', 'POST', { kind, approver: 'x', reference: 'r' });
  const en = await a('/api/admin/integrations/INT-CAD/enable', 'POST');
  assert.ok(en.body.apiKey.startsWith('nbd_'));
  const r = await fetch(B + '/api/v1/integrations/incidents', { method: 'POST', headers: { Authorization: 'Bearer ' + en.body.apiKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ records: [{ incident_ref: 'API-1' }] }) });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).summary.valid, 0);
});

test('رفع البيانات: معاينة ثم اعتماد يضيف البلاغات', async () => {
  const s = await session('demo.supervisor');
  const tpl = await s('/api/import/template');
  const csv = tpl.body.replace('EXT-0001', 'EXT-TEST-1') + tpl.body.split('\n')[1].replace('EXT-0001', 'EXT-TEST-2').replace(',NJ,NJ-C1,NJ-C1-T1', ',SH,SH-C1,SH-C1-T1') + '\n';
  const p = await s('/api/import/preview', 'POST', { filename: 't.csv', contentBase64: Buffer.from(csv).toString('base64'), source: 'اختبار' });
  assert.equal(p.status, 200);
  assert.equal(p.body.summary.valid, 1); // سجل شرورة خارج نطاق مشرف نجران
  const ap = await s(`/api/import/${p.body.batchId}/approve`, 'POST');
  assert.equal(ap.body.added, 1);
});

test('التنبيهات: الاطلاع والإجراء يُسجّلان، والتحكم العملياتي يرى القطاعات الأربعة', async () => {
  const o = await session('demo.ops');
  const all = (await o('/api/alerts')).body.items;
  // بيانات العرض تضمن تنبيهات تاريخية في أكثر من قطاع أيًّا كان وقت التشغيل
  assert.ok(all.length > 0 && new Set(all.map(a => a.sectorId)).size >= 2);
  // كل مشرف يرى قطاعه فقط، ومجموع ما يراه المشرفون الأربعة = ما يراه التحكم العملياتي
  const sups = { NJ: 'demo.supervisor', SH: 'demo.supervisor.sh', HB: 'demo.supervisor.hb', YD: 'demo.supervisor.yd' };
  const seen = new Set();
  for (const [sec, u] of Object.entries(sups)) {
    const items = (await (await session(u))('/api/alerts')).body.items;
    assert.ok(items.every(a => a.sectorId === sec), `${u} يرى قطاعات أخرى`);
    items.forEach(a => seen.add(a.id));
  }
  // قد تضيف دورة التنبيه الحية تنبيهًا أثناء الاختبار، لذا نتحقق أن كل ما رآه التحكم سابقًا ضمن ما يراه المشرفون
  assert.ok(all.every(a => seen.has(a.id)));
  const s = await session('demo.supervisor');
  const mine = (await s('/api/alerts')).body.items;
  if (mine.length) {
    const v = await s(`/api/alerts/${mine[0].id}/view`, 'POST');
    assert.ok(v.body.me.viewedAt);
  }
  const other = all.find(a => a.sectorId !== 'NJ');
  assert.ok(other);
  assert.equal((await s(`/api/alerts/${other.id}/view`, 'POST')).status, 403);
  assert.equal((await s(`/api/alerts/${other.id}/escalate`, 'POST', { text: 'x' })).status, 403);
});

test('المنافسة: ترتيب كامل لأكثر من 50 فرقة، موقع فرقتي، وبلا بيانات مرضى', async () => {
  const m = await session('demo.medic');
  for (const period of ['week', 'month']) {
    const c = await m(`/api/dashboard/competition?period=${period}&stage=response`);
    assert.equal(c.status, 200);
    assert.ok(c.body.total + c.body.unrankedCount >= 50, 'كل الفرق محسوبة');
    assert.ok(c.body.mine && c.body.mine.of === c.body.rows.length);
    const ranks = c.body.rows.map(r => r.rank);
    assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b));
    const txt = JSON.stringify(c.body);
    for (const k of ['patient', 'nationalId', 'phone', 'diagnosis']) assert.ok(!txt.includes(k));
  }
  const ov = await m('/api/dashboard/overview?days=365');
  assert.equal(ov.status, 200);
  assert.ok(ov.body.rankings.volume.length >= 50 && ov.body.rankings.totalTeams >= 50);
  assert.ok(ov.body.rankings.position.volume.rank >= 1);
});

test('مستهدفات القطاع: المشرف يعدّل قطاعه فقط مع سبب إلزامي، والتعديل مُدقّق ويؤثر في الالتزام', async () => {
  const s = await session('demo.supervisor');
  const targets = { P1: { response: 30 }, P2: { response: 40 }, P3: { response: 60 } };
  assert.equal((await s('/api/settings/sector-targets/SH', 'PUT', { targets, reason: 'محاولة' })).status, 403);
  assert.equal((await s('/api/settings/sector-targets/NJ', 'PUT', { targets })).status, 400);
  const before = (await s('/api/sectors/NJ?days=14')).body;
  const ok = await s('/api/settings/sector-targets/NJ', 'PUT', { targets, reason: 'اختبار: ظروف طرق القطاع' });
  assert.equal(ok.status, 200);
  const after = (await s('/api/sectors/NJ?days=14')).body;
  assert.ok(after.summary.stats.response.compliance > before.summary.stats.response.compliance);
  assert.equal((await s('/api/settings/operational', 'PUT', { targets: {} })).status, 403);
  const a = await session('demo.manager');
  const audit = await a('/api/admin/audit?action=settings.sector_targets.update');
  if (audit.status === 200) assert.ok(JSON.stringify(audit.body).includes('settings.sector_targets.update'));
  assert.equal((await (await session('demo.medic'))('/api/settings/sector-targets/NJ', 'PUT', { targets, reason: 'x' })).status, 403);
  assert.equal((await s('/api/settings/sector-targets/NJ', 'DELETE')).status, 200);
});

test('الفترات الطويلة: ربع سنة أسبوعي وسنة شهرية', async () => {
  const s = await session('demo.supervisor');
  const q = await s('/api/sectors/NJ?days=90');
  assert.equal(q.body.series.granularity, 'week');
  const y = await s('/api/sectors/NJ?days=365');
  assert.equal(y.body.series.granularity, 'month');
  assert.ok(y.body.series.sector.length >= 12 && y.body.series.sector.length <= 13);
});

test('الترميز والملاحظات في الرفع: الأولوية من الترميز، حذف الأرقام، والتحكم العملياتي يرفع', async () => {
  const o = await session('demo.ops');
  const tpl = (await o('/api/import/template')).body;
  const [head, row] = tpl.replace(/^﻿/, '').trim().split('\n');
  const cols = head.split(','), vals = row.split(',');
  const set = (k, v) => { vals[cols.indexOf(k)] = v; };
  set('incident_ref', 'EXT-CODE-1'); set('incident_code', 'C01'); set('priority', ''); set('note_code', 'N06|X99');
  set('notes', 'العنوان غير واضح وتم الاتصال على 0551234567');
  const p = await o('/api/import/preview', 'POST', { filename: 'c.csv', contentBase64: Buffer.from(head + '\n' + vals.join(',') + '\n').toString('base64'), source: 'اختبار الترميز' });
  assert.equal(p.status, 200);
  assert.equal(p.body.summary.valid, 1);
  const msgs = JSON.stringify(p.body.issues);
  assert.ok(msgs.includes('حُذفت أرقام طويلة'));
  assert.ok(msgs.includes('X99'));
  assert.ok(!JSON.stringify(p.body).includes('0551234567'));
  assert.equal((await o(`/api/import/${p.body.batchId}/approve`, 'POST')).body.added, 1);
});

test('المشاكل المتكررة: للمشرفين والمدراء فقط، والمشرف يرى قطاعه فقط', async () => {
  assert.equal((await (await session('demo.medic'))('/api/insights/recurring')).status, 403);
  assert.equal((await (await session('demo.maintenance'))('/api/insights/recurring')).status, 403);
  const s = await session('demo.supervisor');
  const r = await s('/api/insights/recurring?days=30');
  assert.equal(r.status, 200);
  assert.equal(r.body.sectorId, 'NJ');
  assert.ok(r.body.codes.length && r.body.codes[0].n >= r.body.codes.at(-1).n);
  assert.ok(r.body.repeated.every(x => x.sectorId === 'NJ'));
  assert.equal((await s('/api/insights/recurring?sectorId=SH')).status, 403);
  const txt = JSON.stringify(r.body);
  for (const k of ['DEMO-1', 'patientRef', 'ref"']) assert.ok(!txt.includes(k));
  const m = await session('demo.manager');
  const all = await m('/api/insights/recurring?days=30');
  assert.equal(all.status, 200); assert.equal(all.body.sectorId, '');
  assert.equal((await (await session('demo.ops'))('/api/insights/recurring')).status, 200);
});

test('كتالوج الترميز: يعدّله المسؤول عن المستهدفات فقط مع سبب، ومستهدف الترميز يُطبق', async () => {
  const s = await session('demo.supervisor');
  assert.equal((await s('/api/settings/codes')).status, 200);
  assert.equal((await s('/api/settings/codes', 'PUT', { incidentCodes: [], reason: 'x' })).status, 403);
  const m = await session('demo.manager');
  const cur = (await m('/api/settings/codes')).body;
  assert.equal((await m('/api/settings/codes', 'PUT', { incidentCodes: cur.incidentCodes })).status, 400);
  assert.equal((await m('/api/settings/codes', 'PUT', { incidentCodes: [{ code: 'A1', priority: 'P9' }], reason: 'خطأ' })).status, 400);
  const before = (await m('/api/insights/recurring?days=30')).body.incidentCodes.find(c => c.code === 'C01');
  const ic = cur.incidentCodes.map(c => c.code === 'C01' ? { ...c, targets: { response: 120 } } : c);
  const ok = await m('/api/settings/codes', 'PUT', { incidentCodes: ic, noteCodes: cur.noteCodes, reason: 'اختبار مستهدف الترميز' });
  assert.equal(ok.status, 200);
  const after = (await m('/api/insights/recurring?days=30')).body.incidentCodes.find(c => c.code === 'C01');
  assert.ok(after.compliance > before.compliance && after.target === 120);
  await m('/api/settings/codes', 'PUT', { incidentCodes: cur.incidentCodes, noteCodes: cur.noteCodes, reason: 'إرجاع' });
});

test('قالب Excel الفارغ: يُنزَّل لمن يملك الرفع، ومعاينته بلا صفوف بيانات', async () => {
  const s = await session('demo.supervisor');
  const login = await fetch(B + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'nabd' }, body: JSON.stringify({ username: 'demo.supervisor', password: 'Demo@2026' }) });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const r = await fetch(B + '/api/import/template.xlsx', { headers: { cookie } });
  assert.equal(r.status, 200);
  const buf = Buffer.from(await r.arrayBuffer());
  assert.equal(buf.subarray(0, 2).toString(), 'PK');
  const p = await s('/api/import/preview', 'POST', { filename: 'نموذج.xlsx', contentBase64: buf.toString('base64'), source: 'اختبار' });
  assert.equal(p.body.summary.total, 0);
  assert.ok(p.body.issues.some(i => i.msg.includes('لا توجد صفوف')));
  assert.equal((await (await session('demo.medic'))('/api/import/template.xlsx')).status, 403);
});

test('ملف تصدير نظام الترحيل: يُتعرف عليه ويُحوَّل، بلا أسماء الموظفين، والسحب لا يتطلب الوصول، والتقرير التنفيذي للمدراء', async () => {
  const s = await session('demo.supervisor');
  // بيانات مصطنعة بنفس أعمدة التصدير (لا علاقة لها بأي بلاغ حقيقي)
  const H = '#,رقم البلاغ,تاريخ البلاغ,نوع البلاغ,الفرقة,الحالة,وقت الارسال,القبول / الرفض,التحرك,الوصول,المباشرة,المغادرة,الإغلاق,نوع الفرقة,مرحل الفرقة,سبب الالغاء,سبب الرفض';
  const rows = [
    '1,901,11/3/2025 9:15:00 PM,29 تصادم مروري / حادثة مواصلات,NJ-C1-T1,إغلاق المهمة,11/3/2025 9:15:30 PM,11/3/2025 9:15:45 PM,11/3/2025 9:16:30 PM,11/3/2025 9:22:00 PM,11/3/2025 9:23:00 PM,11/3/2025 9:35:00 PM,11/3/2025 9:50:00 PM,اسعاف,موظف تجريبي,,',
    '2,901,11/3/2025 9:15:00 PM,29 تصادم مروري / حادثة مواصلات,NJ-C1-T2,سحب الفريق,11/3/2025 9:16:00 PM,11/3/2025 9:16:10 PM,,,,,11/3/2025 9:18:00 PM,اسعاف,موظف تجريبي,لعدم الحاجة إليها,',
    '3,902,11/4/2025 1:05:00 AM,5 ألم الظهر (غير مرتبط بإصابة),NJ-C1-T1,إغلاق المهمة,11/4/2025 1:05:20 AM,11/4/2025 1:05:30 AM,11/4/2025 1:06:40 AM,11/4/2025 1:12:00 AM,,11/4/2025 1:30:00 AM,11/4/2025 1:45:00 AM,اسعاف,موظف تجريبي,,',
    '4,903,11/4/2025 2:00:00 AM,26 شخص مريض,XX-UNKNOWN,إغلاق المهمة,11/4/2025 2:00:20 AM,11/4/2025 2:00:30 AM,11/4/2025 2:01:00 AM,11/4/2025 2:08:00 AM,,,11/4/2025 2:40:00 AM,اسعاف,موظف تجريبي,,',
  ];
  const csv = H + '\n' + rows.join('\n') + '\n';
  const p = await s('/api/import/preview', 'POST', { filename: 'export.csv', contentBase64: Buffer.from(csv).toString('base64'), source: 'اختبار' });
  assert.equal(p.status, 200);
  assert.equal(p.body.format.format, 'dispatch_export');
  assert.ok(p.body.format.dropped.some(d => d.includes('مرحل')));
  assert.deepEqual(p.body.format.unknownTeams.map(t => t.code), ['XX-UNKNOWN']);
  assert.equal(p.body.summary.valid, 3);
  assert.ok(!JSON.stringify(p.body).includes('موظف تجريبي'), 'اسم الموظف لا يظهر في المعاينة');
  const pv = p.body.preview.find(r => r.team_code === 'NJ-C1-T2');
  assert.equal(pv.status, 'cancelled'); assert.equal(pv.received_at, '2025-11-03 21:15:00');
  assert.equal(p.body.preview.find(r => r.incident_code === '5').type, 'medical');
  const ap = await s(`/api/import/${p.body.batchId}/approve`, 'POST');
  assert.equal(ap.body.added, 3);
  // إعادة رفع الملف نفسه: كلها مكررة
  const again = await s('/api/import/preview', 'POST', { filename: 'export.csv', contentBase64: Buffer.from(csv).toString('base64'), source: 'اختبار' });
  assert.equal(again.body.summary.duplicates, 3);
  const rep = await s('/api/reports/executive?from=2025-11-01&to=2025-11-30');
  assert.equal(rep.status, 200);
  assert.equal(rep.body.summary.incidents, 2); assert.equal(rep.body.summary.dispatches, 3); assert.equal(rep.body.summary.withdrawn, 1);
  assert.equal(rep.body.withdrawals[0].reason, 'لعدم الحاجة إليها');
  assert.equal(rep.body.scope.sectorId, 'NJ');
  assert.ok(rep.body.findings.items.length > 0);
  assert.equal((await s('/api/reports/executive?sectorId=SH')).status, 403);
  assert.equal((await (await session('demo.medic'))('/api/reports/executive')).status, 403);
});

test('مواقع البلاغات من ملف التصدير تظهر في «آخر ملف معتمد» على الخريطة، وإشعار داخلي لمن يقع ضمن نطاقه', async () => {
  const s = await session('demo.supervisor');
  const H = 'رقم البلاغ,تاريخ البلاغ,نوع البلاغ,الفرقة,الحالة,وقت الارسال,القبول / الرفض,التحرك,الوصول,الإغلاق,الإحداثيات';
  const rows = [
    '7701,11/5/2025 9:15:00 PM,26 شخص مريض,NJ-C1-T1,إغلاق المهمة,11/5/2025 9:15:30 PM,11/5/2025 9:15:50 PM,11/5/2025 9:16:30 PM,11/5/2025 9:22:00 PM,11/5/2025 9:50:00 PM,"17.4933, 44.1277"',
    '7702,11/5/2025 10:15:00 PM,26 شخص مريض,NJ-C1-T1,إغلاق المهمة,11/5/2025 10:15:30 PM,11/5/2025 10:15:50 PM,11/5/2025 10:16:30 PM,11/5/2025 10:22:00 PM,11/5/2025 10:50:00 PM,"https://www.google.com/maps/@17.51,44.15,14z"',
    '7703,11/5/2025 11:15:00 PM,26 شخص مريض,NJ-C1-T1,إغلاق المهمة,11/5/2025 11:15:30 PM,11/5/2025 11:15:50 PM,11/5/2025 11:16:30 PM,11/5/2025 11:22:00 PM,11/5/2025 11:50:00 PM,',
  ];
  const csv = H + '\n' + rows.join('\n') + '\n';
  const p = await s('/api/import/preview', 'POST', { filename: 'loc.csv', contentBase64: Buffer.from(csv).toString('base64'), source: 'اختبار' });
  assert.equal(p.status, 200);
  assert.equal(p.body.format.hasLocation, true); assert.equal(p.body.format.located, 2);
  const ap = await s(`/api/import/${p.body.batchId}/approve`, 'POST');
  assert.equal(ap.body.added, 3);
  const m = await s('/api/map/data?batch=latest');
  assert.equal(m.status, 200);
  assert.equal(m.body.batch.added, 3); assert.equal(m.body.batch.noLocation, 1);
  assert.equal(m.body.incidents.length, 2);
  assert.ok(m.body.incidents.every(i => i.location && Math.abs(i.location.lat - 17.5) < 0.1));
  // المدير يصله إشعار داخلي، ومسؤول التموين (خارج النطاق) لا
  const mg = await (await session('demo.manager'))('/api/notifications');
  assert.ok(mg.body.items.some(n => n.kind === 'data_update' && n.body.includes('3')));
  const sp = await (await session('demo.supply'))('/api/notifications');
  assert.ok(!sp.body.items.some(n => n.kind === 'data_update'));
  // مواقع المراكز متاحة في الهيكل
  const st = await s('/api/structure');
  assert.ok(st.body.centers.some(c => c.location && typeof c.location.lat === 'number'));
});

test('مشرف القطاع يضيف ويعدّل مراكز وفرق قطاعه فقط، ونقل الفرق وإعادة تسمية القطاع لمدير النظام', async () => {
  const s = await session('demo.supervisor'); // قطاع نجران
  const c = await s('/api/admin/centers', 'POST', { sectorId: 'NJ', name: 'مركز اختبار المشرف', code: 'NJ-SUPT', lat: '17.5', lng: '44.1' });
  assert.equal(c.status, 200);
  assert.equal((await s('/api/admin/centers/NJ-SUPT', 'PATCH', { name: 'مركز اختبار المشرف 2' })).status, 200);
  const t = await s('/api/admin/teams', 'POST', { centerId: 'NJ-SUPT', name: 'فرقة اختبار', code: 'NP-9-9-9-TST' });
  assert.equal(t.status, 200); assert.equal(t.body.sectorId, 'NJ');
  assert.equal((await s('/api/admin/teams/NP-9-9-9-TST', 'PATCH', { unit: 'وحدة 9' })).status, 200);
  // خارج قطاعه: ممنوع
  assert.equal((await s('/api/admin/centers', 'POST', { sectorId: 'SH', name: 'x', code: 'SH-SUPT' })).status, 403);
  const shCenter = (await s('/api/structure')).body.centers.find(x => x.sectorId === 'SH');
  assert.equal((await s('/api/admin/teams', 'POST', { centerId: shCenter.id, name: 'x', code: 'SH-X-TST' })).status, 403);
  assert.equal((await s(`/api/admin/centers/${shCenter.id}`, 'PATCH', { name: 'x' })).status, 403);
  assert.equal((await s('/api/admin/sectors/NJ', 'PATCH', { name: 'x' })).status, 403);
  // المسعف لا يملك الصلاحية
  assert.equal((await (await session('demo.medic'))('/api/admin/teams', 'POST', { centerId: 'NJ-SUPT', name: 'x', code: 'NJ-MED-TST' })).status, 403);
});

test('الملف الموحد لكل القطاعات: المشرف يضيف قطاعه فقط وتُتخطى البقية بلا أخطاء، والتحكم يضيف الباقي، وإعادة الرفع تُتخطى', async () => {
  const H = '#,رقم البلاغ,تاريخ البلاغ,نوع البلاغ,الفرقة,الحالة,وقت الارسال,القبول / الرفض,التحرك,الوصول,المباشرة,المغادرة,الإغلاق,نوع الفرقة,مرحل الفرقة,سبب الالغاء,سبب الرفض';
  const t = m => `11/20/2025 3:${String(m).padStart(2, '0')}:00 PM`;
  const row = (n, team) => `${n},U${n},${t(0)},26 شخص مريض,${team},إغلاق المهمة,${t(1)},${t(2)},${t(3)},${t(10)},${t(11)},${t(30)},${t(50)},اسعاف,موظف تجريبي,,`;
  const csv = [H, row(1, 'NJ-C1-T1'), row(2, 'NJ-C1-T2'), row(3, 'SH-C1-T1'), row(4, 'HB-C1-T1'), row(5, 'YD-C1-T1')].join('\n') + '\n';
  const b64 = Buffer.from(csv).toString('base64');
  const s = await session('demo.supervisor');
  const p = await s('/api/import/preview', 'POST', { filename: 'all.csv', contentBase64: b64, source: 'ملف موحد' });
  assert.deepEqual([p.body.summary.valid, p.body.summary.errors, p.body.summary.skipped], [2, 0, 3]);
  assert.ok(p.body.format.dropped.includes('مرحل الفرقة'), 'اسم العمود كما ورد في الملف');
  assert.equal((await s(`/api/import/${p.body.batchId}/approve`, 'POST')).body.added, 2);
  const o = await session('demo.ops');
  const p2 = await o('/api/import/preview', 'POST', { filename: 'all.csv', contentBase64: b64, source: 'ملف موحد' });
  assert.deepEqual([p2.body.summary.valid, p2.body.summary.errors, p2.body.summary.skipped, p2.body.summary.duplicates], [3, 0, 2, 2]);
  assert.equal((await o(`/api/import/${p2.body.batchId}/approve`, 'POST')).body.added, 3);
  const p3 = await o('/api/import/preview', 'POST', { filename: 'all.csv', contentBase64: b64, source: 'ملف موحد' });
  assert.deepEqual([p3.body.summary.valid, p3.body.summary.errors, p3.body.summary.skipped], [0, 0, 5]);
  assert.equal((await o(`/api/import/${p3.body.batchId}/reject`, 'POST')).status, 200);
});

test('العرض التجريبي: ملف تجريبي جاهز بصيغة تصدير نظام الترحيل يُرفع ويُعتمد ضمن نطاق المستخدم', async () => {
  for (const [u, n] of [['demo.ops', 24], ['demo.supervisor', 6]]) {
    const s = await session(u);
    const f = await s('/api/import/sample.csv');
    assert.equal(f.status, 200);
    const p = await s('/api/import/preview', 'POST', { filename: 'demo-dispatch-export.csv', contentBase64: Buffer.from(f.body).toString('base64'), source: 'ملف تجريبي' });
    assert.equal(p.body.format.format, 'dispatch_export');
    assert.deepEqual([p.body.summary.valid, p.body.summary.errors, p.body.summary.skipped], [n, 0, 0]);
    assert.ok(!JSON.stringify(p.body).includes('موظف تجريبي'));
    assert.equal((await s(`/api/import/${p.body.batchId}/approve`, 'POST')).body.added, n);
  }
  assert.equal((await (await session('demo.medic'))('/api/import/sample.csv')).status, 403);
});
