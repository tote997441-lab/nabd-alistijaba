// متغيرات Node العامة اللازمة لتشغيل وحدات الخادم داخل المتصفح (نسخة العرض المنشورة فقط).
import { Buffer } from 'buffer';
// حزمة buffer لا تدعم ترميز base64url الذي يستخدمه الخادم لمعرّفات الجلسات والمفاتيح.
const toString = Buffer.prototype.toString;
Buffer.prototype.toString = function (enc, ...rest) {
  if (enc === 'base64url') return toString.call(this, 'base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return toString.call(this, enc, ...rest);
};
const from = Buffer.from;
Buffer.from = function (v, enc, ...rest) {
  if (enc === 'base64url' && typeof v === 'string') return from.call(Buffer, v.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  return from.call(Buffer, v, enc, ...rest);
};
export { Buffer };
export const process = { env: { APP_MODE: 'demo' }, platform: 'browser', versions: {} };
