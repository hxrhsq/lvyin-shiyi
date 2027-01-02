// AI stays outside the match loop. This module only (1) turns a sentence into a validated tactic document and
// (2) reads real events and statistics into a three-layer report. Nothing here is ever executed as code.
import { TEAM_SETTINGS, STYLES, ROLES, POSITIONS, LEVEL_ALIASES, validateTactic, describeTactic, DEFAULT_TACTIC } from './football-tactics.mjs';
import { passChainForShot, opportunityQuality, clockMinute, matchClock, tacticPeriods } from './football-events.mjs';

const levelsOf = (key) => Object.keys(TEAM_SETTINGS[key].levels).join(' / ');
const aliasesOf = (key) => (LEVEL_ALIASES[key] ? `（可用别名：${Object.keys(LEVEL_ALIASES[key]).join(' / ')}）` : '');

// The prompt is generated from the same tables the validator uses, so it cannot drift from the schema.
export function tacticSchemaPrompt() {
  return [
    '你只能输出一个 JSON 对象，不要输出解释、注释或代码。',
    '字段：id（小写字母数字连字符）、name（中文名）、formation（字符串或 null）、style、team、roles、players、changes、note。',
    `style 可选：${Object.keys(STYLES).join(' / ')}`,
    'style 自带一组 team 档位；team 里写出的键会覆盖 style，所以选了 style 之后只写要偏离它的键。',
    `team 只允许六个键：${Object.keys(TEAM_SETTINGS).map(k => `${k}（${TEAM_SETTINGS[k].label}：${levelsOf(k)}${aliasesOf(k)}）`).join('；')}`,
    `roles 的键只能是位置 ${POSITIONS.join(' / ')}，值只能是 ${Object.keys(ROLES).map(r => `${r}（${ROLES[r].label}）`).join(' / ')}`,
    'players 的键是球衣号码，值只能是对基础数值的有限数值覆盖；除非用户明确要求，不要使用 players。',
    'changes 是数组，每项形如 {"when":{"fromMinute":70,"score":"losing"},"team":{...}}；score 只能是 level/leading/losing/drawing。',
    '不要输出 ai 字段，不要输出任何未列出的键，不要写自然语言指令。',
  ].join('\n');
}

export function buildTacticMessages(text, { base = DEFAULT_TACTIC } = {}) {
  return [
    { role: 'system', content: `${tacticSchemaPrompt()}\n\n当前基础战术（只描述与它的差异）：\n${JSON.stringify({ id: base.id, name: base.name, style: base.style, team: base.team, roles: base.roles }, null, 2)}` },
    { role: 'user', content: String(text ?? '').slice(0, 2000) },
  ];
}

