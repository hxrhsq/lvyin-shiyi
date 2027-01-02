// Control feel: buffered kicks, tackle timing, defender switching, and the guarantee that none of it escapes the replay record.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRunner, replayExact } from './football-runner.mjs';
import { createControls, KICK_BUFFER_TICKS, TACKLE_BUFFER_TICKS, WON_BALL_TICKS } from './football-controls.mjs';
import { createPractice } from './football-practice.mjs';

const RIGHT = { x: 1, z: 0 };
// A drill pass on its way to a team-mate, recorded like a match in the browser.
function inbound(lob = false) {
  const runner = createRunner({ match: createPractice('pass'), recordInputs: true }), controls = createControls(runner), m = runner.match;
  if (lob) { controls.press('KeyA', 0, RIGHT); controls.release('KeyA', 800, RIGHT); } else controls.press('KeyS', 0, RIGHT);
  assert.equal(m.ball.owner, null);
  const target = m.passTarget.playerId, sent = m.events.length;
  const step = (aim = { x: 0, z: 0 }) => { controls.tick(aim); runner.tick({ x: 0, z: 0 }); };
  const kicks = () => m.events.slice(sent).filter(e => e.actor === target && ['pass_attempt', 'shot'].includes(e.type));
  return { runner, controls, m, target, step, kicks };
}
// A red carrier with one blue defender `gap` metres away; everybody else is parked far off.
function duel(gap) {
  const runner = createRunner({ autoPlay: false, mode: 'player', seed: 1, recordInputs: true }), controls = createControls(runner), m = runner.match;
  for (const p of m.players) { p.x = -45; p.z = p.team ? 30 : -30; p.think = 10; }
  const me = m.players[5], carrier = m.players[20];
  Object.assign(carrier, { x: 0, z: 0 }); Object.assign(me, { x: -gap, z: 0, think: 0 });
  Object.assign(m.ball, { owner: carrier.id, x: 0, z: 0, lock: 5 }); m.selected = me.id; m.selectionLock = 10;
  return { runner, controls, m, me, carrier };
}

test('a pass pressed before the ball arrives is played first time', () => {
  for (const [code, kind] of [['KeyS', 'pass'], ['KeyW', 'through']]) {
    const { controls, m, step, kicks } = inbound();
    while (Math.hypot(m.ball.x - m.players[m.selected].x, m.ball.z - m.players[m.selected].z) > 6) step();
    controls.press(code, 0, RIGHT);
    assert.equal(controls.queued.type, kind);
    for (let i = 0; i < KICK_BUFFER_TICKS && !kicks().length; i++) step();
    assert.equal(kicks()[0]?.kind, kind);
    assert.equal(controls.queued, null);
  }
});

test('a key pressed right after the pass leaves still counts when a long ball arrives', () => {
  const { controls, m, step, kicks } = inbound(true);
  step(); controls.press('KeyS', 0, RIGHT);
  const pressed = m.tick;
  while (!kicks().length && m.tick < 300) step();
  assert.ok(m.tick - pressed > KICK_BUFFER_TICKS, '这脚传球的飞行时间应长于无主球缓冲');
  assert.equal(kicks()[0]?.kind, 'pass');
});

test('holding a direction to aim the first-time kick does not pull the receiver off the ball', () => {
  const { runner, controls, m, kicks } = inbound(), STAY = { x: 0, z: 0, sprint: false }, UP = { x: 0, z: -1 };
  for (let i = 0; i < 8; i++) { controls.tick(RIGHT); runner.tick(controls.movement(RIGHT)); }
  assert.deepEqual(controls.movement(RIGHT), STAY, '出球时就按着的方向不应带跑接球人');
  assert.deepEqual(controls.movement(UP), UP, '换方向才接管移动');
  assert.deepEqual(controls.movement(RIGHT), RIGHT);
  controls.press('KeyS', 0, RIGHT);
  assert.deepEqual(controls.movement(RIGHT), { x: 0, z: 0, sprint: false });
  while (!kicks().length && m.tick < 300) { controls.tick(RIGHT); runner.tick(controls.movement(RIGHT)); }
  assert.equal(kicks()[0]?.kind, 'pass');
  assert.deepEqual(controls.movement(RIGHT), STAY, '下一脚同理');
});

