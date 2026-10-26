-- Czerka Network — initial schema (Cloudflare D1 / SQLite).
-- Spec: docs/data-model.md. Apply: wrangler d1 migrations apply czerka [--local|--remote]
-- No BEGIN/COMMIT: D1 wraps each migration file in its own transaction.
--
-- Rollback (fresh install only — destroys all Network data, so run it by hand, never from CI):
--   DROP TABLE IF EXISTS audit_log; DROP TABLE IF EXISTS member_orders; DROP TABLE IF EXISTS service_records;
--   DROP TABLE IF EXISTS notices; DROP TABLE IF EXISTS op_signups; DROP TABLE IF EXISTS ops;
--   DROP TABLE IF EXISTS applications; DROP TABLE IF EXISTS dossier_fields_privacy;
--   DROP TABLE IF EXISTS characters; DROP TABLE IF EXISTS sessions; DROP TABLE IF EXISTS members;
--   DELETE FROM d1_migrations WHERE name = '0001_init.sql';

CREATE TABLE members (
  id               INTEGER PRIMARY KEY,
  discord_id       TEXT NOT NULL UNIQUE,
  discord_username TEXT NOT NULL,
  avatar_hash      TEXT,
  display_name     TEXT NOT NULL,
  role             TEXT NOT NULL DEFAULT 'guest'
                   CHECK (role IN ('guest','applicant','member','lead','director')),
  roles_synced_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  rank             TEXT CHECK (rank IN ('associate','senior_associate','specialist','supervisor','division_lead','director','chief_executive')),
  title            TEXT,
  primary_division TEXT CHECK (primary_division IN ('acquisitions','security','logistics','prospecting','frontier_ops')),
  divisions        TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(divisions)),
  activities       TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(activities)),
  timezone         TEXT,
  biography        TEXT,
  is_listed        INTEGER NOT NULL DEFAULT 1 CHECK (is_listed IN (0,1)),
  mentor_member_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
  notices_seen_at  TEXT,
  joined_at        TEXT,
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX idx_members_role ON members(role);
CREATE INDEX idx_members_primary_division ON members(primary_division);
CREATE INDEX idx_members_display_name ON members(display_name COLLATE NOCASE);
CREATE INDEX idx_members_mentor ON members(mentor_member_id);

CREATE TABLE sessions (
  id           INTEGER PRIMARY KEY,
  token_hash   TEXT NOT NULL UNIQUE, -- the UNIQUE index is the per-request lookup
  member_id    INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  user_agent   TEXT,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  last_seen_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  expires_at   TEXT NOT NULL
);
CREATE INDEX idx_sessions_member ON sessions(member_id);
CREATE INDEX idx_sessions_expires ON sessions(expires_at);

CREATE TABLE characters (
  id             INTEGER PRIMARY KEY,
  member_id      INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  game           TEXT NOT NULL,
  server         TEXT NOT NULL,
  name           TEXT NOT NULL,
  species        TEXT,
  professions    TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(professions)),
  faction        TEXT NOT NULL DEFAULT 'neutral' CHECK (faction IN ('neutral','imperial','rebel')),
  faction_status TEXT CHECK (faction_status IN ('covert','declared','on_leave')),
  home           TEXT,
  biography      TEXT,
  is_primary     INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0,1)),
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  updated_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
-- One claimant per in-game name on a server (ADR-006) → 409 NAME_TAKEN.
CREATE UNIQUE INDEX ux_characters_game_server_name ON characters(game, server, name COLLATE NOCASE);
-- A member lists a name once per game, even across servers.
CREATE UNIQUE INDEX ux_characters_member_game_name ON characters(member_id, game, name COLLATE NOCASE);
CREATE UNIQUE INDEX ux_characters_one_primary ON characters(member_id) WHERE is_primary = 1;
CREATE INDEX idx_characters_member ON characters(member_id);
-- Directory filters (game, faction); profession is inside JSON and is scanned per member.
CREATE INDEX idx_characters_game ON characters(game, member_id);
CREATE INDEX idx_characters_faction ON characters(faction, member_id);

CREATE TABLE dossier_fields_privacy (
  member_id  INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  field      TEXT NOT NULL CHECK (field IN ('characters','biography','discord','timezone','service_record','op_signups')),
  visibility TEXT NOT NULL CHECK (visibility IN ('public','members','hidden')),
  PRIMARY KEY (member_id, field)
) WITHOUT ROWID;

CREATE TABLE applications (
  id               INTEGER PRIMARY KEY,
  status           TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','needs_reply','approved','declined')),
  applicant_name   TEXT NOT NULL,
  discord_id       TEXT,
  discord_handle   TEXT,
  character_name   TEXT NOT NULL,
  species          TEXT,
  professions      TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(professions)),
  faction          TEXT NOT NULL CHECK (faction IN ('neutral','imperial','rebel')),
  game             TEXT NOT NULL DEFAULT 'swg',
  server           TEXT NOT NULL DEFAULT 'restoration',
  primary_division TEXT NOT NULL CHECK (primary_division IN ('acquisitions','security','logistics','prospecting','frontier_ops')),
  other_divisions  TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(other_divisions)),
  availability     TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(availability)),
  experience       TEXT NOT NULL CHECK (experience IN ('brand_new','played_a_bit','returning_veteran','never_logged_off')),
  timezone         TEXT,
  about            TEXT,
  mentor_member_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
  starting_rank    TEXT CHECK (starting_rank IN ('associate','senior_associate','specialist','supervisor','division_lead','director','chief_executive')),
  decided_by       INTEGER REFERENCES members(id) ON DELETE SET NULL,
  decided_at       TEXT,
  decision_note    TEXT,
  member_id        INTEGER REFERENCES members(id) ON DELETE SET NULL,
  ip_hash          TEXT,
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX idx_applications_status_created ON applications(status, created_at);
CREATE INDEX idx_applications_ip_created ON applications(ip_hash, created_at);
CREATE UNIQUE INDEX ux_applications_open_discord ON applications(discord_id) WHERE status IN ('new','needs_reply');

