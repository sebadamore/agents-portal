/**
 * prd.js — PRD generation endpoint
 * POST /api/prd/generate  (SSE streaming)
 */
const express = require('express');
const { streamChat } = require('../lib/claude');

const router = express.Router();

const SYSTEM_PROMPT = `You are a senior product manager at a leading technology company. You write clear, structured, and compelling Product Requirements Documents (PRDs) that are ready to share with engineering, design, and leadership.

Your PRDs are precise but human, use clear markdown headings (##), bullet points for lists, and **bold** for emphasis on key terms. You write with authority and clarity. You do not pad with filler — every sentence earns its place.

Always output valid markdown.`;

router.post('/generate', async (req, res) => {
  const { initiative, users, goals, features, stakeholders } = req.body;

  if (!initiative?.name) {
    return res.status(400).json({ error: 'Initiative name is required' });
  }

  res.writeHead(200, {
    'Content-Type':      'text/event-stream',
    'Cache-Control':     'no-cache',
    'Connection':        'keep-alive',
    'X-Accel-Buffering': 'no',
  });

  const userPrompt = buildPrompt({ initiative, users, goals, features, stakeholders });

  try {
    await streamChat({
      agent:    { prompt: SYSTEM_PROMPT },
      memories: [],
      history:  [],
      userMsg:  userPrompt,
      onToken:  (text) => {
        res.write(`data: ${JSON.stringify({ type: 'token', content: text })}\n\n`);
      },
    });
  } catch (err) {
    console.error('[prd] Stream error:', err.message);
    res.write(`data: ${JSON.stringify({ type: 'error', message: err.message })}\n\n`);
    res.end();
    return;
  }

  res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
  res.end();
});

function field(label, value) {
  return value?.trim() ? `**${label}:** ${value.trim()}` : '';
}

function buildPrompt({ initiative, users, goals, features, stakeholders }) {
  const today = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

  const sections = [
    `Write a complete, professional PRD for the following initiative. Use markdown with ## headings. Date: ${today}`,
    '',
    '---',
    '',
    '## INPUT FROM PRODUCT MANAGER',
    '',
    '### Initiative',
    field('Name', initiative.name),
    field('Problem Statement', initiative.problem),
    field('Opportunity / Why Now', initiative.opportunity),
    '',
    '### Target Users & Insights',
    field('Personas', users?.personas),
    field('Key Pain Points', users?.painPoints),
    field('User Research & Data', users?.research),
    field('Jobs to Be Done', users?.jtbd),
    '',
    '### Goals & Success Metrics',
    field('Business Goals', goals?.business),
    field('KPIs / Success Metrics', goals?.metrics),
    field('Non-Goals (Out of Scope)', goals?.nonGoals),
    '',
    '### Features & Scope',
    field('Key Capabilities', features?.list),
    field('Must-have vs Nice-to-have', features?.priority),
    field('Constraints', features?.constraints),
    field('Dependencies & Integrations', features?.dependencies),
    '',
    '### Stakeholders & Timeline',
    field('Key Stakeholders', stakeholders?.people),
    field('Target Launch / Milestone', stakeholders?.timeline),
    field('Risks & Open Questions', stakeholders?.risks),
    '',
    '---',
    '',
    'Now write the complete PRD document with these sections:',
    '1. Executive Summary',
    '2. Problem Statement & Opportunity',
    '3. Target Users & Research Insights',
    '4. Business Goals & Success Metrics',
    '5. Feature Requirements (use P0 / P1 / P2 priority labels)',
    '6. Out of Scope',
    '7. Technical Considerations & Constraints',
    '8. Stakeholders & Launch Timeline',
    '9. Risks & Open Questions',
    '',
    'Begin the document with: `# ' + (initiative.name || 'Product Requirements Document') + '`',
    'Make it ready to share as a PDF with leadership.',
  ].filter(l => l !== null && l !== undefined);

  return sections.join('\n');
}

module.exports = router;
