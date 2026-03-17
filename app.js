/* ============================================================
   Agents Portal — app.js  (real API edition)
   ============================================================ */

const API = window.AP_CONFIG?.API_URL ?? 'http://localhost:3457';

// ─────────────────────────────────────────────
// STATE
// ─────────────────────────────────────────────
const state = {
  currentView:     'dashboard',
  agents:          [],
  tasks:           [],
  convos:          [],   // { id, agent_id, title, messages[] }
  activeConvoIdx:  0,
  editingAgentId:  null,
  currentStep:     1,
  selectedDocType: 'pds',
  selectedTone:    'professional',
  selectedFormat:  'md',
  uploadedFiles:   [],
  addedLinks:      [],
  taskFilter:      'all',
};

// ─────────────────────────────────────────────
// API HELPERS
// ─────────────────────────────────────────────
async function api(method, path, body) {
  const opts = { method, headers: { 'Content-Type': 'application/json' } };
  if (body) opts.body = JSON.stringify(body);
  const res = await fetch(API + path, opts);
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || res.statusText);
  }
  return res.json();
}

const GET    = (path)        => api('GET',    path);
const POST   = (path, body)  => api('POST',   path, body);
const PUT    = (path, body)  => api('PUT',    path, body);
const DELETE = (path)        => api('DELETE', path);

// ─────────────────────────────────────────────
// BOOT — load all data from API
// ─────────────────────────────────────────────
async function boot() {
  try {
    const [agents, tasks, convos] = await Promise.all([
      GET('/api/agents'),
      GET('/api/tasks'),
      GET('/api/chat/conversations'),
    ]);
    state.agents = agents;
    state.tasks  = tasks;
    state.convos = convos;
  } catch (err) {
    console.warn('API unavailable — running in offline mode:', err.message);
    toast('API offline — start the server to enable real responses', '');
  }
  navigateTo('dashboard');
}

// ─────────────────────────────────────────────
// NAVIGATION
// ─────────────────────────────────────────────
function navigateTo(viewName) {
  state.currentView = viewName;
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
  const view = document.getElementById(`view-${viewName}`);
  if (view) view.classList.add('active');
  const nav  = document.querySelector(`.nav-item[data-view="${viewName}"]`);
  if (nav)  nav.classList.add('active');

  if (viewName === 'dashboard')   renderDashboard();
  if (viewName === 'agents')      renderAgentsGrid();
  if (viewName === 'tasks')       renderTasksBoard();
  if (viewName === 'chat')        renderChatView();
  if (viewName === 'new-project') initNewProject();
  if (viewName === 'prd')         initPrdWizard();
}

document.querySelectorAll('.nav-item[data-view]').forEach(item => {
  item.addEventListener('click', e => { e.preventDefault(); navigateTo(item.dataset.view); });
});

// ─────────────────────────────────────────────
// DASHBOARD
// ─────────────────────────────────────────────
function renderDashboard() {
  // Stat cards
  const activeCount  = state.agents.filter(a => a.status === 'active').length;
  const runningCount = state.tasks.filter(t => t.status === 'running').length;
  const unreadCount  = state.convos.length; // approximate
  const doneCount    = state.tasks.filter(t => t.status === 'done').length;

  document.querySelectorAll('.stat-value').forEach((el, i) => {
    el.textContent = [activeCount, runningCount, unreadCount, doneCount][i] ?? el.textContent;
  });

  // Populate Quick Chat agent select with real IDs
  const sel = document.getElementById('quick-chat-agent-select');
  if (sel && state.agents.length) {
    sel.innerHTML = state.agents.map(a =>
      `<option value="${a.id}">${esc(a.name)}</option>`
    ).join('');
  }

  // Agent mini list
  const listEl = document.querySelector('.agent-list-mini');
  if (listEl) {
    listEl.innerHTML = state.agents.slice(0, 5).map(agent => `
      <div class="agent-mini">
        <div class="agent-avatar" style="--c:${agent.color}">${agent.initial}</div>
        <div class="agent-mini-info">
          <span class="agent-mini-name">${esc(agent.name)}</span>
          <span class="agent-mini-status status--${agent.status === 'active' ? 'active' : 'idle'}">
            ${agent.status === 'active' ? 'Active' : 'Idle'}
          </span>
        </div>
        <button class="btn-icon" data-chat-agent="${agent.id}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
        </button>
      </div>
    `).join('');
    listEl.querySelectorAll('[data-chat-agent]').forEach(btn => {
      btn.addEventListener('click', () => openChatWithAgent(+btn.dataset.chatAgent));
    });
  }

  // Task mini list
  const taskListEl = document.querySelector('.task-list-mini');
  if (taskListEl) {
    taskListEl.innerHTML = state.tasks.slice(0, 4).map(task => {
      const agent = state.agents.find(a => a.id === task.agent_id);
      const dotClass = task.status === 'done' ? 'task-dot--done' : task.status === 'running' ? 'task-dot--running' : 'task-dot--queued';
      const fillColor = task.status === 'done' ? 'background:#34D399' : '';
      return `
        <div class="task-mini">
          <div class="task-dot ${dotClass}"></div>
          <div class="task-mini-info">
            <span class="task-mini-name">${esc(task.name)}</span>
            <span class="task-mini-meta">${agent ? esc(agent.name) : '—'} · ${task.pct}% done</span>
          </div>
          <div class="task-mini-bar">
            <div class="task-mini-fill" style="width:${task.pct}%;${fillColor}"></div>
          </div>
        </div>
      `;
    }).join('');
  }
}

document.querySelectorAll('.btn-link[data-view-link]').forEach(btn => {
  btn.addEventListener('click', () => navigateTo(btn.dataset.viewLink));
});

// Quick Chat
document.getElementById('quick-chat-send').addEventListener('click', sendQuickChat);
document.getElementById('quick-chat-input').addEventListener('keydown', e => {
  if (e.key === 'Enter') sendQuickChat();
});

