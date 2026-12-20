#!/usr/bin/env bash
# Обновление GeoDarts на сервере: свежий код → зависимости → сборка → публикация статики → перезапуск.
# Запуск из папки репозитория: sudo bash deploy/update.sh
# nginx читает статику из /var/www/geodarts, поэтому код может лежать где угодно (в т.ч. в /root/python).
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
WEB_ROOT=/var/www/geodarts
cd "$APP_DIR"

git pull --ff-only
npm ci --no-audit --no-fund
npm run build

mkdir -p "$WEB_ROOT"
rsync -a --delete apps/web/dist/ "$WEB_ROOT/"
chmod -R o+rX "$WEB_ROOT"

# API появится на этапе C; пока unit не установлен — пропускаем
if systemctl cat geodarts-api.service >/dev/null 2>&1; then
  systemctl restart geodarts-api
fi

nginx -t && systemctl reload nginx
echo "GeoDarts обновлён: $(git log -1 --format='%h %s')"
