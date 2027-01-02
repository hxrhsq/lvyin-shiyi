// One fixed-step runner shared by the browser, the headless CLI and the batch lab.
// The kernel only ever advances through whole ticks here, so results never depend on device frame rate.
import { Match, TICK_RATE, DT } from './football-sim.mjs';
import { computeStats, coreStateHash, createZoneTracker, hashContent } from './football-events.mjs';

export const SNAPSHOT_INTERVAL = 6; // one position snapshot every 6 ticks = 10 frames per second
export const PLAYER_STRIDE = 8;     // x, z, dx, dz, run, kick, dive, handState

const inputKey = (input) => `${input?.x || 0},${input?.z || 0},${input?.sprint ? 1 : 0}`;
const normalize = (input) => ({ x: input?.x || 0, z: input?.z || 0, sprint: !!input?.sprint });
const IDLE = Object.freeze({ x: 0, z: 0, sprint: false });

// Input in effect for the step that starts at `tick`.
export function inputAt(log, tick) {
  let current = null;
  if (!log) return current;
  for (const change of log) { if (change.tick > tick) break; current = change.input; }
  return current;
}

export function createRunner({ match = null, seed = 12345, autoPlay = true, mode = null, kickoffTeam = 0, lineups, tactics = null, inputLog = null, actionLog = null, initial = null, recordInputs = false, snapshots = false, onTick = null } = {}) {
  const m = match ?? new Match({ autoPlay, seed, kickoffTeam, lineups, tactics, mode });
  if (initial) m.restoreState(initial);
  const zone = createZoneTracker();
  const inputChanges = [];
  const actions = []; // discrete player actions in the order they happened, applied before the step that starts at `tick`
  let nextAction = 0;
  const snapshotList = [];
  let lastKey = null, lastInput = null;

  const takeSnapshot = () => {
    const b = m.ball, p = new Float32Array(m.players.length * PLAYER_STRIDE);
    m.players.forEach((pl, i) => {
      const o = i * PLAYER_STRIDE;
      p[o] = pl.x; p[o + 1] = pl.z; p[o + 2] = pl.dx; p[o + 3] = pl.dz;
      p[o + 4] = pl.run; p[o + 5] = pl.kick; p[o + 6] = pl.dive || 0;
      p[o + 7] = pl.handState === 'catch' ? 1 : pl.handState === 'hold' ? 2 : pl.handState === 'release' ? 3 : 0;
    });
    return { tick: m.tick, score: [...m.score], selected: m.selected, ball: [b.x, b.y, b.z], players: p, message: m.message, restart: m.restart ? m.restart.kind : null };
  };

  const perform = (a) => (a.kind === 'switch' ? m.switchPlayer() : m.action(a.type, a.power, { ...a.aim }));
  // Every player action goes through here: calling the kernel directly would leave it out of the record.
  const playerAction = (a) => {
    if (m.done || actionLog) return;
    if (recordInputs) actions.push({ tick: m.tick, ...a });
    perform(a);
  };
  const replayActions = () => { while (actionLog && nextAction < actionLog.length && actionLog[nextAction].tick <= m.tick) perform(actionLog[nextAction++]); };

  const record = {
    seed: m.seed, autoPlay: m.autoPlay, mode: m.mode, kickoffTeam: m.kickoffTeam,
    lineups: m.lineups, tactics: m.tactics.map(t => t.source), inputChanges, actions, snapshots: snapshotList, meta: m.meta,
    // A prepared match (drill, set scenario) cannot be rebuilt from the seed alone.
    initial: initial ?? (match ? m.captureState() : null),
  };

  const runner = {
    match: m, record, zone, tickRate: TICK_RATE,
    action(type, power = .45, aim = {}) { playerAction({ kind: 'action', type, power, aim: { x: aim.x || 0, z: aim.z || 0 } }); },
    switchPlayer() { playerAction({ kind: 'switch' }); },
    // Advances exactly one tick. Returns false once the match is over.
    tick(input) {
      if (m.done) return false;
      replayActions();
      if (inputLog) lastInput = inputAt(inputLog, m.tick) ?? IDLE;
      else {
        const key = inputKey(input);
        if (key !== lastKey) { lastKey = key; lastInput = normalize(input); if (recordInputs) inputChanges.push({ tick: m.tick, input: lastInput }); }
      }
      m.step(lastInput ?? IDLE);
      zone.sample(m);
      if (onTick) onTick(m);
      if (snapshots && m.tick % SNAPSHOT_INTERVAL === 0) snapshotList.push(takeSnapshot());
      return !m.done;
    },
    advance(ticks, input) { for (let i = 0; i < ticks && !m.done; i++) runner.tick(typeof input === 'function' ? input(m) : input); return m.done; },
    runToEnd(input) { while (!m.done) runner.tick(typeof input === 'function' ? input(m) : input); return runner.result(); },
    result() {
      replayActions(); // an action taken after the last step still belongs to the recorded state
      const hash = coreStateHash(m), eventsHash = hashContent(m.events);
      record.hash = hash; record.eventsHash = eventsHash; record.finalScore = [...m.score]; record.ticks = m.tick;
      return {
        meta: m.meta, score: [...m.score], ticks: m.tick, events: m.events,
        stats: computeStats(m.events, { possession: m.stats.possession, zoneEntries: zone.entries }),
        hash, eventsHash, inputChanges, actions, snapshots: snapshotList,
      };
    },
  };
  return runner;
}

