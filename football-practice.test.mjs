import test from 'node:test';
import assert from 'node:assert/strict';
import { createPractice, landingPoint } from './football-practice.mjs';

test('practice launches a playable forward with a defending keeper and all 22 players',()=>{
  for(const kind of ['pass','shoot']){
    const m=createPractice(kind),p=m.players[m.selected];
    assert.equal(m.players.length,22);assert.equal(m.ball.owner,p.id);
    assert.equal(p.team,0);assert.ok(m.players[11].x>p.x);
    const score=[...m.score];m.action(kind==='pass'?'lob':'shot',.5,{x:1,z:0});
    assert.equal(m.ball.owner,null);assert.deepEqual(m.score,score);
  }
});
test('landing marker matches actual airborne motion and hides for held or grounded ball',()=>{
  const m=createPractice('pass');assert.equal(landingPoint(m.ball),null);m.action('lob',.8,{x:1,z:0});
  const b={...m.ball};b.y=2;b.vy=8;const point=landingPoint(b);assert.ok(point);
  for(let i=0;i<360;i++){b.x+=b.vx/60;b.z+=b.vz/60;b.y+=b.vy/60;b.vy-=9.81/60;b.vx*=Math.exp(-.07/60);b.vz*=Math.exp(-.07/60);if(b.y<=.23)break;}
  assert.ok(Math.hypot(point.x-b.x,point.z-b.z)<.01);
});
test('pass drill receives short, high and through balls without manual movement',()=>{
  for(const type of ['pass','lob','through']){
    const m=createPractice('pass');m.action(type,.5,{x:1,z:0});const target=m.passTarget.playerId;
    for(let i=0;i<300&&m.ball.owner===null;i++)m.update(1/60);
    assert.equal(m.ball.owner,target,`${type} should reach its receiver`);
  }
});
