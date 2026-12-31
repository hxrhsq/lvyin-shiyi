// Architecture guard rails: fixed step, trustworthy records, tactic equivalence, lab pairing and AI boundaries.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Match, TICK_RATE, DT, KERNEL_VERSION } from './football-sim.mjs';
import { createRunner, replayExact, snapshotAt, snapshotPlayer, SNAPSHOT_INTERVAL, PLAYER_STRIDE } from './football-runner.mjs';
import { computeStats, metricRows, coreStateHash, hashContent, passChainForShot, filterEvents } from './football-events.mjs';
import { BASE_AI, DEFAULT_TACTIC, TEAM_SETTINGS, ROLES, STYLES, validateTactic, compileTactic, describeTactic, resolveLevel } from './football-tactics.mjs';
import { runComparison, runZeroHypothesis, runExperiment, experimentFromScenario, normalizeConfig, zeroHypothesisSummary, METRICS } from './football-lab.mjs';
import { extractJson, buildTacticMessages, requestTactic, analyzeMatch, verifyCitations, requestAnalysis } from './football-ai.mjs';
import { teams } from './football-roster.mjs';

const tacticsDir = new URL('./tactics/', import.meta.url);
const readJson = (file) => JSON.parse(readFileSync(new URL(file, tacticsDir), 'utf8'));
const shortRun = (options = {}) => createRunner({ autoPlay: true, mode: 'ai', seed: 7, lineups: teams, ...options }).advance(1200);

test('kernel exposes one fixed step for browser and headless runs', () => {
  assert.equal(TICK_RATE, 60);
  assert.equal(DT, 1 / 60);
  assert.match(KERNEL_VERSION, /^\d+\.\d+\.\d+$/);
});

test('same seed, input and configuration give the same final state', () => {
  const a = createRunner({ autoPlay: true, seed: 2024, lineups: teams });
  a.advance(1800);
  const first = a.result();
  const b = createRunner({ autoPlay: true, seed: 2024, lineups: teams });
  b.advance(1800);
  const second = b.result();
  assert.equal(first.hash, second.hash);
  assert.deepEqual(first.score, second.score);
  assert.equal(first.events.length, second.events.length);
});

test('the runner steps exactly like a manual fixed-step loop', () => {
  const manual = new Match({ autoPlay: true, seed: 99, lineups: teams });
  for (let i = 0; i < 900; i++) manual.step({ x: 0, z: 0, sprint: false });
  const runner = createRunner({ autoPlay: true, seed: 99, lineups: teams });
  runner.advance(900);
  assert.equal(runner.result().hash, coreStateHash(manual));
});

test('player input is recorded and replayed exactly', () => {
  const script = (tick) => (tick > 300 && tick < 420 ? { x: 1, z: 0, sprint: true } : { x: 0, z: 0, sprint: false });
  const runner = createRunner({ autoPlay: false, mode: 'player', seed: 5, lineups: teams, recordInputs: true });
  while (!runner.match.done) runner.tick(script(runner.match.tick));
  const result = runner.result();
  assert.ok(result.inputChanges.length >= 1);
  const replay = replayExact(runner.record);
  assert.equal(replay.matches, true);
  assert.equal(replay.hash, result.hash);
});

test('interface text never feeds statistics', () => {
  const quiet = createRunner({ autoPlay: true, seed: 11, lineups: teams });
  quiet.match.say = () => {};
  quiet.advance(1500);
  const loud = createRunner({ autoPlay: true, seed: 11, lineups: teams });
  loud.advance(1500);
  assert.equal(quiet.result().hash, loud.result().hash);
  assert.deepEqual(metricRows(quiet.result().stats), metricRows(loud.result().stats));
});

test('shots carry ids that goals, saves and rebounds refer to', () => {
  const runner = createRunner({ autoPlay: true, seed: 12345, lineups: teams });
  runner.advance(3600);
  const { events } = runner.result();
  const shots = filterEvents(events, { types: ['shot'] });
  assert.ok(shots.length > 0);
  for (const result of filterEvents(events, { types: ['shot_result'] })) {
    assert.ok(shots.some(s => s.eventId === result.shotId), `shot_result 引用了不存在的射门 ${result.shotId}`);
    assert.ok(['goal', 'saved', 'caught', 'off_target', 'blocked', 'recovered', 'expired'].includes(result.outcome));
  }
  for (const goal of filterEvents(events, { types: ['goal'] })) assert.ok(shots.some(s => s.eventId === goal.shotId));
  for (const shot of shots) assert.ok(Number.isFinite(shot.distance) && shot.position && shot.target);
});

