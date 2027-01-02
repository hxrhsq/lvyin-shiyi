// Structured match records: event schema, metadata, hashing and statistics.
// Pure data module: no rendering, no DOM, no dependency on the match kernel.

export const EVENT_VERSION = 1;

export const EVENT_TYPES = Object.freeze([
  'match_start', 'pass_attempt', 'pass_complete', 'interception', 'shot', 'shot_result',
  'save', 'keeper_catch', 'goal', 'tackle', 'out_of_bounds', 'restart', 'tactic_change', 'match_end',
]);

// Restart kinds are data, not interface text.
export const RESTART_KINDS = Object.freeze({ 进球: 'kickoff', 球门球: 'goal_kick', 角球: 'corner', 界外球: 'throw_in' });

export const SHOT_OUTCOMES = Object.freeze(['goal', 'saved', 'caught', 'off_target', 'blocked', 'recovered', 'expired']);

// The scoreboard shows 90 minutes while the kernel runs 360 seconds, so it advances 15 times faster.
// Tactic triggers, scoreboard, replay and analysis must all read the minute from here.
export const CLOCK_RATE = 15;
const FULL_TIME_SECONDS = 90 * 60;
export const clockSeconds = (tick, tickRate = 60) => Math.min(FULL_TIME_SECONDS, Math.floor(tick * CLOCK_RATE / tickRate));
export const clockMinute = (tick, tickRate = 60) => Math.floor(clockSeconds(tick, tickRate) / 60);
export function matchClock(tick, tickRate = 60) {
  const seconds = clockSeconds(tick, tickRate);
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

const round = (v, digits = 3) => (Number.isFinite(v) ? Number(v.toFixed(digits)) : null);

// Deterministic JSON: object keys are sorted so content hashes do not depend on write order.
export function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
  return '{' + Object.keys(value).filter(k => value[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + stableStringify(value[k])).join(',') + '}';
}

// FNV-1a 32-bit plus content length; enough to fingerprint lineups, tactics and final states.
export function hashContent(value) {
  const text = typeof value === 'string' ? value : stableStringify(value);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0') + '-' + text.length.toString(36);
}

export function createEvent(type, tick, fields = {}) {
  return { version: EVENT_VERSION, tick, type, team: null, actor: null, position: null, eventId: null, ...fields };
}

export const positionOf = (o) => (o ? { x: round(o.x), y: round(o.y ?? 0), z: round(o.z) } : null);

// Comparable kernel state. Interface text (message/toast) is deliberately excluded,
// so changing prompts can never change a recorded result.
export function coreState(match) {
  const b = match.ball;
  return {
    time: match.time,
    score: [...match.score],
    done: match.done,
    selected: match.selected,
    lastTeam: match.lastTeam,
    seed: match.seed,
    restart: match.restart ? { kind: match.restart.kind, team: match.restart.team, x: match.restart.x, z: match.restart.z, left: match.restart.left } : null,
    ball: { x: b.x, y: b.y, z: b.z, vx: b.vx, vy: b.vy, vz: b.vz, owner: b.owner, mode: b.mode ?? null, lock: b.lock },
    players: match.players.map(p => ({
      id: p.id, team: p.team, x: p.x, z: p.z, dx: p.dx, dz: p.dz, stamina: p.stamina, run: p.run,
      kick: p.kick, think: p.think, dive: p.dive || 0, handState: p.handState || 'ready', handTime: p.handTime || 0, exhausted: !!p.exhausted,
    })),
    stats: JSON.parse(JSON.stringify(match.stats)),
  };
}

export const coreStateHash = (match) => hashContent(coreState(match));

export function createMetadata({ kernelVersion, tickRate, seed, mode = 'ai', kickoffTeam = 0, lineups = [], tactics = [] }) {
  return {
    version: EVENT_VERSION,
    kernelVersion,
    tickRate,
    seed,
    mode, // player | ai | replay
    kickoffTeam,
    lineups: lineups.map((l, i) => ({ team: i, name: l.name ?? null, formation: l.formation ?? null, era: l.era ?? null, players: l.players?.length ?? 0, hash: hashContent(l) })),
    tactics: tactics.map((t, i) => ({ team: i, id: t?.id ?? null, name: t?.name ?? null, hash: t ? hashContent(t) : null })),
    finalScore: null,
    eventCount: 0,
    ticks: 0,
  };
}

export function finalizeMetadata(meta, match) {
  meta.finalScore = [...match.score];
  meta.eventCount = match.events?.length ?? 0;
  meta.ticks = match.tick ?? Math.round(match.time * 60);
  return meta;
}

export const eventById = (events, id) => events.find(e => e.eventId === id) || null;

export function filterEvents(events, { types, team, shotId } = {}) {
  return events.filter(e => (!types || types.includes(e.type)) && (team === undefined || team === null || e.team === team) && (!shotId || e.shotId === shotId));
}

// Periods during which each in-match tactic change was in force, derived from `tactic_change` events.
// `change` is the index in the tactic's `changes` list; an open period ends at `endTick`.
export function tacticPeriods(events, endTick) {
  const open = new Map(), periods = [];
  for (const e of events) {
    if (e.type !== 'tactic_change') continue;
    for (const [key, period] of open) if (period.team === e.team && !e.active.includes(period.change)) { period.toTick = e.tick; open.delete(key); }
    for (const change of e.active) {
      const key = `${e.team}:${change}`;
      if (open.has(key)) continue;
      const period = { team: e.team, change, fromTick: e.tick, toTick: endTick, eventId: e.eventId };
      open.set(key, period); periods.push(period);
    }
  }
  return periods;
}

// Events of one attack: walk back from a shot to the last possession reset.
export function passChainForShot(events, shotId) {
  const index = events.findIndex(e => e.eventId === shotId);
  if (index < 0) return [];
  const shot = events[index];
  const chain = [];
  for (let i = index - 1; i >= 0; i--) {
    const e = events[i];
    if (e.type === 'restart' || e.type === 'match_start' || e.type === 'kickoff') break;
    if (e.type === 'pass_attempt' && e.team === shot.team) chain.unshift(e);
    else if ((e.type === 'tackle' || e.type === 'interception' || e.type === 'pass_attempt' || e.type === 'shot' || e.type === 'keeper_catch') && e.team !== shot.team) break;
  }
  return chain;
}

// Transparent opportunity score in [0,1]. It is a ranking aid, not a calibrated xG.
export function opportunityQuality(shot) {
  if (!shot || shot.type !== 'shot') return 0;
  const distance = shot.distance ?? 30;
  const distanceFactor = Math.max(0, Math.min(1, 1 - (distance - 6) / 24));
  const angle = shot.angle ?? 0;
  const angleFactor = Math.max(0, Math.min(1, angle / 60));
  const pressureFactor = shot.pressure ? 0 : 1;
  const reboundFactor = shot.reboundOf ? 1 : 0;
  return Math.max(0, Math.min(1, 0.55 * distanceFactor + 0.25 * angleFactor + 0.12 * pressureFactor + 0.08 * reboundFactor));
}

export function goalMouthAngle(x, z, dir) {
  const gx = 52.5 * dir, a = Math.atan2(3.66 - z, gx - x), b = Math.atan2(-3.66 - z, gx - x);
  // Facing the left goal the two post directions straddle ±180°, so the raw difference is the outer angle.
  const d = Math.abs(a - b) * 180 / Math.PI;
  return d > 180 ? 360 - d : d;
}

// Tracks how often each team carries the ball into the 30 / 20 / 13 metre bands.
export function createZoneTracker() {
  const depth = [-1, -1];
  const entries = [[0, 0], [0, 0], [0, 0]]; // [30m, 20m, 13m] × [team 0, team 1]
  return {
    entries,
    sample(match) {
      const owner = match.players[match.ball.owner];
      if (!owner) { depth[0] = depth[1] = -1; return; }
      const goalDistance = 52.5 - owner.x * (owner.team ? -1 : 1);
      const level = goalDistance < 13 ? 2 : goalDistance < 20 ? 1 : goalDistance < 30 ? 0 : -1;
      if (level > depth[owner.team]) for (let l = depth[owner.team] + 1; l <= level; l++) entries[l][owner.team]++;
      depth[owner.team] = Math.max(level, -1);
    },
  };
}

const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);

