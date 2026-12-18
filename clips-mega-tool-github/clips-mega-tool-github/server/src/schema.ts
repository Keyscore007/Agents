import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});
export const teams = sqliteTable("teams", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  brain: text("brain").notNull().default(""),
  color: text("color").notNull().default("#84cc16"),
});
export const agents = sqliteTable("agents", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  teamId: integer("team_id").notNull(),
  name: text("name").notNull(),
  role: text("role").notNull().default(""),
  brain: text("brain").notNull().default(""),
  memory: text("memory").notNull().default(""),
  status: text("status").notNull().default("idle"),
  isManager: integer("is_manager").notNull().default(0),
});
export const tasks = sqliteTable("tasks", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  agentId: integer("agent_id"),
  title: text("title").notNull(),
  detail: text("detail").notNull().default(""),
  status: text("status").notNull().default("todo"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});
export const memoryLog = sqliteTable("memory_log", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  agentId: integer("agent_id"),
  kind: text("kind").notNull().default("note"),
  text: text("text").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});
export const trends = sqliteTable("trends", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  topic: text("topic").notNull(),
  why: text("why").notNull().default(""),
  angle: text("angle").notNull().default(""),
  hook: text("hook").notNull().default(""),
  sourceUrl: text("source_url"),
  sourceName: text("source_name"),
  niche: text("niche").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});
export const clips = sqliteTable("clips", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  sourceUrl: text("source_url").notNull().default(""),
  notes: text("notes").notNull().default(""),
  hook: text("hook").notNull().default(""),
  caption: text("caption").notNull().default(""),
  hashtags: text("hashtags").notNull().default(""),
  checklist: text("checklist").notNull().default(""),
  status: text("status").notNull().default("idea"),
  verdict: text("verdict").notNull().default(""),
  views: integer("views").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});
export const accounts = sqliteTable("accounts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  platform: text("platform").notNull().default("instagram"),
  handle: text("handle").notNull(),
  niche: text("niche").notNull().default(""),
  times: text("times").notNull().default(""),
  statusNote: text("status_note").notNull().default("Not connected yet"),
});
export const queue = sqliteTable("queue", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  clipId: integer("clip_id").notNull(),
  accountId: integer("account_id").notNull(),
  scheduledAt: text("scheduled_at").notNull().default(""),
  status: text("status").notNull().default("queued"),
  postUrl: text("post_url").notNull().default(""),
  note: text("note").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});
export const providers = sqliteTable("providers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  provider: text("provider").notNull(),
  model: text("model").notNull(),
  apiKey: text("api_key").notNull().default(""),
  tasks: text("tasks").notNull().default("research,clip,manager"),
  dailyQuota: integer("daily_quota").notNull().default(0),
  usedToday: integer("used_today").notNull().default(0),
  usedDate: text("used_date").notNull().default(""),
  priority: integer("priority").notNull().default(5),
  enabled: integer("enabled").notNull().default(1),
  lastError: text("last_error").notNull().default(""),
});
export const missions = sqliteTable("missions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  goal: text("goal").notNull(),
  acceptance: text("acceptance").notNull().default(""),
  status: text("status").notNull().default("planned"),
  verdict: text("verdict").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});
export const missionSteps = sqliteTable("mission_steps", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  missionId: integer("mission_id").notNull(),
  agentName: text("agent_name").notNull().default(""),
  title: text("title").notNull(),
  detail: text("detail").notNull().default(""),
  result: text("result").notNull().default(""),
  status: text("status").notNull().default("todo"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});
export const codeRuns = sqliteTable("code_runs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  task: text("task").notNull(),
  acceptance: text("acceptance").notNull().default(""),
  code: text("code").notNull().default(""),
  tests: text("tests").notNull().default(""),
  status: text("status").notNull().default("draft"),
  log: text("log").notNull().default(""),
  verdict: text("verdict").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});
export const codeIterations = sqliteTable("code_iterations", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  runId: integer("run_id").notNull(),
  iteration: integer("iteration").notNull(),
  code: text("code").notNull().default(""),
  tests: text("tests").notNull().default(""),
  testOutput: text("test_output").notNull().default(""),
  diffSummary: text("diff_summary").notNull().default(""),
  explanation: text("explanation").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});
export const brainEvents = sqliteTable("brain_events", {
  seq: integer("seq").primaryKey({ autoIncrement: true }),
  kind: text("kind").notNull(),
  fromNode: text("from_node").notNull(),
  toNode: text("to_node"),
  summary: text("summary").notNull(),
  taskId: text("task_id"),
  progress: real("progress"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});
