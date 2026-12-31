// Tactical laboratory: batch matches, same-seed pairing, side swapping and result summaries.
// Experiments never read interface text; every number comes from structured events and the kernel record.
import { teams } from './football-roster.mjs';
import { createRunner, TICK_RATE } from './football-runner.mjs';
import { metricRows, hashContent } from './football-events.mjs';
import { DEFAULT_TACTIC, describeTactic } from './football-tactics.mjs';

export const MATCH_TICKS = 21600; // 360 seconds at 60 ticks per second

export const METRICS = Object.freeze([
  'goals', 'shots', 'onTarget', 'onTargetRate', 'conversion', 'shotDistance', 'shotQuality',
  'passAttempts', 'passCompleted', 'passRate', 'forwardPassShare', 'possession',
  'tackles', 'interceptions', 'regains', 'highRegains', 'regainProgress',
  'zone30', 'zone20', 'zone13', 'goalsWide', 'goalsCentral', 'goalsCounter',
  'rebounds', 'saves', 'catches', 'offTarget', 'blocked',
]);

export const METRIC_LABELS = Object.freeze({
  goals: '进球', shots: '射门', onTarget: '射正', onTargetRate: '射正率', conversion: '进球转化率',
  shotDistance: '平均射门距离', shotQuality: '机会质量分', passAttempts: '传球次数', passCompleted: '成功传球',
  passRate: '传球成功率', forwardPassShare: '向前传球比例', possession: '控球率',
  tackles: '抢断', interceptions: '拦截', regains: '夺回球权', highRegains: '前场夺回', regainProgress: '夺回位置（米）',
  zone30: '进入30米', zone20: '进入20米', zone13: '进入13米',
  goalsWide: '边路进球', goalsCentral: '中路进球', goalsCounter: '反击进球',
  rebounds: '补射', saves: '扑出', catches: '门将没收', offTarget: '偏出', blocked: '被封堵',
});

export const seedFor = (firstSeed, index) => (firstSeed + index) * 7919 % 100000;

export function runMatch({ lineups = teams, tactics = [DEFAULT_TACTIC, DEFAULT_TACTIC], seed = 1, kickoffTeam = 0, ticks = MATCH_TICKS, keepEvents = true } = {}) {
  const runner = createRunner({ seed, autoPlay: true, mode: 'ai', kickoffTeam, lineups, tactics });
  runner.advance(ticks);
  const result = runner.result();
  return { ...result, events: keepEvents ? result.events : null, rows: metricRows(result.stats) };
}

const lateralCounts = (events) => {
  const counts = { shotsLeft: 0, shotsRight: 0, goalsLeft: 0, goalsRight: 0 };
  for (const e of events ?? []) {
    if (e.type === 'shot') { if (e.position.z < 0) counts.shotsLeft++; else counts.shotsRight++; }
    else if (e.type === 'goal') { if (e.position.z < 0) counts.goalsLeft++; else counts.goalsRight++; }
  }
  return counts;
};

function summarize(result, { seed, order, aTeam, kickoffTeam, lineups, tactics }) {
  return {
    seed, order, aTeam, kickoffTeam,
    score: result.score, hash: result.hash, ticks: result.ticks,
    rows: result.rows, lateral: lateralCounts(result.events),
    events: result.events,
    lineups: lineups.map(l => ({ name: l.name, formation: l.formation, hash: hashContent(l) })),
    tactics: tactics.map(t => ({ id: t.id, name: t.name, hash: hashContent(t) })),
  };
}

export function normalizeConfig(config = {}) {
  const mode = config.mode === 'zero' ? 'zero' : 'compare';
  const firstSeed = Number.isFinite(config.firstSeed) ? config.firstSeed : 1;
  const games = Math.max(1, Math.min(200, Math.round(config.games ?? 20)));
  const ticks = Math.max(600, Math.round(config.ticks ?? MATCH_TICKS));
  const kickoffAlternate = config.kickoffAlternate !== false;
  // `mirror` gives both sides the same squad so only the tactic differs; `cross` keeps the two real squads and confounds squad strength.
  const squad = config.squad === 'cross' ? 'cross' : 'mirror';
  const lineups = config.lineups ?? teams;
  const squadLineup = config.squadLineup ?? lineups[0];
  if (mode === 'zero') {
    const lineup = config.lineup ?? squadLineup;
    const tactic = config.tacticA ?? DEFAULT_TACTIC;
    return { mode, lineup, tacticA: tactic, tacticB: tactic, games, firstSeed, ticks, kickoffAlternate, swap: false, keepEvents: config.keepEvents !== false, squad: 'mirror', squadLineup: lineup, lineups: [lineup, lineup] };
  }
  return {
    mode, lineups, squad, squadLineup, tacticA: config.tacticA ?? DEFAULT_TACTIC, tacticB: config.tacticB ?? DEFAULT_TACTIC,
    games, firstSeed, ticks, kickoffAlternate, swap: config.swap !== false, keepEvents: config.keepEvents !== false,
  };
}

