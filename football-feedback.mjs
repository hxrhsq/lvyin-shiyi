// On-pitch feedback for the player: receive / switch / tackle pulses, pass and run lines, switch preview, ball in the net.
// Display only. It reads the match and never writes to it, so it cannot change a result or an exact replay.
const FLAT = -Math.PI / 2;
const NET_DEPTH = 2.2; // the net hangs 2.5 m behind the line; stop the ball just before it
const SLOW_SECONDS = .7, SLOW_SCALE = .35;

export function createFeedback(THREE, scene, nets, { reducedMotion = false } = {}) {
  const material = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false });
  const ring = (inner, outer, color, opacity) => { const o = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 36), material(color, opacity)); o.rotation.x = FLAT; o.visible = false; scene.add(o); return o; };
  const strip = (color, opacity) => { const o = new THREE.Mesh(new THREE.BoxGeometry(1, .01, .15), material(color, opacity)); o.visible = false; scene.add(o); return o; };
  const lay = (o, from, to, gap = 0) => {
    const dx = to.x - from.x, dz = to.z - from.z, d = Math.hypot(dx, dz);
    o.visible = d > gap * 2 + .5; if (!o.visible) return;
    o.position.set((from.x + to.x) / 2, .07, (from.z + to.z) / 2); o.rotation.y = -Math.atan2(dz, dx); o.scale.x = d - gap * 2;
  };
  const pulses = Array.from({ length: 6 }, () => ({ mesh: ring(.8, 1, '#ffffff', 0), age: 1, player: null }));
  const passLine = strip('#64e9ff', .45), runLine = strip('#bdff75', .6), runSpot = ring(.3, .5, '#bdff75', .9), preview = ring(.78, .88, '#ffffff', .55);
  const SAFE = new THREE.Color('#64e9ff'), RISK = new THREE.Color('#ff9a4d');
  let flight = null, netShake = null, sinceGoal = Infinity, nextPulse = 0;

  return {
    pulse(player, color) { const p = pulses[nextPulse++ % pulses.length]; p.age = 0; p.player = player; p.mesh.material.color.set(color); },
    // The kernel stops the ball on the line for the restart; the display lets it run on into the net.
    goal(ball, velocity) { const side = Math.sign(ball.x); flight = { x: ball.x, y: ball.y, z: ball.z, vx: side * Math.max(9, Math.abs(velocity.vx)), vy: velocity.vy, vz: velocity.vz, side, hit: false }; sinceGoal = 0; },
    // Slow motion only right after a goal, while the ball is dead and no input is waiting.
    timeScale() { return !reducedMotion && sinceGoal < SLOW_SECONDS ? SLOW_SCALE : 1; },
    ballPosition() { return flight; },
    reset() { flight = null; netShake = null; sinceGoal = Infinity; for (const p of pulses) { p.age = 1; p.mesh.visible = false; } for (const net of Object.values(nets)) net.scale.x = 1; this.hideGuides(); },
    hideGuides() { passLine.visible = runLine.visible = runSpot.visible = preview.visible = false; },
    guides(match, { receiver = null, showPass = false } = {}) {
      this.hideGuides();
      const b = match.ball, owner = match.players[b.owner], controlled = match.players[match.selected];
      if (showPass && receiver) { passLine.material.color.copy(match.passAtRisk(controlled, receiver) ? RISK : SAFE); lay(passLine, controlled, receiver, 1); }
      const target = match.passTarget;
      if (b.owner === null && target?.team === 0) {
        const runner = match.players[target.playerId], spot = match.receiveTarget(runner);
        if (spot) { lay(runLine, runner, spot, .5); runSpot.visible = runLine.visible; runSpot.position.set(spot.x, .08, spot.z); }
      } else if (owner?.team === 1 && !match.restart) {
        const next = match.switchCandidate();
        if (next) { preview.visible = true; preview.position.set(next.x, .08, next.z); }
      }
    },
    update(dt, match) {
      const slowed = dt * this.timeScale(); sinceGoal += dt;
      for (const p of pulses) {
        p.age += dt / .45; p.mesh.visible = p.age < 1; if (!p.mesh.visible) continue;
        p.mesh.position.set(p.player.x, .1, p.player.z); p.mesh.scale.setScalar(1 + p.age * 1.6); p.mesh.material.opacity = .9 * (1 - p.age);
      }
      if (flight) {
        const f = flight; if (!match.restart) { flight = null; }
        else {
          f.vy -= 9.81 * slowed; f.x += f.vx * slowed; f.y += f.vy * slowed; f.z += f.vz * slowed;
          if (!f.hit && Math.abs(f.x) > 52.5 + NET_DEPTH) { f.hit = true; f.x = f.side * (52.5 + NET_DEPTH); f.vx *= -.08; f.vz *= .25; f.vy *= .3; netShake = { net: nets[f.side], age: 0 }; }
          if (Math.abs(f.z) > 3.4) { f.z = Math.sign(f.z) * 3.4; f.vz = 0; }
          if (f.y < .23) { f.y = .23; f.vy = Math.abs(f.vy) > 1 ? -f.vy * .4 : 0; const drag = Math.exp(-3 * slowed); f.vx *= drag; f.vz *= drag; }
        }
      }
      if (netShake) { netShake.age += slowed; const a = netShake.age; netShake.net.scale.x = a > 1.2 ? 1 : 1 + .24 * Math.exp(-a * 3.5) * Math.cos(a * 20); if (a > 1.2) netShake = null; }
    },
  };
}
