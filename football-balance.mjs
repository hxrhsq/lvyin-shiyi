// 快速调参工具：`node football-balance.mjs [局数=8] [起始种子=1] [--a 战术.json] [--b 战术.json]`
// 固定步长 60 tick/秒，全部统计来自结构化事件，不再识别界面提示语。
import { readFileSync } from 'node:fs';
import { createRunner } from './football-runner.mjs';
import { seedFor } from './football-lab.mjs';
import { DEFAULT_TACTIC } from './football-tactics.mjs';
import { teams } from './football-roster.mjs';

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : null; };
const tacticA = flag('--a'), tacticB = flag('--b');
const games = Number(args[0] ?? 8), firstSeed = Number(args[1] ?? 1);
const load = (file) => (file ? JSON.parse(readFileSync(file, 'utf8')) : DEFAULT_TACTIC);
const tactics = [load(tacticA), load(tacticB)];

const COUNTERS = ['goals', 'shots', 'onTarget', 'passAttempts', 'passCompleted', 'forwardPasses', 'tackles', 'interceptions', 'regains', 'highRegains', 'goalsWide', 'goalsCentral', 'goalsCounter', 'rebounds', 'offTarget', 'blocked'];
const totals = Object.fromEntries(COUNTERS.map(k => [k, [0, 0]]));
const outcome = { goal: 0, saved: 0, caught: 0, off_target: 0, blocked: 0, recovered: 0, expired: 0 };
const funnel = [[0, 0], [0, 0], [0, 0]];
const possession = [0, 0];
let wins = [0, 0, 0], shotDistanceSum = [0, 0], shotQualitySum = [0, 0], events = 0, ticks = 0;

for (let g = 0; g < games; g++) {
  const runner = createRunner({ seed: seedFor(firstSeed, g), autoPlay: true, mode: 'ai', kickoffTeam: g % 2, lineups: teams, tactics });
  runner.advance(21600);
  const result = runner.result(), stats = result.stats;
  for (const key of COUNTERS) for (const t of [0, 1]) totals[key][t] += stats[key][t];
  for (const e of result.events) if (e.type === 'shot_result') outcome[e.outcome]++;
  for (let d = 0; d < 3; d++) for (const t of [0, 1]) funnel[d][t] += stats.zoneEntries[d][t];
  possession[0] += stats.possession[0]; possession[1] += stats.possession[1];
  shotDistanceSum[0] += stats.shotDistanceSum[0]; shotDistanceSum[1] += stats.shotDistanceSum[1];
  shotQualitySum[0] += stats.shotQualitySum[0]; shotQualitySum[1] += stats.shotQualitySum[1];
  events += result.events.length; ticks += result.ticks;
  wins[result.score[0] > result.score[1] ? 0 : result.score[0] < result.score[1] ? 1 : 2]++;
}

const pct = (a, b) => (b ? (a / b * 100).toFixed(1) + '%' : '—');
const pair = (f) => `${f(0)}:${f(1)}`;
console.log(`${games} 局 · 起始种子 ${firstSeed} · ${ticks} tick · ${events} 事件`);
console.log(`比分 ${pair(t => totals.goals[t])} · 射门 ${pair(t => totals.shots[t])} · 射正 ${pair(t => totals.onTarget[t])} · 蓝胜${wins[0]} 红胜${wins[1]} 平${wins[2]} · 场均进球 ${((totals.goals[0] + totals.goals[1]) / games).toFixed(2)}`);
console.log(`射门结果（射手视角）: ${JSON.stringify(outcome)}`);
console.log(`进球转化率 ${pair(t => pct(totals.goals[t], totals.shots[t]))} · 射正率 ${pair(t => pct(totals.onTarget[t], totals.shots[t]))} · 平均射门距离 ${pair(t => (totals.shots[t] ? (shotDistanceSum[t] / totals.shots[t]).toFixed(1) : '—'))} 米 · 机会质量分 ${pair(t => (totals.shots[t] ? (shotQualitySum[t] / totals.shots[t]).toFixed(3) : '—'))}`);
console.log(`传球成功率 ${pair(t => pct(totals.passCompleted[t], totals.passAttempts[t]))} · 向前传球 ${pair(t => pct(totals.forwardPasses[t], totals.passAttempts[t]))} · 控球 ${pair(t => pct(possession[t], possession[0] + possession[1]))}`);
console.log(`夺回球权 ${pair(t => totals.regains[t])} · 前场夺回 ${pair(t => totals.highRegains[t])} · 抢断 ${pair(t => totals.tackles[t])} · 拦截 ${pair(t => totals.interceptions[t])}`);
console.log(`进球来源 边路 ${pair(t => totals.goalsWide[t])} 中路 ${pair(t => totals.goalsCentral[t])} 反击 ${pair(t => totals.goalsCounter[t])} · 补射 ${pair(t => totals.rebounds[t])}`);
console.log(`进入30m: ${funnel[0][0]}:${funnel[0][1]}  20m: ${funnel[1][0]}:${funnel[1][1]}  13m: ${funnel[2][0]}:${funnel[2][1]}`);
