// مخزن البيانات: في وضع العرض يُبنى في الذاكرة من مولّد تجريبي ولا يُكتب على القرص إطلاقًا.
// في وضع التشغيل يُحفظ في ملف مشفّر AES-256-GCM منفصل، ولا تُحمّل فيه أي بيانات تجريبية.
// الطبقة مصممة لتُستبدل لاحقًا بقاعدة بيانات (PostgreSQL مثلًا) بنفس الواجهة.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { config } from './config.js';
import { defaultSettings } from './settings.js';

const COLLECTIONS = ['sectors', 'centers', 'teams', 'users', 'incidents', 'corrections', 'delayNotes',
  'teamNotes', 'opsNotes', 'followups', 'alerts', 'forecastLog', 'maintenance', 'supply', 'inventory',
  'importBatches', 'notifications', 'audit', 'integrations', 'delegations'];

function encrypt(buf, key) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([c.update(buf), c.final()]);
  return Buffer.concat([Buffer.from('NBD1'), iv, c.getAuthTag(), enc]);
}
function decrypt(buf, key) {
  if (buf.subarray(0, 4).toString() !== 'NBD1') throw new Error('Unknown data file format');
  const iv = buf.subarray(4, 16), tag = buf.subarray(16, 32), enc = buf.subarray(32);
  const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]);
}

class Store {
  constructor() {
    this.data = {};
    for (const c of COLLECTIONS) this.data[c] = [];
    this.data.settings = defaultSettings(config.mode);
    this.data.meta = { mode: config.mode, seq: {}, createdAt: new Date().toISOString(), auditHead: 'GENESIS' };
    this._saveTimer = null;
  }

  load() {
    if (!config.dataFile || !fs.existsSync(config.dataFile)) return false;
    const raw = decrypt(fs.readFileSync(config.dataFile), config.encryptionKey);
    const parsed = JSON.parse(raw.toString('utf8'));
    if (parsed.meta?.mode !== 'production') throw new Error('Data file is not a production store. Refusing to mix environments.');
    Object.assign(this.data, parsed);
    for (const c of COLLECTIONS) this.data[c] ||= [];
    // دمج أي مفاتيح إعدادات جديدة دون تغيير القيم المعتمدة
    this.data.settings = { ...defaultSettings('production'), ...this.data.settings };
    return true;
  }

  save() {
    if (!config.dataFile) return; // وضع العرض: لا كتابة على القرص
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => this.flush(), 200);
  }

  flush() {
    if (!config.dataFile) return;
    const buf = encrypt(Buffer.from(JSON.stringify(this.data)), config.encryptionKey);
    const tmp = config.dataFile + '.tmp';
    fs.writeFileSync(tmp, buf, { mode: 0o600 });
    fs.renameSync(tmp, config.dataFile);
  }

  nextId(prefix) {
    const seq = this.data.meta.seq;
    seq[prefix] = (seq[prefix] || 0) + 1;
    return `${prefix}-${String(seq[prefix]).padStart(5, '0')}`;
  }

  get settings() { return this.data.settings; }

  structure() {
    return { sectors: this.data.sectors, centers: this.data.centers, teams: this.data.teams };
  }

  // سجل تدقيق إلحاقي فقط مع سلسلة تجزئة لاكتشاف أي عبث
  audit(actor, action, target, details = {}, ip = '') {
    const entry = {
      id: this.nextId('AUD'),
      at: new Date().toISOString(),
      actorId: actor?.id || 'system',
      actorRole: actor?.role || 'system',
      action, target, details, ip,
      prev: this.data.meta.auditHead,
    };
    entry.hash = crypto.createHash('sha256').update(entry.prev + JSON.stringify({ ...entry, hash: undefined })).digest('hex');
    this.data.meta.auditHead = entry.hash;
    this.data.audit.push(entry);
    this.save();
    return entry;
  }

  verifyAuditChain() {
    let prev = 'GENESIS';
    for (const e of this.data.audit) {
      if (e.prev !== prev) return { ok: false, brokenAt: e.id };
      const h = crypto.createHash('sha256').update(e.prev + JSON.stringify({ ...e, hash: undefined })).digest('hex');
      if (h !== e.hash) return { ok: false, brokenAt: e.id };
      prev = e.hash;
    }
    return { ok: true, count: this.data.audit.length };
  }

  notify(userIds, payload) {
    const at = new Date().toISOString();
    for (const uid of new Set(userIds)) {
      this.data.notifications.push({ id: this.nextId('NTF'), userId: uid, at, readAt: null, deliveredAt: null, ...payload });
    }
    this.save();
  }
}

export const store = new Store();