test('every pass chain ends at its own shot', () => {
  const runner = createRunner({ autoPlay: true, seed: 31337, lineups: teams });
  runner.advance(3600);
  const { events } = runner.result();
  for (const shot of filterEvents(events, { types: ['shot'] })) {
    const chain = passChainForShot(events, shot.eventId);
    assert.ok(chain.every(e => e.type === 'pass_attempt' && e.team === shot.team));
    assert.ok(chain.every(e => e.tick <= shot.tick));
  }
});

test('snapshots are light, regular and interpolable', () => {
  const runner = createRunner({ autoPlay: true, seed: 3, lineups: teams, snapshots: true });
  runner.advance(1200);
  const list = runner.record.snapshots;
  assert.equal(list[0].tick, SNAPSHOT_INTERVAL);
  assert.equal(list[1].tick, SNAPSHOT_INTERVAL * 2);
  assert.equal(list[0].players.length, 22 * PLAYER_STRIDE);
  const mid = snapshotAt(list, list[0].tick + 3);
  assert.equal(mid.tick, list[0].tick + 3);
  const before = snapshotPlayer(list[0], 9), after = snapshotPlayer(list[1], 9), between = snapshotPlayer(mid, 9);
  assert.ok(Math.abs(between.x - (before.x + after.x) / 2) < 1e-3 || Math.hypot(after.x - before.x, after.z - before.z) > 6);
  assert.equal(snapshotAt(list, 0).tick, list[0].tick);
  assert.equal(snapshotAt(list, 1e9).tick, list[list.length - 1].tick);
});

test('match metadata is a complete experiment identity', () => {
  const runner = createRunner({ autoPlay: true, seed: 42, kickoffTeam: 1, lineups: teams, tactics: [readJson('default.json'), readJson('bavarian-high-press.json')] });
  runner.advance(600);
  const { meta } = runner.match;
  assert.equal(meta.kernelVersion, KERNEL_VERSION);
  assert.equal(meta.tickRate, TICK_RATE);
  assert.equal(meta.seed, 42);
  assert.equal(meta.kickoffTeam, 1);
  assert.equal(meta.mode, 'ai');
  assert.equal(meta.lineups.length, 2);
  assert.ok(meta.lineups.every(l => l.hash && l.players === 11));
  assert.equal(meta.tactics[1].id, 'bavarian-high-press');
  assert.ok(meta.tactics.every(t => t.hash));
});

test('tactic schema rejects unknown keys, illegal levels, prototype keys and raw number overrides', () => {
  const base = { id: 'test-tactic', name: '测试战术' };
  assert.equal(validateTactic({ ...base, hack: 1 }).ok, false);
  assert.equal(validateTactic({ ...base, team: { tempo: 'insane' } }).ok, false);
  assert.equal(validateTactic({ ...base, roles: { ST: 'sweeper' } }).ok, false);
  assert.equal(validateTactic({ ...base, players: { 9: { passMaxDistance: 999 } } }).ok, true);
  assert.equal(validateTactic({ ...base, ai: { chasers: 9 } }).ok, false);
  assert.equal(validateTactic(JSON.parse('{"id":"test-tactic","name":"x","team":{"__proto__":{"tempo":"fast"}}}')).ok, false);
  assert.equal(validateTactic(JSON.parse('{"id":"test-tactic","name":"x","players":{"__proto__":{"chasers":3}}}')).ok, false);
  assert.equal(validateTactic({ ...base, changes: [{ when: { score: 'winning' }, team: {} }] }).ok, false);
  assert.equal(validateTactic(null).ok, false);
  assert.equal(validateTactic({ id: 'x', name: 'x' }).ok, false);
});

