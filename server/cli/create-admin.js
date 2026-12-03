// إنشاء أول حساب مدير نظام في وضع التشغيل (تفاعلي، كلمة المرور لا تُطبع ولا تُخزّن نصًا).
// الاستخدام: APP_MODE=production DATA_ENCRYPTION_KEY=... npm run create-admin
import readline from 'node:readline/promises';
import { config } from '../config.js';
import { store } from '../store.js';
import { hashPassword } from '../auth.js';

if (config.isDemo) { console.error('هذه الأداة لوضع التشغيل فقط (APP_MODE=production).'); process.exit(1); }
await store.open();
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
const lines = rl[Symbol.asyncIterator]();
const ask = async q => { process.stdout.write(q); const { value } = await lines.next(); return String(value ?? ''); };
const username = (await ask('اسم المستخدم: ')).trim().toLowerCase();
const displayName = (await ask('الاسم المعروض: ')).trim();
const password = await ask('كلمة المرور (10 أحرف على الأقل، حروف وأرقام): ');
rl.close();
if (!/^[a-z0-9._-]{3,60}$/.test(username)) { console.error('اسم مستخدم غير صالح'); process.exit(1); }
if (password.length < 10 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) { console.error('كلمة مرور ضعيفة'); process.exit(1); }
if (store.data.users.some(u => u.username === username)) { console.error('اسم المستخدم موجود'); process.exit(1); }
const u = { id: store.nextId('U'), username, displayName: displayName || username, role: 'sysadmin', active: true, passwordHash: hashPassword(password), createdAt: new Date().toISOString() };
store.data.users.push(u);
if (!store.data.sectors.length) for (const [id, name] of [['NJ', 'نجران'], ['SH', 'شرورة'], ['HB', 'حبونا'], ['YD', 'يدمة']]) store.data.sectors.push({ id, code: id, name });
store.audit(null, 'user.create.cli', u.id, { role: 'sysadmin' });
await store.close();
console.log(`تم إنشاء مدير النظام ${username}.`);
