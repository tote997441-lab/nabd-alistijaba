// لا يوجد نظام ملفات في المتصفح؛ نسخة العرض لا تكتب أي بيانات.
// الملفات الثابتة المطلوبة للتنزيل (قالب Excel) مضمّنة وقت البناء في الوحدة الافتراضية nabd:embedded.
import embedded from 'nabd:embedded';
const na = () => { throw new Error('نظام الملفات غير متاح في نسخة العرض المنشورة'); };
export const existsSync = () => false, writeFileSync = na, renameSync = na, mkdirSync = () => {};
export const readFileSync = p => {
  const b64 = embedded[String(p).split(/[\\/]/).pop()];
  if (!b64) na();
  return Buffer.from(b64, 'base64');
};
export default { existsSync, readFileSync, writeFileSync, renameSync, mkdirSync };
