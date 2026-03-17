const express = require('express');
const { getAllTasks, createTask, updateTask, deleteTask } = require('../db');

const router = express.Router();

// GET /api/tasks
router.get('/', async (_req, res) => {
  try { res.json(await getAllTasks()); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

// POST /api/tasks
router.post('/', async (req, res) => {
  try {
    const { name, agent_id, priority, notes } = req.body;
    if (!name || !agent_id) return res.status(400).json({ error: 'name and agent_id are required' });
    res.status(201).json(await createTask({ name, agent_id, priority, notes }));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// PUT /api/tasks/:id
router.put('/:id', async (req, res) => {
  try {
    const allowed = ['name', 'status', 'priority', 'pct', 'notes'];
    const data = {};
    allowed.forEach(k => { if (req.body[k] !== undefined) data[k] = req.body[k]; });
    if (!Object.keys(data).length) return res.status(400).json({ error: 'Nothing to update' });
    const task = await updateTask(+req.params.id, data);
    if (!task) return res.status(404).json({ error: 'Not found' });
    res.json(task);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// DELETE /api/tasks/:id
router.delete('/:id', async (req, res) => {
  try {
    const result = await deleteTask(+req.params.id);
    if (!result.changes) return res.status(404).json({ error: 'Not found' });
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

module.exports = router;
