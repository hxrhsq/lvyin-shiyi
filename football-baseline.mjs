// Fixed-seed baseline for the match kernel: `node football-baseline.mjs [--verify]`
// Records (or re-checks) final kernel state hashes at 60 ticks per second so that
// step changes, record keeping and tactic extraction can be separated from behaviour changes.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import * as kernel from './football-sim.mjs';
import { coreStateHash } from './football-events.mjs';

const { Match } = kernel;
const RATE = kernel.TICK_RATE ?? 60; // the pre-record kernel did not export a tick rate yet
const KERNEL = kernel.KERNEL_VERSION ?? 'pre-refactor';

const here = dirname(fileURLToPath(import.meta.url));
const file = join(here, 'football-baseline.json');

export const BASELINE_RUNS = [
  ...[1, 42, 97, 12345, 2024, 31337].map(seed => ({ label: 'ai-full', seed, autoPlay: true, ticks: 21600, script: null })),
  { label: 'player-noinput', seed: 1, autoPlay: false, ticks: 21600, script: null },
  { label: 'player-scripted', seed: 7, autoPlay: false, ticks: 1800, script: [
    { tick: 0, input: { x: 1, z: 0, sprint: true } },
    { tick: 240, input: { x: 1, z: -1, sprint: false } },
    { tick: 600, input: { x: 0, z: 0, sprint: false } },
    { tick: 900, input: { x: 1, z: 1, sprint: true } },
  ] },
];

export function inputAt(script, tick) {
  if (!script) return {};
  let current = {};
  for (const step of script) { if (step.tick > tick) break; current = step.input; }
  return current;
}

// Runs one baseline case against whatever kernel is currently on disk.
export function runBaselineCase(run) {
  const match = new Match({ autoPlay: run.autoPlay, seed: run.seed });
  match.seed = run.seed;
  for (let tick = 0; tick < run.ticks && !match.done; tick++) match.update(1 / RATE, inputAt(run.script, tick));
  return { label: run.label, seed: run.seed, autoPlay: run.autoPlay, ticks: match.tick ?? Math.round(match.time * RATE), score: [...match.score], hash: coreStateHash(match), stats: JSON.parse(JSON.stringify(match.stats)) };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const verify = process.argv.includes('--verify');
  const current = BASELINE_RUNS.map(runBaselineCase);
  if (verify) {
    if (!existsSync(file)) { console.error('缺少基准文件，请先不带参数运行一次'); process.exit(1); }
    const saved = JSON.parse(readFileSync(file, 'utf8'));
    let failed = 0;
    for (const run of current) {
      const before = saved.runs.find(r => r.label === run.label && r.seed === run.seed);
      const same = before && before.hash === run.hash && JSON.stringify(before.score) === JSON.stringify(run.score);
      if (!same) failed++;
      console.log(`${same ? '一致' : '不一致'}  ${run.label} seed=${run.seed}  ${before?.score?.join(':') ?? '-'} -> ${run.score.join(':')}  ${before?.hash ?? '-'} -> ${run.hash}`);
    }
    console.log(failed ? `基准校验失败：${failed} 项不一致` : `基准校验通过：${current.length} 项与记录一致`);
    process.exit(failed ? 1 : 0);
  }
  writeFileSync(file, JSON.stringify({ note: '固定种子、60 tick/秒的最终内核状态哈希；界面提示语不参与哈希', kernelVersion: KERNEL, tickRate: RATE, runs: current }, null, 2) + '\n');
  for (const run of current) console.log(`${run.label} seed=${run.seed}  ${run.score.join(':')}  ${run.hash}`);
  console.log('已写入 ' + file);
}