async function sendQuickChat() {
  const input   = document.getElementById('quick-chat-input');
  const text    = input.value.trim();
  if (!text) return;
  input.value   = '';
  const agent = state.agents.find(a => a.id === +document.getElementById('quick-chat-agent-select').value)
             || state.agents[0];
  if (!agent) return;

  const container = document.getElementById('quick-chat-messages');
  container.insertAdjacentHTML('beforeend', `
    <div class="chat-msg chat-msg--user">
      <div class="chat-msg-bubble">${esc(text)}</div>
      <div class="chat-msg-avatar" style="--c:#6C63FF">S</div>
    </div>
  `);
  container.scrollTop = container.scrollHeight;

  // Find or create a conversation for this agent using real agent.id
  let convo = state.convos.find(c => +c.agent_id === agent.id);
  if (!convo) {
    convo = await POST('/api/chat/conversations', { agentId: agent.id, title: 'Quick chat' });
    convo.messages = [];
    state.convos.unshift(convo);
  }

  // Typing indicator
  const typingId = 'qt-' + Date.now();
  container.insertAdjacentHTML('beforeend', `
    <div id="${typingId}" class="chat-msg chat-msg--agent">
      <div class="chat-msg-avatar" style="--c:${agent.color}">${agent.initial}</div>
      <div class="chat-msg-bubble"><div class="chat-msg-typing">
        <div class="typing-dot"></div><div class="typing-dot"></div><div class="typing-dot"></div>
      </div></div>
    </div>
  `);
  container.scrollTop = container.scrollHeight;

  // Streaming bubble
  document.getElementById(typingId)?.remove();
  const bubbleId = 'qb-' + Date.now();
  container.insertAdjacentHTML('beforeend', `
    <div class="chat-msg chat-msg--agent">
      <div class="chat-msg-avatar" style="--c:${agent.color}">${agent.initial}</div>
      <div class="chat-msg-bubble" id="${bubbleId}"></div>
    </div>
  `);
  const bubble = document.getElementById(bubbleId);

  let fullText = '';
  await streamMessage(convo.id, agent.id, text, (token) => {
    fullText += token;
    bubble.textContent = fullText;
    container.scrollTop = container.scrollHeight;
  });
}

// ─────────────────────────────────────────────
// AGENTS VIEW
// ─────────────────────────────────────────────
function renderAgentsGrid() {
  const grid = document.getElementById('agents-grid');
  if (!state.agents.length) {
    grid.innerHTML = '<p style="color:var(--text-muted);padding:20px">No agents yet. Create one above.</p>';
    return;
  }
  grid.innerHTML = state.agents.map(agent => `
    <div class="agent-card">
      <div class="agent-card-top">
        <div class="agent-avatar-lg" style="--c:${agent.color}">${agent.initial}</div>
        <div class="agent-card-info">
          <div class="agent-card-name">${esc(agent.name)}</div>
          <div class="agent-card-desc">${esc(agent.desc)}</div>
          <div class="agent-card-status agent-card-status--${agent.status}">
            <span class="status-dot status-dot--${agent.status === 'active' ? 'online' : 'idle'}"></span>
            ${agent.status === 'active' ? 'Active' : 'Idle'}
          </div>
        </div>
      </div>
      <div class="agent-card-skills">
        ${(agent.skills || []).slice(0, 4).map(s => `<span class="skill-tag">${esc(s)}</span>`).join('')}
        ${(agent.skills || []).length > 4 ? `<span class="skill-tag">+${agent.skills.length - 4}</span>` : ''}
      </div>
      <div class="agent-card-actions">
        <button class="btn-secondary btn-sm" data-chat-agent="${agent.id}">Chat</button>
        <button class="btn-secondary btn-sm edit-agent-btn" data-agent-id="${agent.id}">Edit</button>
        <button class="btn-secondary btn-sm assign-task-btn" data-agent-id="${agent.id}">Assign task</button>
      </div>
    </div>
  `).join('');

  grid.querySelectorAll('.edit-agent-btn').forEach(btn => {
    btn.addEventListener('click', () => openDrawer(+btn.dataset.agentId));
  });
  grid.querySelectorAll('[data-chat-agent]').forEach(btn => {
    btn.addEventListener('click', () => openChatWithAgent(+btn.dataset.chatAgent));
  });
  grid.querySelectorAll('.assign-task-btn').forEach(btn => {
    btn.addEventListener('click', () => openTaskModal(+btn.dataset.agentId));
  });
}

// ── Drawer ────────────────────────────────────────────────────
function openDrawer(agentId) {
  state.editingAgentId = agentId;
  const agent = state.agents.find(a => a.id === agentId);
  if (!agent) return;

  const avatar = document.getElementById('drawer-avatar');
  avatar.textContent = agent.initial;
  avatar.style.setProperty('--c', agent.color);
  document.getElementById('drawer-name').value   = agent.name;
  document.getElementById('drawer-desc').value   = agent.desc || '';
  document.getElementById('drawer-prompt').value = agent.prompt || '';
  renderDrawerSkills(agent);
  renderDrawerResources(agent);

  document.getElementById('agent-drawer').classList.add('open');
  document.getElementById('agent-drawer-overlay').classList.add('active');
}

function renderDrawerSkills(agent) {
  const container = document.getElementById('drawer-skills');
  container.innerHTML = (agent.skills || []).map((s, i) => `
    <span class="skill-tag">${esc(s)}<span class="remove-skill" data-skill-idx="${i}">×</span></span>
  `).join('');
  container.querySelectorAll('.remove-skill').forEach(btn => {
    btn.addEventListener('click', () => {
      agent.skills.splice(+btn.dataset.skillIdx, 1);
      renderDrawerSkills(agent);
    });
  });
}

