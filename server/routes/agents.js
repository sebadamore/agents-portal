const express = require('express');
const { getAllAgents, upsertAgent, deleteAgent, getAgentWithDetails } = require('../db');

const router = express.Router();

// GET /api/agents
router.get('/', async (_req, res) => {
  try { res.json(await getAllAgents()); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

// GET /api/agents/:id
router.get('/:id', async (req, res) => {
  try {
    const agent = await getAgentWithDetails(+req.params.id);
    if (!agent) return res.status(404).json({ error: 'Not found' });
    res.json(agent);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// POST /api/agents
router.post('/', async (req, res) => {
  try {
    const { name, initial, color, desc, status, prompt, skills, resources } = req.body;
    if (!name || !initial) return res.status(400).json({ error: 'name and initial are required' });
    res.status(201).json(await upsertAgent({ name, initial, color, desc, status, prompt, skills, resources }));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// PUT /api/agents/:id
router.put('/:id', async (req, res) => {
  try {
    const existing = await getAgentWithDetails(+req.params.id);
    if (!existing) return res.status(404).json({ error: 'Not found' });
    const merged = { ...existing, ...req.body, id: existing.id };
    res.json(await upsertAgent(merged));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// DELETE /api/agents/:id
router.delete('/:id', async (req, res) => {
  try {
    const result = await deleteAgent(+req.params.id);
    if (!result.changes) return res.status(404).json({ error: 'Not found' });
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

module.exports = router;
