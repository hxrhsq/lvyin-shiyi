import {createPractice,landingPoint} from './football-practice.mjs';
import {teams,overall,ratingLabels} from './football-roster.mjs';
import * as THREE from 'three';
import {Match,clamp} from './football-sim.mjs';
import {createRunner,snapshotAt,snapshotPlayer,replayExact} from './football-runner.mjs';
import {createControls,chargePower} from './football-controls.mjs';
import {createFeedback} from './football-feedback.mjs';
import {experimentSteps,describeExperiment,experimentFromScenario,matchSetup,normalizeConfig,runMatch,zeroHypothesisSummary,METRICS,METRIC_LABELS} from './football-lab.mjs';
import {DEFAULT_TACTIC,validateTactic,describeTactic} from './football-tactics.mjs';
import {computeStats,metricRows,passChainForShot,matchClock,tacticPeriods} from './football-events.mjs';
import {analyzeMatch} from './football-ai.mjs';
const $=id=>document.getElementById(id),canvas=$('game');
const renderer=new THREE.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'});renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFShadowMap;renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;
const scene=new THREE.Scene();scene.background=new THREE.Color('#799ea6');scene.fog=new THREE.Fog('#799ea6',130,250);
const camera=new THREE.PerspectiveCamera(43,innerWidth/innerHeight,.1,400);camera.position.set(0,66,62);
scene.add(new THREE.HemisphereLight(0xd5edff,0x384d27,2));const sun=new THREE.DirectionalLight(0xfff4d8,3);sun.position.set(-25,70,25);sun.castShadow=true;sun.shadow.mapSize.set(1024,1024);Object.assign(sun.shadow.camera,{left:-70,right:70,top:65,bottom:-65,near:1,far:160});sun.shadow.bias=-.0004;scene.add(sun);
const mat=(color,opts={})=>new THREE.MeshStandardMaterial({color,roughness:.85,...opts});
const white=mat('#e8f4df'),dark=mat('#112938'),blue=mat('#208bea'),red=mat('#e74757'),skin=mat('#ddad81'),black=mat('#16212a'),yellow=mat('#efd444');
const geometryCache=new Map();
function box(w,h,d,m,x=0,y=0,z=0,parent=scene){const key=`${w}/${h}/${d}`;if(!geometryCache.has(key))geometryCache.set(key,new THREE.BoxGeometry(w,h,d));const o=new THREE.Mesh(geometryCache.get(key),m);o.position.set(x,y,z);o.castShadow=parent!==scene;o.receiveShadow=true;parent.add(o);return o;}
function line(points,color=0xe7efdf,parent=scene){const g=new THREE.BufferGeometry().setFromPoints(points.map(([x,z,y=.035])=>new THREE.Vector3(x,y,z)));const o=new THREE.Line(g,new THREE.LineBasicMaterial({color}));parent.add(o);return o;}
function rect(x1,z1,x2,z2){line([[x1,z1],[x2,z1],[x2,z2],[x1,z2],[x1,z1]]);}
function circle(x,z,r,start=0,end=Math.PI*2){line(Array.from({length:97},(_,i)=>[x+Math.cos(start+(end-start)*i/96)*r,z+Math.sin(start+(end-start)*i/96)*r]));}
box(150,.3,106,mat('#224d38'),0,-.3,0);const grassCanvas=document.createElement('canvas');grassCanvas.width=grassCanvas.height=128;const grassContext=grassCanvas.getContext('2d'),grassPixels=grassContext.createImageData(128,128);for(let i=0;i<grassPixels.data.length;i+=4){const v=205+Math.random()*50;grassPixels.data[i]=v;grassPixels.data[i+1]=v;grassPixels.data[i+2]=v;grassPixels.data[i+3]=255;}grassContext.putImageData(grassPixels,0,0);const grassTexture=new THREE.CanvasTexture(grassCanvas);grassTexture.wrapS=grassTexture.wrapT=THREE.RepeatWrapping;grassTexture.repeat.set(1,10);grassTexture.colorSpace=THREE.SRGBColorSpace;grassTexture.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy());const grass=[mat('#327941',{map:grassTexture}),mat('#378347',{map:grassTexture})];for(let i=0;i<20;i++)box(5.25,.05,68,grass[i%2],-52.5+2.625+i*5.25,-.02,0);
rect(-52.5,-34,52.5,34);line([[0,-34],[0,34]]);circle(0,0,9.15);circle(0,0,.15);
const nets={};for(const s of [-1,1]){const net=nets[s]=new THREE.Group();net.position.x=s*52.5;scene.add(net);rect(s*52.5,-20.16,s*36,20.16);rect(s*52.5,-9.16,s*47,9.16);circle(s*41.5,0,.16);circle(s*41.5,0,9.15,s===1?Math.PI*.71:-Math.PI*.29,s===1?Math.PI*1.29:Math.PI*.29);
 const pole=mat('#f4f4ed');for(const z of [-3.66,3.66]){box(.14,2.44,.14,pole,s*52.5,1.22,z);box(2.5,.1,.1,pole,s*53.75,.06,z);}box(.14,.14,7.46,pole,s*52.5,2.44,0);for(let z=-3.66;z<=3.67;z+=.36)line([[0,z,2.44],[s*2.5,z,1.9],[s*2.5,z,.03]],0xb0c3c1,net);for(let y=.1;y<2;y+=.3)line([[s*2.5,-3.66,y],[s*2.5,3.66,y]],0xb0c3c1,net);for(const z of [-3.66,3.66])for(let y=.3;y<2.4;y+=.3)line([[0,z,y],[s*2.5,z,y*.78]],0xb0c3c1,net);
 for(const z of [-34,34]){box(.06,1.6,.06,pole,s*52.5,.8,z);box(.6,.4,.03,yellow,s*52.5+.3,1.4,z);}}