function renderDrawerResources(agent) {
  const container = document.getElementById('drawer-resources');
  container.innerHTML = (agent.resources || []).map(r => `
    <div class="resource-item">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="14" height="14"><path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><polyline points="13 2 13 9 20 9"/></svg>
      ${esc(r)}
    </div>
  `).join('');
}

function closeDrawer() {
  document.getElementById('agent-drawer').classList.remove('open');
  document.getElementById('agent-drawer-overlay').classList.remove('active');
  state.editingAgentId = null;
}

document.getElementById('close-drawer').addEventListener('click', closeDrawer);
document.getElementById('agent-drawer-overlay').addEventListener('click', closeDrawer);

document.getElementById('save-agent-btn').addEventListener('click', async () => {
  const agent = state.agents.find(a => a.id === state.editingAgentId);
  if (!agent) return;
  agent.name   = document.getElementById('drawer-name').value;
  agent.desc   = document.getElementById('drawer-desc').value;
  agent.prompt = document.getElementById('drawer-prompt').value;
  try {
    const updated = await PUT(`/api/agents/${agent.id}`, agent);
    Object.assign(agent, updated);
    closeDrawer();
    renderAgentsGrid();
    toast('Agent saved', 'success');
  } catch (err) {
    toast('Save failed: ' + err.message);
  }
});

document.getElementById('delete-agent-btn').addEventListener('click', async () => {
  if (!confirm('Delete this agent?')) return;
  try {
    await DELETE(`/api/agents/${state.editingAgentId}`);
    state.agents = state.agents.filter(a => a.id !== state.editingAgentId);
    closeDrawer();
    renderAgentsGrid();
    toast('Agent deleted');
  } catch (err) {
    toast('Delete failed: ' + err.message);
  }
});

document.getElementById('add-agent-btn').addEventListener('click', async () => {
  try {
    const agent = await POST('/api/agents', {
      name: 'New Agent', initial: 'N', color: '#A78BFA',
      desc: '', status: 'idle', prompt: '', skills: [], resources: [],
    });
    state.agents.push(agent);
    renderAgentsGrid();
    openDrawer(agent.id);
  } catch (err) {
    toast('Could not create agent: ' + err.message);
  }
});

document.getElementById('add-skill-btn').addEventListener('click', () => {
  const input = document.getElementById('new-skill-input');
  const val   = input.value.trim();
  if (!val) return;
  const agent = state.agents.find(a => a.id === state.editingAgentId);
  if (agent) { agent.skills = agent.skills || []; agent.skills.push(val); renderDrawerSkills(agent); }
  input.value = '';
});
document.getElementById('new-skill-input').addEventListener('keydown', e => {
  if (e.key === 'Enter') document.getElementById('add-skill-btn').click();
});
document.getElementById('resource-file-input').addEventListener('change', e => {
  const agent = state.agents.find(a => a.id === state.editingAgentId);
  if (!agent) return;
  agent.resources = agent.resources || [];
  Array.from(e.target.files).forEach(f => agent.resources.push(f.name));
  renderDrawerResources(agent);
});

// ─────────────────────────────────────────────
// CHAT VIEW
// ─────────────────────────────────────────────
function renderChatView() {
  renderConvoList();
  if (state.convos.length) loadConvo(state.activeConvoIdx);
  else showEmptyChat();
}

function showEmptyChat() {
  document.getElementById('chat-messages').innerHTML =
    '<p style="color:var(--text-muted);text-align:center;margin-top:60px">Select a conversation or start a new one.</p>';
}

function renderConvoList() {
  const list = document.getElementById('convo-list');
  list.innerHTML = state.convos.map((c, i) => {
    const agent = state.agents.find(a => a.id === c.agent_id);
    const last  = c.messages?.at(-1);
    return `
      <div class="convo-item ${i === state.activeConvoIdx ? 'active' : ''}" data-convo-idx="${i}">
        <div class="agent-avatar" style="--c:${agent?.color ?? '#6C63FF'}">${agent?.initial ?? '?'}</div>
        <div class="convo-info">
          <div class="convo-name">${esc(agent?.name ?? 'Unknown')}</div>
          <div class="convo-preview">${last ? esc(last.content.slice(0, 60)) : 'No messages yet'}</div>
        </div>
        <span class="convo-time" style="font-size:11px;color:var(--text-dim)">
          ${timeAgo(c.updated_at || c.created_at)}
        </span>
      </div>
    `;
  }).join('') || '<p style="color:var(--text-muted);padding:16px;font-size:13px">No conversations yet.</p>';

  list.querySelectorAll('.convo-item').forEach(item => {
    item.addEventListener('click', () => {
      state.activeConvoIdx = +item.dataset.convoIdx;
      renderConvoList();
      loadConvo(state.activeConvoIdx);
    });
  });
}

function loadConvo(idx) {
  const convo = state.convos[idx];
  if (!convo) return;
  const agent = state.agents.find(a => a.id === convo.agent_id);

  document.getElementById('chat-header-name').textContent = agent?.name ?? 'Agent';
  const headerAvatar = document.getElementById('chat-header-avatar');
  headerAvatar.textContent = agent?.initial ?? '?';
  headerAvatar.style.setProperty('--c', agent?.color ?? '#6C63FF');

  const msgs = document.getElementById('chat-messages');
  msgs.innerHTML = (convo.messages || []).map(m => buildMsgHTML(m, agent)).join('');
  msgs.scrollTop = msgs.scrollHeight;
}

function buildMsgHTML(msg, agent) {
  const isUser = msg.role === 'user';
  const content = esc(msg.content).replace(/\n/g, '<br>');
  return `
    <div class="chat-msg ${isUser ? 'chat-msg--user' : 'chat-msg--agent'}">
      ${!isUser ? `<div class="chat-msg-avatar" style="--c:${agent?.color ?? '#6C63FF'}">${agent?.initial ?? '?'}</div>` : ''}
      <div class="chat-msg-bubble">${content}</div>
      ${isUser  ? `<div class="chat-msg-avatar" style="--c:#6C63FF">S</div>` : ''}
    </div>
  `;
}

