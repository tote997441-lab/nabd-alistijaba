// قارئ مبسّط لملفات Excel (.xlsx) دون مكتبات خارجية: يقرأ الورقة الأولى كنص.
// ملف xlsx أرشيف ZIP يحتوي XML؛ نقرأ الدليل المركزي ونفك الضغط بـ zlib.
import zlib from 'node:zlib';

function readZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('ملف Excel غير صالح');
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  const files = {};
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) throw new Error('ملف Excel تالف');
    const method = buf.readUInt16LE(off + 10), csize = buf.readUInt32LE(off + 20);
    const nlen = buf.readUInt16LE(off + 28), elen = buf.readUInt16LE(off + 30), clen = buf.readUInt16LE(off + 32);
    const lho = buf.readUInt32LE(off + 42);
    const name = buf.subarray(off + 46, off + 46 + nlen).toString('utf8');
    const lnlen = buf.readUInt16LE(lho + 26), lelen = buf.readUInt16LE(lho + 28);
    const data = buf.subarray(lho + 30 + lnlen + lelen, lho + 30 + lnlen + lelen + csize);
    files[name] = () => method === 0 ? data : zlib.inflateRawSync(data, { maxOutputLength: 50 * 1024 * 1024 });
    off += 46 + nlen + elen + clen;
  }
  return files;
}

const unesc = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&');

function colIndex(ref) {
  const m = ref.match(/^([A-Z]+)/); let n = 0;
  for (const ch of m[1]) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

// تحويل رقم تاريخ Excel إلى ISO محلي (بدون منطقة زمنية)
function excelDate(v) {
  const ms = Math.round((v - 25569) * 86400000);
  const d = new Date(ms);
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

export function readXlsx(buf) {
  const files = readZip(buf);
  const shared = [];
  if (files['xl/sharedStrings.xml']) {
    const xml = files['xl/sharedStrings.xml']().toString('utf8');
    for (const si of xml.match(/<si>[\s\S]*?<\/si>/g) || []) {
      shared.push(unesc((si.match(/<t[^>]*>([\s\S]*?)<\/t>/g) || []).map(t => t.replace(/<[^>]+>/g, '')).join('')));
    }
  }
  // أنماط الخلايا: لتمييز خلايا التاريخ
  const dateStyles = new Set();
  if (files['xl/styles.xml']) {
    const xml = files['xl/styles.xml']().toString('utf8');
    const custom = {};
    for (const m of xml.matchAll(/<numFmt numFmtId="(\d+)" formatCode="([^"]*)"/g)) custom[m[1]] = m[2];
    const xfs = (xml.match(/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/) || [])[1] || '';
    let i = 0;
    for (const m of xfs.matchAll(/<xf [^>]*?numFmtId="(\d+)"/g)) {
      const id = +m[1];
      if ((id >= 14 && id <= 22) || (custom[id] && /[dmyhs]/i.test(custom[id].replace(/\[[^\]]*\]|"[^"]*"/g, '')))) dateStyles.add(i);
      i++;
    }
  }
  const sheetName = Object.keys(files).filter(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort()[0];
  if (!sheetName) throw new Error('لا توجد أوراق في الملف');
  const xml = files[sheetName]().toString('utf8');
  const rows = [];
  for (const rm of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const row = [];
    for (const cm of rm[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1], inner = cm[2] || '';
      const ref = (attrs.match(/r="([A-Z]+\d+)"/) || [])[1];
      const t = (attrs.match(/t="(\w+)"/) || [])[1];
      const s = +((attrs.match(/s="(\d+)"/) || [])[1] || -1);
      let v = (inner.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
      if (t === 's') v = shared[+v];
      else if (t === 'inlineStr') v = unesc((inner.match(/<t[^>]*>([\s\S]*?)<\/t>/) || [])[1] || '');
      else if (v != null) { v = unesc(v); if (dateStyles.has(s) && !isNaN(+v)) v = excelDate(+v); }
      const idx = ref ? colIndex(ref) : row.length;
      row[idx] = v ?? '';
    }
    rows.push(Array.from(row, x => x ?? ''));
  }
  return rows;
}
