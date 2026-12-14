// يبني نسخة العرض المنشورة: صفحة واحدة تعمل كاملًا في المتصفح ببيانات تجريبية.
// الاستخدام: node web/build.mjs <مجلد esbuild> <مجلد الإخراج>
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const [, , toolsDir, outDir] = process.argv;
if (!toolsDir || !outDir) { console.error('usage: node web/build.mjs <dir with esbuild+buffer+fflate in node_modules> <outDir>'); process.exit(1); }
const require = createRequire(path.resolve(toolsDir, 'package.json'));
const esbuild = require('esbuild');
const here = path.dirname(new URL(import.meta.url).pathname), root = path.resolve(here, '..');
const shims = { 'node:crypto': 'crypto', 'node:fs': 'fs', 'node:path': 'path', 'node:url': 'url', 'node:zlib': 'zlib' };
const res = await esbuild.build({
  entryPoints: [path.join(here, 'browser-entry.js')], bundle: true, format: 'esm', platform: 'browser', target: 'es2022',
  write: false, minify: true, legalComments: 'none', charset: 'utf8',
  inject: [path.join(here, 'shims/globals.js')], nodePaths: [path.resolve(toolsDir, 'node_modules')],
  plugins: [{ name: 'node-shims', setup(b) { b.onResolve({ filter: /pg-persistence\.js$/ }, () => ({ path: path.join(here, 'shims/pg-persistence.js') })); b.onResolve({ filter: /^nabd:embedded$/ }, () => ({ path: 'embedded', namespace: 'nabd' })); b.onLoad({ filter: /.*/, namespace: 'nabd' }, () => ({ contents: `export default ${JSON.stringify({ 'nabd-import-template.xlsx': fs.readFileSync(path.join(root, 'templates/nabd-import-template.xlsx')).toString('base64') })};`, loader: 'js' })); b.onResolve({ filter: /^node:/ }, a => ({ path: path.join(here, 'shims', shims[a.path] + '.js') })); } }],
});
const icon = 'data:image/svg+xml;base64,' + fs.readFileSync(path.join(root, 'public/favicon.svg')).toString('base64');
const js = res.outputFiles[0].text.replace(/<\/script/gi, '<\\/script').replaceAll('/favicon.svg', icon);
// أيقونة الشاشة الرئيسية في iPhone مضمّنة في الملف نفسه (يعمل على GitHub Pages وفي أي نسخة ملف واحد)
const touchIcon = 'data:image/png;base64,' + fs.readFileSync(path.join(root, 'public/icons/apple-touch-icon.png')).toString('base64');
const css = fs.readFileSync(path.join(root, 'public/css/app.css'), 'utf8').replaceAll('/favicon.svg', icon);
const html = `<title>نبض الاستجابة</title>
<meta name="description" content="نسخة عرض تفاعلية ببيانات تجريبية لتطبيق إدارة مؤشرات التشغيل الإسعافي">
<link rel="icon" href="${icon}" type="image/svg+xml">
<link rel="apple-touch-icon" href="${touchIcon}">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="نبض">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<meta name="theme-color" content="#0b7285">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&display=swap">
<style>${css}</style>
<script>document.documentElement.lang='ar';document.documentElement.dir='rtl';</script>
<div id="app"><div class="loading boot"><span></span>جارٍ تحميل نبض الاستجابة وتوليد بيانات العرض…</div></div>
<script type="module">${js}</script>
`;
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'nabd-demo.html'), html);
console.log('built', path.join(outDir, 'nabd-demo.html'), Math.round(html.length / 1024) + ' KB');
