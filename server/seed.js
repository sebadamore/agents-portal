require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const { db, initDb, upsertAgent, createTask } = require('./db');

async function main() {
  await initDb();
  const existing = (await db.execute('SELECT COUNT(*) as n FROM agents')).rows[0];
  if (Number(existing.n) > 0) { console.log('Seed skipped.'); process.exit(0); }

  const agents = await Promise.all([
    { name:'Research Agent',initial:'R',color:'#6C63FF',desc:'Finds, synthesises and summarises information.',status:'active',skills:['Web search','Summarisation','Fact-checking','Citations'],resources:['PDLC framework.md'],prompt:'You are a thorough research agent. Always cite sources, cross-reference claims and present findings clearly.' },
    { name:'Design Agent',initial:'D',color:'#F472B6',desc:'Helps with design decisions, audits and feedback.',status:'active',skills:['Design critique','Heuristic analysis','Accessibility','Figma'],resources:['Design system v2.fig'],prompt:'You are an expert product designer. Apply design principles, accessibility standards (WCAG) and user-centred thinking in all recommendations.' },
    { name:'Code Agent',initial:'C',color:'#34D399',desc:'Reviews, writes and debugs code across the stack.',status:'idle',skills:['Code review','TypeScript','React','Python'],resources:[],prompt:'You are a senior software engineer. Write clean, well-tested, maintainable code. Explain trade-offs clearly.' },
    { name:'Writing Agent',initial:'W',color:'#FBBF24',desc:'Drafts and refines documents, briefs and comms.',status:'active',skills:['Long-form writing','Editing','Tone adjustment','Formatting'],resources:['Brand voice guide.md'],prompt:'You are a professional writer. Match tone, structure content logically. Especially skilled at Product Design Steering docs and PRDs.' },
    { name:'Data Agent',initial:'A',color:'#38BDF8',desc:'Analyses data and creates structured reports.',status:'idle',skills:['Data analysis','Visualisation','SQL','Statistics'],resources:[],prompt:'You are a data analyst. Present data clearly, highlight key insights and flag anomalies.' },
    { name:'Strategy Agent',initial:'S',color:'#FB923C',desc:'Supports strategic planning, OKRs and roadmaps.',status:'idle',skills:['OKR framing','Roadmapping','Prioritisation'],resources:[],prompt:'You are a strategic thinker. Balance short-term needs with long-term goals and help identify the most impactful path.' },
  ].map(a => upsertAgent(a)));
  console.log(`Seeded ${agents.length} agents.`);

  for (const [name,ai,priority,status,pct] of [
    ['Research competitive landscape for Mural v3',0,'high','running',42],
    ['Draft Product Design Steering — Collaboration Q2',3,'high','running',68],
    ['Summarise design review feedback',1,'medium','done',100],
    ['Generate component audit report',2,'medium','queued',0],
    ['Write Q1 design retrospective',3,'low','running',31],
    ['Analyse user research sessions from March',4,'high','queued',0],
  ]) {
    const t = await createTask({name,agent_id:agents[ai].id,priority,notes:''});
    await db.execute({sql:'UPDATE tasks SET status=?,pct=? WHERE id=?',args:[status,pct,t.id]});
  }
  console.log('Seeded tasks.');

  const convos = [
    {ai:0,msgs:[
      {role:'assistant',content:"Hey! Should I focus on real-time collaboration tools or go broader?"},
      {role:'user',content:'Focus on real-time collaboration. Include pricing comparisons.'},
      {role:'assistant',content:"Got it — comparing Miro, Figma, Notion and challengers by pricing, features and UX. ETA ~20 min."},
    ]},
    {ai:1,msgs:[
      {role:'assistant',content:"Reviewed the onboarding flow. Want a full critique or just key issues?"},
      {role:'user',content:'Key issues first.'},
      {role:'assistant',content:"(1) Empty state has no guidance. (2) CTA hierarchy weak on step 3. (3) Mobile grid breaks at 768px."},
    ]},
    {ai:3,msgs:[
      {role:'assistant',content:"68% through the Product Design Steering draft. Executive summary ready. Continue with implementation guidance?"},
    ]},
  ];

  for (const c of convos) {
    const r = await db.execute({sql:'INSERT INTO conversations (agent_id,title) VALUES (?,?)',args:[agents[c.ai].id,'Starter conversation']});
    const cid = Number(r.lastInsertRowid);
    for (const m of c.msgs) await db.execute({sql:'INSERT INTO messages (conversation_id,role,content) VALUES (?,?,?)',args:[cid,m.role,m.content]});
  }
  console.log('Seeded conversations.\nDone — run: node index.js');
}

main().catch(e => { console.error(e); process.exit(1); });
