-- Таблицы GeoDarts в схеме geodarts (search_path выставляет мигратор).

CREATE TABLE IF NOT EXISTS schema_migrations (
  version text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS rounds (
  round_id text PRIMARY KEY,
  player_id text NOT NULL,
  config_id text NOT NULL,
  difficulty text NOT NULL,
  seed text NOT NULL,
  plan jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  submitted_at timestamptz
);

CREATE TABLE IF NOT EXISTS round_results (
  round_id text PRIMARY KEY REFERENCES rounds (round_id),
  player_id text NOT NULL,
  nickname text NOT NULL,
  config_id text NOT NULL,
  difficulty text NOT NULL,
  total integer NOT NULL,
  max_possible integer NOT NULL,
  avg_distance_km double precision NOT NULL,
  avg_elapsed_ms integer NOT NULL,
  result jsonb NOT NULL,
  completed_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS round_results_board_idx
  ON round_results (config_id, difficulty, total DESC);

CREATE TABLE IF NOT EXISTS events (
  id bigserial PRIMARY KEY,
  type text NOT NULL,
  player_id text NOT NULL,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS events_player_idx ON events (player_id, created_at DESC);

-- Накопление статистики по целям (D50). Перцентили считаются позже по этим суммам и отдельным ответам.
CREATE TABLE IF NOT EXISTS target_stats (
  target_id text PRIMARY KEY,
  attempts integer NOT NULL,
  answered integer NOT NULL,
  timeouts integer NOT NULL,
  sum_distance_km double precision NOT NULL,
  sum_points integer NOT NULL,
  updated_at timestamptz NOT NULL
);
