// لا يوجد نظام ملفات في المتصفح: القوالب تُختصر إلى اسم الملف لإيجاد نسختها المضمّنة، وما عداها مسار ثابت.
export const fileURLToPath = u => { const name = String(u?.href ?? u ?? '').split(/[?#]/)[0].split('/').pop(); return /\.xlsx$/i.test(name) ? '/app/templates/' + name : '/app/server/config.js'; };
export default { fileURLToPath };