// Sides and tactics for one order of a config: 'A0' (A on team 0), 'B0' (A on team 1) or 'mirror' (zero hypothesis).
export function matchSetup(config, order) {
  const sides = config.squad === 'cross' ? config.lineups : [config.squadLineup, config.squadLineup];
  if (order === 'B0') return { lineups: config.squad === 'cross' ? [sides[1], sides[0]] : sides, tactics: [config.tacticB, config.tacticA], aTeam: 1 };
  if (order === 'mirror') return { lineups: [config.lineup, config.lineup], tactics: [config.tacticA, config.tacticA], aTeam: 0 };
  return { lineups: sides, tactics: [config.tacticA, config.tacticB], aTeam: 0 };
}

// Yields after every finished match so a page can run long batches without freezing.
export function* experimentSteps(rawConfig) {
  const config = normalizeConfig(rawConfig);
  const total = config.games * (config.mode === 'compare' && config.swap ? 2 : 1);
  const matches = [];
  let index = 0;
  const orders = config.mode === 'zero' ? ['mirror'] : config.swap ? ['A0', 'B0'] : ['A0'];
  for (let g = 0; g < config.games; g++) {
    const seed = seedFor(config.firstSeed, g), kickoffTeam = config.kickoffAlternate ? g % 2 : 0;
    for (const order of orders) {
      const setup = matchSetup(config, order);
      const result = runMatch({ lineups: setup.lineups, tactics: setup.tactics, seed, kickoffTeam, ticks: config.ticks, keepEvents: config.keepEvents });
      matches.push(summarize(result, { seed, order, aTeam: setup.aTeam, kickoffTeam, lineups: setup.lineups, tactics: setup.tactics }));
      yield { index: ++index, total, matches };
    }
  }
  return { config, matches, report: buildReport(config, matches) };
}

export function runExperiment(rawConfig) {
  const steps = experimentSteps(rawConfig);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);
const sd = (list) => { if (list.length < 2) return 0; const m = mean(list); return Math.sqrt(list.reduce((a, b) => a + (b - m) ** 2, 0) / (list.length - 1)); };
const round = (v, d = 3) => Number(v.toFixed(d));

// Distribution summary for one metric, always from the A side of each match.
function metricSummary(matches, key) {
  const a = matches.map(m => m.rows[key][m.aTeam]), b = matches.map(m => m.rows[key][1 - m.aTeam]);
  const deltas = a.map((v, i) => v - b[i]);
  return {
    a: round(mean(a)), b: round(mean(b)), delta: round(mean(deltas)),
    sd: round(sd(deltas)), min: round(Math.min(...deltas)), max: round(Math.max(...deltas)),
    aBetter: deltas.filter(d => d > 0).length, bBetter: deltas.filter(d => d < 0).length, level: deltas.filter(d => d === 0).length,
  };
}

export function buildReport(config, matches) {
  const metrics = {};
  for (const key of METRICS) metrics[key] = metricSummary(matches, key);
  const goalsA = matches.map(m => m.score[m.aTeam]), goalsB = matches.map(m => m.score[1 - m.aTeam]);
  const wdl = { a: 0, draw: 0, b: 0 };
  matches.forEach((m, i) => { if (goalsA[i] > goalsB[i]) wdl.a++; else if (goalsA[i] < goalsB[i]) wdl.b++; else wdl.draw++; });
  const lateral = matches.reduce((acc, m) => ({ shotsLeft: acc.shotsLeft + m.lateral.shotsLeft, shotsRight: acc.shotsRight + m.lateral.shotsRight, goalsLeft: acc.goalsLeft + m.lateral.goalsLeft, goalsRight: acc.goalsRight + m.lateral.goalsRight }), { shotsLeft: 0, shotsRight: 0, goalsLeft: 0, goalsRight: 0 });
  return {
    matches: matches.length,
    seeds: [...new Set(matches.map(m => m.seed))],
    tickRate: TICK_RATE,
    ticks: config.ticks,
    wdl,
    goalsFor: round(mean(goalsA), 2), goalsAgainst: round(mean(goalsB), 2),
    goalDifference: round(mean(goalsA.map((v, i) => v - goalsB[i])), 2),
    goalDifferenceSd: round(sd(goalsA.map((v, i) => v - goalsB[i])), 2),
    metrics,
    lateral,
    lateralBias: round((lateral.shotsLeft - lateral.shotsRight) / Math.max(1, lateral.shotsLeft + lateral.shotsRight), 3),
  };
}