export function computeStats(events, { possession, zoneEntries } = {}) {
  const zero = () => [0, 0];
  const stats = {
    events: events.length,
    score: zero(), shots: zero(), onTarget: zero(), goals: zero(), saves: zero(), catches: zero(),
    offTarget: zero(), blocked: zero(), recovered: zero(), expired: zero(), rebounds: zero(),
    passAttempts: zero(), passCompleted: zero(), forwardPasses: zero(),
    tackles: zero(), interceptions: zero(), regains: zero(), highRegains: zero(), regainProgressSum: zero(),
    goalsWide: zero(), goalsCentral: zero(), goalsCounter: zero(),
    shotDistanceSum: zero(), shotQualitySum: zero(), possession: possession ? [...possession] : zero(),
    shotDistances: [[], []], shotQuality: [[], []], regainProgress: [[], []],
    zoneEntries: zoneEntries ? zoneEntries.map(row => [...row]) : [[0, 0], [0, 0], [0, 0]],
  };
  // A counter goal is scored within 8 seconds of winning the ball in the scoring side's own half.
  const lastOwnHalfRegainTick = [-1e9, -1e9];
  const shotById = new Map();
  const COUNTER_TICKS = 480; // 8 seconds at 60 ticks per second
  for (const e of events) {
    const t = e.team;
    if (e.type === 'goal') { stats.goals[t]++; stats.score[t]++; }
    else if (e.type === 'pass_attempt') {
      stats.passAttempts[t]++;
      const dir = t ? -1 : 1;
      if (e.target && (e.target.x - e.position.x) * dir > 2) stats.forwardPasses[t]++;
    } else if (e.type === 'pass_complete') stats.passCompleted[t]++;
    else if (e.type === 'shot') {
      stats.shots[t]++;
      shotById.set(e.eventId, e);
      const d = e.distance ?? 0, q = opportunityQuality(e);
      stats.shotDistanceSum[t] += d; stats.shotQualitySum[t] += q;
      stats.shotDistances[t].push(d); stats.shotQuality[t].push(q);
      if (e.reboundOf) stats.rebounds[t]++;
    } else if (e.type === 'shot_result') {
      // `team` on a shot result is the shooting side; saves and catches are credited to the keeper's side.
      if (e.outcome === 'saved') { stats.saves[t === 0 ? 1 : 0]++; stats.onTarget[t]++; }
      else if (e.outcome === 'caught') { stats.catches[t === 0 ? 1 : 0]++; stats.onTarget[t]++; }
      else if (e.outcome === 'goal') stats.onTarget[t]++;
      else if (e.outcome === 'off_target') stats.offTarget[t]++;
      else if (e.outcome === 'blocked') stats.blocked[t]++;
      else if (e.outcome === 'recovered') stats.recovered[t]++;
      else if (e.outcome === 'expired') stats.expired[t]++;
      if (e.outcome === 'goal') {
        const shot = shotById.get(e.shotId);
        const wide = shot && Math.abs(shot.position.z) > 12;
        if (wide) stats.goalsWide[t]++; else stats.goalsCentral[t]++;
        if (shot && e.tick - lastOwnHalfRegainTick[t] <= COUNTER_TICKS) stats.goalsCounter[t]++;
      }
    } else if (e.type === 'tackle' || e.type === 'interception') {
      stats.regains[t]++;
      const dir = t ? -1 : 1;
      const progress = e.position ? e.position.x * dir : 0;
      stats.regainProgressSum[t] += progress; stats.regainProgress[t].push(progress);
      if (52.5 - progress < 30) stats.highRegains[t]++;
      if (progress < 0) lastOwnHalfRegainTick[t] = e.tick;
      if (e.type === 'tackle') stats.tackles[t]++; else stats.interceptions[t]++;
    }
  }
  return stats;
}

