# Деплой GeoDarts на VM

| | |
|--|--|
| URL | **https://geodarts.kotelok.space** |
| Сервер | `45.132.18.2`, Ubuntu 24.04 (та же VM, что `ab_game`, `wvs_bot`) |
| Код | `/root/python/geo_quiz` (клон `github.com/rosolimo212/geo_quiz`) |
| Статика | `/var/www/geodarts` — копия `apps/web/dist`, кладёт `deploy/update.sh` (nginx не может читать `/root`) |
| API (этап C) | `127.0.0.1:8504`, unit `geodarts-api` (8501–8503 заняты) |
| Postgres | PG16 `:5434`, БД `communication`, схема и роль `geodarts` (PG12 на :5432 не трогаем) |
| Node | 22 LTS (NodeSource) |

Статика игры — шаги 1–5. Глобальный лидерборд и серверный пересчёт очков — шаги 6–7.
Если API не запущен, клиент играет локально и в глобальную таблицу результат не пишет.

---

## 1. DNS

У регистратора/в DNS-панели `kotelok.space` добавить запись:

```
geodarts   A   45.132.18.2   TTL 300
```

Проверка с любого компьютера (может занять от минут до часа):

```bash
dig +short geodarts.kotelok.space   # → 45.132.18.2
```

## 2. Node 22 на сервере

```bash
ssh root@45.132.18.2
node -v   # если v22.x — шаг пропустить
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt-get install -y nodejs git
node -v && npm -v
```

## 3. Код и сборка

```bash
cd /root/python
git clone https://github.com/rosolimo212/geo_quiz.git
cd geo_quiz
bash deploy/update.sh    # npm ci, сборка данных и фронта (без Wikidata), копия в /var/www/geodarts
ls /var/www/geodarts/index.html
```

Копировать вручную ничего не нужно: всё, что лежит в `.gitignore` (`node_modules`, сборки, сырые CSV),
либо ставится через `npm ci`, либо собирается, либо для сборки не используется.

Если репозиторий приватный: создать на сервере ключ `ssh-keygen -t ed25519 -C geodarts-deploy`,
добавить `~/.ssh/id_ed25519.pub` в GitHub → репозиторий → Settings → Deploy keys (read-only),
клонировать по `git@github.com:rosolimo212/geo_quiz.git`.

## 4. Nginx

```bash
cp deploy/nginx-geodarts.conf /etc/nginx/sites-available/geodarts
ln -sf /etc/nginx/sites-available/geodarts /etc/nginx/sites-enabled/geodarts
nginx -t && systemctl reload nginx
curl -sI http://geodarts.kotelok.space | head -1    # → HTTP/1.1 200 OK
```

## 5. HTTPS

```bash
certbot --nginx -d geodarts.kotelok.space   # выбрать redirect HTTP → HTTPS
curl -sI https://geodarts.kotelok.space | head -1
systemctl list-timers | grep certbot        # автопродление уже настроено
```

После этого игра доступна по https://geodarts.kotelok.space. Наружу открыты только 80/443
(UFW уже разрешает 22/80/443/5432/5434; порт 8504 открывать **не нужно**).

## 6. Postgres (можно заранее, нужно для этапа C)

```bash
cd /root/python/geo_quiz
PASS=$(openssl rand -base64 24 | tr -d '/+=')
sudo -u postgres psql -p 5434 -d communication -v pass="$PASS" -f deploy/sql/000_create_schema.sql
echo "DATABASE_URL=postgres://geodarts:$PASS@127.0.0.1:5434/communication" > /etc/geodarts.env
echo "PORT=8504" >> /etc/geodarts.env
echo "HOST=127.0.0.1" >> /etc/geodarts.env
chmod 600 /etc/geodarts.env
psql "postgres://geodarts:$PASS@127.0.0.1:5434/communication" -c 'select current_schema()'  # → geodarts
```

Пароль хранится только в `/etc/geodarts.env` (не в git). Таблицы создадут миграции API на этапе C.

## 7. API

Сначала должны быть готовы схема и `/etc/geodarts.env` (шаг 6). Миграции таблиц API применяет сам при старте.

```bash
cd /root/python/geo_quiz
npm ci --no-audit --no-fund
npm run build
cp deploy/geodarts-api.service /etc/systemd/system/
systemctl daemon-reload && systemctl enable --now geodarts-api
systemctl status geodarts-api
ss -lptn | grep 8504             # → 127.0.0.1:8504
curl -s https://geodarts.kotelok.space/api/health   # → {"ok":true}
```

`DATABASE_URL` в `/etc/geodarts.env` должен указывать на PG16 порт **5434**. Без файла окружения сервис не стартует.

## 8. Обновление

```bash
cd /root/python/geo_quiz && bash deploy/update.sh
```

Скрипт делает `git pull`, `npm ci`, `npm run build`, копирует сборку в `/var/www/geodarts`,
перезапускает API (если установлен) и nginx.

## Готово, когда

1. `dig +short geodarts.kotelok.space` → `45.132.18.2`
2. `curl -sI https://geodarts.kotelok.space` → `200`
3. На телефоне в горизонтальной ориентации открывается меню GeoDarts, раунд играется до конца.

## Типичные грабли

| Симптом | Что делать |
|---------|------------|
| certbot: `NXDOMAIN` / challenge failed | DNS ещё не обновился — подождать, проверить `dig` |
| 403 / 404 на `/` | Пустой `/var/www/geodarts` — запустить `bash deploy/update.sh` |
| `ENOENT ... concap.csv` при сборке | Код старше системы паков — дождаться новой версии в git (данные теперь из `sources/wikidata/`) |
| `/api/...` → 502 | `systemctl status geodarts-api`, проверить `/etc/geodarts.env` и что собран `apps/api/dist/server.js` |
| duplicate server_name | Оставить один site-файл для geodarts.kotelok.space |
| `npm ci` падает на сборке | `node -v` должен быть 22.x |
| подключение к :5432 | API должен ходить в PG16 **:5434** |
