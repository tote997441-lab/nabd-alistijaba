#!/usr/bin/env bash
# تثبيت «نبض الاستجابة» في وضع التشغيل على خادم الجهة (Docker + PostgreSQL).
# الاستخدام: من مجلد المشروع:  bash deploy/install.sh
set -euo pipefail
cd "$(dirname "$0")"
command -v docker >/dev/null || { echo "Docker غير مثبت. ثبّته أولًا: https://docs.docker.com/engine/install/"; exit 1; }
docker compose version >/dev/null 2>&1 || { echo "Docker Compose غير متوفر."; exit 1; }

if [ ! -f .env ]; then
  echo "• توليد الأسرار في deploy/.env (مفتاح التشفير وكلمة مرور قاعدة البيانات)…"
  umask 077
  KEY=$(head -c 32 /dev/urandom | base64 | tr -d '\n')
  PW=$(head -c 24 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 32)
  cat > .env <<ENV
# أسرار التشغيل — احفظ نسخة من DATA_ENCRYPTION_KEY في خزنة الجهة. فقدانه = فقدان البيانات.
DATA_ENCRYPTION_KEY=$KEY
POSTGRES_PASSWORD=$PW
# عنوان الاستماع: 127.0.0.1 خلف وكيل HTTPS (موصى به)
BIND_ADDRESS=127.0.0.1
APP_PORT=8080
TRUST_PROXY_HTTPS=true
GOOGLE_MAPS_BROWSER_KEY=
GOOGLE_MAPS_MAP_ID=
ENV
  echo "  ✔ أُنشئ deploy/.env (صلاحية 600). انسخ مفتاح التشفير إلى خزنة الجهة الآن."
else
  echo "• deploy/.env موجود — يُستخدم كما هو."
fi

echo "• بناء الصورة وتشغيل قاعدة البيانات…"
# NABD_SKIP_BUILD=1 لخادم بلا إنترنت: تُحمّل الصورة الجاهزة مسبقًا (docker load -i nabd-image.tar)
if [ "${NABD_SKIP_BUILD:-}" = 1 ]; then docker image inspect nabd-alistijaba:latest >/dev/null || { echo "الصورة nabd-alistijaba:latest غير موجودة"; exit 1; }; else docker compose build app; fi
docker compose up -d db

# إنشاء مدير النظام يتم والتطبيق متوقف (التطبيق يحتفظ بنسخة من البيانات في الذاكرة)
if docker compose run --rm --pull never -T app node -e "import('./server/store.js').then(async({store})=>{await store.open();const n=store.data.users.length;await store.close();process.exit(n?0:3)})" </dev/null >/dev/null 2>&1; then
  echo "• يوجد مستخدمون مسبقًا — تُخطّى إنشاء مدير النظام."
else
  echo "• إنشاء أول حساب «مدير النظام» (كلمة المرور لا تُعرض ولا تُخزّن نصًا):"
  if [ -t 0 ]; then docker compose run --rm --pull never app npm run --silent create-admin; else docker compose run --rm --pull never -T app npm run --silent create-admin; fi
fi

echo "• تشغيل التطبيق…"
docker compose up -d --no-build app
PORT=$(grep -E '^APP_PORT=' .env | cut -d= -f2); PORT=${PORT:-8080}
for i in $(seq 1 60); do
  if docker compose exec -T app wget -qO- http://127.0.0.1:8080/healthz >/dev/null 2>&1; then OK=1; break; fi; sleep 2
done
[ "${OK:-}" = 1 ] || { echo "التطبيق لم يجهز. السجل:"; docker compose logs --tail=50 app; exit 1; }
echo "  ✔ التطبيق يعمل في وضع التشغيل على المنفذ $PORT"
cat <<MSG

تم التثبيت. الخطوات التالية:
  1) اربط وكيل HTTPS بالمنفذ $PORT (مثال جاهز: deploy/nginx.conf.example).
  2) ادخل بحساب مدير النظام وأنشئ حسابات المستخدمين بأدوارهم (الإدارة ← المستخدمون).
  3) سجّل المراكز والفرق (الإدارة ← الهيكل) أو من شاشة معاينة الرفع.
  4) يُدخل المسؤول عن المستهدفات المستهدفات ويعتمدها (الإدارة ← المستهدفات).
  5) ارفع أول ملف تصدير من «رفع البيانات» واعتمده.
  النسخ الاحتياطي: bash deploy/backup.sh   — التفاصيل: docs/DEPLOYMENT.md
MSG
