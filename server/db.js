/**
 * db.js — SQLite layer using @libsql/client (pure JS, no native compilation).
 * All exported functions are async.
 */
const path = require('path');
const fs   = require('fs');
const { createClient } = require('@libsql/client');

const DB_DIR  = path.join(__dirname, '../data');
const DB_PATH = path.join(DB_DIR, 'agents-portal.db');

fs.mkdirSync(DB_DIR, { recursive: true });

const db = createClient({ url: `file:${DB_PATH}` });

async function initDb() {
  await db.executeMultiple(`
    CREATE TABLE IF NOT EXISTS agents (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      name       TEXT NOT NULL,
      initial    TEXT NOT NULL,
      color      TEXT NOT NULL DEFAULT '#6C63FF',
      desc       TEXT DEFAULT '',
      status     TEXT DEFAULT 'idle',
      prompt     TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS skills (
      id       INTEGER PRIMARY KEY AUTOINCREMENT,
      agent_id INTEGER NOT NULL,
      name     TEXT NOT NULL,
      FOREIGN KEY (agent_id) REFERENCES agents(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS resources (
      id       INTEGER PRIMARY KEY AUTOINCREMENT,
      agent_id INTEGER NOT NULL,
      name     TEXT NOT NULL,
      FOREIGN KEY (agent_id) REFERENCES agents(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS conversations (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      agent_id   INTEGER NOT NULL,
      title      TEXT DEFAULT 'New conversation',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (agent_id) REFERENCES agents(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS messages (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER NOT NULL,
      role            TEXT NOT NULL,
      content         TEXT NOT NULL,
      created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      name       TEXT NOT NULL,
      agent_id   INTEGER NOT NULL,
      status     TEXT DEFAULT 'queued',
      priority   TEXT DEFAULT 'medium',
      pct        INTEGER DEFAULT 0,
      notes      TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (agent_id) REFERENCES agents(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS agent_memories (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      agent_id      INTEGER NOT NULL,
      summary       TEXT NOT NULL,
      message_count INTEGER DEFAULT 0,
      created_at    DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (agent_id) REFERENCES agents(id) ON DELETE CASCADE
    );

    PRAGMA foreign_keys = ON;
  `);
  console.log('Database initialised at', DB_PATH);
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function row(rs)  { return rs.rows[0] ?? null; }
function rows(rs) { return rs.rows; }

async function getAgentWithDetails(agentId) {
  const agent = row(await db.execute({ sql: 'SELECT * FROM agents WHERE id = ?', args: [agentId] }));
  if (!agent) return null;
  const skillRows    = rows(await db.execute({ sql: 'SELECT name FROM skills WHERE agent_id = ?', args: [agentId] }));
  const resourceRows = rows(await db.execute({ sql: 'SELECT name FROM resources WHERE agent_id = ?', args: [agentId] }));
  agent.skills    = skillRows.map(r => r.name);
  agent.resources = resourceRows.map(r => r.name);
  return agent;
}

async function getAllAgents() {
  const agents = rows(await db.execute('SELECT * FROM agents ORDER BY created_at'));
  return Promise.all(agents.map(a => getAgentWithDetails(Number(a.id))));
}

async function upsertAgent(data) {
  let { id, name, initial, color, desc, status, prompt, skills = [], resources = [] } = data;
  if (id) {
    await db.execute({
      sql:  'UPDATE agents SET name=?, initial=?, color=?, desc=?, status=?, prompt=? WHERE id=?',
      args: [name, initial, color ?? '#6C63FF', desc ?? '', status ?? 'idle', prompt ?? '', id],
    });
    await db.execute({ sql: 'DELETE FROM skills WHERE agent_id = ?', args: [id] });
    await db.execute({ sql: 'DELETE FROM resources WHERE agent_id = ?', args: [id] });
  } else {
    const res = await db.execute({
      sql:  'INSERT INTO agents (name, initial, color, desc, status, prompt) VALUES (?,?,?,?,?,?)',
      args: [name, initial, color ?? '#6C63FF', desc ?? '', status ?? 'idle', prompt ?? ''],
    });
    id = Number(res.lastInsertRowid);
  }
  for (const s of skills)    await db.execute({ sql: 'INSERT INTO skills (agent_id, name) VALUES (?,?)', args: [id, s] });
  for (const r of resources) await db.execute({ sql: 'INSERT INTO resources (agent_id, name) VALUES (?,?)', args: [id, r] });
  return getAgentWithDetails(id);
}

async function deleteAgent(id) {
  const res = await db.execute({ sql: 'DELETE FROM agents WHERE id = ?', args: [id] });
  return { changes: res.rowsAffected };
}

async function getAllTasks() {
  return rows(await db.execute('SELECT * FROM tasks ORDER BY created_at DESC'));
}

async function createTask({ name, agent_id, priority = 'medium', notes = '' }) {
  const res = await db.execute({
    sql:  'INSERT INTO tasks (name, agent_id, priority, notes) VALUES (?,?,?,?)',
    args: [name, agent_id, priority, notes],
  });
  return row(await db.execute({ sql: 'SELECT * FROM tasks WHERE id = ?', args: [Number(res.lastInsertRowid)] }));
}

async function updateTask(id, data) {
  const fields = Object.keys(data).map(k => `${k}=?`).join(', ');
  await db.execute({ sql: `UPDATE tasks SET ${fields} WHERE id=?`, args: [...Object.values(data), id] });
  return row(await db.execute({ sql: 'SELECT * FROM tasks WHERE id = ?', args: [id] }));
}

async function deleteTask(id) {
  const res = await db.execute({ sql: 'DELETE FROM tasks WHERE id = ?', args: [id] });
  return { changes: res.rowsAffected };
}

async function getAllConversations() {
  const convos = rows(await db.execute('SELECT * FROM conversations ORDER BY updated_at DESC'));
  return Promise.all(convos.map(async c => {
    c.messages = rows(await db.execute({
      sql:  'SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at',
      args: [c.id],
    }));
    return c;
  }));
}

async function createConversation(agentId, title) {
  const res = await db.execute({
    sql:  'INSERT INTO conversations (agent_id, title) VALUES (?,?)',
    args: [agentId, title ?? 'New conversation'],
  });
  return row(await db.execute({ sql: 'SELECT * FROM conversations WHERE id = ?', args: [Number(res.lastInsertRowid)] }));
}

async function touchConversation(id) {
  return db.execute({ sql: "UPDATE conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = ?", args: [id] });
}

async function getMessages(conversationId) {
  return rows(await db.execute({
    sql:  'SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at',
    args: [conversationId],
  }));
}

async function saveMessage(conversationId, role, content) {
  const res = await db.execute({
    sql:  'INSERT INTO messages (conversation_id, role, content) VALUES (?,?,?)',
    args: [conversationId, role, content],
  });
  await touchConversation(conversationId);
  return row(await db.execute({ sql: 'SELECT * FROM messages WHERE id = ?', args: [Number(res.lastInsertRowid)] }));
}

async function getMemories(agentId, limit = 4) {
  return rows(await db.execute({
    sql:  'SELECT * FROM agent_memories WHERE agent_id = ? ORDER BY created_at DESC LIMIT ?',
    args: [agentId, limit],
  }));
}

async function saveMemory(agentId, summary, messageCount) {
  return db.execute({
    sql:  'INSERT INTO agent_memories (agent_id, summary, message_count) VALUES (?,?,?)',
    args: [agentId, summary, messageCount],
  });
}

async function countMessages(conversationId) {
  const r = row(await db.execute({
    sql:  'SELECT COUNT(*) as n FROM messages WHERE conversation_id = ?',
    args: [conversationId],
  }));
  return Number(r?.n ?? 0);
}

module.exports = {
  db,
  initDb,
  getAgentWithDetails,
  getAllAgents,
  upsertAgent,
  deleteAgent,
  getAllTasks,
  createTask,
  updateTask,
  deleteTask,
  getAllConversations,
  createConversation,
  getMessages,
  saveMessage,
  getMemories,
  saveMemory,
  countMessages,
};