// Takes the first balanced JSON object out of a reply. Text outside the object is ignored; nothing is evaluated.
export function extractJson(text) {
  if (typeof text !== 'string') return null;
  const cleaned = text.replace(/```(?:json)?/gi, '');
  const start = cleaned.indexOf('{');
  if (start < 0) return null;
  let depth = 0, inString = false, escaped = false;
  for (let i = start; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inString) { if (escaped) escaped = false; else if (ch === '\\') escaped = true; else if (ch === '"') inString = false; continue; }
    if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (depth === 0) { try { return JSON.parse(cleaned.slice(start, i + 1)); } catch { return null; } } }
  }
  return null;
}

const callModel = async ({ fetchImpl, endpoint, headers, model, messages, temperature = 0.2 }) => {
  const response = await fetchImpl(endpoint, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ model, messages, temperature, response_format: { type: 'json_object' } }) });
  if (!response.ok) throw new Error(`模型接口返回 ${response.status}`);
  const payload = await response.json();
  return payload?.choices?.[0]?.message?.content ?? '';
};

// One repair round at most: invalid output is corrected once, then rejected. Never falls back to executing anything.
export async function requestTactic(text, { fetchImpl, endpoint, headers = {}, model, base = DEFAULT_TACTIC, attempts = 2 } = {}) {
  const history = buildTacticMessages(text, { base });
  const errors = [];
  for (let attempt = 1; attempt <= attempts; attempt++) {
    let reply = '';
    try { reply = await callModel({ fetchImpl, endpoint, headers, model, messages: history }); }
    catch (error) { return { ok: false, tactic: null, attempts: attempt, errors: [`模型调用失败：${error.message}`] }; }
    const candidate = extractJson(reply);
    const check = candidate ? validateTactic(candidate) : { ok: false, errors: ['模型没有返回可解析的 JSON 对象'] };
    if (check.ok) return { ok: true, tactic: candidate, attempts: attempt, errors: [], summary: describeTactic(candidate).summary };
    errors.push(...check.errors);
    if (attempt === attempts) break;
    history.push({ role: 'assistant', content: reply.slice(0, 4000) });
    history.push({ role: 'user', content: `上面的输出没有通过校验：${check.errors.join('；')}。只输出修正后的 JSON 对象。` });
  }
  return { ok: false, tactic: null, attempts, errors };
}

const minuteOf = (tick, tickRate) => Math.min(90, clockMinute(tick, tickRate) + 1);
const nameOf = (players, id) => players?.[id]?.name ?? `#${id}`;

// Deterministic post-match analysis: facts come from events, explanations are labelled hypotheses, suggestions change one variable.
export function analyzeMatch({ events = [], stats = null, meta = null, players = [] } = {}) {
  const tickRate = meta?.tickRate ?? 60;
  const shots = events.filter(e => e.type === 'shot');
  const goals = events.filter(e => e.type === 'goal');
  const saves = events.filter(e => e.type === 'save');
  const catches = events.filter(e => e.type === 'keeper_catch');
  const regains = events.filter(e => e.type === 'tackle' || e.type === 'interception');
  const facts = [];
  const explanations = [];
  const suggestions = [];

  for (const goal of goals) {
    facts.push({ kind: 'fact', source: 'event', eventId: goal.eventId, tick: goal.tick, minute: minuteOf(goal.tick, tickRate), text: `第 ${minuteOf(goal.tick, tickRate)} 分钟，${goal.team ? '红队' : '蓝队'} ${nameOf(players, goal.actor)} 进球（射门 ${goal.shotId ?? '未知'}）。`, evidence: [goal.eventId, goal.shotId].filter(Boolean) });
  }
  for (const save of saves) facts.push({ kind: 'fact', source: 'event', eventId: save.eventId, tick: save.tick, minute: minuteOf(save.tick, tickRate), text: `第 ${minuteOf(save.tick, tickRate)} 分钟，${save.team ? '红队' : '蓝队'}门将扑出射门 ${save.shotId ?? '未知'}。`, evidence: [save.eventId, save.shotId].filter(Boolean) });
  for (const catchEvent of catches.slice(0, 6)) facts.push({ kind: 'fact', source: 'event', eventId: catchEvent.eventId, tick: catchEvent.tick, minute: minuteOf(catchEvent.tick, tickRate), text: `第 ${minuteOf(catchEvent.tick, tickRate)} 分钟，${catchEvent.team ? '红队' : '蓝队'}门将没收射门 ${catchEvent.shotId ?? '未知'}。`, evidence: [catchEvent.eventId, catchEvent.shotId].filter(Boolean) });

  const endTick = events.at(-1)?.tick ?? 0;
  for (const p of tacticPeriods(events, endTick)) {
    facts.push({ kind: 'fact', source: 'event', eventId: p.eventId, tick: p.fromTick, minute: minuteOf(p.fromTick, tickRate), text: `${p.team ? '红队' : '蓝队'}第 ${p.change + 1} 条临场战术在 ${matchClock(p.fromTick, tickRate)}–${matchClock(p.toTick, tickRate)} 生效。`, evidence: [p.eventId] });
  }

  if (stats) {
    const row = (key) => stats[key] ?? [0, 0];
    const fmt = (key, digits = 0) => row(key).map(v => Number(v).toFixed(digits)).join(' : ');
    facts.push({ kind: 'fact', source: 'stats', text: `射门 ${fmt('shots')}，射正 ${fmt('onTarget')}，进球 ${fmt('goals')}。`, evidence: [] });
    facts.push({ kind: 'fact', source: 'stats', text: `传球成功率 ${row('passRate').map(v => (v * 100).toFixed(1) + '%').join(' : ')}，控球率 ${row('possession').map(v => (v * 100).toFixed(1) + '%').join(' : ')}。`, evidence: [] });
    facts.push({ kind: 'fact', source: 'stats', text: `进入 30/20/13 米区域 ${fmt('zone30')} / ${fmt('zone20')} / ${fmt('zone13')}。`, evidence: [] });
    facts.push({ kind: 'fact', source: 'stats', text: `夺回球权 ${fmt('regains')}，其中前场 ${fmt('highRegains')}；反击进球 ${fmt('goalsCounter')}。`, evidence: [] });
  }

  const longShots = shots.filter(s => (s.distance ?? 0) > 20);
  const longShare = shots.length ? longShots.length / shots.length : 0;
  if (shots.length >= 4 && longShare > 0.4) {
    explanations.push({ kind: 'explanation', confidence: 'hypothesis', text: `${(longShare * 100).toFixed(0)}% 的射门来自 20 米外，可能是射门选择偏早、缺少进入 13 米区域的最后一传。`, evidence: longShots.slice(0, 5).map(s => s.eventId) });
    suggestions.push({ kind: 'suggestion', variable: 'roles', from: 'RW/LW 无', to: 'RW/LW = inside_forward', games: 20, rationale: '只改边锋角色，观察中路射门与射门距离是否改善。', evidence: longShots.slice(0, 5).map(s => s.eventId) });
  }
  const highRegainEvents = regains.filter(e => e.position && (e.team === 0 ? e.position.x > 0 : e.position.x < 0));
  if (highRegainEvents.length >= 6) {
    explanations.push({ kind: 'explanation', confidence: 'hypothesis', text: `前场夺回球权 ${highRegainEvents.length} 次，压迫设置可能已经生效；如果同时失球上升，需要检查身后空间。`, evidence: highRegainEvents.slice(0, 5).map(e => e.eventId) });
  }
  const opponentCounters = stats ? (stats.goalsCounter ?? [0, 0]) : [0, 0];
  if (opponentCounters[1] >= 1 && goals.length) {
    const conceded = goals.filter(g => g.team === 1);
    explanations.push({ kind: 'explanation', confidence: 'hypothesis', text: `对手反击进球 ${opponentCounters[1]} 个，防线前移或丢球后回追不足可能是原因。`, evidence: conceded.slice(0, 5).map(g => g.eventId) });
    suggestions.push({ kind: 'suggestion', variable: 'defensiveLine', from: 'normal', to: 'low', games: 20, rationale: '只把防线后撤一档，观察反击失球是否下降。', evidence: conceded.slice(0, 5).map(g => g.eventId) });
  }
  if (stats && (stats.passRate?.[0] ?? 1) < 0.7) {
    const interceptions = events.filter(e => e.type === 'interception' && e.team === 1);
    explanations.push({ kind: 'explanation', confidence: 'hypothesis', text: `我方传球成功率 ${(stats.passRate[0] * 100).toFixed(1)}%，传球选择可能过于冒险。`, evidence: interceptions.slice(0, 5).map(e => e.eventId) });
    suggestions.push({ kind: 'suggestion', variable: 'passing', from: 'mixed', to: 'short', games: 20, rationale: '只把传球改为短传，观察成功率与向前传球比例。', evidence: interceptions.slice(0, 5).map(e => e.eventId) });
  }
  if (stats && (stats.zone13?.[0] ?? 0) < 3 && (stats.shots?.[0] ?? 0) < 6) {
    suggestions.push({ kind: 'suggestion', variable: 'mentality', from: 'balanced', to: 'attacking', games: 20, rationale: '进入 13 米区域次数偏少，只把心态提高一档观察推进是否改善。', evidence: [] });
  }
  if (!suggestions.length) suggestions.push({ kind: 'suggestion', variable: 'tempo', from: 'normal', to: 'fast', games: 20, rationale: '当前没有明显短板，先只改节奏作为对照基线。', evidence: [] });

  return {
    meta: meta ? { kernelVersion: meta.kernelVersion, seed: meta.seed, mode: meta.mode, finalScore: meta.finalScore, eventCount: meta.eventCount } : null,
    shotCount: shots.length, goalCount: goals.length,
    facts, explanations, suggestions,
  };
}

// Every cited event id must exist in the match record; items that cite unknown ids are dropped.
export function verifyCitations(analysis, events) {
  const known = new Set(events.map(e => e.eventId));
  const missing = [];
  const keep = (item) => {
    const bad = (item.evidence ?? []).filter(id => !known.has(id));
    if (bad.length) { missing.push(...bad); return false; }
    return true;
  };
  const filtered = { ...analysis, facts: analysis.facts.filter(keep), explanations: analysis.explanations.filter(keep), suggestions: analysis.suggestions.filter(keep) };
  const unknown = [...new Set(missing)];
  return { ok: unknown.length === 0, missing: unknown, analysis: filtered };
}

// The model may only add explanations and suggestions; facts always come from the event log.
export async function requestAnalysis(payload, { fetchImpl, endpoint, headers = {}, model } = {}) {
  const base = analyzeMatch(payload);
  const digest = {
    meta: base.meta,
    keyEvents: payload.events.filter(e => ['goal', 'shot', 'save', 'keeper_catch'].includes(e.type)).map(e => ({ eventId: e.eventId, type: e.type, tick: e.tick, team: e.team, actor: e.actor, distance: e.distance, angle: e.angle, outcome: e.outcome, shotId: e.shotId, position: e.position })),
    stats: payload.stats ?? null,
    existingExplanations: base.explanations,
  };
  let reply = '';
  try {
    reply = await callModel({ fetchImpl, endpoint, headers, model, temperature: 0.1, messages: [
      { role: 'system', content: '你是赛后分析助手。只输出 JSON：{"explanations":[{"text":"...","evidence":["事件编号"]}],"suggestions":[{"variable":"team 或 roles 的单个键","from":"...","to":"...","games":20,"rationale":"...","evidence":["事件编号"]}]}。每条必须引用至少一个给定的事件编号；无法引用就留空数组，不要编造编号。区分事实与推测：推测必须写“可能”。' },
      { role: 'user', content: JSON.stringify(digest).slice(0, 60000) },
    ] });
  } catch (error) { return { ...base, model: { ok: false, errors: [`模型调用失败：${error.message}`] } }; }
  const candidate = extractJson(reply);
  if (!candidate) return { ...base, model: { ok: false, errors: ['模型没有返回可解析的 JSON'] } };
  const merged = {
    ...base,
    explanations: [...base.explanations, ...(Array.isArray(candidate.explanations) ? candidate.explanations.map(e => ({ kind: 'explanation', confidence: 'model', text: String(e?.text ?? '').slice(0, 400), evidence: Array.isArray(e?.evidence) ? e.evidence.slice(0, 8).map(String) : [] })) : [])],
    suggestions: [...base.suggestions, ...(Array.isArray(candidate.suggestions) ? candidate.suggestions.map(s => ({ kind: 'suggestion', source: 'model', variable: String(s?.variable ?? ''), from: String(s?.from ?? ''), to: String(s?.to ?? ''), games: Number(s?.games) || 20, rationale: String(s?.rationale ?? '').slice(0, 400), evidence: Array.isArray(s?.evidence) ? s.evidence.slice(0, 8).map(String) : [] })) : [])],
  };
  const verified = verifyCitations(merged, payload.events);
  return { ...verified.analysis, model: { ok: true, dropped: verified.missing.length ? `已丢弃引用了不存在事件编号的 ${verified.missing.length} 处引用` : '' } };
}

export { opportunityQuality, passChainForShot };
