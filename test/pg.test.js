// اختبار تخزين PostgreSQL — يعمل فقط عند ضبط TEST_DATABASE_URL (قاعدة اختبار فارغة مخصصة).
// مثال: TEST_DATABASE_URL=postgres://user:pass@localhost:5432/nabd_test npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const URL_ = process.env.TEST_DATABASE_URL;
const skip = !URL_ && 'TEST_DATABASE_URL غير مضبوط';

if (URL_) {
  process.env.APP_MODE = 'production';
  process.env.DATABASE_URL = URL_;
  process.env.DATA_ENCRYPTION_KEY = crypto.randomBytes(32).toString('base64');
}


test('PostgreSQL: حفظ تزايدي مشفّر، تتبع التعديل والحذف، وسلسلة التدقيق بعد إعادة التحميل', { skip }, async () => {
  const { store } = await import('../server/store.js');
  const { PgPersistence } = await import('../server/pg-persistence.js');
  // تنظيف قاعدة الاختبار
  const probe = new PgPersistence({ url: URL_, collections: [], encrypt: x => x, decrypt: x => x });
  await probe.connect();
  await probe.pool.query('TRUNCATE nabd_records; TRUNCATE nabd_meta;');
  await probe.close();

  assert.equal(await store.open(), false);
  store.data.sectors.push({ id: 'NJ', code: 'NJ', name: 'نجران' });
  for (let i = 0; i < 1200; i++) store.data.incidents.push({ id: `INC-${i}`, ref: `R${i}`, sectorId: 'NJ', priority: 'P1', delayReasons: [], times: { received_at: new Date().toISOString() } });
  store.audit(null, 'test.one', 'x');
  store.audit(null, 'test.two', 'y');
  await store.close();

  // البيانات الخام مشفّرة: لا يظهر نص البلاغ أو اسم القطاع
  const probe2 = new PgPersistence({ url: URL_, collections: [], encrypt: x => x, decrypt: x => x });
  await probe2.connect();
  const raw = await probe2.pool.query("SELECT data FROM nabd_records WHERE collection IN ('incidents','sectors') LIMIT 50");
  for (const r of raw.rows) { const t = r.data.toString('latin1'); assert.ok(t.startsWith('NBD1')); assert.ok(!t.includes('INC-') && !t.includes('sectorId')); }
  const cnt = await probe2.pool.query("SELECT count(*)::int AS n FROM nabd_records WHERE collection='incidents'");
  assert.equal(cnt.rows[0].n, 1200);

  // إعادة التحميل + تعديل بلاغ قائم (markDirty) + حذف بلاغ + تعديل مجموعة صغيرة
  for (const c of Object.keys(store.data)) if (Array.isArray(store.data[c])) store.data[c] = [];
  assert.equal(await store.open(), true);
  assert.equal(store.data.incidents.length, 1200);
  assert.equal(store.data.incidents[0].id, 'INC-0', 'ترتيب الإدراج محفوظ');
  assert.deepEqual(store.verifyAuditChain(), { ok: true, count: 2 });
  const inc = store.data.incidents.find(i => i.id === 'INC-7');
  inc.delayReasons.push({ stage: 'response', reason: 'traffic' }); store.markDirty('incidents', inc.id);
  store.data.incidents = store.data.incidents.filter(i => i.id !== 'INC-9');
  store.data.sectors[0].name = 'نجران (معدّل)';
  store.settings.targets.bySector = { NJ: { P1: { response: 9 } } };
  await store.close();

  for (const c of Object.keys(store.data)) if (Array.isArray(store.data[c])) store.data[c] = [];
  await store.open();
  assert.equal(store.data.incidents.length, 1199);
  assert.equal(store.data.incidents.find(i => i.id === 'INC-7').delayReasons[0].reason, 'traffic');
  assert.ok(!store.data.incidents.some(i => i.id === 'INC-9'));
  assert.equal(store.data.sectors[0].name, 'نجران (معدّل)');
  assert.equal(store.settings.targets.bySector.NJ.P1.response, 9);
  assert.equal(store.verifyAuditChain().ok, true);
  await store.close();
  await probe2.pool.query('TRUNCATE nabd_records; TRUNCATE nabd_meta;');
  await probe2.close();
});