test('default tactic JSON is equivalent to the kernel default', () => {
  const compiled = compileTactic(readJson('default.json'), teams[0]);
  const base = compileTactic(DEFAULT_TACTIC, teams[0]);
  assert.deepEqual(compiled.teamAI, base.teamAI);
  assert.deepEqual(compiled.teamAI, { ...BASE_AI });
  assert.deepEqual(compiled.playerAI, base.playerAI);
  assert.equal(describeTactic(readJson('default.json')).summary, '与默认战术相同');
});

test('named levels, styles, roles and late changes compile in the documented order', () => {
  const tactic = readJson('bavarian-high-press.json');
  assert.equal(validateTactic(tactic).ok, true);
  const compiled = compileTactic(tactic, teams[0]);
  assert.equal(compiled.teamAI.attackPush, TEAM_SETTINGS.mentality.levels.attacking.attackPush);
  assert.equal(compiled.teamAI.defensiveLineShift, TEAM_SETTINGS.defensiveLine.levels.higher.defensiveLineShift);
  assert.equal(resolveLevel('passing', 'moreDirect'), 'direct');
  const winger = teams[0].players.findIndex(p => p.position === 'RW');
  assert.equal(compiled.playerAI[winger].cutInsideX, ROLES.inside_forward.ai.cutInsideX);
  const late = compiled.resolve({ minute: 75, goalDifference: -1 });
  assert.equal(late.teamAI.attackPush, TEAM_SETTINGS.mentality.levels.veryAttacking.attackPush);
  assert.equal(late.teamAI.passMaxDistance, TEAM_SETTINGS.passing.levels.direct.passMaxDistance);
  const early = compiled.resolve({ minute: 10, goalDifference: -1 });
  assert.equal(early.teamAI.attackPush, TEAM_SETTINGS.mentality.levels.attacking.attackPush);
});

test('tempo scales only the carrier hold delay and cannot degenerate into a tackle loop', () => {
  const slow = { id: 'tempo-slow', name: '慢节奏', team: { tempo: 'slow' } };
  const match = new Match({ autoPlay: true, seed: 7, lineups: teams, tactics: [slow, slow] });
  assert.equal(match.teamAI[0].thinkScale, TEAM_SETTINGS.tempo.levels.slow.thinkScale);
  const carrier = match.players[1], defender = match.players[12];
  match.think(carrier, 0.9, true);
  match.think(defender, 0.7);
  assert.ok(Math.abs(carrier.think - 0.9 * TEAM_SETTINGS.tempo.levels.slow.thinkScale) < 1e-9);
  assert.equal(defender.think, 0.7);
  // Both sides on the slow level must still play football; before the fix the tackle lock and the
  // tackler's decision delay expired in the wrong order and the ball ping-ponged with zero passes.
  const runner = createRunner({ autoPlay: true, mode: 'ai', seed: 7, lineups: teams, tactics: [slow, slow] });
  runner.advance(21600);
  const stats = runner.match.stats;
  assert.ok(stats.shots[0] + stats.shots[1] > 0, '慢节奏双方仍应完成射门');
  assert.ok(stats.passes[0] + stats.passes[1] > 20, '慢节奏双方仍应完成传球');
  assert.ok(stats.tackles[0] + stats.tackles[1] < 200, '不应出现互相抢断死循环');
});

test('the shipped example tactic changes behaviour only through its settings', () => {
  const plain = createRunner({ autoPlay: true, seed: 8, lineups: teams });
  plain.advance(1500);
  const pressed = createRunner({ autoPlay: true, seed: 8, lineups: teams, tactics: [readJson('bavarian-high-press.json'), readJson('bavarian-high-press.json')] });
  pressed.advance(1500);
  assert.notEqual(plain.result().hash, pressed.result().hash);
});

test('mirror squads isolate the tactic; cross squads are reported as confounded', () => {
  const config = normalizeConfig({ tacticA: readJson('default.json'), tacticB: readJson('inside-wingers.json'), games: 1, firstSeed: 1, keepEvents: false });
  assert.equal(config.squad, 'mirror');
  assert.equal(config.lineups[0], config.squadLineup);
  const cross = normalizeConfig({ squad: 'cross', games: 1 });
  assert.notEqual(cross.lineups[0], cross.lineups[1]);
});

