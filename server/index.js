require('dotenv').config({ path: require('path').join(__dirname, '../.env') });

const express = require('express');
const cors = require('cors');
const { initDb } = require('./db');

const agentsRouter     = require('./routes/agents');
const tasksRouter      = require('./routes/tasks');
const chatRouter       = require('./routes/chat');
const prdRouter        = require('./routes/prd');
const { backend }      = require('./lib/claude');

const app = express();
const PORT = process.env.PORT || 3457;

// ── Middleware ──────────────────────────────────────────────
app.use(cors({
  origin: ['http://localhost:3456', 'http://127.0.0.1:3456', /\.github\.io$/],
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type'],
}));
app.use(express.json());

// ── Routes ──────────────────────────────────────────────────
app.use('/api/agents', agentsRouter);
app.use('/api/tasks',  tasksRouter);
app.use('/api/chat',   chatRouter);
app.use('/api/prd',    prdRouter);

app.get('/api/health', (_req, res) => res.json({ ok: true, ts: Date.now() }));

// ── Boot ────────────────────────────────────────────────────
initDb().then(() => {
  app.listen(PORT, () => {
    const mode = backend();
    const modeLabel = {
      anthropic: `Claude (${process.env.CLAUDE_MODEL || 'claude-sonnet-4-6'})`,
      ollama:    `Ollama (${process.env.OLLAMA_MODEL || 'llama3.2'} @ ${process.env.OLLAMA_URL || 'http://localhost:11434'})`,
      mock:      'Mock (no LLM configured)',
    }[mode];
    console.log(`Agents Portal API  →  http://localhost:${PORT}`);
    console.log(`LLM backend        →  ${modeLabel}`);
    if (mode === 'mock') {
      console.warn('  Set ANTHROPIC_API_KEY or start Ollama to enable real responses.');
    }
  });
}).catch(err => { console.error('DB init failed:', err); process.exit(1); });
