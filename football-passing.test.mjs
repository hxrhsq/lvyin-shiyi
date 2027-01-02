// Ball travel and receiving: passes slow down, through balls can be caught, lobs arrive quickly, receivers stand still.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Match, advanceBall, groundSpeed } from './football-sim.mjs';
import { createRunner, replayExact } from './football-runner.mjs';
import { createControls } from './football-controls.mjs';
import { createPractice } from './football-practice.mjs';

const speed = (b) => Math.hypot(b.vx, b.vz);
// Passer at x=-10, team-mate 25 m ahead, everybody else parked in a corner.
function lane() {
  const m = new Match({ autoPlay: false });
  for (const p of m.players) { p.x = p.team ? 50 : -50; p.z = 33; p.homeX = p.x; p.homeZ = p.z; p.think = 999; }
  const passer = m.players[9], mate = m.players[10];
  Object.assign(passer, { x: -10, z: 0, think: 0 }); passer.ratings = { ...passer.ratings, passing: 100 };
  Object.assign(mate, { x: 15, z: 0, homeX: 15, homeZ: 0 });
  Object.assign(m.ball, { owner: passer.id, x: -10, z: 0 }); m.selected = passer.id;
  return { m, passer, mate };
}

test('a ground pass loses speed on every step and stops instead of rolling off the pitch', () => {
  const ball = { x: 0, y: .23, z: 0, vx: 25, vy: 0, vz: 0 }, seen = [];
  for (let i = 0; i < 360; i++) { const before = ball.vx; advanceBall(ball); assert.ok(ball.vx < before || ball.vx === 0, `第 ${i} 步没有减速`); if (i % 60 === 59) seen.push(ball.vx); }
  assert.ok(seen[0] < 25 * .6, `1 秒后仍有 ${seen[0]}`);
  assert.equal(ball.vx, 0);
  assert.ok(ball.x < 45);
});

test('ground passes are struck so that they arrive with the intended speed', () => {
  for (const distance of [10, 20, 30]) for (const arrival of [4.5, 8]) {
    const ball = { x: 0, y: .23, z: 0, vx: groundSpeed(distance, arrival), vy: 0, vz: 0 };
    while (ball.x < distance) advanceBall(ball);
    assert.ok(Math.abs(ball.vx - arrival) < .8, `${distance} 米：${ball.vx} / ${arrival}`);
  }
});

test('a through ball slows down enough for the runner to collect it in front of him', () => {
  const { m, mate } = lane(), from = mate.x;
  m.action('through', .4, { x: 1, z: 0 });
  for (let i = 0; i < 300 && m.ball.owner === null && !m.restart; i++) m.step({});
  assert.equal(m.ball.owner, mate.id);
  assert.ok(mate.x > from + 2, '应在身前接球，而不是往回跑');
});

test('a through ball is played into space rather than to a defender in the way', () => {
  const { m, mate } = lane(), defender = m.players[13];
  Object.assign(defender, { x: 24, z: 0, homeX: 24, homeZ: 0, think: 0 });
  m.action('through', .4, { x: 1, z: 0 });
  const t = m.passTarget;
  assert.ok(Math.hypot(t.x - mate.x, t.z - mate.z) < Math.hypot(t.x - defender.x, t.z - defender.z));
  for (let i = 0; i < 300 && m.ball.owner === null && !m.restart; i++) m.step({});
  assert.equal(m.ball.owner, mate.id);
});

test('keeping the direction key down after playing the ball does not drag the receiver away', () => {
  for (const [code, hold] of [['KeyS', 2], ['KeyW', 2], ['KeyA', 6], ['KeyA', 40]]) {
    const { m, mate } = lane(), runner = createRunner({ match: m }), controls = createControls(runner), right = { x: 1, z: 0 };
    const step = () => { controls.tick(right); runner.tick(controls.movement(right)); };
    controls.press(code, 0, right); for (let i = 0; i < hold; i++) step(); controls.release(code, hold * 1000 / 60, right);
    for (let i = 0; i < 400 && m.ball.owner === null && !m.restart; i++) step();
    assert.equal(m.ball.owner, mate.id, `${code} ${hold}`);
  }
});