test('single-variable comparison pairs seeds, swaps sides and repeats exactly', () => {
  const options = { tacticA: readJson('default.json'), tacticB: readJson('inside-wingers.json'), games: 2, firstSeed: 1, keepEvents: false };
  const first = runComparison(options), second = runComparison(options);
  assert.equal(first.report.matches, 4);
  assert.deepEqual(first.report.metrics, second.report.metrics);
  assert.deepEqual(first.paired.map(p => p.orders.map(o => o.hash)), second.paired.map(p => p.orders.map(o => o.hash)));
  assert.deepEqual(first.paired.map(p => p.orders.map(o => o.order)), [['A0', 'B0'], ['A0', 'B0']]);
  for (const key of METRICS) assert.ok(first.report.metrics[key], `缺少指标 ${key}`);
  assert.equal(first.report.metrics.goals.aBetter + first.report.metrics.goals.bBetter + first.report.metrics.goals.level, 4);
});

test('zero hypothesis reports side and kickoff differences', () => {
  const result = runZeroHypothesis({ lineup: teams[0], games: 2, firstSeed: 1, keepEvents: false });
  assert.equal(result.report.matches, 2);
  assert.equal(result.zeroHypothesis.team0Wins + result.zeroHypothesis.team1Wins + result.zeroHypothesis.draws, 2);
  assert.equal(result.zeroHypothesis.byKickoff.length, 2);
  assert.ok(Number.isFinite(result.zeroHypothesis.standardError));
});

test('zero hypothesis summary can be derived from a plain experiment for the lab page', () => {
  const viaHelper = runZeroHypothesis({ lineup: teams[0], games: 2, firstSeed: 1, keepEvents: false });
  const viaSteps = runExperiment({ mode: 'zero', lineup: teams[0], games: 2, firstSeed: 1, keepEvents: false });
  assert.equal(viaSteps.report.matches, 2);
  assert.deepEqual(zeroHypothesisSummary(viaSteps.matches, viaSteps.report), viaHelper.zeroHypothesis);
});

test('scenarios resolve to a comparable experiment', () => {
  const scenario = JSON.parse(readFileSync(new URL('./scenarios/inside-cut-hypothesis.json', import.meta.url), 'utf8'));
  const config = experimentFromScenario(scenario, { default: readJson('default.json'), 'inside-wingers': readJson('inside-wingers.json') });
  assert.equal(config.tacticA.id, 'default');
  assert.equal(config.tacticB.id, 'inside-wingers');
  assert.equal(config.games, 20);
  const result = runExperiment({ ...config, games: 1, keepEvents: false });
  assert.equal(result.report.matches, 2);
});

test('statistics are computed from events only', () => {
  const runner = createRunner({ autoPlay: true, seed: 77, lineups: teams });
  runner.advance(2400);
  const result = runner.result();
  const stats = result.stats;
  assert.equal(stats.shots[0] + stats.shots[1], filterEvents(result.events, { types: ['shot'] }).length);
  assert.equal(stats.passAttempts[0] + stats.passAttempts[1], filterEvents(result.events, { types: ['pass_attempt'] }).length);
  assert.ok(stats.zoneEntries.length === 3 && stats.zoneEntries.every(row => row.length === 2));
  assert.equal(hashContent({ a: 1, b: 2 }), hashContent({ b: 2, a: 1 }));
});

test('shots on target belong to the shooting side and never exceed shots', () => {
  const runner = createRunner({ autoPlay: true, seed: 12345, lineups: teams });
  runner.advance(7200);
  const stats = runner.result().stats;
  for (const t of [0, 1]) {
    assert.equal(stats.onTarget[t], stats.goals[t] + stats.saves[1 - t] + stats.catches[1 - t]);
    assert.ok(stats.onTarget[t] <= stats.shots[t]);
    assert.ok(stats.goalsWide[t] + stats.goalsCentral[t] === stats.goals[t]);
    assert.ok(stats.goalsCounter[t] <= stats.goals[t]);
  }
});