test('a shot can be charged while the ball is still on its way', () => {
  const { controls, m, target, step, kicks } = inbound();
  for (let i = 0; i < 5; i++) step();
  controls.press('KeyD', 1000, RIGHT);
  assert.equal(controls.charge.type, 'shot');
  while (m.ball.owner === null) step();
  assert.equal(m.ball.owner, target);
  assert.equal(controls.charge.type, 'shot', '接球后蓄力继续');
  controls.release('KeyD', 1630, RIGHT);
  const [shot] = kicks();
  assert.equal(shot.type, 'shot');
  assert.ok(Math.abs(shot.power - .7) < 1e-9);
});

test('the direction held at the first touch wins over the one held when the key was pressed', () => {
  const { controls, m, step } = inbound();
  for (let i = 0; i < 5; i++) step();
  controls.press('KeyS', 0, RIGHT);
  const seen = []; const original = m.action.bind(m);
  m.action = (type, power, aim, actor) => { if (!actor) seen.push(aim); return original(type, power, aim, actor); };
  for (let i = 0; i < KICK_BUFFER_TICKS && !seen.length; i++) step({ x: 0, z: -1 });
  assert.deepEqual(seen[0], { x: 0, z: -1 });
});

test('a buffered kick is dropped when the ball never arrives or control moves on', () => {
  const late = inbound();
  late.controls.press('KeyS', 0, RIGHT);
  // The pass is over and the ball has stopped near the player without reaching him.
  const waiting = late.m.players[late.m.selected];
  Object.assign(late.m.ball, { x: waiting.x + 3, z: waiting.z, vx: 0, vz: 0 }); late.m.passTarget = null;
  late.controls.tick({}); assert.ok(late.controls.queued);
  for (let i = 0; i <= KICK_BUFFER_TICKS; i++) late.controls.tick({}), late.m.tick++;
  assert.equal(late.controls.queued, null);
  const moved = inbound();
  moved.controls.press('KeyS', 0, RIGHT); moved.m.selected = (moved.target + 1) % 11; moved.controls.tick({});
  assert.equal(moved.controls.queued, null);
});

test('a tackle pressed slightly early waits for the range and then wins the ball', () => {
  const { runner, controls, m, me, carrier } = duel(3.2);
  controls.press('KeyD', 0, RIGHT);
  assert.equal(m.ball.owner, carrier.id); assert.equal(controls.queued.kind, 'tackle');
  me.x = -1.5; controls.tick(RIGHT);
  assert.equal(m.ball.owner, me.id);
  assert.deepEqual(controls.takeNotices().map(n => n.type), ['tackle-won']);
  assert.equal(runner.record.actions.length, 1);
});

test('a tackle that stays out of range still costs recovery time', () => {
  const { controls, m, me, carrier } = duel(12);
  controls.press('KeyD', 0, RIGHT);
  for (let i = 0; i <= TACKLE_BUFFER_TICKS; i++) { controls.tick(RIGHT); m.tick++; }
  assert.equal(m.ball.owner, carrier.id);
  assert.ok(me.think > 0);
  assert.deepEqual(controls.takeNotices().map(n => n.type), ['tackle-missed']);
});

test('the controlled player only wins the ball by pressing D; team-mates still steal on contact', () => {
  const touch = (selected) => {
    const { runner, m, me, carrier } = duel(.9);
    m.ball.lock = 0; if (!selected) m.selected = 3;
    for (let i = 0; i < 20; i++) { Object.assign(carrier, { x: 0, z: 0, think: 10 }); Object.assign(me, { x: -.9, z: 0, think: 0 }); runner.tick({}); }
    return m.players[m.ball.owner]?.team;
  };
  assert.equal(touch(true), 1);
  assert.equal(touch(false), 0);
});

