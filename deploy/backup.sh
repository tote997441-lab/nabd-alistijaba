#!/usr/bin/env bash
# نسخة احتياطية لقاعدة البيانات (السجلات مشفّرة داخلها؛ المفتاح يُحفظ منفصلًا في خزنة الجهة)
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p backups && chmod 700 backups
F="backups/nabd-$(date +%Y%m%d-%H%M%S).sql.gz"
docker compose exec -T db pg_dump -U nabd -d nabd | gzip > "$F"
chmod 600 "$F"
echo "✔ $F ($(du -h "$F" | cut -f1))"
# الاحتفاظ بآخر 30 نسخة
ls -1t backups/nabd-*.sql.gz | tail -n +31 | xargs -r rm -f
