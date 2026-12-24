-- Personal accounts replace the shared board password. Names ignore case.
ALTER TABLE er_people ADD COLUMN password_hash TEXT;
CREATE UNIQUE INDEX er_people_account ON er_people(name COLLATE NOCASE) WHERE kind='human' AND password_hash IS NOT NULL;
DELETE FROM er_sessions;
-- Limits shared by every agent on a task. The clock runs while an agent holds it.
ALTER TABLE er_tasks ADD COLUMN max_hours REAL NOT NULL DEFAULT 24;
ALTER TABLE er_tasks ADD COLUMN max_tokens INTEGER NOT NULL DEFAULT 100000000;
ALTER TABLE er_tasks ADD COLUMN work_seconds INTEGER NOT NULL DEFAULT 0;
ALTER TABLE er_tasks ADD COLUMN clock_start INTEGER;
ALTER TABLE er_tasks ADD COLUMN tokens_used INTEGER NOT NULL DEFAULT 0;
UPDATE er_tasks SET clock_start=unixepoch() WHERE status='active' AND EXISTS
  (SELECT 1 FROM er_claims cl JOIN er_people p ON p.id=cl.person_id WHERE cl.task_id=er_tasks.id AND p.kind='agent');