// Zero-hypothesis statistics from already simulated matches (pure, shared by the CLI helper and the lab page).
export function zeroHypothesisSummary(matches, report) {
  const byKickoff = [0, 1].map(k => {
    const subset = matches.filter(m => m.kickoffTeam === k);
    if (!subset.length) return null;
    const goals0 = mean(subset.map(m => m.score[0])), goals1 = mean(subset.map(m => m.score[1]));
    return { kickoffTeam: k, matches: subset.length, goalsTeam0: round(goals0, 2), goalsTeam1: round(goals1, 2), difference: round(goals0 - goals1, 2) };
  }).filter(Boolean);
  const differences = matches.map(m => m.score[0] - m.score[1]);
  return {
    team0Wins: report.wdl.a, team1Wins: report.wdl.b, draws: report.wdl.draw,
    sideDifference: round(mean(differences), 3), sideDifferenceSd: round(sd(differences), 3),
    sideDifferenceRange: [Math.min(...differences), Math.max(...differences)],
    standardError: round(sd(differences) / Math.sqrt(Math.max(1, differences.length)), 3),
    byKickoff,
    lateralBias: report.lateralBias,
  };
}

// Zero hypothesis: identical lineups and tactics on both sides. Any stable side advantage is an engine bias, not a tactic effect.
export function runZeroHypothesis(options = {}) {
  const experiment = runExperiment({ mode: 'zero', ...options });
  return { ...experiment, zeroHypothesis: zeroHypothesisSummary(experiment.matches, experiment.report) };
}

// Single-variable comparison: A and B differ in exactly one setting; the same seeds run in both side orders.
export function runComparison(options = {}) {
  const experiment = runExperiment({ mode: 'compare', ...options });
  const { matches, report } = experiment;
  const bySeed = new Map();
  for (const m of matches) {
    const entry = bySeed.get(m.seed) ?? { seed: m.seed, orders: [] };
    entry.orders.push({ order: m.order, aTeam: m.aTeam, score: m.score, hash: m.hash });
    bySeed.set(m.seed, entry);
  }
  return { ...experiment, paired: [...bySeed.values()] };
}

// A scenario pack names teams by roster name and may reference a tactic by id (`{ "$ref": "default" }`) or inline one.
export function resolveScenarioTactic(source, tacticsById = {}) {
  if (!source) return DEFAULT_TACTIC;
  if (source.$ref) {
    const tactic = tacticsById[source.$ref];
    if (!tactic) throw new Error(`场景引用了未知战术 ${source.$ref}`);
    return tactic;
  }
  return source;
}

export function experimentFromScenario(scenario, tacticsById = {}, overrides = {}) {
  const lineups = (scenario.teams ?? []).map(name => {
    const lineup = teams.find(t => t.name === name);
    if (!lineup) throw new Error(`场景引用了未知球队 ${name}`);
    return lineup;
  });
  const challenge = { ...(scenario.challenge ?? {}), ...overrides };
  return normalizeConfig({
    mode: 'compare',
    lineups: lineups.length === 2 ? lineups : teams,
    squadLineup: lineups[0] ?? teams[0],
    tacticA: resolveScenarioTactic(scenario.baselineTactic, tacticsById),
    tacticB: resolveScenarioTactic(scenario.variantTactic, tacticsById),
    ...challenge,
  });
}

export function describeExperiment(config) {
  const a = describeTactic(config.tacticA), b = describeTactic(config.tacticB);
  const sides = config.squad === 'cross' ? config.lineups : [config.squadLineup, config.squadLineup];
  return {
    mode: config.mode, games: config.games, firstSeed: config.firstSeed, ticks: config.ticks, tickRate: TICK_RATE,
    swap: !!config.swap, kickoffAlternate: !!config.kickoffAlternate,
    squad: config.squad, lineups: sides.map(l => ({ name: l.name, formation: l.formation, hash: hashContent(l) })),
    tacticA: { id: config.tacticA.id, name: config.tacticA.name, hash: hashContent(config.tacticA), summary: a.ok ? a.summary : a.errors.join('；') },
    tacticB: { id: config.tacticB.id, name: config.tacticB.name, hash: hashContent(config.tacticB), summary: b.ok ? b.summary : b.errors.join('；') },
  };
}
