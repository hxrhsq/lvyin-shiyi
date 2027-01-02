// Match credibility: one clock for every reader, styles that take effect, exact recomputation of played matches, side-neutral shot scores.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Match } from './football-sim.mjs';
import { createRunner, replayExact } from './football-runner.mjs';
import { clockMinute, matchClock, goalMouthAngle, opportunityQuality, tacticPeriods } from './football-events.mjs';
import { compileTactic, describeTactic, STYLES, TEAM_SETTINGS } from './football-tactics.mjs';
import { analyzeMatch } from './football-ai.mjs';
import { createPractice } from './football-practice.mjs';
import { teams } from './football-roster.mjs';

const latePush = JSON.parse(readFileSync(new URL('./scenarios/late-push-hypothesis.json', import.meta.url), 'utf8')).variantTactic;
const numbersOf = (input) => compileTactic(input, teams[0]).teamAI;

test('scoreboard clock: 90 minutes over 21600 ticks, clamped at full time', () => {
  assert.equal(matchClock(0), '00:00');
  assert.equal(matchClock(16799), '69:59');
  assert.equal(matchClock(16800), '70:00');
  assert.equal(matchClock(21600), '90:00');
  assert.equal(matchClock(30000), '90:00');
  assert.equal(clockMinute(16799), 69);
});

test('a 70th-minute change waits for 70:00, needs the score, and is withdrawn on an equaliser', () => {
  const match = new Match({ autoPlay: true, seed: 3, tactics: [latePush, latePush] });
  const push = TEAM_SETTINGS.mentality.levels.veryAttacking.attackPush, normal = TEAM_SETTINGS.mentality.levels.balanced.attackPush;
  const at = (tick, score) => { match.tick = tick; match.score = score; match.refreshTactics(); return match.teamAI.map(ai => ai.attackPush); };
  assert.deepEqual(at(16799, [1, 0]), [normal, normal], '69:59 不触发');
  assert.deepEqual(at(16800, [0, 0]), [normal, normal], '70:00 平局不触发');
  assert.deepEqual(at(16801, [1, 0]), [normal, push], '70:00 后只有落后方触发');
  assert.deepEqual(at(18000, [1, 1]), [normal, normal], '扳平后撤销');
  const changes = match.events.filter(e => e.type === 'tactic_change');
  assert.deepEqual(changes.map(e => [e.team, e.active, e.tick]), [[1, [0], 16801], [1, [], 18000]]);
  assert.deepEqual(tacticPeriods(match.events, 21600).map(p => [p.team, p.fromTick, p.toTick]), [[1, 16801, 18000]]);
});

test('a change still in force at full time is reported up to the final whistle', () => {
  const events = [{ type: 'tactic_change', team: 1, active: [0], tick: 16800, eventId: 'tactic_change-1' }, { type: 'match_end', tick: 21600, eventId: 'match_end-1' }];
  assert.deepEqual(tacticPeriods(events, 21600).map(p => [p.fromTick, p.toTick]), [[16800, 21600]]);
  const fact = analyzeMatch({ events }).facts.find(f => f.eventId === 'tactic_change-1');
  assert.match(fact.text, /红队.*70:00–90:00/);
});

test('choosing only a style changes play exactly like writing its settings out', () => {
  const base = numbersOf({ id: 'base', name: 'base' });
  for (const [style, { team }] of Object.entries(STYLES)) {
    const only = numbersOf({ id: 'only', name: 'only', style });
    assert.deepEqual(only, numbersOf({ id: 'full', name: 'full', team }), style);
    if (style !== 'balanced') assert.notDeepEqual(only, base, style);
  }
});