// Send message
document.getElementById('chat-send').addEventListener('click', sendChatMessage);
document.getElementById('chat-input').addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendChatMessage(); }
});

async function sendChatMessage() {
  const input = document.getElementById('chat-input');
  const text  = input.value.trim();
  if (!text) return;
  input.value = '';

  const convo = state.convos[state.activeConvoIdx];
  if (!convo) { toast('Select a conversation first'); return; }
  const agent = state.agents.find(a => a.id === convo.agent_id);

  // Optimistic: add user message to UI
  const userMsg = { role: 'user', content: text };
  convo.messages = convo.messages || [];
  convo.messages.push(userMsg);

  const msgs = document.getElementById('chat-messages');
  msgs.insertAdjacentHTML('beforeend', buildMsgHTML(userMsg, agent));
  msgs.scrollTop = msgs.scrollHeight;

  // Typing indicator
  const typingId = 'typing-' + Date.now();
  msgs.insertAdjacentHTML('beforeend', `
    <div class="chat-msg chat-msg--agent" id="${typingId}">
      <div class="chat-msg-avatar" style="--c:${agent?.color ?? '#6C63FF'}">${agent?.initial ?? '?'}</div>
      <div class="chat-msg-bubble"><div class="chat-msg-typing">
        <div class="typing-dot"></div><div class="typing-dot"></div><div class="typing-dot"></div>
      </div></div>
    </div>
  `);
  msgs.scrollTop = msgs.scrollHeight;

  // Streaming bubble
  document.getElementById(typingId)?.remove();
  const bubbleId = 'b-' + Date.now();
  msgs.insertAdjacentHTML('beforeend', `
    <div class="chat-msg chat-msg--agent">
      <div class="chat-msg-avatar" style="--c:${agent?.color ?? '#6C63FF'}">${agent?.initial ?? '?'}</div>
      <div class="chat-msg-bubble" id="${bubbleId}"></div>
    </div>
  `);
  const bubble = document.getElementById(bubbleId);

  let fullText = '';
  await streamMessage(convo.id, convo.agent_id, text, (token) => {
    fullText += token;
    bubble.innerHTML = esc(fullText).replace(/\n/g, '<br>');
    msgs.scrollTop = msgs.scrollHeight;
  });

  // Store in local state
  convo.messages.push({ role: 'assistant', content: fullText });
  renderConvoList();
}

/**
 * Core streaming function. Calls POST /api/chat, reads SSE chunks,
 * invokes onToken(text) for each token.
 */
async function streamMessage(conversationId, agentId, message, onToken) {
  try {
    const res = await fetch(API + '/api/chat', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ conversationId, agentId, message }),
    });

    if (!res.ok) throw new Error(await res.text());

    const reader  = res.body.getReader();
    const decoder = new TextDecoder();
    let   buffer  = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop(); // keep incomplete line

      for (const line of lines) {
        if (!line.startsWith('data: ')) continue;
        try {
          const data = JSON.parse(line.slice(6));
          if (data.type === 'token') onToken(data.content);
          if (data.type === 'error') toast('Agent error: ' + data.message);
        } catch { /* ignore parse errors */ }
      }
    }
  } catch (err) {
    console.error('[stream]', err);
    onToken('\n\n[Connection error — is the server running?]');
  }
}

// New conversation button
document.getElementById('new-convo-btn').addEventListener('click', async () => {
  const agent = state.agents[0];
  if (!agent) { toast('No agents yet'); return; }
  try {
    const convo = await POST('/api/chat/conversations', { agentId: agent.id, title: 'New conversation' });
    convo.messages = [];
    state.convos.unshift(convo);
    state.activeConvoIdx = 0;
    renderConvoList();
    loadConvo(0);
  } catch (err) {
    toast('Could not start conversation: ' + err.message);
  }
});

document.getElementById('assign-task-from-chat').addEventListener('click', () => {
  const convo = state.convos[state.activeConvoIdx];
  if (convo) openTaskModal(convo.agent_id);
  navigateTo('tasks');
});

async function openChatWithAgent(agentId) {
  let idx = state.convos.findIndex(c => +c.agent_id === agentId);
  if (idx === -1) {
    try {
      const convo = await POST('/api/chat/conversations', { agentId, title: 'New conversation' });
      convo.messages = [];
      state.convos.unshift(convo);
      idx = 0;
    } catch (err) {
      toast('Could not open chat: ' + err.message);
      return;
    }
  }
  state.activeConvoIdx = idx;
  navigateTo('chat');
}

// ─────────────────────────────────────────────
// TASKS VIEW
// ─────────────────────────────────────────────
function renderTasksBoard() {
  const filter = state.taskFilter;
  const tasks  = filter === 'all' ? state.tasks : state.tasks.filter(t => t.status === filter);
  const board  = document.getElementById('tasks-board');

  const statusDot   = { running: 'task-dot--running', done: 'task-dot--done', queued: 'task-dot--queued' };
  const statusLabel = { running: 'Running', done: 'Completed', queued: 'Queued' };
  const statusColor = { running: '#A78BFA', done: '#34D399', queued: '#7A7A8A' };

  board.innerHTML = tasks.map(task => {
    const agent = state.agents.find(a => a.id === task.agent_id);
    return `
      <div class="task-row" data-task-id="${task.id}">
        <div class="task-dot ${statusDot[task.status] ?? ''}"></div>
        <div class="task-row-info">
          <div class="task-row-name">${esc(task.name)}</div>
          <div class="task-row-meta">
            <div class="agent-avatar" style="--c:${agent?.color ?? '#888'};width:20px;height:20px;font-size:10px">
              ${agent?.initial ?? '?'}
            </div>
            ${agent ? esc(agent.name) : '—'}
            <span class="priority-badge priority-badge--${task.priority}">${cap(task.priority)}</span>
            <span style="color:${statusColor[task.status]}">${statusLabel[task.status]}</span>
          </div>
        </div>
        <div class="task-row-right">
          <div class="task-progress-wrap">
            <div class="task-progress-bar">
              <div class="task-progress-fill" style="width:${task.pct}%;${task.status==='done'?'background:#34D399':''}"></div>
            </div>
            <div class="task-pct">${task.pct}%</div>
          </div>
          <button class="btn-icon" data-chat-agent="${task.agent_id}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
          </button>
        </div>
      </div>
    `;
  }).join('') || '<p style="color:var(--text-muted);padding:20px">No tasks found.</p>';

  board.querySelectorAll('[data-chat-agent]').forEach(btn => {
    btn.addEventListener('click', () => openChatWithAgent(+btn.dataset.chatAgent));
  });
}