test('D tapped again right after winning the ball does not shoot, holding it does', () => {
  const won = () => { const d = duel(1.5); d.controls.press('KeyD', 0, RIGHT); d.controls.release('KeyD', 80, RIGHT); assert.equal(d.m.ball.owner, d.me.id); return d; };
  const tap = won();
  tap.controls.press('KeyD', 100, RIGHT);
  for (let i = 0; i < 6; i++) { tap.controls.tick(RIGHT); tap.runner.tick(RIGHT); }
  tap.controls.release('KeyD', 200, RIGHT);
  assert.equal(tap.m.stats.shots[0], 0); assert.equal(tap.m.ball.owner, tap.me.id);
  const hold = won();
  hold.controls.press('KeyD', 100, RIGHT);
  for (let i = 0; i < WON_BALL_TICKS + 3; i++) { hold.controls.tick(RIGHT); hold.runner.tick(RIGHT); }
  hold.controls.release('KeyD', 550, RIGHT);
  assert.equal(hold.m.stats.shots[0], 1);
});

test('shot power changes what the ball does: taps are slow and low, a full charge from distance goes over', () => {
  const shoot = (power) => {
    const m = createPractice('shoot'), runner = createRunner({ match: m }), p = m.players[9];
    p.x = 30; p.z = 0; runner.action('shot', power, RIGHT);
    const speed = Math.hypot(m.ball.vx, m.ball.vz); m.players[11].x = -40;
    let height = null; for (let i = 0; i < 200 && height === null; i++) { runner.tick({}); if (m.ball.x > 52) height = m.ball.y; }
    return { speed, height };
  };
  const tap = shoot(.15), driven = shoot(.8), full = shoot(1);
  assert.ok(driven.speed > tap.speed * 1.6, `${tap.speed} / ${driven.speed}`);
  assert.ok(driven.height < 2.44 && driven.height > .5);
  assert.ok(full.height > 2.44);
});

test('Q prefers a defender between the ball and the goal over a closer beaten one, and matches the preview', () => {
  const { runner, controls, m, me } = duel(20);
  m.selectionLock = 0;
  const beaten = m.players[9], covering = m.players[3];
  Object.assign(m.players[20], { dx: -1, dz: 0 });
  Object.assign(beaten, { x: 4, z: 0 }); Object.assign(covering, { x: -7, z: 0 });
  assert.equal(m.nearest(0).id, beaten.id);
  assert.equal(m.switchCandidate().id, covering.id);
  controls.press('KeyQ', 0, RIGHT);
  assert.equal(m.selected, covering.id);
  assert.equal(m.switchCandidate().id, beaten.id, '连按时换到下一名，不在两人间来回');
  assert.notEqual(m.selected, me.id);
  assert.deepEqual(runner.record.actions.map(a => a.kind), ['switch']);
});

test('an opponent on the passing line marks the pass as risky', () => {
  const { m, me, carrier } = duel(20), mate = m.players[9];
  Object.assign(mate, { x: 20, z: 0 });
  assert.equal(m.passAtRisk(me, mate), true);
  carrier.z = 6;
  assert.equal(m.passAtRisk(me, mate), false);
});

test('a match played through the controls recomputes exactly', () => {
  const runner = createRunner({ autoPlay: false, mode: 'player', seed: 4242, recordInputs: true }), controls = createControls(runner), m = runner.match;
  const keys = ['KeyS', 'KeyD', 'KeyQ', 'KeyA', 'KeyW', 'KeyD'];
  for (let i = 0; i < 7200; i++) {
    const aim = { x: 1, z: [0, 1, -1][Math.floor(i / 70) % 3] }, code = keys[Math.floor(i / 23) % keys.length], now = i * 1000 / 60;
    if (i % 23 === 3) controls.press(code, now, aim);
    if (i % 23 === 19) controls.release(code, now, aim);
    controls.tick(aim); runner.tick({ ...aim, sprint: i % 200 < 90 });
  }
  const { ticks } = runner.result();
  assert.ok(runner.record.actions.length > 50);
  assert.equal(replayExact(runner.record, { ticks }).matches, true);
  assert.ok(m.events.some(e => e.type === 'shot' && e.team === 0));
});