// Flat, comparable metric rows for one match or one side of a batch.
export function metricRows(stats) {
  const per = (f) => [f(0), f(1)];
  const passRate = (t) => (stats.passAttempts[t] ? stats.passCompleted[t] / stats.passAttempts[t] : 0);
  const conversion = (t) => (stats.shots[t] ? stats.goals[t] / stats.shots[t] : 0);
  const onTargetRate = (t) => (stats.shots[t] ? stats.onTarget[t] / stats.shots[t] : 0);
  const possessionTotal = stats.possession[0] + stats.possession[1];
  const possession = (t) => (possessionTotal ? stats.possession[t] / possessionTotal : 0.5);
  return {
    goals: per(t => stats.goals[t]),
    shots: per(t => stats.shots[t]),
    onTarget: per(t => stats.onTarget[t]),
    onTargetRate: per(onTargetRate),
    conversion: per(conversion),
    shotDistance: per(t => (stats.shots[t] ? stats.shotDistanceSum[t] / stats.shots[t] : 0)),
    shotQuality: per(t => (stats.shots[t] ? stats.shotQualitySum[t] / stats.shots[t] : 0)),
    passAttempts: per(t => stats.passAttempts[t]),
    passCompleted: per(t => stats.passCompleted[t]),
    passRate: per(passRate),
    forwardPassShare: per(t => (stats.passAttempts[t] ? stats.forwardPasses[t] / stats.passAttempts[t] : 0)),
    possession: per(possession),
    tackles: per(t => stats.tackles[t]),
    interceptions: per(t => stats.interceptions[t]),
    regains: per(t => stats.regains[t]),
    highRegains: per(t => stats.highRegains[t]),
    regainProgress: per(t => mean(stats.regainProgress[t])),
    zone30: per(t => stats.zoneEntries[0][t]),
    zone20: per(t => stats.zoneEntries[1][t]),
    zone13: per(t => stats.zoneEntries[2][t]),
    goalsWide: per(t => stats.goalsWide[t]),
    goalsCentral: per(t => stats.goalsCentral[t]),
    goalsCounter: per(t => stats.goalsCounter[t]),
    rebounds: per(t => stats.rebounds[t]),
    saves: per(t => stats.saves[t]),
    catches: per(t => stats.catches[t]),
    offTarget: per(t => stats.offTarget[t]),
    blocked: per(t => stats.blocked[t]),
  };
}
