DROP TABLE IF EXISTS entry_details;
--> statement-breakpoint
DROP TABLE IF EXISTS entries;
--> statement-breakpoint
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE teams (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, brain TEXT NOT NULL DEFAULT '', color TEXT NOT NULL DEFAULT '#84cc16');
--> statement-breakpoint
CREATE TABLE agents (id INTEGER PRIMARY KEY AUTOINCREMENT, team_id INTEGER NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL DEFAULT '', brain TEXT NOT NULL DEFAULT '', memory TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'idle', is_manager INTEGER NOT NULL DEFAULT 0);
--> statement-breakpoint
CREATE TABLE tasks (id INTEGER PRIMARY KEY AUTOINCREMENT, agent_id INTEGER, title TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'todo', created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE memory_log (id INTEGER PRIMARY KEY AUTOINCREMENT, agent_id INTEGER, kind TEXT NOT NULL DEFAULT 'note', text TEXT NOT NULL, created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE trends (id INTEGER PRIMARY KEY AUTOINCREMENT, topic TEXT NOT NULL, why TEXT NOT NULL DEFAULT '', angle TEXT NOT NULL DEFAULT '', hook TEXT NOT NULL DEFAULT '', source_url TEXT, source_name TEXT, niche TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE clips (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, source_url TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', hook TEXT NOT NULL DEFAULT '', caption TEXT NOT NULL DEFAULT '', hashtags TEXT NOT NULL DEFAULT '', checklist TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'idea', verdict TEXT NOT NULL DEFAULT '', views INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE accounts (id INTEGER PRIMARY KEY AUTOINCREMENT, platform TEXT NOT NULL DEFAULT 'instagram', handle TEXT NOT NULL, niche TEXT NOT NULL DEFAULT '', times TEXT NOT NULL DEFAULT '', status_note TEXT NOT NULL DEFAULT 'Not connected yet');
--> statement-breakpoint
CREATE TABLE queue (id INTEGER PRIMARY KEY AUTOINCREMENT, clip_id INTEGER NOT NULL, account_id INTEGER NOT NULL, scheduled_at TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'queued', post_url TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
