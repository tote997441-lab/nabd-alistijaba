// نقل بيانات التشغيل من الملف المشفّر (data/production-store.enc) إلى PostgreSQL مرة واحدة.
// الاستخدام: APP_MODE=production DATA_ENCRYPTION_KEY=... DATABASE_URL=postgres://... npm run migrate-to-postgres
// لا يحذف الملف الأصلي، ويرفض الكتابة فوق قاعدة بيانات تحتوي بيانات مسبقًا، ويتحقق من سلسلة التدقيق بعد النقل.
import fs from 'node:fs';
import { config } from '../config.js';
import { store, decrypt, encrypt, COLLECTIONS } from '../store.js';
import { PgPersistence } from '../pg-persistence.js';

if (config.isDemo) { console.error('هذه الأداة لوضع التشغيل فقط (APP_MODE=production).'); process.exit(1); }
if (!config.databaseUrl) { console.error('اضبط DATABASE_URL أولًا.'); process.exit(1); }
const file = process.argv[2] || config.legacyDataFile;
if (!fs.existsSync(file)) { console.error(`الملف غير موجود: ${file}`); process.exit(1); }

const key = config.encryptionKey;
const parsed = JSON.parse(decrypt(fs.readFileSync(file), key).toString('utf8'));
if (parsed.meta?.mode !== 'production') { console.error('الملف ليس مخزن تشغيل. رُفض النقل.'); process.exit(1); }
if ((parsed.incidents || []).some(i => i.demo)) { console.error('الملف يحتوي سجلات تجريبية. رُفض النقل.'); process.exit(1); }

const pg = new PgPersistence({ url: config.databaseUrl, ssl: config.databaseSsl, collections: COLLECTIONS, encrypt: b => encrypt(b, key), decrypt: b => decrypt(b, key) });
await pg.connect();
if (!(await pg.isEmpty())) { console.error('قاعدة البيانات تحتوي بيانات مسبقًا. رُفض النقل لتجنب الخلط.'); await pg.close(); process.exit(1); }
const empty = {}; for (const c of COLLECTIONS) empty[c] = [];
await pg.load(empty);                       // لقطة فارغة → كل السجلات تُكتب
Object.assign(store.data, parsed);
for (const c of COLLECTIONS) store.data[c] ||= [];
await pg.flush(store.data);
await pg.close();

// تحقق: إعادة التحميل من القاعدة ومطابقة الأعداد وسلسلة التدقيق
await store.open();
const counts = COLLECTIONS.map(c => [c, (parsed[c] || []).length, store.data[c].length]);
const bad = counts.filter(([, a, b]) => a !== b);
const chain = store.verifyAuditChain();
await store.close();
for (const [c, a] of counts) if (a) console.log(`  ${c}: ${a}`);
if (bad.length || !chain.ok) { console.error('فشل التحقق بعد النقل:', bad, chain); process.exit(1); }
await store.open(); store.audit(null, 'storage.migrated.postgres', 'store', { from: 'encrypted-file', records: counts.reduce((s, x) => s + x[1], 0) }); await store.close();
console.log('تم النقل والتحقق بنجاح. احتفظ بالملف الأصلي نسخةً احتياطية ثم أزل صلاحيات الكتابة عليه.');
