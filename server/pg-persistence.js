// طبقة حفظ PostgreSQL لوضع التشغيل: تحفظ كل سجل صفًّا مستقلًا مشفّرًا (AES-256-GCM بمفتاح DATA_ENCRYPTION_KEY)،
// وتكتب التغييرات فقط بدل إعادة كتابة كل البيانات، فتتحمل سنوات من البلاغات لأكثر من 50 فرقة.
// يبقى التطبيق يعمل على نسخة في الذاكرة (لسرعة حساب المؤشرات)، وقاعدة البيانات هي المصدر الدائم.
//
// قواعد التتبع:
//  - audit و forecastLog: إلحاقية فقط (تُضاف ولا تُعدَّل).
//  - incidents: الأكبر حجمًا؛ تُتتبع الإضافة والحذف تلقائيًا، وأي تعديل داخل بلاغ قائم يجب أن يُعلَّم بـ store.markDirty.
//  - بقية المجموعات صغيرة: يُكتشف أي تغيير بمقارنة نسختها النصية.
import { createRequire } from 'node:module';

const APPEND_ONLY = new Set(['audit', 'forecastLog']);
const TRACKED = new Set(['incidents']);
const META_KEYS = ['settings', 'meta'];
const BATCH = 500;

async function loadDriver() {
  try { return (await import('pg')).default; } catch (e) {
    // مسار بديل اختياري عندما تكون الحزمة مثبتة خارج مجلد المشروع
    if (process.env.NABD_PG_MODULE) return createRequire(import.meta.url)(process.env.NABD_PG_MODULE);
    throw new Error('حزمة PostgreSQL (pg) غير مثبتة. شغّل: npm install --include=optional', { cause: e });
  }
}

export class PgPersistence {
  constructor({ url, ssl, encrypt, decrypt, collections }) {
    this.url = url; this.ssl = ssl; this.encrypt = encrypt; this.decrypt = decrypt; this.collections = collections;
    this.snap = {}; this.metaSnap = {}; this.dirty = new Map(); this.chain = Promise.resolve(); this.pending = false;
  }

  async connect() {
    const pg = await loadDriver();
    const ssl = this.ssl === 'disable' ? false : this.ssl === 'no-verify' ? { rejectUnauthorized: false } : this.ssl ? { rejectUnauthorized: true } : undefined;
    this.pool = new pg.Pool({ connectionString: this.url, ssl, max: 4, application_name: 'nabd-alistijaba' });
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS nabd_records (
        ord bigint GENERATED ALWAYS AS IDENTITY,
        collection text NOT NULL,
        id text NOT NULL,
        data bytea NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (collection, id)
      );
      CREATE INDEX IF NOT EXISTS nabd_records_ord ON nabd_records (collection, ord);
      CREATE TABLE IF NOT EXISTS nabd_meta (key text PRIMARY KEY, data bytea NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());`);
  }

  // تحميل كل البيانات إلى الذاكرة بترتيب الإدراج (مهم لسلسلة التدقيق والترتيب الزمني)
  async load(data) {
    const meta = await this.pool.query('SELECT key, data FROM nabd_meta');
    if (!meta.rows.length) { this.#snapshot(data); return false; }
    for (const r of meta.rows) if (META_KEYS.includes(r.key)) data[r.key] = JSON.parse(this.decrypt(r.data).toString('utf8'));
    for (const c of this.collections) data[c] = [];
    const res = await this.pool.query('SELECT collection, data FROM nabd_records ORDER BY collection, ord');
    for (const r of res.rows) if (data[r.collection]) data[r.collection].push(JSON.parse(this.decrypt(r.data).toString('utf8')));
    this.#snapshot(data);
    return true;
  }

  #snapshot(data) {
    for (const c of this.collections) {
      const arr = data[c] || [];
      this.snap[c] = APPEND_ONLY.has(c) || TRACKED.has(c) ? new Set(arr.map(x => x.id)) : new Map(arr.map(x => [x.id, JSON.stringify(x)]));
    }
    for (const k of META_KEYS) this.metaSnap[k] = JSON.stringify(data[k]);
  }

  markDirty(collection, id) {
    if (!this.dirty.has(collection)) this.dirty.set(collection, new Set());
    this.dirty.get(collection).add(id);
  }

  // كتابة متسلسلة: لا تتداخل عمليتا حفظ، وأي فشل يُعاد في المحاولة التالية دون فقد التغييرات
  flush(data) {
    if (this.pending) return this.chain;
    this.pending = true;
    this.chain = this.chain.then(async () => { this.pending = false; await this.#write(data); }).catch(e => { console.error('[postgres] تعذر الحفظ، ستُعاد المحاولة:', e.message); throw e; });
    return this.chain.catch(() => {});
  }

  async #write(data) {
    const upserts = [], deletes = [], next = {}, dirtyNow = this.dirty; this.dirty = new Map();
    for (const c of this.collections) {
      const arr = data[c] || [], prev = this.snap[c];
      if (prev instanceof Set) {
        const ids = new Set();
        const dirty = dirtyNow.get(c);
        for (const x of arr) { ids.add(x.id); if (!prev.has(x.id) || (dirty && dirty.has(x.id) && !APPEND_ONLY.has(c))) upserts.push([c, x.id, JSON.stringify(x)]); }
        for (const id of prev) if (!ids.has(id)) deletes.push([c, id]);
        next[c] = ids;
      } else {
        const m = new Map();
        for (const x of arr) { const j = JSON.stringify(x); m.set(x.id, j); if (prev.get(x.id) !== j) upserts.push([c, x.id, j]); }
        for (const id of prev.keys()) if (!m.has(id)) deletes.push([c, id]);
        next[c] = m;
      }
    }
    const metaUp = META_KEYS.map(k => [k, JSON.stringify(data[k])]).filter(([k, j]) => this.metaSnap[k] !== j);
    if (!upserts.length && !deletes.length && !metaUp.length) return;
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      for (let i = 0; i < upserts.length; i += BATCH) {
        const part = upserts.slice(i, i + BATCH);
        await client.query(`INSERT INTO nabd_records (collection, id, data)
          SELECT * FROM unnest($1::text[], $2::text[], $3::bytea[])
          ON CONFLICT (collection, id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
        [part.map(x => x[0]), part.map(x => x[1]), part.map(x => this.encrypt(Buffer.from(x[2])))]);
      }
      const byCol = new Map();
      for (const [c, id] of deletes) { if (!byCol.has(c)) byCol.set(c, []); byCol.get(c).push(id); }
      for (const [c, ids] of byCol) await client.query('DELETE FROM nabd_records WHERE collection = $1 AND id = ANY($2::text[])', [c, ids]);
      for (const [k, j] of metaUp) await client.query(`INSERT INTO nabd_meta (key, data) VALUES ($1, $2)
        ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`, [k, this.encrypt(Buffer.from(j))]);
      await client.query('COMMIT');
      Object.assign(this.snap, next);
      for (const [k, j] of metaUp) this.metaSnap[k] = j;
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      for (const [c, ids] of dirtyNow) for (const id of ids) this.markDirty(c, id); // لا تُفقد علامات التعديل
      throw e;
    } finally { client.release(); }
  }

  async isEmpty() { const r = await this.pool.query('SELECT (SELECT count(*) FROM nabd_meta) + (SELECT count(*) FROM nabd_records) AS n'); return Number(r.rows[0].n) === 0; }
  async close() { await this.chain.catch(() => {}); await this.pool?.end(); }
}
