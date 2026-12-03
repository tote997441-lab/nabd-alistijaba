// لا يوجد نظام ملفات في المتصفح؛ نسخة العرض لا تكتب أي بيانات.
const na = () => { throw new Error('نظام الملفات غير متاح في نسخة العرض المنشورة'); };
export const existsSync = () => false, readFileSync = na, writeFileSync = na, renameSync = na, mkdirSync = () => {};
export default { existsSync, readFileSync, writeFileSync, renameSync, mkdirSync };
