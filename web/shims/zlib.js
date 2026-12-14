// قراءة ملفات Excel في نسخة العرض: فك ضغط DEFLATE داخل المتصفح بمكتبة fflate (أداة البناء فقط، لا تدخل في التطبيق).
import { inflateSync } from 'fflate';
export const inflateRawSync = data => Buffer.from(inflateSync(data instanceof Uint8Array ? data : new Uint8Array(data)));
export default { inflateRawSync };
