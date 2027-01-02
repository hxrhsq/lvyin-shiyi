// Player controls: turns key presses into kernel actions, with short tick-based buffering.
// No DOM and no clock of its own, so the same timing can be tested without a browser.
// Every action leaves through the runner and is therefore part of the exact-replay record.
import { clamp } from './football-sim.mjs';

export const KICK_BUFFER_TICKS = 45; // a kick pressed next to a loose ball waits 0.75 s; one pressed during a pass waits until the pass arrives or is lost
// A tackle pressed slightly too early waits about 0.03 s for the range. Keep this short: it decides how hard defending is.
// Scripted defender pressing 0.4 m early on average, 8 matches: 0 ticks concede 14, 2 ticks 11, 6 ticks 0.
export const TACKLE_BUFFER_TICKS = 2;
// D is both tackle and shot. A short press this soon after winning the ball was meant as a tackle and is ignored;
// holding D past the window still charges a shot, counted from the moment it was pressed.
export const WON_BALL_TICKS = 21;
export const FULL_CHARGE_MS = 900;
const LOOSE_BALL_RANGE = 6;
const KICKS = { KeyS: 'pass', KeyW: 'through' };
const CHARGED = { KeyD: 'shot', KeyA: 'lob' };

export const chargePower = (charge, now) => clamp((now - charge.at) / FULL_CHARGE_MS, .15, 1);

export function createControls(runner, { tackleBuffer = TACKLE_BUFFER_TICKS } = {}) {
  const m = runner.match;
  let charge = null, queued = null, notices = [];
  let lastTeam = m.players[m.ball.owner]?.team ?? null, wonAt = -Infinity;
  const follow = () => {
    const team = m.players[m.ball.owner]?.team;
    if (team === undefined) return;
    if (team === 0 && lastTeam === 1) wonAt = m.tick;
    lastTeam = team;
  };
  // The ball was red a moment ago, or is loose after a red touch.
  const contested = () => m.tick < wonAt + WON_BALL_TICKS || (m.ball.owner === null && lastTeam === 1);

  const owns = (id) => m.ball.owner === id;
  // The selected player is about to get the ball: the target of a team-mate's pass, or close to a loose ball.
  const expecting = (id) => {
    const b = m.ball, p = m.players[id];
    if (b.owner !== null || m.restart || id !== m.selected) return false;
    if (m.passTarget) return m.passTarget.playerId === id;
    return Math.hypot(p.x - b.x, p.z - b.z) < LOOSE_BALL_RANGE;
  };
  const kick = (type, power, aim) => {
    const player = m.selected;
    if (owns(player)) { queued = null; runner.action(type, power, aim); notices.push({ type: 'kick', kind: type, power, player }); }
    else if (expecting(player)) queued = { kind: 'kick', type, power, aim: { ...aim }, player, until: m.tick + KICK_BUFFER_TICKS };
  };
  const tackle = () => {
    const before = m.stats.tackles[0], player = m.selected;
    queued = null; runner.action('shot');
    notices.push({ type: m.stats.tackles[0] > before ? 'tackle-won' : 'tackle-missed', player });
  };

  return {
    press(code, now, aim) {
      follow();
      const player = m.selected;
      if (code === 'KeyQ') { queued = null; charge = null; runner.switchPlayer(); }
      else if (KICKS[code]) kick(KICKS[code], .4, aim);
      else if (CHARGED[code] && (owns(player) || expecting(player))) charge = { type: CHARGED[code], code, at: now, player };
      else if (code === 'KeyD' && m.players[m.ball.owner]?.team === 1) {
        if (m.canTackle(m.players[player])) tackle();
        else queued = { kind: 'tackle', player, until: m.tick + tackleBuffer };
      }
    },
    release(code, now, aim) {
      if (charge?.code !== code) return;
      follow();
      if (charge.type === 'shot' && contested()) { charge = null; return; }
      const { type, player } = charge, power = chargePower(charge, now);
      charge = null;
      if (player === m.selected) kick(type, power, aim);
    },
    // Call once before every kernel step, with the direction held right now.
    tick(aim = {}) {
      follow();
      if (charge && !(charge.player === m.selected && (owns(charge.player) || expecting(charge.player)))) charge = null;
      if (!queued) return;
      if (queued.player !== m.selected) { queued = null; return; }
      if (queued.kind === 'tackle') {
        if (m.players[m.ball.owner]?.team !== 1) queued = null;
        // A tackle that never gets into range still costs the usual recovery time, so mashing D is not free.
        else if (m.canTackle(m.players[queued.player]) || m.tick >= queued.until) tackle();
      } else if (owns(queued.player)) kick(queued.type, queued.power, aim.x || aim.z ? aim : queued.aim);
      else if (!expecting(queued.player) || (!m.passTarget && m.tick >= queued.until)) queued = null;
    },
    // While a first-time kick is prepared during a pass, the held direction aims it. Passing it on as movement
    // would make the receiver run away from the ball, so he keeps meeting the ball instead.
    movement(input) { return (charge || queued?.kind === 'kick') && m.passTarget && expecting(m.selected) ? { x: 0, z: 0, sprint: false } : input; },
    reset() { charge = null; queued = null; notices = []; },
    takeNotices() { const list = notices; notices = []; return list; },
    get charge() { return charge; },
    get queued() { return queued; },
  };
}
