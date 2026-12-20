-- Однократно, под суперпользователем Postgres, на PG16 (:5434), БД communication:
--   sudo -u postgres psql -p 5434 -d communication -v pass='ПАРОЛЬ' -f deploy/sql/000_create_schema.sql
-- Отдельная роль geodarts владеет только своей схемой и не видит чужие данные.

CREATE ROLE geodarts LOGIN PASSWORD :'pass';
CREATE SCHEMA IF NOT EXISTS geodarts AUTHORIZATION geodarts;
ALTER ROLE geodarts SET search_path = geodarts;
GRANT CONNECT ON DATABASE communication TO geodarts;
REVOKE CREATE ON SCHEMA public FROM geodarts;