document.querySelectorAll('.filter-chip').forEach(chip => {
  chip.addEventListener('click', () => {
    document.querySelectorAll('.filter-chip').forEach(c => c.classList.remove('active'));
    chip.classList.add('active');
    state.taskFilter = chip.dataset.filter;
    renderTasksBoard();
  });
});

document.getElementById('new-task-btn').addEventListener('click', () => openTaskModal(null));

function openTaskModal(agentId) {
  document.getElementById('task-modal-overlay').classList.remove('hidden');
  // populate agent select from real state
  const sel = document.getElementById('task-agent-select');
  sel.innerHTML = state.agents.map(a =>
    `<option value="${a.id}" ${a.id === agentId ? 'selected' : ''}>${esc(a.name)}</option>`
  ).join('');
}

document.getElementById('close-task-modal').addEventListener('click', closeTaskModal);
document.getElementById('cancel-task-modal').addEventListener('click', closeTaskModal);
document.getElementById('task-modal-overlay').addEventListener('click', e => {
  if (e.target === document.getElementById('task-modal-overlay')) closeTaskModal();
});

function closeTaskModal() {
  document.getElementById('task-modal-overlay').classList.add('hidden');
  document.getElementById('task-name-input').value  = '';
  document.getElementById('task-notes-input').value = '';
}

document.getElementById('create-task-btn').addEventListener('click', async () => {
  const name     = document.getElementById('task-name-input').value.trim();
  if (!name) { document.getElementById('task-name-input').focus(); return; }
  const agent_id = +document.getElementById('task-agent-select').value;
  const priority = document.getElementById('task-priority-select').value;
  const notes    = document.getElementById('task-notes-input').value;
  try {
    const task = await POST('/api/tasks', { name, agent_id, priority, notes });
    state.tasks.unshift(task);
    closeTaskModal();
    renderTasksBoard();
    toast('Task created', 'success');
  } catch (err) {
    toast('Failed: ' + err.message);
  }
});

// ─────────────────────────────────────────────
// NEW PROJECT FLOW
// ─────────────────────────────────────────────
function initNewProject() {
  goToStep(1);
  renderAgentAssignList();
}

function goToStep(n) {
  state.currentStep = n;
  document.querySelectorAll('.step').forEach(s => {
    const sn = +s.dataset.step;
    s.classList.remove('active', 'completed');
    if (sn === n) s.classList.add('active');
    else if (sn < n) s.classList.add('completed');
  });
  document.querySelectorAll('.step-panel').forEach(p => p.classList.remove('active'));
  document.getElementById(`step-panel-${n}`)?.classList.add('active');
}

document.querySelectorAll('.doc-type-card').forEach(card => {
  card.addEventListener('click', () => {
    document.querySelectorAll('.doc-type-card').forEach(c => c.classList.remove('active'));
    card.classList.add('active');
    state.selectedDocType = card.dataset.docType;
  });
});

document.getElementById('step1-next').addEventListener('click', () => goToStep(2));
document.getElementById('step2-next').addEventListener('click', () => {
  if (!document.getElementById('proj-title').value.trim()) {
    document.getElementById('proj-title').focus(); return;
  }
  goToStep(3);
});
document.getElementById('step3-next').addEventListener('click', () => goToStep(4));
document.getElementById('step4-next').addEventListener('click', startGeneration);
document.querySelectorAll('[data-step-back]').forEach(btn => {
  btn.addEventListener('click', () => goToStep(+btn.dataset.stepBack));
});

document.getElementById('proj-file-input').addEventListener('change', e => {
  Array.from(e.target.files).forEach(f => state.uploadedFiles.push({ name: f.name, size: fmtSize(f.size) }));
  renderUploadedFiles();
});

['dragover', 'dragleave', 'drop'].forEach(evt => {
  document.getElementById('proj-upload-zone').addEventListener(evt, e => {
    e.preventDefault();
    if (evt === 'drop') {
      Array.from(e.dataTransfer.files).forEach(f => state.uploadedFiles.push({ name: f.name, size: fmtSize(f.size) }));
      renderUploadedFiles();
    }
  });
});

function renderUploadedFiles() {
  document.getElementById('uploaded-files-list').innerHTML = state.uploadedFiles.map((f, i) => `
    <div class="uploaded-file">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="14" height="14"><path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><polyline points="13 2 13 9 20 9"/></svg>
      <span class="uploaded-file-name">${esc(f.name)}</span>
      <span class="uploaded-file-size">${f.size}</span>
      <span class="remove-file" data-idx="${i}">✕</span>
    </div>
  `).join('');
  document.querySelectorAll('.remove-file').forEach(btn => {
    btn.addEventListener('click', () => { state.uploadedFiles.splice(+btn.dataset.idx, 1); renderUploadedFiles(); });
  });
}

document.getElementById('proj-add-link').addEventListener('click', addLink);
document.getElementById('proj-link-input').addEventListener('keydown', e => { if (e.key === 'Enter') addLink(); });