// Stadium terraces and batched spectators keep the entire ground inexpensive to render.
for(const z of [-1,1])for(let row=0;row<5;row++)box(134,1.4,3.3,mat(row%2?'#314f60':'#28424e'),0,row*1.4+.5,z*(42+row*3.3));
for(const x of [-1,1])for(let row=0;row<4;row++)box(3.3,1.4,80,mat(row%2?'#314f60':'#28424e'),x*(62+row*3.3),row*1.4+.5,0);
const crowd=new THREE.InstancedMesh(new THREE.BoxGeometry(.45,.72,.45),mat('#dddddd'),1800);let ci=0;const dummy=new THREE.Object3D();for(const z of [-1,1])for(let row=0;row<5;row++)for(let j=0;j<130;j++){dummy.position.set(-64+j,row*1.4+1.5,z*(42+row*3.3));dummy.updateMatrix();crowd.setMatrixAt(ci,dummy.matrix);crowd.setColorAt(ci++,new THREE.Color(['#d7d5b8','#2c86bb','#172d41','#cd5661','#90adb0'][Math.floor(Math.random()*5)]));}crowd.count=ci;scene.add(crowd);
function ad(text,x,z,rotation=0){const c=document.createElement('canvas');c.width=1024;c.height=96;const ctx=c.getContext('2d');ctx.fillStyle='#122f3b';ctx.fillRect(0,0,1024,96);ctx.fillStyle='#bcff76';ctx.font='bold 40px Arial';ctx.textAlign='center';ctx.fillText(text,512,62);const tex=new THREE.CanvasTexture(c);tex.colorSpace=THREE.SRGBColorSpace;const mesh=new THREE.Mesh(new THREE.PlaneGeometry(26,2.3),new THREE.MeshBasicMaterial({map:tex,side:THREE.DoubleSide}));mesh.position.set(x,1.2,z);mesh.rotation.y=rotation;scene.add(mesh);}
for(const z of [-38,38])for(const x of [-40,-13.3,13.3,40])ad(x<0?'FOOTBALL 11  /  PLAY TOGETHER':'绿茵十一  •  THE BEAUTIFUL GAME',x,z);
const playerMeshes=[];
function person(p){const root=new THREE.Group();const shirt=p.keeper?mat(p.team?'#b58bfa':'#f0d354'):p.team?red:blue;const body=box(.66,.8,.38,shirt,0,1.05,0,root);box(.66,.32,.4,p.team?dark:white,0,.59,0,root);const head=new THREE.Mesh(new THREE.SphereGeometry(.25,12,10),skin);head.position.y=1.73;head.castShadow=true;root.add(head);box(.43,.13,.36,black,0,1.93,-.02,root);
 const limbs=[];for(const side of [-1,1]){const arm=new THREE.Group();arm.position.set(side*.43,1.36,0);box(.19,.57,.2,skin,0,-.25,0,arm);box(.23,.22,.24,shirt,0,-.04,0,arm);if(p.keeper)box(.25,.22,.27,white,0,-.52,0,arm);root.add(arm);limbs.push(arm);const leg=new THREE.Group();leg.position.set(side*.19,.61,0);box(.21,.46,.23,p.team?red:blue,0,-.22,0,leg);box(.24,.13,.4,black,0,-.51,.08,leg);root.add(leg);limbs.push(leg);}
 const c=document.createElement('canvas');c.width=64;c.height=64;const ctx=c.getContext('2d');ctx.fillStyle=p.team?'white':'#071e3a';ctx.font='bold 49px Arial';ctx.textAlign='center';ctx.fillText(p.number,32,51);const tex=new THREE.CanvasTexture(c);const badge=new THREE.Mesh(new THREE.PlaneGeometry(.34,.34),new THREE.MeshBasicMaterial({map:tex,transparent:true,side:THREE.DoubleSide}));badge.position.set(0,1.18,-.198);badge.rotation.y=Math.PI;root.add(badge);scene.add(root);return{root,limbs,body};}