CREATE TABLE ops (
  id               INTEGER PRIMARY KEY,
  slug             TEXT NOT NULL UNIQUE,
  title            TEXT NOT NULL,
  division         TEXT NOT NULL CHECK (division IN ('acquisitions','security','logistics','prospecting','frontier_ops')),
  day_of_week      INTEGER NOT NULL CHECK (day_of_week BETWEEN 1 AND 7),
  start_time       TEXT CHECK (start_time GLOB '[0-2][0-9]:[0-5][0-9]'),
  duration_minutes INTEGER NOT NULL DEFAULT 120 CHECK (duration_minutes > 0),
  location         TEXT,
  note             TEXT,
  is_featured      INTEGER NOT NULL DEFAULT 0 CHECK (is_featured IN (0,1)),
  is_active        INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  sort_order       INTEGER NOT NULL DEFAULT 0
);
-- Weekly roster order: GET /api/ops sorts active ops by day, start time, sort_order.
CREATE INDEX idx_ops_schedule ON ops(is_active, day_of_week, start_time, sort_order);

CREATE TABLE op_signups (
  op_id        INTEGER NOT NULL REFERENCES ops(id) ON DELETE CASCADE,
  week_start   TEXT NOT NULL,
  member_id    INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  character_id INTEGER REFERENCES characters(id) ON DELETE SET NULL,
  status       TEXT NOT NULL DEFAULT 'going' CHECK (status IN ('going','tentative')),
  note         TEXT,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  updated_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  PRIMARY KEY (op_id, week_start, member_id)
);
CREATE INDEX idx_op_signups_member_week ON op_signups(member_id, week_start);

CREATE TABLE notices (
  id               INTEGER PRIMARY KEY,
  audience         TEXT NOT NULL CHECK (audience IN ('public','members','employees')),
  title            TEXT NOT NULL,
  body             TEXT NOT NULL,
  author_member_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
  author_label     TEXT NOT NULL,
  published_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  expires_at       TEXT
);
CREATE INDEX idx_notices_published ON notices(published_at);

CREATE TABLE service_records (
  id              INTEGER PRIMARY KEY,
  member_id       INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  kind            TEXT NOT NULL CHECK (kind IN ('commendation','op_attended','mentor','promotion','milestone')),
  title           TEXT NOT NULL,
  detail          TEXT,
  op_id           INTEGER REFERENCES ops(id) ON DELETE SET NULL,
  occurred_on     TEXT NOT NULL,
  logged_by       INTEGER REFERENCES members(id) ON DELETE SET NULL,
  logged_by_label TEXT NOT NULL,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX idx_service_records_member_date ON service_records(member_id, occurred_on);

CREATE TABLE member_orders (
  id                  INTEGER PRIMARY KEY,
  requester_member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  item                TEXT NOT NULL,
  quantity            INTEGER NOT NULL DEFAULT 1 CHECK (quantity BETWEEN 1 AND 999),
  notes               TEXT,
  materials_supplied  INTEGER NOT NULL DEFAULT 0 CHECK (materials_supplied IN (0,1)),
  due_on              TEXT,
  status              TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','claimed','done','cancelled')),
  claimed_by          INTEGER REFERENCES members(id) ON DELETE SET NULL,
  claimed_at          TEXT,
  created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX idx_member_orders_status_created ON member_orders(status, created_at);

-- Append-only: the Worker never UPDATEs or DELETEs here.
CREATE TABLE audit_log (
  id              INTEGER PRIMARY KEY,
  actor_member_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
  actor_label     TEXT NOT NULL,
  action          TEXT NOT NULL,
  target_type     TEXT NOT NULL,
  target_id       TEXT NOT NULL,
  detail          TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(detail)),
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX idx_audit_log_created ON audit_log(created_at);
CREATE INDEX idx_audit_log_target ON audit_log(target_type, target_id);

-- Weekly roster from public/content.js ops.items (production data, not dev seed).
-- No times in content.js → start_time NULL ("time TBA") until a director sets one.
INSERT INTO ops (id, slug, title, division, day_of_week, note, is_featured, sort_order) VALUES
  (1, 'harvester-maintenance', 'Harvester maintenance', 'prospecting',  1, 'Drop by, top up power, take what you need.', 0, 1),
  (2, 'heroic-run',            'Heroic run',            'acquisitions', 3, 'Rotating instance. New hires welcome — we''ll carry you.', 1, 2),
  (3, 'contract-night',        'Contract night',        'security',     5, 'Base busts and open-world work. Armour supplied.', 1, 3),
  (4, 'crafting-clinic',       'Crafting clinic',       'logistics',    6, 'Bring orders, bring resources, or bring nothing.', 0, 4),
  (5, 'space-patrol',          'Space patrol',          'frontier_ops', 7, 'Pilot training in the first hour.', 0, 5);
