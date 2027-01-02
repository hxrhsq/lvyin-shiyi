// 绿茵十一独立服务：足球页面、模块、战术 / 场景数据与 AI 接口。
// 与 server.js 完全解耦：足球不再依赖共享服务器，另一会话改写 server.js 不会影响足球。
//
// 用法：node football-server.mjs        默认 http://127.0.0.1:3001/football
// 环境变量：
//   FOOTBALL_PORT  端口，默认 3001
//   FOOTBALL_HOST  监听地址，默认 127.0.0.1；需要局域网 / 手机访问时设为 0.0.0.0
//   FOOTBALL_AI_API_KEY / FOOTBALL_AI_BASE_URL / FOOTBALL_AI_MODEL  仅服务端读取，密钥不进前端
import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.FOOTBALL_PORT) || 3001;
const host = process.env.FOOTBALL_HOST || '127.0.0.1';

// 浏览器实际加载的文件：页面、样式、脚本、three 与足球模块。测试与命令行脚本不在此列。
const staticFiles = new Map([
  ['/football', 'football.html'],
  ['/football.html', 'football.html'],
  ['/football.js', 'football.js'],
  ['/football.css', 'football.css'],
  ['/vendor/three.module.js', 'node_modules/three/build/three.module.js'],
  ['/vendor/three.core.js', 'node_modules/three/build/three.core.js'],
  ['/football-practice.mjs', 'football-practice.mjs'],
  ['/football-roster.mjs', 'football-roster.mjs'],
  ['/football-sim.mjs', 'football-sim.mjs'],
  ['/football-events.mjs', 'football-events.mjs'],
  ['/football-tactics.mjs', 'football-tactics.mjs'],
  ['/football-runner.mjs', 'football-runner.mjs'],
  ['/football-controls.mjs', 'football-controls.mjs'],
  ['/football-feedback.mjs', 'football-feedback.mjs'],
  ['/football-lab.mjs', 'football-lab.mjs'],
  ['/football-ai.mjs', 'football-ai.mjs'],
]);
// 战术与场景数据按请求校验文件名，新增文件无需重启。
const DATA_FILE = /^\/(tactics|scenarios)\/([a-z0-9-]+\.json)$/;

const contentType = (file) => file.endsWith('.html') ? 'text/html; charset=utf-8'
  : file.endsWith('.css') ? 'text/css; charset=utf-8'
  : file.endsWith('.json') ? 'application/json; charset=utf-8'
  : 'text/javascript; charset=utf-8';

const json = (res, body, status = 200) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
};

// ── AI 与校验接口：AI 只产出战术 JSON 与赛后分析，不进入比赛循环 ──────────────────
let footballMods = null;
const loadFootballMods = () => footballMods ?? (footballMods = Promise.all([import('./football-ai.mjs'), import('./football-tactics.mjs')]).then(([ai, tactics]) => ({ ai, tactics })));
const aiConfig = () => {
  const key = process.env.FOOTBALL_AI_API_KEY || '';
  const base = (process.env.FOOTBALL_AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
  return { configured: !!key, endpoint: base + '/chat/completions', model: process.env.FOOTBALL_AI_MODEL || 'gpt-4o-mini', headers: key ? { authorization: 'Bearer ' + key } : {} };
};
async function readBody(req, limit) {
  let body = '';
  for await (const chunk of req) { body += chunk; if (body.length > limit) throw new Error('请求过大'); }
  return JSON.parse(body || '{}');
}
async function footballApi(req, res, u) {
  try {
    if (u.pathname === '/api/football/ai/status') { const c = aiConfig(); return json(res, { configured: c.configured, model: c.model }); }
    if (req.method !== 'POST') return json(res, { error: '请求无效' }, 405);
    const { ai, tactics } = await loadFootballMods(), c = aiConfig();
    if (u.pathname === '/api/football/ai/validate') {
      const b = await readBody(req, 16384), v = tactics.validateTactic(b.tactic);
      return json(res, { ok: v.ok, errors: v.errors, summary: v.ok ? tactics.describeTactic(b.tactic).summary : '' });
    }
    if (u.pathname === '/api/football/ai/tactic') {
      const b = await readBody(req, 8192);
      if (!c.configured) return json(res, { ok: false, configured: false, errors: ['未配置 FOOTBALL_AI_API_KEY，AI 战术助手不可用'] });
      return json(res, { ...await ai.requestTactic(String(b.text || ''), { fetchImpl: fetch, endpoint: c.endpoint, headers: c.headers, model: c.model, base: b.base ?? undefined }), configured: true });
    }
    if (u.pathname === '/api/football/ai/analysis') {
      const b = await readBody(req, 400000);
      const payload = { events: Array.isArray(b.events) ? b.events.slice(0, 20000) : [], stats: b.stats ?? null, meta: b.meta ?? null, players: Array.isArray(b.players) ? b.players.slice(0, 64) : [] };
      if (!c.configured) return json(res, { ...ai.analyzeMatch(payload), model: { ok: false, errors: ['未配置模型密钥，仅返回本地事实与规则分析'] } });
      return json(res, await ai.requestAnalysis(payload, { fetchImpl: fetch, endpoint: c.endpoint, headers: c.headers, model: c.model }));
    }
    return json(res, { error: '请求无效' }, 404);
  } catch (error) { return json(res, { error: error.message || '请求无效' }, 400); }
}

const server = createServer((req, res) => {
  const u = new URL(req.url, 'http://localhost');
  if (u.pathname.startsWith('/api/football/ai/')) return footballApi(req, res, u);
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }); return res.end(); }
  if (u.pathname === '/') { res.writeHead(302, { Location: '/football' }); return res.end(); }
  if (u.pathname === '/favicon.ico') { res.writeHead(204); return res.end(); }
  const data = DATA_FILE.exec(u.pathname);
  const file = data ? join(data[1], data[2]) : staticFiles.get(u.pathname);
  const full = file ? join(root, file) : null;
  if (!full || !existsSync(full) || !statSync(full).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('404');
  }
  res.writeHead(200, { 'Content-Type': contentType(file), 'Cache-Control': 'no-cache' });
  if (req.method === 'HEAD') return res.end();
  createReadStream(full).on('error', () => { res.statusCode = 404; res.end(); }).pipe(res);
});

server.listen(port, host, () => console.log(`绿茵十一 http://${host === '0.0.0.0' ? 'localhost' : host}:${server.address().port}/football`));