// Exact recomputation: same seed, lineups, tactics, starting state, inputs and actions must give the same final state and events.
// `ticks` limits the replay to a partially played match; omit it to run to the final whistle.
export function replayExact(record, { keepSnapshots = false, ticks = null } = {}) {
  const runner = createRunner({
    seed: record.seed, autoPlay: record.autoPlay, mode: record.mode, kickoffTeam: record.kickoffTeam,
    lineups: record.lineups, tactics: record.tactics, inputLog: record.inputChanges, actionLog: record.actions ?? [], initial: record.initial ?? null, snapshots: keepSnapshots,
  });
  const result = ticks === null ? runner.runToEnd() : (runner.advance(ticks), runner.result());
  return { ...result, matches: result.hash === record.hash && result.eventsHash === record.eventsHash, recordedHash: record.hash ?? null };
}

// Lightweight playback: positions between two snapshots are interpolated; teleports (restarts) are not smeared.
export function snapshotAt(list, tick) {
  if (!list || !list.length) return null;
  if (tick <= list[0].tick) return list[0];
  const last = list[list.length - 1];
  if (tick >= last.tick) return last;
  let lo = 0, hi = list.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (list[mid].tick <= tick) lo = mid; else hi = mid; }
  const a = list[lo], b = list[hi], span = b.tick - a.tick || 1, t = (tick - a.tick) / span;
  const players = new Float32Array(a.players.length);
  for (let i = 0; i < a.players.length; i += PLAYER_STRIDE) {
    const jump = Math.hypot(b.players[i] - a.players[i], b.players[i + 1] - a.players[i + 1]) > 6;
    const pick = jump ? a : t < 0.5 ? a : b;
    players[i] = jump ? a.players[i] : a.players[i] + (b.players[i] - a.players[i]) * t;
    players[i + 1] = jump ? a.players[i + 1] : a.players[i + 1] + (b.players[i + 1] - a.players[i + 1]) * t;
    for (let k = 2; k < PLAYER_STRIDE; k++) players[i + k] = pick.players[i + k];
  }
  return {
    tick, score: t < 0.5 ? a.score : b.score, selected: a.selected, message: a.message, restart: a.restart,
    ball: a.ball.map((v, i) => (Math.abs(b.ball[i] - v) > 6 ? v : v + (b.ball[i] - v) * t)),
    players,
  };
}

export const snapshotPlayer = (snapshot, index) => {
  const o = index * PLAYER_STRIDE, p = snapshot.players;
  return { x: p[o], z: p[o + 1], dx: p[o + 2], dz: p[o + 3], run: p[o + 4], kick: p[o + 5], dive: p[o + 6], handState: p[o + 7] };
};

export { TICK_RATE, DT };