test('one explicit setting overrides the style without wiping the rest of it', () => {
  const styled = numbersOf({ id: 'a1', name: 'a', style: 'high_press' });
  const narrow = numbersOf({ id: 'a2', name: 'a', style: 'high_press', team: { width: 'narrow' } });
  assert.equal(narrow.widthScale, TEAM_SETTINGS.width.levels.narrow.widthScale);
  assert.equal(narrow.chasers, styled.chasers);
  assert.equal(narrow.defensiveLineShift, styled.defensiveLineShift);
  assert.equal(describeTactic({ id: 'a2', name: 'a', style: 'high_press', team: { width: 'narrow' } }).summary, '风格：高位逼抢；宽度：narrow');
});

// A whole match with every kind of player action, driven by the state the player would see.
function playScripted(runner, ticks = Infinity) {
  const m = runner.match, kinds = ['pass', 'through', 'lob', 'shot'], seen = new Set();
  while (!m.done && m.tick < ticks) {
    const t = m.tick, aim = { x: 1, z: [0, 1, -1][Math.floor(t / 90) % 3] };
    if (t % 45 === 20) {
      if (m.ball.owner === m.selected) { const kind = kinds[Math.floor(t / 45) % 4]; seen.add(kind); runner.action(kind, .3 + (t % 7) / 10, aim); }
      else if (t % 2) { seen.add('tackle'); runner.action('shot'); }
      else { seen.add('switch'); runner.switchPlayer(); }
    }
    runner.tick({ ...aim, sprint: t % 300 < 120 });
  }
  return seen;
}

test('a full played match with passes, shots, tackles and switches recomputes exactly', () => {
  const runner = createRunner({ autoPlay: false, mode: 'player', seed: 777, recordInputs: true });
  const seen = playScripted(runner);
  assert.deepEqual([...seen].sort(), ['lob', 'pass', 'shot', 'switch', 'tackle', 'through']);
  const result = runner.result(), replay = replayExact(JSON.parse(JSON.stringify(runner.record)));
  assert.equal(replay.matches, true);
  assert.deepEqual(replay.score, result.score);
  assert.deepEqual(replay.events, result.events);
});

test('a paused match recomputes exactly, including an action taken after the last step', () => {
  const runner = createRunner({ autoPlay: false, mode: 'player', seed: 12345, recordInputs: true });
  runner.advance(60);
  runner.action('pass', .4, { x: 1, z: 0 });
  const result = runner.result();
  assert.equal(result.events.at(-1).type, 'pass_attempt');
  assert.equal(replayExact(runner.record, { ticks: result.ticks }).matches, true);
});

test('a missing action is detected instead of reported as a match', () => {
  const runner = createRunner({ autoPlay: false, mode: 'player', seed: 777, recordInputs: true });
  playScripted(runner, 1200); runner.result();
  const ticks = runner.match.tick;
  assert.equal(replayExact(runner.record, { ticks }).matches, true);
  assert.equal(replayExact({ ...runner.record, actions: runner.record.actions.slice(1) }, { ticks }).matches, false);
});

test('practice drills recompute from their prepared starting state', () => {
  for (const kind of ['pass', 'shoot', 'watch']) {
    const runner = createRunner({ match: createPractice(kind), recordInputs: true });
    if (kind !== 'watch') runner.action(kind === 'pass' ? 'lob' : 'shot', .6, { x: 1, z: 0 });
    runner.advance(300);
    const { ticks } = runner.result();
    assert.equal(replayExact(runner.record, { ticks }).matches, true, kind);
  }
});

test('mirrored shots get the same angle and score on both sides', () => {
  for (const [x, z] of [[36, 0], [45, 8], [50, -15], [20, 3]]) {
    const right = goalMouthAngle(x, z, 1), left = goalMouthAngle(-x, -z, -1);
    assert.ok(Math.abs(right - left) < 1e-9 && right > 0 && right < 180, `${x},${z}: ${right} / ${left}`);
    const score = (angle) => opportunityQuality({ type: 'shot', distance: 52.5 - x, angle });
    assert.ok(Math.abs(score(right) - score(left)) < 1e-9);
  }
});
