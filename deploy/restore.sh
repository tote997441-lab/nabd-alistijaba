#!/usr/bin/env bash
# استعادة نسخة احتياطية: bash deploy/restore.sh backups/nabd-YYYYMMDD-HHMMSS.sql.gz
# يتطلب مفتاح التشفير الأصلي نفسه في deploy/.env
set -euo pipefail
cd "$(dirname "$0")"
F="${1:?حدد ملف النسخة}"
read -r -p "سيُستبدل محتوى قاعدة البيانات الحالي بمحتوى $F. اكتب «نعم» للمتابعة: " A
[ "$A" = "نعم" ] || { echo "أُلغي."; exit 1; }
docker compose stop app
docker compose exec -T db psql -U nabd -d nabd -c "DROP TABLE IF EXISTS nabd_records, nabd_meta;"
gunzip -c "$F" | docker compose exec -T db psql -q -U nabd -d nabd
docker compose start app
echo "✔ استُعيدت النسخة."