test('AI output is parsed, validated and never executed', async () => {
  assert.deepEqual(extractJson('```json\n{"id":"a"}\n```'), { id: 'a' });
  assert.equal(extractJson('没有 JSON'), null);
  assert.equal(extractJson('{"id":"a"'), null);
  const messages = buildTacticMessages('让边锋内切');
  assert.match(messages[0].content, /team 只允许六个键/);
  assert.ok(!messages[0].content.includes('passMaxDistance'));

  const good = { id: 'ai-tactic', name: 'AI 战术', team: { tempo: 'fast' }, roles: { RW: 'inside_forward' } };
  const fetchOk = async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(good) } }] }) });
  const accepted = await requestTactic('让边锋内切', { fetchImpl: fetchOk, endpoint: 'http://model', model: 'test' });
  assert.equal(accepted.ok, true);
  assert.equal(accepted.tactic.id, 'ai-tactic');
  assert.equal(accepted.attempts, 1);

  const fetchBad = async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{"id":"x","name":"x","team":{"tempo":"insane"},"evil":"alert(1)"' } }] }) });
  const rejected = await requestTactic('乱写', { fetchImpl: fetchBad, endpoint: 'http://model', model: 'test' });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.tactic, null);
  assert.equal(rejected.attempts, 2);
  assert.ok(rejected.errors.length > 0);

  const failing = async () => ({ ok: false, status: 500, json: async () => ({}) });
  const failed = await requestTactic('x', { fetchImpl: failing, endpoint: 'http://model', model: 'test' });
  assert.equal(failed.ok, false);
  assert.match(failed.errors[0], /模型调用失败/);
});

test('post-match analysis separates facts, explanations and suggestions with real event ids', () => {
  const runner = createRunner({ autoPlay: true, seed: 12345, lineups: teams });
  runner.advance(5400);
  const result = runner.result();
  const analysis = analyzeMatch({ events: result.events, stats: metricRows(result.stats), meta: result.meta, players: runner.match.players });
  const known = new Set(result.events.map(e => e.eventId));
  assert.ok(analysis.facts.length > 0);
  for (const item of [...analysis.facts, ...analysis.explanations, ...analysis.suggestions]) for (const id of item.evidence) assert.ok(known.has(id), `引用了不存在的事件 ${id}`);
  assert.ok(analysis.facts.every(f => f.kind === 'fact' && (f.source === 'event' || f.source === 'stats')));
  assert.ok(analysis.explanations.every(e => e.kind === 'explanation' && e.confidence === 'hypothesis'));
  assert.ok(analysis.suggestions.every(s => s.kind === 'suggestion' && typeof s.variable === 'string' && s.games > 0));
  const verified = verifyCitations({ ...analysis, explanations: [...analysis.explanations, { kind: 'explanation', text: '编造', evidence: ['shot-999999'] }] }, result.events);
  assert.equal(verified.ok, false);
  assert.deepEqual(verified.missing, ['shot-999999']);
  assert.equal(verified.analysis.explanations.length, analysis.explanations.length);
});

test('model analysis only adds cited explanations and suggestions', async () => {
  const runner = createRunner({ autoPlay: true, seed: 5, lineups: teams });
  runner.advance(1800);
  const result = runner.result();
  const payload = { events: result.events, stats: metricRows(result.stats), meta: result.meta, players: runner.match.players };
  const firstShot = (result.events.find(e => e.type === 'shot') ?? result.events[0]).eventId;
  const fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify({ explanations: [{ text: '可能是边路站位问题', evidence: [firstShot] }, { text: '编造引用', evidence: ['shot-424242'] }], suggestions: [{ variable: 'width', from: 'normal', to: 'wide', games: 20, rationale: '观察边路推进', evidence: [firstShot] }] }) } }] }) });
  const analysis = await requestAnalysis(payload, { fetchImpl, endpoint: 'http://model', model: 'test' });
  assert.equal(analysis.model.ok, true);
  assert.match(analysis.model.dropped, /已丢弃/);
  const known = new Set(result.events.map(e => e.eventId));
  for (const item of [...analysis.explanations, ...analysis.suggestions]) for (const id of item.evidence) assert.ok(known.has(id));
  assert.ok(analysis.explanations.some(e => e.confidence === 'model' && e.text.includes('边路站位')));
  assert.ok(!analysis.explanations.some(e => e.text.includes('编造引用')));
  assert.ok(analysis.suggestions.some(s => s.source === 'model'));
});
