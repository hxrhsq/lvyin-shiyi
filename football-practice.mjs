import { Match } from './football-sim.mjs';

export function createPractice(kind) {
  const match = new Match({ autoPlay: kind === 'watch' });
  match.practice = kind;
  if (kind === 'watch') return match;
  const striker = match.players[9];
  for (const p of match.players) {
    p.x = p.team ? -25 : -35;
    p.z = (p.id % 11 - 5) * 5;
    p.homeX = p.x;
    p.homeZ = p.z;
  }
  const keeper = match.players[11];
  Object.assign(keeper, { x: 49, z: 0, homeX: 49, homeZ: 0 });
  Object.assign(match.players[0], { x: -48, z: 0, homeX: -48, homeZ: 0 });
  Object.assign(striker, { x: kind === 'shoot' ? 37 : 0, z: kind === 'shoot' ? -8 : 0, dx: 1, dz: 0 });
  if (kind === 'pass') {
    Object.assign(match.players[7], { x: 22, z: 16, homeX: 22, homeZ: 16 });
    Object.assign(match.players[8], { x: 23, z: -16, homeX: 23, homeZ: -16 });
    Object.assign(match.players[10], { x: 20, z: 0, homeX: 20, homeZ: 0 });
  }
  Object.assign(match.ball, { x: striker.x + .85, z: striker.z, owner: striker.id, lock: .6 });
  match.selected = striker.id;
  match.say(kind === 'shoot' ? '射门练习 · 按住 D 蓄力，方向键选择角度' : '传球练习 · S 短传 / A 高球 / W 直塞');
  return match;
}

// Mirrors the airborne integrator to show the first ground contact, not a straight-line projection.
export function landingPoint(ball) {
  if (ball.owner !== null || ball.y < .8) return null;
  let { x, z, y, vx, vz, vy } = ball;
  for (let i = 0; i < 360; i++) {
    x += vx / 60; z += vz / 60; y += vy / 60;
    vy -= 9.81 / 60; vx *= Math.exp(-.07 / 60); vz *= Math.exp(-.07 / 60);
    if (y <= .23) return { x, z };
  }
  return null;
}
