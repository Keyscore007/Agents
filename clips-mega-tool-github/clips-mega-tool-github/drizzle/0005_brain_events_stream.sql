CREATE TABLE brain_events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  from_node TEXT NOT NULL,
  to_node TEXT,
  summary TEXT NOT NULL,
  task_id TEXT,
  progress REAL,
  created_at INTEGER NOT NULL
);
