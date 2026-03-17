/**
 * claude.js — LLM wrapper
 *
 * Priority order:
 *   1. Anthropic Claude  — when ANTHROPIC_API_KEY is set
 *   2. Ollama (local)    — when OLLAMA_URL or OLLAMA_MODEL is set, or as auto-fallback
 *   3. Mock              — character-by-character simulation (no deps required)
 */
const Anthropic = require('@anthropic-ai/sdk');

const CLAUDE_MODEL  = process.env.CLAUDE_MODEL  || 'claude-sonnet-4-6';
const OLLAMA_URL    = process.env.OLLAMA_URL    || 'http://localhost:11434';
const OLLAMA_MODEL  = process.env.OLLAMA_MODEL  || 'llama3.2';
const MAX_TOK       = 1500;

// ── Anthropic client (lazy) ────────────────────────────────────────────────

let _client = null;
function anthropicClient() {
  if (!_client) _client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  return _client;
}

// ── Backend detection ──────────────────────────────────────────────────────

function backend() {
  if (process.env.ANTHROPIC_API_KEY) return 'anthropic';
  if (process.env.OLLAMA_URL || process.env.OLLAMA_MODEL) return 'ollama';
  return 'mock';
}

// ── Ollama helpers ─────────────────────────────────────────────────────────

/**
 * Check if Ollama is reachable. Caches result for 30 s to avoid repeated pings.
 */
let _ollamaAvailable = null;
let _ollamaCheckedAt = 0;
async function ollamaAvailable() {
  if (Date.now() - _ollamaCheckedAt < 30_000) return _ollamaAvailable;
  try {
    const res = await fetch(`${OLLAMA_URL}/api/tags`, { signal: AbortSignal.timeout(2000) });
    _ollamaAvailable = res.ok;
  } catch {
    _ollamaAvailable = false;
  }
  _ollamaCheckedAt = Date.now();
  return _ollamaAvailable;
}

/**
 * Stream a chat completion from Ollama's /api/chat endpoint (NDJSON).
 */
async function streamOllama({ system, messages, onToken }) {
  const body = JSON.stringify({
    model:    OLLAMA_MODEL,
    stream:   true,
    options:  { num_predict: MAX_TOK },
    messages: [
      { role: 'system', content: system },
      ...messages,
    ],
  });

  const res = await fetch(`${OLLAMA_URL}/api/chat`, {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  });

  if (!res.ok) throw new Error(`Ollama error ${res.status}: ${await res.text()}`);

  let fullText = '';
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop(); // keep incomplete last line
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const obj = JSON.parse(line);
        const token = obj?.message?.content ?? '';
        if (token) { fullText += token; onToken(token); }
      } catch { /* skip malformed lines */ }
    }
  }
  return fullText;
}

/**
 * One-shot (non-streaming) call via Ollama.
 */
async function oneShotOllama(systemPrompt, userPrompt) {
  const body = JSON.stringify({
    model:    OLLAMA_MODEL,
    stream:   false,
    options:  { num_predict: 300 },
    messages: [
      { role: 'system',  content: systemPrompt },
      { role: 'user',    content: userPrompt   },
    ],
  });
  const res = await fetch(`${OLLAMA_URL}/api/chat`, {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  });
  if (!res.ok) throw new Error(`Ollama error ${res.status}`);
  const json = await res.json();
  return json?.message?.content ?? '';
}

// ── Shared message builder ─────────────────────────────────────────────────

function buildPromptParts({ agent, memories, history, userMsg }) {
  let system = (agent.prompt || 'You are a helpful assistant.').trim();

  if (memories && memories.length > 0) {
    const memBlock = memories.slice(0, 4).map(m => `- ${m.summary}`).join('\n');
    system += `\n\n## What I remember about our past work together\n${memBlock}`;
  }

  const messages = history.slice(-20).map(m => ({
    role:    m.role === 'assistant' ? 'assistant' : 'user',
    content: m.content,
  }));
  messages.push({ role: 'user', content: userMsg });

  return { system, messages };
}

// ── Public API ─────────────────────────────────────────────────────────────

/**
 * Stream a response from the configured backend.
 * Calls onToken(text) for each chunk; returns the full text when done.
 */
async function streamChat({ agent, memories, history, userMsg, onToken }) {
  const { system, messages } = buildPromptParts({ agent, memories, history, userMsg });
  const mode = backend();

  // ── Anthropic ────────────────────────────────────────────────────────────
  if (mode === 'anthropic') {
    const stream = anthropicClient().messages.stream({
      model:      CLAUDE_MODEL,
      max_tokens: MAX_TOK,
      system,
      messages,
    });
    let fullText = '';
    stream.on('text', (text) => { fullText += text; onToken(text); });
    await stream.finalMessage();
    return fullText;
  }

  // ── Ollama ────────────────────────────────────────────────────────────────
  if (mode === 'ollama' || await ollamaAvailable()) {
    console.log(`[claude] Using Ollama (${OLLAMA_MODEL})`);
    return streamOllama({ system, messages, onToken });
  }

  // ── Mock ──────────────────────────────────────────────────────────────────
  console.log('[claude] No backend available — using mock response');
  const mock = [
    `[No LLM backend configured]`,
    ``,
    `To enable real responses, either:`,
    `  • Set ANTHROPIC_API_KEY in .env for Claude`,
    `  • Run Ollama locally:  brew install ollama && ollama pull ${OLLAMA_MODEL} && ollama serve`,
    ``,
    `You said: "${userMsg}"`,
  ].join('\n');

  for (const char of mock) { onToken(char); await sleep(6); }
  return mock;
}

/**
 * One-shot call (no streaming) — used for memory summarisation.
 */
async function oneShot(systemPrompt, userPrompt) {
  const mode = backend();

  if (mode === 'anthropic') {
    const msg = await anthropicClient().messages.create({
      model:      CLAUDE_MODEL,
      max_tokens: 300,
      system:     systemPrompt,
      messages:   [{ role: 'user', content: userPrompt }],
    });
    return msg.content[0].text;
  }

  if (mode === 'ollama' || await ollamaAvailable()) {
    return oneShotOllama(systemPrompt, userPrompt);
  }

  return 'Memory summary unavailable (no LLM backend).';
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

module.exports = { streamChat, oneShot, backend };
