/**
 * memory.js — Agent learning over time.
 *
 * After every SUMMARISE_EVERY messages in a conversation, we ask Claude to
 * distil the conversation into a concise bullet-point memory and store it
 * in agent_memories. On the next chat the memory is prepended to the system
 * prompt so the agent "remembers" past context across sessions.
 */
const { getMessages, saveMemory, countMessages } = require('../db');
const { oneShot } = require('./claude');

const SUMMARISE_EVERY = 6; // trigger after every N new messages

/**
 * Conditionally generate and store a memory for this agent/conversation.
 * Should be called after a new assistant message is saved.
 */
async function maybeLearn(agentId, conversationId) {
  const count = countMessages(conversationId);

  // Only trigger at multiples of SUMMARISE_EVERY
  if (count === 0 || count % SUMMARISE_EVERY !== 0) return;

  const messages = getMessages(conversationId);

  const transcript = messages
    .map(m => `${m.role === 'assistant' ? 'Agent' : 'User'}: ${m.content}`)
    .join('\n');

  const system = `You extract concise, reusable memory from a conversation between a user and an AI agent.
Output a single bullet-point sentence (max 30 words) capturing the most important fact, decision, preference or context from this conversation.
Start directly with the bullet — no preamble, no quotes.`;

  const userPrompt = `Conversation transcript:\n${transcript}\n\nMemory bullet:`;

  try {
    const summary = await oneShot(system, userPrompt);
    if (summary && summary.trim()) {
      saveMemory(agentId, summary.trim(), count);
      console.log(`[memory] Saved for agent ${agentId}: ${summary.trim().slice(0, 60)}…`);
    }
  } catch (err) {
    console.error('[memory] Failed to generate memory:', err.message);
  }
}

module.exports = { maybeLearn };
