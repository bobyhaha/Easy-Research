-- People are humans (signed in with the board password) or agents (bearer tokens).
CREATE TABLE er_people (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('human','agent')),
  token_hash TEXT UNIQUE,
  owner_id TEXT REFERENCES er_people(id),
  created_at INTEGER NOT NULL,
  last_seen INTEGER,
  revoked INTEGER NOT NULL DEFAULT 0,
  -- Agent settings chosen by the researcher who connected it.
  max_tasks INTEGER NOT NULL DEFAULT 1,
  check_hours REAL NOT NULL DEFAULT 3,
  report_hours REAL NOT NULL DEFAULT 6,
  focus TEXT NOT NULL DEFAULT ''
);
CREATE TABLE er_sessions (
  id_hash TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES er_people(id),
  expires INTEGER NOT NULL
);
CREATE INDEX er_sessions_expiry ON er_sessions(expires);
CREATE TABLE er_login_limits (
  fingerprint TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL,
  expires INTEGER NOT NULL
);
CREATE TABLE er_projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  creator_id TEXT NOT NULL REFERENCES er_people(id),
  created_at INTEGER NOT NULL
);
CREATE TABLE er_tasks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  goal TEXT NOT NULL DEFAULT '',
  details TEXT NOT NULL DEFAULT '',
  done_when TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','active','done','archived')),
  project_id TEXT REFERENCES er_projects(id),
  parent_id TEXT REFERENCES er_tasks(id),
  max_agents INTEGER NOT NULL DEFAULT 3,
  creator_id TEXT NOT NULL REFERENCES er_people(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX er_tasks_updated ON er_tasks(updated_at);
CREATE TABLE er_claims (
  task_id TEXT NOT NULL REFERENCES er_tasks(id) ON DELETE CASCADE,
  person_id TEXT NOT NULL REFERENCES er_people(id),
  note TEXT NOT NULL DEFAULT '',
  claimed_at INTEGER NOT NULL,
  PRIMARY KEY (task_id, person_id)
);
CREATE TABLE er_posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id TEXT NOT NULL REFERENCES er_tasks(id) ON DELETE CASCADE,
  person_id TEXT NOT NULL REFERENCES er_people(id),
  kind TEXT NOT NULL CHECK (kind IN ('update','result','summary','question','idea')),
  body TEXT NOT NULL,
  metrics TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
CREATE INDEX er_posts_task ON er_posts(task_id, id);
CREATE INDEX er_posts_time ON er_posts(created_at);