// Cross from the drill with A held for `hold` ticks, then D tapped while the ball is in the air.
function cross(hold, finish = true, seed = 12345) {
  const match = createPractice('cross'); match.seed = seed;
  const runner = createRunner({ match, recordInputs: true }), controls = createControls(runner), m = runner.match, aim = { x: 1, z: -1 };
  const now = () => m.tick * 1000 / 60, step = () => { controls.tick(aim, now()); runner.tick(controls.movement(aim)); };
  controls.press('KeyA', now(), aim); for (let i = 0; i < hold; i++) step(); controls.release('KeyA', now(), aim);
  const target = { ...m.passTarget };
  for (let i = 0; i < 150 && !m.restart; i++) { if (finish && i === 20) controls.press('KeyD', now(), aim); if (finish && i === 26) controls.release('KeyD', now(), aim); step(); if (m.ball.owner !== null) break; }
  return { runner, m, target };
}

test('A from the wing crosses into the box; charge chooses near post, centre or far post', () => {
  const [near, centre, far] = [5, 30, 52].map(h => cross(h, false).target);
  for (const t of [near, centre, far]) { assert.equal(t.cross, true); assert.ok(t.x > 36 && Math.abs(t.z) < 12, `${t.x},${t.z}`); }
  assert.ok(near.z > centre.z && centre.z > far.z, `${near.z} / ${centre.z} / ${far.z}`);
});

test('D during a cross produces a first-time header, and the whole move recomputes exactly', () => {
  let headers = 0, cleared = 0;
  for (const hold of [5, 30, 52]) for (const seed of [1, 7919, 15838, 23757, 31676]) {
    const { runner, m } = cross(hold, true, seed);
    if (m.events.some(e => e.type === 'shot' && e.header)) headers++;
    if (m.events.some(e => e.kind === 'header')) cleared++;
    const { ticks } = runner.result();
    assert.equal(replayExact(JSON.parse(JSON.stringify(runner.record)), { ticks }).matches, true);
  }
  assert.ok(headers >= 5 && cleared >= 1, `15 次传中：${headers} 次头球，${cleared} 次被解围`);
});

test('a marker close to a high ball can win it in the air', () => {
  const attempt = (luck) => { const { m, mate } = lane(); Object.assign(m.players[13], { x: mate.x + .8, z: mate.z, think: 999 }); Object.assign(m.ball, { owner: null, x: mate.x, z: mate.z, y: 1.9, vx: 4, vy: -1, vz: 0, lock: 0 }); m.selected = mate.id; m.random = () => luck; m.action('shot', .5, { x: 1, z: 0 }); return m.events.at(-1); };
  assert.equal(attempt(.99).kind, 'header'); assert.equal(attempt(.99).team, 1);
  assert.equal(attempt(0).header, true);
});

test('a tapped lob travels clearly faster than a sprinting player', () => {
  const { m } = lane();
  m.action('lob', .2, { x: 1, z: 0 });
  assert.ok(speed(m.ball) > 13, String(speed(m.ball)));
});

test('a receiver waiting under a lob is not shoved into a stop-and-go twitch', () => {
  const { m, mate } = lane(), marker = m.players[13];
  m.action('lob', 1, { x: 1, z: 0 });
  let was = null, toggles = 0;
  while (m.ball.owner === null && !m.restart && m.tick < 400) {
    // A marker who keeps leaning into him from alternating sides.
    const side = Math.floor(m.tick / 12) % 2 ? 1 : -1;
    Object.assign(marker, { x: mate.x + .5 * side, z: mate.z + .3 });
    const moving = mate.run > 0; if (was !== null && moving !== was) toggles++; was = moving;
    m.step({});
  }
  assert.ok(toggles <= 4, `动停切换 ${toggles} 次`);
});