function addLink() {
  const input = document.getElementById('proj-link-input');
  const val   = input.value.trim();
  if (!val) return;
  state.addedLinks.push(val);
  input.value = '';
  renderLinks();
}
function renderLinks() {
  document.getElementById('link-list').innerHTML = state.addedLinks.map((l, i) => `
    <div class="link-item">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="13" height="13"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
      <span>${esc(l)}</span>
      <span class="remove-link" data-idx="${i}">✕</span>
    </div>
  `).join('');
  document.querySelectorAll('.remove-link').forEach(btn => {
    btn.addEventListener('click', () => { state.addedLinks.splice(+btn.dataset.idx, 1); renderLinks(); });
  });
}

function renderAgentAssignList() {
  document.getElementById('agent-assign-list').innerHTML = state.agents.map((a, i) => `
    <label class="agent-assign-item">
      <div class="agent-avatar" style="--c:${a.color}">${a.initial}</div>
      <div>
        <div style="font-size:13px;font-weight:500">${esc(a.name)}</div>
        <div style="font-size:12px;color:var(--text-muted)">${esc(a.desc)}</div>
      </div>
      <input class="agent-assign-check" type="checkbox" data-agent-id="${a.id}" ${i < 2 ? 'checked' : ''} />
    </label>
  `).join('');
}

document.querySelectorAll('.tone-chip').forEach(chip => {
  chip.addEventListener('click', () => {
    document.querySelectorAll('.tone-chip').forEach(c => c.classList.remove('active'));
    chip.classList.add('active');
    state.selectedTone = chip.dataset.tone;
  });
});
document.querySelectorAll('.format-chip').forEach(chip => {
  chip.addEventListener('click', () => {
    document.querySelectorAll('.format-chip').forEach(c => c.classList.remove('active'));
    chip.classList.add('active');
    state.selectedFormat = chip.dataset.format;
  });
});

