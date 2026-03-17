const express = require('express');
const {
  getAgentWithDetails,
  getAllConversations,
  createConversation,
  getMessages,
  saveMessage,
  getMemories,
} = require('../db');
const { streamChat } = require('../lib/claude');
const { maybeLearn } = require('../lib/memory');

const router = express.Router();

// ── Conversations ─────────────────────────────────────────────

// GET /api/chat/conversations
router.get('/conversations', async (_req, res) => {
  try { res.json(await getAllConversations()); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

// POST /api/chat/conversations  { agentId, title? }
router.post('/conversations', async (req, res) => {
  try {
    const { agentId, title } = req.body;
    if (!agentId) return res.status(400).json({ error: 'agentId required' });
    const convo = await createConversation(agentId, title);
    convo.messages = [];
    res.status(201).json(convo);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// GET /api/chat/conversations/:id/messages
router.get('/conversations/:id/messages', async (req, res) => {
  try { res.json(await getMessages(+req.params.id)); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

// ── Memories ──────────────────────────────────────────────────

// GET /api/chat/memories/:agentId
router.get('/memories/:agentId', async (req, res) => {
  try { res.json(await getMemories(+req.params.agentId)); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

// ── Main chat endpoint (SSE streaming) ───────────────────────

// POST /api/chat  { conversationId, agentId, message }
router.post('/', async (req, res) => {
  const { conversationId, agentId, message } = req.body;
  if (!conversationId || !agentId || !message) {
    return res.status(400).json({ error: 'conversationId, agentId and message are required' });
  }

  const agent = await getAgentWithDetails(agentId);
  if (!agent) return res.status(404).json({ error: 'Agent not found' });

  await saveMessage(conversationId, 'user', message);

  const history  = await getMessages(conversationId);
  const memories = await getMemories(agentId, 4);

  res.writeHead(200, {
    'Content-Type':      'text/event-stream',
    'Cache-Control':     'no-cache',
    'Connection':        'keep-alive',
    'X-Accel-Buffering': 'no',
  });

  let fullText = '';
  try {
    fullText = await streamChat({
      agent,
      memories,
      history: history.slice(0, -1),
      userMsg: message,
      onToken: (text) => {
        res.write(`data: ${JSON.stringify({ type: 'token', content: text })}\n\n`);
      },
    });
  } catch (err) {
    console.error('[chat] Stream error:', err.message);
    res.write(`data: ${JSON.stringify({ type: 'error', message: err.message })}\n\n`);
    res.end();
    return;
  }

  const saved = await saveMessage(conversationId, 'assistant', fullText);
  res.write(`data: ${JSON.stringify({ type: 'done', messageId: saved.id })}\n\n`);
  res.end();

  maybeLearn(agentId, conversationId).catch(console.error);
});

module.exports = router;
