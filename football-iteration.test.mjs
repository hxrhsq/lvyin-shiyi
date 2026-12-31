import test from 'node:test';
import assert from 'node:assert/strict';
import {Match} from './football-sim.mjs';

function passingDrill(type) {
  const match=new Match(),passer=match.players[9],receiver=match.players[10];
  for(const p of match.players){p.x=-40;p.z=30;p.think=10;}
  Object.assign(passer,{x:0,z:0,dx:1,dz:0});
  Object.assign(receiver,{x:20,z:0});
  match.ball.owner=passer.id;
  match.action(type,.5,{x:1,z:0});
  return {match,passer,receiver};
}

for(const type of ['pass','through','lob']) {
  test(`${type}: unattended selected receiver collects the pass without the passer chasing it`,()=>{
    const {match,receiver}=passingDrill(type);
    assert.equal(match.passTarget.playerId,receiver.id);
    for(let i=0;i<360&&match.ball.owner===null;i++)match.update(1/60);
    assert.equal(match.ball.owner,receiver.id);
    assert.equal(match.passTarget,null);
    assert.match(match.message,/接球/);
    if(type==='through')assert.ok(receiver.x>25,'through receiver should run into the space ahead');
  });
}

test('direction input overrides automatic receiving movement',()=>{
  const {match,receiver}=passingDrill('lob');
  const before=receiver.x;
  match.update(1/60,{x:1});
  assert.ok(receiver.x>before);
  match.deadBall('界外球',1,0,32.5);
  assert.equal(match.passTarget,null);
});

test('manual defensive switch is preserved through automatic selection ticks',()=>{
  const match=new Match(),opponent=match.players[20];
  Object.assign(opponent,{x:40,z:20,think:10});
  Object.assign(match.ball,{owner:opponent.id,x:40,z:20,lock:10});
  match.selected=match.nearest(0).id;
  const closest=match.selected;
  match.switchPlayer();
  const chosen=match.selected;
  assert.notEqual(chosen,closest);
  match.cooldown=0;
  for(let i=0;i<90;i++)match.update(1/60);
  assert.equal(match.selected,chosen);
  assert.ok(match.selectionLock>0);
});

test('keeper cannot use elevated catch reach outside the own penalty area',()=>{
  const match=new Match(),keeper=match.players[11];
  Object.assign(keeper,{x:20,z:0,think:10});
  Object.assign(match.ball,{owner:null,x:20,z:0,y:2.2,vx:0,vz:0,vy:0,lock:0});
  match.update(1/60);
  assert.equal(match.ball.owner,null);
  keeper.x=36.2;match.ball.x=35.8;
  assert.equal(match.canUseHands(keeper),false,'the ball must also be inside the area');
  match.ball.x=36.2;
  assert.equal(match.canUseHands(keeper),true);
});

test('keeper holds the goalmouth for a distant attacker and anticipates a shot',()=>{
  const match=new Match(),keeper=match.players[11],striker=match.players[9];
  Object.assign(striker,{x:38,z:10});
  Object.assign(match.ball,{owner:striker.id,x:38,z:10});
  const stance=match.keeperTarget(keeper);
  assert.ok(stance.x>47,'entering the box should not pull the keeper to the attacker');
  Object.assign(match.ball,{owner:null,x:37,z:4,vx:30,vz:-5});
  const projected=match.keeperTarget(keeper);
  assert.ok(projected.z<stance.z,'the keeper should move toward the projected shot path');
});

test('keeper distributes to a free fullback instead of repeating a marked central outlet',()=>{
  const match=new Match({autoPlay:true});
  for(const p of match.players){p.x=-40;p.z=30;p.think=10;}
  const keeper=match.players[11],midfielder=match.players[16],fullback=match.players[12],marker=match.players[10];
  Object.assign(keeper,{x:49,z:0,think:0});
  Object.assign(midfielder,{x:30,z:0});
  Object.assign(fullback,{x:30,z:24});
  Object.assign(marker,{x:30,z:1});
  Object.assign(match.ball,{owner:keeper.id,x:49,z:0,y:1.15,mode:'hands'});
  assert.equal(match.aiPass(keeper).player.id,fullback.id);
  match.update(1/60);
  assert.equal(match.passTarget.playerId,fullback.id);
  assert.equal(match.passTarget.type,'pass','an open, nearby outlet should receive a quick pass');
  assert.ok(match.ball.vx<0&&match.ball.vz>0);
});

test('AI exhibition finishes with both teams building attacks across several seeds',()=>{
  for(const seed of [1,42,97,12345]){
    const match=new Match({autoPlay:true});match.seed=seed;
    for(let i=0;i<21601;i++)match.update(1/60);
    assert.equal(match.done,true);
    assert.ok(match.stats.shots.every(n=>n>0),`both teams must shoot for seed ${seed}`);
    assert.ok(match.stats.passes.every(n=>n>0));
    for(const p of match.players)assert.ok(Number.isFinite(p.x)&&Number.isFinite(p.z));
  }
});

test('defensive switch cycles through nearby outfielders instead of alternating only two',()=>{
  const match=new Match();match.ball.owner=20;match.selected=match.nearest(0).id;
  const selected=new Set([match.selected]);
  for(let i=0;i<3;i++){match.switchPlayer();selected.add(match.selected);}
  assert.equal(selected.size,4);
});

test('completed passes and possession are recorded separately for both teams',()=>{
  const {match,receiver}=passingDrill('pass');
  for(let i=0;i<360&&match.ball.owner===null;i++)match.update(1/60);
  assert.equal(match.ball.owner,receiver.id);
  for(let i=0;i<30;i++)match.update(1/60);
  assert.equal(match.stats.completedPasses[0],1);
  assert.equal(match.stats.completedPasses[1],0);
  assert.ok(match.stats.possession[0]>0);
  assert.equal(match.stats.possession[1],0);
});

test('exactly overlapping players separate and remain inside the pitch',()=>{
  const match=new Match(),a=match.players[1],b=match.players[2];
  Object.assign(a,{x:10,z:0});Object.assign(b,{x:10,z:0});
  match.step();
  assert.ok(Math.hypot(a.x-b.x,a.z-b.z)>=.84);
  Object.assign(a,{x:52,z:33.5});Object.assign(b,{x:52,z:33.5});match.step();
  assert.ok(Math.hypot(a.x-b.x,a.z-b.z)>0);
  for(const p of [a,b]){assert.ok(Math.abs(p.x)<=52);assert.ok(Math.abs(p.z)<=33.5);}
});

test('shot spread produces both on-target attempts and genuine misses',()=>{
  const match=new Match(),striker=match.players[9];striker.x=22;striker.z=0;
  let onTarget=0,offTarget=0;
  for(let i=0;i<24;i++){
    match.ball.owner=striker.id;match.selected=striker.id;match.restart=null;
    match.action('shot',.65,{x:1,z:i%2?1:-1},striker);
    const ball=match.ball,t=(52.5-ball.x)/ball.vx,goalZ=ball.z+ball.vz*t;
    if(Math.abs(goalZ)<3.66)onTarget++;else offTarget++;
  }
  assert.ok(onTarget>0);assert.ok(offTarget>0);
});