async function startGeneration() {
  goToStep(5);
  document.getElementById('generating-state').classList.remove('hidden');
  document.getElementById('export-ready').classList.add('hidden');

  const title   = document.getElementById('proj-title').value.trim() || 'Untitled';
  const context = document.getElementById('proj-context').value.trim();
  const goals   = document.getElementById('proj-goals').value.trim();
  const audience= document.getElementById('proj-audience').value.trim();

  const docTypeLabels = {
    pds: 'Product Design Steering', prd: 'Product Requirements Document',
    brief: 'Design Brief', review: 'Design Review',
    research: 'Research Report', custom: 'Custom Document',
  };
  const docType = docTypeLabels[state.selectedDocType] || 'Document';

  // Find assigned agents
  const assignedAgents = state.agents.filter(a =>
    document.querySelector(`[data-agent-id="${a.id}"]`)?.checked
  );

  // We'll use the Writing Agent (or first assigned) to generate the doc via real Claude
  const writingAgent = assignedAgents.find(a => a.name.toLowerCase().includes('writ')) || assignedAgents[0] || state.agents[0];

  let generatedText = '';

  if (writingAgent && process.env.ANTHROPIC_API_KEY !== undefined) {
    // Create a temp conversation and generate
    try {
      const convo = await POST('/api/chat/conversations', {
        agentId: writingAgent.id,
        title: `Project: ${title}`,
      });
      convo.messages = [];
      state.convos.unshift(convo);

      const prompt = buildProjectPrompt(docType, title, context, goals, audience, state.selectedTone);

      await streamMessage(convo.id, writingAgent.id, prompt, (token) => {
        generatedText += token;
      });
    } catch (err) {
      console.error('Generation error:', err);
      generatedText = buildMockDoc(docType, title, context, goals);
    }
  } else {
    // Offline fallback
    await sleep(2800);
    generatedText = buildMockDoc(docType, title, context, goals);
  }

  document.getElementById('generating-state').classList.add('hidden');
  document.getElementById('export-ready').classList.remove('hidden');
  document.getElementById('export-title').textContent = `${title} — ready`;
  document.getElementById('export-format-note').textContent = `Exporting as ${state.selectedFormat.toUpperCase()}`;

  const preview = document.getElementById('doc-preview-card');
  preview.innerHTML = generatedText
    .replace(/^### (.+)$/gm, '<h3>$1</h3>')
    .replace(/^## (.+)$/gm,  '<h3>$1</h3>')
    .replace(/^# (.+)$/gm,   '<h3>$1</h3>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/^- (.+)$/gm,   '<li>$1</li>')
    .replace(/\n\n/g, '</p><p>')
    .replace(/^(?!<)/gm, '')
    || buildMockDoc(docType, title, context, goals);
}

function buildProjectPrompt(docType, title, context, goals, audience, tone) {
  return `Write a complete ${docType} document.

Title: ${title}
Context: ${context || 'Not specified'}
Goals: ${goals || 'Not specified'}
Audience: ${audience || 'Design and product team'}
Tone: ${tone}

Structure the document with clear sections using markdown headings (##).
Include: Executive Summary, Problem Statement, Goals, Key Decisions or Recommendations, and Next Steps.
Be specific, actionable and concise. This is a real document that will be shared with stakeholders.`;
}

function buildMockDoc(docType, title, context, goals) {
  return `<h3>${docType}</h3>
<h3>${esc(title)}</h3>
<h3>1. Executive Summary</h3>
<p>${esc(context || 'This document outlines the design direction, principles and key decisions for the identified product area.')}</p>
<h3>2. Problem Statement</h3>
<p>${esc(goals || 'Align the team on design direction and ensure consistency across the product experience.')}</p>
<h3>3. Design Principles</h3>
<ul>
  <li><strong>Clarity first:</strong> Every decision should reduce cognitive load.</li>
  <li><strong>Intentional defaults:</strong> Defaults reflect the most common use case.</li>
  <li><strong>Scalable patterns:</strong> Prefer reusable solutions over one-offs.</li>
</ul>
<h3>4. Key Decisions</h3>
<p>The following decisions were reviewed and validated during the steering process.</p>
<h3>5. Next Steps</h3>
<ul>
  <li>Share with stakeholders for feedback</li>
  <li>Schedule design review session</li>
  <li>Update design system documentation</li>
</ul>
<p style="margin-top:12px;font-size:12px;color:var(--text-dim)">— Generated by Agents Portal · ${new Date().toLocaleDateString()}</p>`;
}

document.getElementById('export-doc-btn').addEventListener('click', () => {
  const title   = document.getElementById('proj-title').value || 'document';
  const content = document.getElementById('doc-preview-card').innerText;
  const blob    = new Blob([content], { type: 'text/plain' });
  const a       = Object.assign(document.createElement('a'), {
    href:     URL.createObjectURL(blob),
    download: `${title.replace(/\s+/g, '-').toLowerCase()}.${state.selectedFormat === 'md' ? 'md' : 'txt'}`,
  });
  a.click();
  toast('Document exported!', 'success');
});

document.getElementById('start-new-project').addEventListener('click', () => {
  state.uploadedFiles = [];
  state.addedLinks    = [];
  ['proj-title', 'proj-context', 'proj-audience', 'proj-goals'].forEach(id => {
    document.getElementById(id).value = '';
  });
  renderUploadedFiles();
  renderLinks();
  goToStep(1);
});

document.getElementById('edit-before-export').addEventListener('click', () => {
  const card = document.getElementById('doc-preview-card');
  card.contentEditable = 'true';
  card.focus();
  card.style.outline = '1px solid var(--accent)';
  toast('Document is now editable');
});

// ─────────────────────────────────────────────
// PRD WIZARD
// ─────────────────────────────────────────────
let prdGeneratedText = '';

// Dashboard CTA
document.getElementById('start-prd-btn').addEventListener('click', () => navigateTo('prd'));

function prdVal(id) { return (document.getElementById(id)?.value ?? '').trim(); }
function prdEl(id)  { return document.getElementById(id); }

function initPrdWizard() {
  prdGeneratedText = '';
  showPrdStep(1);

  // Reset all form fields
  [
    'prd-initiative-name','prd-problem','prd-opportunity',
    'prd-personas','prd-pain-points','prd-research','prd-jtbd',
    'prd-biz-goals','prd-kpis','prd-non-goals',
    'prd-features','prd-priority','prd-constraints','prd-dependencies',
    'prd-stakeholders','prd-timeline','prd-risks',
  ].forEach(id => { const el = prdEl(id); if (el) el.value = ''; });

  prdEl('prd-generating').classList.add('hidden');
  prdEl('prd-result').classList.add('hidden');
  prdEl('prd-panel-5-form').classList.remove('hidden');
  prdEl('prd-5-nav').classList.remove('hidden');
}

function showPrdStep(n) {
  document.querySelectorAll('.prd-panel').forEach((p, i) => {
    p.classList.toggle('active', i + 1 === n);
  });
  document.querySelectorAll('.prd-step-pill').forEach((p, i) => {
    p.classList.remove('active', 'done');
    if (i + 1 === n) p.classList.add('active');
    else if (i + 1 < n) p.classList.add('done');
  });
}

// Step navigation
prdEl('prd-1-next').addEventListener('click', () => {
  if (!prdVal('prd-initiative-name')) { toast('Initiative name is required'); prdEl('prd-initiative-name').focus(); return; }
  showPrdStep(2);
});
prdEl('prd-2-next').addEventListener('click', () => showPrdStep(3));
prdEl('prd-3-next').addEventListener('click', () => showPrdStep(4));
prdEl('prd-4-next').addEventListener('click', () => showPrdStep(5));

document.querySelectorAll('[data-prd-back]').forEach(btn => {
  btn.addEventListener('click', () => showPrdStep(+btn.dataset.prdBack));
});

prdEl('prd-generate-btn').addEventListener('click', generatePrd);
prdEl('prd-export-btn').addEventListener('click', exportPrdPdf);
prdEl('prd-restart-btn').addEventListener('click', initPrdWizard);

prdEl('prd-edit-btn').addEventListener('click', () => {
  const preview = prdEl('prd-doc-preview');
  preview.contentEditable = 'true';
  preview.focus();
  preview.style.outline = '2px solid var(--accent)';
  toast('Document is now editable — click anywhere to start editing');
});

async function generatePrd() {
  const data = {
    initiative:   { name: prdVal('prd-initiative-name'), problem: prdVal('prd-problem'), opportunity: prdVal('prd-opportunity') },
    users:        { personas: prdVal('prd-personas'), painPoints: prdVal('prd-pain-points'), research: prdVal('prd-research'), jtbd: prdVal('prd-jtbd') },
    goals:        { business: prdVal('prd-biz-goals'), metrics: prdVal('prd-kpis'), nonGoals: prdVal('prd-non-goals') },
    features:     { list: prdVal('prd-features'), priority: prdVal('prd-priority'), constraints: prdVal('prd-constraints'), dependencies: prdVal('prd-dependencies') },
    stakeholders: { people: prdVal('prd-stakeholders'), timeline: prdVal('prd-timeline'), risks: prdVal('prd-risks') },
  };

  prdEl('prd-panel-5-form').classList.add('hidden');
  prdEl('prd-5-nav').classList.add('hidden');
  prdEl('prd-generating').classList.remove('hidden');
  prdEl('prd-stream-preview').textContent = '';
  prdGeneratedText = '';

  try {
    const res = await fetch(`${API}/api/prd/generate`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify(data),
    });
    if (!res.ok) throw new Error(await res.text());

    const reader  = res.body.getReader();
    const decoder = new TextDecoder();
    let   buffer  = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n\n');
      buffer = lines.pop();
      for (const line of lines) {
        if (!line.startsWith('data: ')) continue;
        try {
          const obj = JSON.parse(line.slice(6));
          if (obj.type === 'token') {
            prdGeneratedText += obj.content;
            prdEl('prd-stream-preview').textContent = prdGeneratedText;
            prdEl('prd-stream-preview').scrollTop = prdEl('prd-stream-preview').scrollHeight;
          } else if (obj.type === 'done') {
            showPrdResult();
          } else if (obj.type === 'error') {
            throw new Error(obj.message);
          }
        } catch (parseErr) { /* skip malformed lines */ }
      }
    }
    // Safety: if stream ended without 'done' event
    if (prdGeneratedText && prdEl('prd-result').classList.contains('hidden')) showPrdResult();

  } catch (err) {
    prdEl('prd-generating').classList.add('hidden');
    prdEl('prd-panel-5-form').classList.remove('hidden');
    prdEl('prd-5-nav').classList.remove('hidden');
    toast('Generation failed: ' + err.message);
  }
}

function showPrdResult() {
  prdEl('prd-generating').classList.add('hidden');
  prdEl('prd-result').classList.remove('hidden');
  prdEl('prd-doc-preview').innerHTML = mdToHtml(prdGeneratedText);
}

function exportPrdPdf() {
  const title = prdVal('prd-initiative-name') || 'Product Requirements Document';
  const date  = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  const body  = mdToHtml(prdGeneratedText);

  const html = `<!DOCTYPE html>
<html lang="en"><head>
<meta charset="UTF-8">
<title>${esc(title)}</title>
<style>
  * { margin:0; padding:0; box-sizing:border-box; }
  body { font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif; font-size:13.5px; line-height:1.75; color:#111; padding:48px 64px; max-width:860px; margin:0 auto; }
  .meta { font-size:12px; color:#777; margin-bottom:36px; padding-bottom:12px; border-bottom:2px solid #e5e5e5; }
  h1 { font-size:26px; font-weight:700; margin-bottom:4px; color:#0d0d1a; }
  h2 { font-size:17px; font-weight:600; margin-top:32px; margin-bottom:10px; padding-bottom:6px; border-bottom:2px solid #e5e5e5; color:#1a1a2e; }
  h3 { font-size:14px; font-weight:600; margin-top:20px; margin-bottom:6px; color:#333; }
  p  { margin-bottom:10px; }
  ul,ol { padding-left:22px; margin-bottom:12px; }
  li { margin-bottom:5px; }
  strong { font-weight:600; }
  hr { border:none; border-top:1px solid #e5e5e5; margin:24px 0; }
  @media print { body { padding:24px 40px; } h2 { page-break-after:avoid; } }
</style>
</head>
<body>
<div class="meta">Product Requirements Document &nbsp;·&nbsp; ${esc(date)}</div>
${body}
<script>window.onload=()=>{window.print();}<\/script>
</body></html>`;

  const w = window.open('', '_blank');
  w.document.write(html);
  w.document.close();
}

/** Minimal but solid markdown → HTML converter */
function mdToHtml(md) {
  if (!md) return '';
  // Escape HTML entities first
  let s = md
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  // Headings
  s = s.replace(/^#### (.+)$/gm, '<h3>$1</h3>');
  s = s.replace(/^### (.+)$/gm,  '<h3>$1</h3>');
  s = s.replace(/^## (.+)$/gm,   '<h2>$1</h2>');
  s = s.replace(/^# (.+)$/gm,    '<h1>$1</h1>');

  // Inline formatting
  s = s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/\*(.+?)\*/g,     '<em>$1</em>');

  // HR
  s = s.replace(/^---+$/gm, '<hr>');

  // Convert list lines temporarily
  s = s.replace(/^[-*] (.+)$/gm,   '\x00li\x00$1\x00');
  s = s.replace(/^\d+\. (.+)$/gm,  '\x00li\x00$1\x00');

  // Split into blocks by double newlines
  const blocks = s.split(/\n{2,}/);
  const out = blocks.map(block => {
    block = block.trim();
    if (!block) return '';
    if (block.startsWith('<h') || block.startsWith('<hr')) return block;
    if (block.includes('\x00li\x00')) {
      const items = block.split('\n')
        .filter(l => l.includes('\x00li\x00'))
        .map(l => `<li>${l.replace(/\x00li\x00(.+)\x00/, '$1')}</li>`)
        .join('');
      return `<ul>${items}</ul>`;
    }
    // Collapse single newlines within paragraphs
    const inner = block.replace(/\n/g, ' ');
    return `<p>${inner}</p>`;
  });

  return out.join('\n');
}

// ─────────────────────────────────────────────
// UTILITIES
// ─────────────────────────────────────────────
function esc(str) {
  return String(str ?? '')
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
function cap(s) { return s ? s[0].toUpperCase() + s.slice(1) : ''; }
function fmtSize(b) {
  return b < 1024 ? b + ' B' : b < 1048576 ? (b/1024).toFixed(1) + ' KB' : (b/1048576).toFixed(1) + ' MB';
}
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
function timeAgo(dateStr) {
  if (!dateStr) return '';
  const diff = (Date.now() - new Date(dateStr + 'Z').getTime()) / 1000;
  if (diff < 60)   return 'just now';
  if (diff < 3600) return Math.floor(diff/60) + 'm ago';
  if (diff < 86400)return Math.floor(diff/3600) + 'h ago';
  return Math.floor(diff/86400) + 'd ago';
}

function toast(msg, type = '') {
  let el = document.querySelector('.toast');
  if (!el) { el = document.createElement('div'); el.className = 'toast'; document.body.appendChild(el); }
  el.textContent = msg;
  el.className   = `toast${type ? ' toast--' + type : ''}`;
  requestAnimationFrame(() => el.classList.add('show'));
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('show'), 3000);
}

// ─────────────────────────────────────────────
// INIT
// ─────────────────────────────────────────────
boot();
