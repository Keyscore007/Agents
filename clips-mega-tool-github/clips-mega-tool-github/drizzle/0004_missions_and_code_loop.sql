CREATE TABLE missions (id INTEGER PRIMARY KEY AUTOINCREMENT, goal TEXT NOT NULL, acceptance TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'planned', verdict TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE mission_steps (id INTEGER PRIMARY KEY AUTOINCREMENT, mission_id INTEGER NOT NULL, agent_name TEXT NOT NULL DEFAULT '', title TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', result TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'todo', created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE code_runs (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, task TEXT NOT NULL, acceptance TEXT NOT NULL DEFAULT '', code TEXT NOT NULL DEFAULT '', tests TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'draft', log TEXT NOT NULL DEFAULT '', verdict TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE code_iterations (id INTEGER PRIMARY KEY AUTOINCREMENT, run_id INTEGER NOT NULL, iteration INTEGER NOT NULL, code TEXT NOT NULL DEFAULT '', tests TEXT NOT NULL DEFAULT '', test_output TEXT NOT NULL DEFAULT '', diff_summary TEXT NOT NULL DEFAULT '', explanation TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
--> statement-breakpoint
UPDATE providers SET tasks = 'research,clip,manager,general,code';