const urlSeed=Number(new URLSearchParams(location.search).get('seed'))||12345;
const newRunner=(matchInstance=null,options={})=>createRunner({match:matchInstance,autoPlay:false,mode:'player',seed:urlSeed,recordInputs:true,snapshots:true,...options});
let runner=newRunner(),match=runner.match;for(const p of match.players)playerMeshes.push(person(p));
const ballRoot=new THREE.Group(),ball=new THREE.Mesh(new THREE.IcosahedronGeometry(.25,2),white);ball.castShadow=true;ballRoot.add(ball);const patches=new THREE.Group();for(const v of [[0,1,0],[0,-1,0],[1,0,0],[-1,0,0],[0,0,1],[0,0,-1]]){const m=new THREE.Mesh(new THREE.CircleGeometry(.095,5),black);m.position.set(...v).multiplyScalar(.249);m.quaternion.setFromUnitVectors(new THREE.Vector3(0,0,1),new THREE.Vector3(...v));patches.add(m);}ballRoot.add(patches);scene.add(ballRoot);
const shadow=new THREE.Mesh(new THREE.CircleGeometry(.36,24),new THREE.MeshBasicMaterial({color:'#081b0d',transparent:true,opacity:.35,depthWrite:false}));shadow.rotation.x=-Math.PI/2;scene.add(shadow);
const ring=new THREE.Mesh(new THREE.RingGeometry(.68,.85,32),new THREE.MeshBasicMaterial({color:'#c1ff70',side:THREE.DoubleSide}));ring.rotation.x=-Math.PI/2;scene.add(ring);const pointer=new THREE.Mesh(new THREE.ConeGeometry(.25,.43,3),new THREE.MeshBasicMaterial({color:'#c1ff70'}));pointer.rotation.z=Math.PI;scene.add(pointer);
const assistRing=new THREE.Mesh(new THREE.RingGeometry(.85,1.02,32),new THREE.MeshBasicMaterial({color:'#64e9ff',side:THREE.DoubleSide,transparent:true,opacity:.9}));assistRing.rotation.x=-Math.PI/2;scene.add(assistRing);
const feedback=createFeedback(THREE,scene,nets,{reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches}),lunges=new Map(),jumps=new Map();let controls=createControls(runner),eventCursor=match.events.length,lastOwner=match.ball.owner,lastSelected=match.selected;
let paused=true,started=false,zoom=1;const held=new Set();const input=()=>({x:(held.has('ArrowRight')?1:0)-(held.has('ArrowLeft')?1:0),z:(held.has('ArrowDown')?1:0)-(held.has('ArrowUp')?1:0),sprint:held.has('KeyE')});
const sound={enabled:true,ctx:null,noiseBuffer:null,unlock(){if(!this.enabled)return;const AudioContext=window.AudioContext||window.webkitAudioContext;if(!AudioContext)return;if(!this.ctx){this.ctx=new AudioContext();this.noiseBuffer=this.ctx.createBuffer(1,this.ctx.sampleRate,this.ctx.sampleRate);const data=this.noiseBuffer.getChannelData(0);for(let i=0;i<data.length;i++)data[i]=Math.random()*2-1;}if(this.ctx.state==='suspended')this.ctx.resume();},tone(freq,duration=.1,delay=0,volume=.05,end=freq){if(!this.ctx||!this.enabled)return;const t=this.ctx.currentTime+delay,o=this.ctx.createOscillator(),g=this.ctx.createGain();o.type='sine';o.frequency.setValueAtTime(freq,t);o.frequency.exponentialRampToValueAtTime(Math.max(20,end),t+duration);g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(volume,t+.012);g.gain.exponentialRampToValueAtTime(.0001,t+duration);o.connect(g).connect(this.ctx.destination);o.start(t);o.stop(t+duration+.02);},noise(duration=.08,volume=.035,frequency=900,delay=0){if(!this.ctx||!this.enabled)return;const t=this.ctx.currentTime+delay,source=this.ctx.createBufferSource(),filter=this.ctx.createBiquadFilter(),gain=this.ctx.createGain();source.buffer=this.noiseBuffer;filter.type='lowpass';filter.frequency.value=frequency;gain.gain.setValueAtTime(volume,t);gain.gain.exponentialRampToValueAtTime(.0001,t+duration);source.connect(filter).connect(gain).connect(this.ctx.destination);source.start(t);source.stop(t+duration);},play(name){if(!this.ctx||!this.enabled)return;if(name==='kick'){this.tone(115,.09,0,.09,48);this.noise(.055,.04,700);}else if(name==='pass'){this.tone(145,.065,0,.055,70);this.noise(.04,.022,850);}else if(name==='save'){this.noise(.14,.065,1200);this.tone(90,.12,0,.045,55);}else if(name==='tackle'){this.noise(.09,.045,500);}else if(name==='trap'){this.tone(190,.05,0,.04,120);this.noise(.03,.015,600);}else if(name==='miss'){this.noise(.07,.02,300);}else if(name==='whistle'){this.tone(1850,.13,0,.045,2150);this.tone(2050,.16,.15,.04,1750);}else if(name==='goal'){this.noise(.9,.055,1600);[392,523,659].forEach((f,i)=>this.tone(f,.24,i*.13,.065,f*1.02));this.tone(1850,.16,.65,.04,2100);}},message(text){if(text.includes('进球'))this.play('goal');else if(text.includes('全场比赛结束'))this.play('whistle');else if(text.includes('射门'))this.play('kick');else if(text.includes('短传')||text.includes('直塞')||text.includes('高球'))this.play('pass');else if(text.includes('扑出')||text.includes('抱球'))this.play('save');else if(text.includes('抢断'))this.play('tackle');}};
function toggleSound(){sound.enabled=!sound.enabled;$('sound').textContent=sound.enabled?'🔊':'🔇';$('sound').title=sound.enabled?'关闭声音（M）':'开启声音（M）';$('sound').setAttribute('aria-label',$('sound').title);if(sound.enabled){sound.unlock();sound.play('pass');}else if(sound.ctx)sound.ctx.suspend();}
function pause(value){paused=value;acc=0;held.clear();controls.reset();$('overlay').style.display=value?'flex':'none';$('pause').textContent=value?'继续 ▶':'暂停 Ⅱ';if(value&&started)$('replayBtn').hidden=!(runner.record.snapshots.length>1);if(started&&!match.done){$('overlay').querySelector('h1').innerHTML='比赛暂停<span>。</span>';$('start').innerHTML='继续比赛 <span>→</span>';}}
$('start').onclick=()=>{if(match.done){startMatch(null);return;}sound.unlock();sound.play('whistle');$('start').blur();started=true;pause(false);};$('pause').onclick=()=>{if(!replay.active)pause(!paused);};
addEventListener('keydown',e=>{if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space','KeyE','KeyD','KeyS','KeyA','KeyW','KeyQ','KeyM','Escape'].includes(e.code))e.preventDefault();if($('rosterDialog').open){if(e.code==='Escape')$('rosterDialog').close();return;}if(document.querySelector('dialog[open]'))return;if(replay.active){if(e.code==='Escape')exitReplay();return;}if(e.repeat)return;if(e.code==='Escape'){if(started&&!match.done)pause(!paused);return;}if(e.code==='KeyM'){toggleSound();return;}if(paused)return;held.add(e.code);if(match.autoPlay)return;controls.press(e.code,performance.now(),input());});
addEventListener('keyup',e=>{if(!paused)controls.release(e.code,performance.now(),input());held.delete(e.code);});addEventListener('blur',()=>{if(started&&!match.done&&!replay.active)pause(true);});document.addEventListener('visibilitychange',()=>{if(document.hidden&&started&&!match.done&&!replay.active)pause(true);});
function resize(){renderer.setSize(innerWidth,innerHeight);camera.aspect=innerWidth/innerHeight;camera.fov=clamp(43/Math.min(camera.aspect,1),43,68);camera.updateProjectionMatrix();}addEventListener('resize',resize);resize();
const helpMarkup=$('overlay').querySelector('.help').innerHTML;
function restoreHelp(){$('overlay').querySelector('.help').innerHTML=helpMarkup;}
function startMatch(kind){if(replay.active)exitReplay();runner=newRunner(kind?createPractice(kind,Math.floor(Math.random()*1e6)):null);match=runner.match;controls=createControls(runner);eventCursor=match.events.length;lastOwner=match.ball.owner;lastSelected=match.selected;lunges.clear();jumps.clear();feedback.reset();$('replayBtn').hidden=true;sound.unlock();sound.play('whistle');restoreHelp();started=true;pause(false);document.activeElement?.blur();}
const launch=startMatch;
$('practicePass').onclick=()=>launch('pass');$('practiceShoot').onclick=()=>launch('shoot');$('practiceCross').onclick=()=>launch('cross');$('watch').onclick=()=>launch('watch');$('newMatch').onclick=()=>launch(null);
function changeZoom(delta){zoom=clamp(zoom+delta,.72,1.25);document.activeElement?.blur();}
$('zoomIn').onclick=()=>changeZoom(-.08);$('zoomOut').onclick=()=>changeZoom(.08);$('sound').onclick=toggleSound;
canvas.addEventListener('wheel',e=>{e.preventDefault();changeZoom(Math.sign(e.deltaY)*.045);},{passive:false});
const landRing=new THREE.Mesh(new THREE.RingGeometry(.7,.85,40),new THREE.MeshBasicMaterial({color:'#ffe793',side:THREE.DoubleSide,transparent:true,opacity:.85}));landRing.rotation.x=-Math.PI/2;scene.add(landRing);
const radar=$('radar').getContext('2d');let lastMessage='',previousGoals=0,goalFlashUntil=0;const KICK_LABELS={pass:'短传',through:'直塞',lob:'高球',shot:'射门'};function hud(){const p=match.players[match.selected],charge=controls.charge,queued=controls.queued;if(match.message!==lastMessage){if(match.messageTime>0)sound.message(match.message);lastMessage=match.message;}$('score').innerHTML=`${match.score[0]} <em>:</em> ${match.score[1]}`;const totalGoals=match.score[0]+match.score[1];if(totalGoals>previousGoals){goalFlashUntil=performance.now()+2200;$('goalFlash').innerHTML=`<small>GOAL · 进球</small><strong>${match.score[0]} : ${match.score[1]}</strong>`;}previousGoals=totalGoals;$('goalFlash').classList.toggle('show',performance.now()<goalFlashUntil);$('clock').textContent=matchClock(match.tick);document.querySelector('.broadcast small').textContent=match.practice==='watch'?'观战演示 / 11 V 11':match.practice==='pass'?'传球练习 / 暂停可重新布置':match.practice==='shoot'?'射门练习 / 暂停可重新布置':match.practice==='cross'?'传中练习 / 暂停可重新布置':'11 V 11 / 蓝队向右进攻 →';const passRate=team=>match.stats.passes[team]?Math.round(match.stats.completedPasses[team]/match.stats.passes[team]*100):0,possessionTime=match.stats.possession[0]+match.stats.possession[1],possession=team=>possessionTime?Math.round(match.stats.possession[team]/possessionTime*100):50;$('matchStats').textContent=`射门 ${match.stats.shots[0]} : ${match.stats.shots[1]}　传球 ${match.stats.passes[0]} : ${match.stats.passes[1]}\n传球成功率 ${passRate(0)}% : ${passRate(1)}%　控球 ${possession(0)}% : ${possession(1)}%`;$('playHint').textContent=match.autoPlay?'观战演示 · 两队由电脑控制':match.restart?'死球 · 即将重新开球':match.passTarget?.cross&&!queued?'传中飞来 · 按 D 头球或凌空，不按则停球':match.ball.owner===match.selected&&match.crossPlan(p,.1)?'可以传中 · A 轻点近门柱 / 稍按中路 / 长按远门柱':queued?.kind==='kick'?`已预输入 · 球到脚立即${KICK_LABELS[queued.type]}`:match.ball.mode==='hands'?'门将抱球保护中 · S / A 出球':match.ball.mode==='goalKick'?'球门球 · 开出前受保护':match.ball.owner===null?(match.ball.y>.8?'黄色圈：预计落点 · 方向键可接管迎球':'提前按 S / W / A / D 可一脚出球 · 方向键接管迎球'):match.ball.owner===match.selected?'青色线：传球目标 · 橙色：线路有人拦截 · D 射门':'防守 · Q 切到白圈球员 / D 抢断';$('player').textContent=`${p.number.toString().padStart(2,'0')} ${p.name} · ${overall(p)}`;$('energy').textContent=Math.round(p.stamina)+'%';$('stamina').style.width=p.stamina+'%';$('toast').textContent=match.message;$('toast').style.opacity=match.messageTime>0?'1':'0';$('charge').style.display=charge?'block':'none';if(charge){$('charge').firstElementChild.style.width=clamp((performance.now()-charge.at)/9,0,100)+'%';const shot=charge.type==='shot',p=chargePower(charge,performance.now());$('charge').classList.toggle('shot',shot);$('charge').lastElementChild.textContent=shot?'射门力度 · '+(p<.4?'轻推':p<.7?'中等':p<=.9?'大力，正好':'太满，远射容易打高'):({near:'传中 · 近门柱',centre:'传中 · 中路',far:'传中 · 远门柱'}[match.crossPlan(match.players[charge.player],p,input())?.slot]??(p<.4?'高球 · 平快长传':'高球 · 高吊'));}
 radar.clearRect(0,0,252,164);radar.strokeStyle='#91bcb388';radar.lineWidth=1;radar.strokeRect(10,8,232,148);radar.strokeRect(10,57,28,50);radar.strokeRect(214,57,28,50);radar.strokeRect(4,69,6,26);radar.strokeRect(242,69,6,26);radar.beginPath();radar.moveTo(126,8);radar.lineTo(126,156);radar.stroke();radar.beginPath();radar.arc(126,82,20,0,Math.PI*2);radar.stroke();for(const p of match.players){radar.fillStyle=p.id===match.selected?'#bdff75':p.team?'#ff6777':'#64c7ff';radar.beginPath();radar.arc(126+p.x*2.2,82+p.z*2.16,p.id===match.selected?4:2.8,0,Math.PI*2);radar.fill();}radar.fillStyle='#fff';radar.beginPath();radar.arc(126+match.ball.x*2.2,82+match.ball.z*2.16,2.6,0,Math.PI*2);radar.fill();}
let previous=performance.now(),acc=0,hudTimer=0;const target=new THREE.Vector3(),look=new THREE.Vector3();
// Turns what just happened in the match into pulses, sounds and the ball-in-net animation. Reads the match, never changes it.
function react(velocity){
 for(;eventCursor<match.events.length;eventCursor++){const e=match.events[eventCursor];if(e.type==='goal')feedback.goal(match.ball,velocity);if(e.header||e.kind==='header'){jumps.set(e.actor,.45);sound.play('pass');}}
 const own=!match.autoPlay,owner=match.players[match.ball.owner];
 if(own&&owner&&owner.id!==lastOwner&&owner.team===0&&!match.protectedBall()){feedback.pulse(owner,'#64e9ff');sound.play('trap');}
 else if(own&&match.selected!==lastSelected&&owner?.team===1)feedback.pulse(match.players[match.selected],'#ffffff');
 lastOwner=match.ball.owner;lastSelected=match.selected;
 for(const n of controls.takeNotices()){if(n.type==='kick'){if(n.kind==='shot'){sound.tone(150-n.power*70,.06+n.power*.12,0,.02+n.power*.1,40);sound.noise(.04+n.power*.08,.01+n.power*.07,500+n.power*900);}continue;}lunges.set(n.player,.3);if(n.type==='tackle-missed'){feedback.pulse(match.players[n.player],'#ff6777');sound.play('miss');}}
}
function frame(now){requestAnimationFrame(frame);const dt=Math.min((now-previous)/1000,.06);previous=now;const charge=controls.charge;if(!paused&&!replay.active){acc+=dt*feedback.timeScale();let guard=0;while(acc>=1/60&&!match.done&&guard++<8){const {vx,vy,vz}=match.ball;controls.tick(input(),performance.now());runner.tick(controls.movement(input()));acc-=1/60;react({vx,vy,vz});}if(match.done){pause(true);$('overlay').querySelector('h1').innerHTML=`全场结束<br>${match.score[0]} : ${match.score[1]}<span>。</span>`;$('overlay').querySelector('.help').textContent=`蓝队射门 ${match.stats.shots[0]} 次 · 红队射门 ${match.stats.shots[1]} 次。再来一场，创造新的进球。${tacticPeriodText(match.events,match.tick)}`;$('start').innerHTML='再踢一场 <span>→</span>';$('replayBtn').hidden=false;}}
 if(replay.active)stepReplay(dt);
 for(const p of match.players){const m=playerMeshes[p.id];const jump=jumps.get(p.id)||0;if(jump>0&&!paused)jumps.set(p.id,jump-dt);m.root.position.set(p.x,jump>0?Math.sin(Math.min(1,jump/.45)*Math.PI)*.55:0,p.z);m.root.rotation.y=Math.atan2(p.dx,p.dz);const swing=Math.sin(p.run*2)*.65;for(let i=0;i<4;i++)if(!p.keeper||i%2===1)m.limbs[i].rotation.x=(i===0||i===3?1:-1)*swing;m.limbs[1].rotation.x-=p.kick*5;const lunge=lunges.get(p.id)||0;if(lunge>0){m.limbs[1].rotation.x-=lunge*4;if(!paused)lunges.set(p.id,lunge-dt);}
 if(p.keeper){const holding=match.ball.owner===p.id&&match.ball.mode==='hands';const catching=holding&&(p.handTime||0)>0;const releasing=p.handState==='release'&&(p.handTime||0)>0;const diving=(p.dive||0)>0;for(const [i,side]of [[0,-1],[2,1]]){const arm=m.limbs[i];const angle=diving?-1.5:holding?(catching?-1.65:-1.2):releasing?-1.2-(p.handTime/.45)*.9:-.25;arm.rotation.x=THREE.MathUtils.lerp(arm.rotation.x,angle,1-Math.exp(-dt*(diving?26:18)));arm.rotation.z=diving?side*1.15:holding?-side*.38:side*.15;}}
}
 const controlled=match.players[match.selected],aim=match.passAim(controlled,input()),receiver=match.receiver(controlled,aim.x,aim.z,false,charge?.type==='lob'?65:46);const plan=!replay.active&&!match.autoPlay&&charge?.type==='lob'&&match.ball.owner===controlled.id?match.crossPlan(controlled,chargePower(charge,performance.now()),input()):null;const aiming=!match.autoPlay&&(match.ball.owner===controlled.id||(!replay.active&&controls.queued?.kind==='kick'));assistRing.visible=aiming&&!!receiver;if(replay.active)feedback.hideGuides();else{if(!paused)feedback.update(dt,match);if(match.autoPlay)feedback.hideGuides();else feedback.guides(match,{receiver,showPass:aiming&&!plan&&charge?.type!=='shot'});}if(plan)assistRing.visible=true;const mark=plan??receiver;if(mark)assistRing.position.set(mark.x,.09,mark.z);
 const b=match.ball;const landing=landingPoint(b);landRing.visible=!!landing&&Math.abs(landing.x)<53&&Math.abs(landing.z)<35;if(landing)landRing.position.set(landing.x,.09,landing.z);const netBall=replay.active?null:feedback.ballPosition();ballRoot.position.set(netBall?.x??b.x,netBall?.y??b.y,netBall?.z??b.z);if(!paused){patches.rotation.x+=b.vz*dt*2;patches.rotation.z-=b.vx*dt*2;}shadow.position.set(ballRoot.position.x,.06,ballRoot.position.z);shadow.scale.setScalar(1+b.y*.15);const sel=match.players[match.selected];ring.position.set(sel.x,.08,sel.z);const power=charge&&!replay.active?chargePower(charge,performance.now()):0;ring.scale.setScalar(1+power*.7);if(power)ring.material.color.setHSL(.17-power*.17,1,.6);else ring.material.color.set('#c1ff70');pointer.position.set(sel.x,2.7+Math.sin(now*.004)*.07,sel.z);if(replay.active){landRing.visible=false;assistRing.visible=false;}
 const focusX=clamp(b.x*.77,-33,33),focusZ=clamp(b.z*.45,-12,12),topView=replay.active&&replay.topView,topX=clamp(b.x*.35,-18,18),topZ=clamp(b.z*.35,-12,12);if(topView)target.set(topX,118,topZ+.01);else target.set(focusX,57*zoom,focusZ+56*zoom);const damping=1-Math.exp(-dt*2.8);camera.position.lerp(target,damping);look.lerp(topView?target.set(topX,0,topZ):target.set(focusX,0,focusZ),damping);camera.lookAt(look);hudTimer+=dt;if(hudTimer>.08){hud();hudTimer=0;}renderer.render(scene,camera);if(replay.active)replayHud();}
hud();requestAnimationFrame(frame);

$('rosterCards').innerHTML=teams.map(t=>`<h3>${t.name} <small>${t.formation} · ${t.era}</small></h3><div class="rosterGrid">${t.players.map(p=>`<article class="rosterCard"><div><b class="ovr">${overall(p)}</b><span><strong>${p.name}</strong><small>#${p.number} · ${p.position} · ${p.foot}脚</small></span></div><p>${p.style} <small>参考：${p.reference}</small></p><div class="ratingGrid">${Object.entries(ratingLabels).filter(([k])=>p.position==='GK'||k!=='keeping').map(([k,label])=>`<span>${label}<b>${p.ratings[k]}</b></span>`).join('')}</div></article>`).join('')}</div>`).join('');
$('rosterBtn').onclick=()=>$('rosterDialog').showModal();$('closeRoster').onclick=()=>$('rosterDialog').close();

// ── 回放：轻量快照用于观看，精确重算用于验证 ─────────────────────────
const EVENT_LABELS={match_start:'开球',pass_attempt:'传球',pass_complete:'接球',interception:'拦截',shot:'射门',shot_result:'射门结果',save:'扑出',keeper_catch:'没收',goal:'进球',tackle:'抢断',out_of_bounds:'出界',restart:'重启',tactic_change:'战术调整',match_end:'终场'};
const HAND_STATES=['ready','catch','hold','release'];
const replay={active:false,playing:false,speed:1,tickF:0,maxTick:0,snapshots:[],events:[],live:null,view:null,topView:false,onlyKey:false,focus:null,focusInfo:'',overlay:new THREE.Group()};
scene.add(replay.overlay);
const escapeHtml=(text)=>String(text??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const tacticPeriodText=(events,endTick)=>tacticPeriods(events,endTick).map(p=>`${p.team?'红队':'蓝队'}临场战术 ${matchClock(p.fromTick)}–${matchClock(p.toTick)} 生效`).join('；');
const eventLabel=(event)=>`${matchClock(event.tick)} ${EVENT_LABELS[event.type]??event.type}${event.team===undefined?'':event.team?' 红':' 蓝'}`;
const playerName=(id)=>replay.live?.players?.[id]?.name??`#${id}`;

function buildReplayView(live){return{players:live.players.map(p=>({...p})),ball:{x:0,y:.23,z:0,vx:0,vy:0,vz:0,owner:null,mode:null,lock:0},selected:live.selected,score:[...live.score],time:0,tick:0,done:false,autoPlay:true,practice:'replay',message:'',messageTime:0,restart:null,stats:JSON.parse(JSON.stringify(live.stats)),passAim:()=>({x:0,z:0}),receiver:()=>null,switchPlayer(){},action(){}};}
function applySnapshot(view,snapshot){
 view.tick=snapshot.tick;view.time=snapshot.tick/60;view.score=snapshot.score;view.selected=snapshot.selected;view.message=snapshot.message??'';view.messageTime=.6;view.restart=snapshot.restart;
 const b=view.ball;b.x=snapshot.ball[0];b.y=snapshot.ball[1];b.z=snapshot.ball[2];b.vx=b.vy=b.vz=0;b.owner=null;b.mode=null;
 for(let i=0;i<view.players.length;i++){const p=view.players[i],s=snapshotPlayer(snapshot,i);p.x=s.x;p.z=s.z;p.dx=s.dx;p.dz=s.dz;p.run=s.run;p.kick=s.kick;p.dive=s.dive;p.handState=HAND_STATES[s.handState]??'ready';p.handTime=(s.handState===1||s.handState===3)?.3:0;if(p.keeper&&(s.handState===1||s.handState===2)){b.owner=p.id;b.mode='hands';}}
}
function clearOverlay(){for(const child of [...replay.overlay.children]){replay.overlay.remove(child);child.geometry?.dispose?.();child.material?.dispose?.();}}
function drawShotOverlay(shot){
 clearOverlay();
 const chain=passChainForShot(replay.events,shot.eventId),points=[...chain.map(e=>[e.position.x,e.position.z]),[shot.position.x,shot.position.z]];
 if(points.length>1)line(points,0x64e9ff,replay.overlay);
 const marker=new THREE.Mesh(new THREE.RingGeometry(.7,.92,28),new THREE.MeshBasicMaterial({color:0xffd569,side:THREE.DoubleSide}));marker.rotation.x=-Math.PI/2;marker.position.set(shot.position.x,.09,shot.position.z);replay.overlay.add(marker);
 if(shot.target)line([[shot.position.x,shot.position.z],[shot.target.x,shot.target.z]],0xffd569,replay.overlay);
}
function describeEvent(event){
 const parts=[`${eventLabel(event)} · ${event.eventId}`,`tick ${event.tick}`];
 if(event.actor!==undefined&&event.actor!==null)parts.push(playerName(event.actor));
 if(event.distance!==undefined)parts.push(`距离 ${event.distance} 米`);
 if(event.angle!==undefined)parts.push(`角度 ${event.angle}°`);
 if(event.outcome)parts.push(`结果 ${event.outcome}`);
 if(event.shotId)parts.push(`射门 ${event.shotId}`);
 if(event.type==='shot')parts.push(`传球链 ${passChainForShot(replay.events,event.eventId).length} 次`);
 return parts.join(' · ');
}
function replayKeyEvents(){const types=replay.onlyKey?['goal','shot','save']:['goal','shot','save','keeper_catch','tackle','interception'];return replay.events.filter(e=>types.includes(e.type));}
function renderReplayEvents(){$('replayEvents').innerHTML=replayKeyEvents().slice(-80).map(e=>`<button data-event="${e.eventId}">${eventLabel(e)}</button>`).join('');}
function jumpToEvent(event){
 replay.tickF=clamp(event.tick,0,replay.maxTick);replay.playing=false;replay.focus=event;replay.focusInfo=describeEvent(event);
 const shot=event.type==='shot'?event:event.shotId?replay.events.find(x=>x.eventId===event.shotId):null;
 if(shot)drawShotOverlay(shot);else clearOverlay();
 renderReplayEvents();replayHud();
}
function enterReplay(){
 const snapshots=runner.record.snapshots;if(snapshots.length<2)return;
 replay.live=match;replay.snapshots=snapshots;replay.events=match.events??[];replay.maxTick=snapshots[snapshots.length-1].tick;
 replay.view=buildReplayView(match);replay.tickF=0;replay.playing=false;replay.topView=false;replay.onlyKey=false;replay.focus=null;replay.focusInfo='拖动时间轴，或点击下方事件定位。';
 match=replay.view;replay.active=true;paused=true;held.clear();controls.reset();clearOverlay();
 $('overlay').style.display='none';$('replayPanel').hidden=false;
 const timeline=$('replayTimeline');timeline.max=replay.maxTick;timeline.value=0;
 renderReplayEvents();replayHud();
}
function exitReplay(){if(!replay.active)return;replay.active=false;replay.playing=false;replay.focus=null;clearOverlay();match=replay.live;replay.view=null;$('replayPanel').hidden=true;paused=true;$('overlay').style.display='flex';$('pause').textContent='继续 ▶';}
function stepReplay(dt){
 if(replay.playing){replay.tickF=Math.min(replay.maxTick,replay.tickF+dt*60*replay.speed);if(replay.tickF>=replay.maxTick)replay.playing=false;}
 const snapshot=snapshotAt(replay.snapshots,replay.tickF);if(snapshot)applySnapshot(replay.view,snapshot);
 $('replayTimeline').value=Math.round(replay.tickF);
}
function replayHud(){
 const tick=Math.round(replay.tickF);
 $('replayTime').textContent=`${matchClock(tick)} · tick ${tick}/${replay.maxTick}`;
 $('replayPlay').textContent=replay.playing?'暂停':'播放';
 $('replayTop').textContent=replay.topView?'返回转播视角':'战术俯视';
 $('replayFilter').textContent=replay.onlyKey?'显示全部事件':'只看进球/射门/扑救';
 $('replayInfo').textContent=replay.focusInfo;
 $('playHint').textContent='回放模式 · Esc 退出 · 精确重算用于验证实验';
 document.querySelector('.broadcast small').textContent='回放 / REPLAY';
 $('toast').textContent=replay.view.message;$('toast').style.opacity=replay.view.messageTime>0?'1':'0';
}
function verifyReplay(){
 if(runner.record.snapshots.length<2)return;
 $('replayInfo').textContent='精确重算中：同一随机种子、阵容、战术与输入日志重新运行内核…';
 setTimeout(()=>{
  const recorded=runner.result(),result=replayExact(runner.record,{ticks:runner.match.done?null:recorded.ticks});
  replay.focusInfo=result.matches?`精确重算一致：重放 ${runner.record.actions.length} 次操作，${recorded.ticks} tick 后状态哈希 ${result.hash}，比分 ${result.score[0]} : ${result.score[1]}`:`精确重算不一致：记录 ${recorded.hash}，重算 ${result.hash}`;
  replayHud();
 },30);
}
$('replayBtn').onclick=()=>enterReplay();
$('replayExit').onclick=()=>exitReplay();
$('replayPlay').onclick=()=>{if(replay.tickF>=replay.maxTick)replay.tickF=0;replay.playing=!replay.playing;};
$('replayTop').onclick=()=>{replay.topView=!replay.topView;};
$('replayFilter').onclick=()=>{replay.onlyKey=!replay.onlyKey;renderReplayEvents();};
$('replayVerify').onclick=()=>verifyReplay();
$('replayTimeline').oninput=e=>{replay.tickF=Number(e.target.value);replay.playing=false;};
$('replayEvents').onclick=e=>{const id=e.target.dataset?.event;if(!id)return;const event=replay.events.find(x=>x.eventId===id);if(event)jumpToEvent(event);};

// ── 战术实验室 ───────────────────────────────────────────────
const lab={tactics:{},scenarios:{},loaded:false,last:null,metric:null,matchIndex:null,running:false,aiTactic:null};
async function loadLabData(){
 if(lab.loaded)return;
 const [tacticIndex,scenarioIndex]=await Promise.all([fetch('/tactics/index.json').then(r=>r.json()),fetch('/scenarios/index.json').then(r=>r.json())]);
 for(const item of tacticIndex){const tactic=await fetch('/tactics/'+item.file).then(r=>r.json()),check=validateTactic(tactic);if(check.ok)lab.tactics[tactic.id]=tactic;else console.warn('战术未通过校验',item.file,check.errors);}
 for(const item of scenarioIndex)lab.scenarios[item.id]=await fetch('/scenarios/'+item.file).then(r=>r.json());
 lab.loaded=true;
 const options=Object.values(lab.tactics).map(t=>`<option value="${escapeHtml(t.id)}">${escapeHtml(t.name)}</option>`).join('');
 $('labA').innerHTML=options;$('labB').innerHTML=options;
 $('labA').value=lab.tactics.default?'default':Object.keys(lab.tactics)[0]??'';
 $('labB').value=Object.keys(lab.tactics).find(id=>id!==$('labA').value)??$('labA').value;
 $('labScenario').innerHTML='<option value="">不使用场景</option>'+Object.values(lab.scenarios).map(s=>`<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)}</option>`).join('');
}
function showScenarioInfo(){const s=lab.scenarios[$('labScenario').value];$('labScenarioInfo').textContent=s?`假设：${s.hypothesis}\n变量：${s.variable}\n证伪：${s.falsifier}`:'';}
async function runLab(){
 if(lab.running)return;lab.running=true;$('labRun').disabled=true;$('labExport').disabled=true;
 try{
  await loadLabData();
  const mode=$('labMode').value,squad=$('labSquad').value,games=clamp(Math.round(Number($('labGames').value)||10),1,100),firstSeed=Math.round(Number($('labSeed').value)||1),scenarioId=$('labScenario').value;
  const tacticA=lab.tactics[$('labA').value]??DEFAULT_TACTIC,tacticB=lab.tactics[$('labB').value]??DEFAULT_TACTIC;
  const config=scenarioId?experimentFromScenario(lab.scenarios[scenarioId],lab.tactics,{games,firstSeed,squad}):normalizeConfig({mode,lineups:teams,squadLineup:teams[0],tacticA,tacticB,games,firstSeed,squad,swap:$('labSwap').checked,keepEvents:true});
  const steps=experimentSteps(config);let step=steps.next();
  while(!step.done){$('labStatus').textContent=`已完成 ${step.value.index}/${step.value.total} 场`;await new Promise(resolve=>setTimeout(resolve,0));step=steps.next();}
  lab.last=step.value;lab.metric=null;lab.matchIndex=null;
  if(lab.last.config.mode==='zero')lab.last.zeroHypothesis=zeroHypothesisSummary(lab.last.matches,lab.last.report);
  $('labStatus').textContent=`实验完成：${lab.last.report.matches} 场`;renderLab();
 }catch(error){$('labStatus').textContent='实验失败：'+error.message;}
 finally{lab.running=false;$('labRun').disabled=false;}
}
function renderLab(){
 const {config,report}=lab.last,info=describeExperiment(config);
 $('labSummary').innerHTML=`模式：${info.mode==='zero'?'零假设（同阵容同战术）':'单变量对照'} · 阵容：${info.squad==='cross'?'真实两队（含阵容差异）':'镜像 '+escapeHtml(info.lineups[0].name)} · ${report.matches} 场 · ${report.seeds.length} 个种子 · ${info.tickRate} tick/秒<br>A：${escapeHtml(info.tacticA.name)}（${escapeHtml(info.tacticA.summary)}）<br>B：${escapeHtml(info.tacticB.name)}（${escapeHtml(info.tacticB.summary)}）<br>A 视角 胜/平/负 ${report.wdl.a} / ${report.wdl.draw} / ${report.wdl.b} · 场均进球 ${report.goalsFor} : ${report.goalsAgainst} · 侧向偏差 ${report.lateralBias}`;
 const zero=lab.last.zeroHypothesis;
 if(zero)$('labSummary').insertAdjacentHTML('beforeend',`<br>零假设：team0 胜 ${zero.team0Wins} / 平 ${zero.draws} / team1 胜 ${zero.team1Wins} · 场均净胜球（team0 − team1）${zero.sideDifference}，标准误 ${zero.standardError}，波动 ${zero.sideDifferenceSd}，范围 ${zero.sideDifferenceRange[0]} ~ ${zero.sideDifferenceRange[1]}`+zero.byKickoff.map(k=>`<br>开球方 team${k.kickoffTeam}：${k.matches} 场，场均进球 ${k.goalsTeam0} : ${k.goalsTeam1}（team0 − team1 = ${k.difference}）`).join('')+(lab.last.matches.length<10?'<br><b>场数少于 10，标准误不可靠；判断是否存在稳定侧向优势建议 20 场以上。</b>':''));
 $('labTable').querySelector('tbody').innerHTML=METRICS.map(key=>{const m=report.metrics[key];return `<tr data-metric="${key}" class="${lab.metric===key?'active':''}"><td>${METRIC_LABELS[key]??key}</td><td>${m.a}</td><td>${m.b}</td><td>${m.delta}</td><td>±${m.sd}</td><td>${m.aBetter} / ${m.level} / ${m.bBetter}</td></tr>`;}).join('');
 $('labExport').disabled=false;renderLabMatches();
}
function renderLabMatches(){
 const {matches}=lab.last,key=lab.metric??'goals';
 const list=matches.map((m,i)=>({m,i,delta:m.rows[key][m.aTeam]-m.rows[key][1-m.aTeam]})).sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta)).slice(0,12);
 $('labMatches').innerHTML=`<b>按「${METRIC_LABELS[key]??key}」差值排序的比赛（点击定位事件）</b><br>`+list.map(({m,i,delta})=>`<button data-match="${i}">种子 ${m.seed} · ${m.order} · ${m.score[m.aTeam]}:${m.score[1-m.aTeam]} · Δ${delta.toFixed(2)} · ${m.hash}</button>`).join('');
 $('labEvents').innerHTML='';
}
function renderLabEvents(index){
 const m=lab.last.matches[index];lab.matchIndex=index;
 const events=(m.events??[]).filter(e=>['goal','shot','save'].includes(e.type)).slice(0,24);
 const late=tacticPeriodText(m.events??[],m.ticks);
 $('labEvents').innerHTML=`<b>种子 ${m.seed} · ${m.order} 的关键事件</b> <button data-rematch="${index}">同种子重赛</button><br>${late?escapeHtml(late)+'<br>':''}`+(events.length?events.map(e=>`<button data-event="${escapeHtml(e.eventId)}">${eventLabel(e)} · ${escapeHtml(e.eventId)}${e.distance?` · ${e.distance} 米`:''}</button>`).join(''):'（该场未保留事件）');
}
$('labBtn').onclick=async()=>{$('labDialog').showModal();try{await loadLabData();showScenarioInfo();if(!lab.last)$('labStatus').textContent='选择 A / B 战术后开始实验。';}catch(error){$('labStatus').textContent='加载战术失败：'+error.message;}};
$('closeLab').onclick=()=>$('labDialog').close();
$('labScenario').onchange=showScenarioInfo;
$('labRun').onclick=()=>runLab();
$('labTable').onclick=e=>{const key=e.target.closest('tr')?.dataset?.metric;if(!key||!lab.last)return;lab.metric=key;renderLab();};
$('labMatches').onclick=e=>{const index=e.target.dataset?.match;if(index===undefined||!lab.last)return;renderLabEvents(Number(index));};
$('labEvents').onclick=e=>{
 if(!lab.last)return;
 const rematch=e.target.dataset?.rematch,eventId=e.target.dataset?.event;
 if(rematch!==undefined){
  const m=lab.last.matches[Number(rematch)],config=lab.last.config,setup=matchSetup(config,m.order);
  const result=runMatch({lineups:setup.lineups,tactics:setup.tactics,seed:m.seed,kickoffTeam:m.kickoffTeam,ticks:config.ticks,keepEvents:false});
  $('labEvents').insertAdjacentHTML('beforeend',`<div>同种子重赛：${result.hash===m.hash?'一致':'不一致'} · 记录 ${m.hash} · 重算 ${result.hash} · 比分 ${result.score[0]}:${result.score[1]}</div>`);
 }else if(eventId){
  const event=(lab.last.matches[lab.matchIndex]?.events??[]).find(x=>x.eventId===eventId);if(!event)return;
  $('labEvents').querySelector('pre')?.remove();const pre=document.createElement('pre');pre.textContent=JSON.stringify(event,null,2);$('labEvents').appendChild(pre);
 }
};
$('labExport').onclick=()=>{
 if(!lab.last)return;
 const {config,report,matches}=lab.last;
 const payload={generatedAt:new Date().toISOString(),experiment:describeExperiment(config),report,zeroHypothesis:lab.last.zeroHypothesis??null,matches:matches.map(m=>({seed:m.seed,order:m.order,aTeam:m.aTeam,kickoffTeam:m.kickoffTeam,score:m.score,hash:m.hash,ticks:m.ticks,rows:m.rows,lateral:m.lateral,lineups:m.lineups,tactics:m.tactics,eventCount:m.events?.length??0}))};
 const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'})),link=document.createElement('a');
 link.href=url;link.download=`football-lab-${Date.now()}.json`;link.click();URL.revokeObjectURL(url);
};

// ── AI：只产出战术 JSON 与赛后分析，不进入比赛循环 ──────────────────
async function aiGenerate(){
 const text=$('aiText').value.trim();if(!text)return;
 $('aiStatus').textContent='生成中…';$('aiUse').disabled=true;$('aiResult').textContent='';
 try{
  const response=await fetch('/api/football/ai/tactic',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({text})}),out=await response.json();
  if(out.ok){lab.aiTactic=out.tactic;$('aiResult').textContent=JSON.stringify(out.tactic,null,2);$('aiStatus').textContent=`已通过校验（第 ${out.attempts} 次尝试）：${out.summary}`;$('aiUse').disabled=false;}
  else $('aiStatus').textContent=`已拒绝：${(out.errors??[]).join('；')}${out.configured===false?'（未配置模型密钥）':''}`;
 }catch(error){$('aiStatus').textContent='请求失败：'+error.message;}
}
$('aiBtn').onclick=async()=>{$('aiDialog').showModal();try{const status=await fetch('/api/football/ai/status').then(r=>r.json());$('aiStatus').textContent=status.configured?`模型已配置：${status.model}`:'未配置 FOOTBALL_AI_API_KEY：只能校验与查看，不能生成';}catch{$('aiStatus').textContent='无法连接本地服务';}};
$('closeAi').onclick=()=>$('aiDialog').close();
$('aiGenerate').onclick=()=>aiGenerate();
$('aiUse').onclick=async()=>{if(!lab.aiTactic)return;try{await loadLabData();}catch{}lab.tactics[lab.aiTactic.id]=lab.aiTactic;const option=document.createElement('option');option.value=lab.aiTactic.id;option.textContent=lab.aiTactic.name+'（AI）';$('labB').appendChild(option);$('labB').value=lab.aiTactic.id;$('aiDialog').close();$('labDialog').showModal();$('labStatus').textContent='已把 AI 战术载入为 B 战术。';};
function renderAnalysis(analysis){
 const section=(title,items)=>`<h3>${title}</h3>`+(items.length?items.map(item=>`<article class="analysisItem"><p>${escapeHtml(item.text??item.rationale??'')}</p>${item.variable?`<small>变量 ${escapeHtml(item.variable)}：${escapeHtml(item.from)} → ${escapeHtml(item.to)}，建议跑 ${item.games} 场</small>`:''}<div class="chips">${(item.evidence??[]).map(id=>`<button data-event="${escapeHtml(id)}">${escapeHtml(id)}</button>`).join('')}</div></article>`).join(''):'<p class="empty">无</p>');
 $('analysisBody').innerHTML=section('事实（来自事件日志）',analysis.facts??[])+section('解释（推测）',analysis.explanations??[])+section('实验建议（下一场只改一个变量）',analysis.suggestions??[])+(analysis.model?.errors?.length?`<p class="note">${escapeHtml(analysis.model.errors.join('；'))}</p>`:'');
}
async function runAnalysis(){
 const live=runner.match,events=live.events??[];
 if(!events.length){$('analysisBody').textContent='当前比赛还没有事件。';return;}
 $('analysisBody').textContent='分析中…';
 const payload={events,stats:metricRows(computeStats(events,{possession:live.stats.possession,zoneEntries:runner.zone.entries})),meta:live.meta,players:live.players.map(p=>({id:p.id,team:p.team,name:p.name,number:p.number}))};
 let analysis=null;
 try{const response=await fetch('/api/football/ai/analysis',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)});const body=await response.json();if(Array.isArray(body.facts))analysis=body;}catch{}
 renderAnalysis(analysis??analyzeMatch(payload));
}
$('analysisBtn').onclick=()=>{$('analysisDialog').showModal();runAnalysis();};
$('closeAnalysis').onclick=()=>$('analysisDialog').close();
$('analysisBody').onclick=e=>{
 const id=e.target.dataset?.event;if(!id)return;
 const event=(runner.match.events??[]).find(x=>x.eventId===id);if(!event)return;
 if(runner.record.snapshots.length>1){enterReplay();jumpToEvent(event);$('analysisDialog').close();}
 else $('analysisBody').insertAdjacentHTML('beforeend',`<pre>${escapeHtml(JSON.stringify(event,null,2))}</pre>`);
};
