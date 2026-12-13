// Shelter (2026-12-10, docs/fork/shelter.md): the Play screen's third mode, step 1 of the build order (the core loop).
// Days and nights instead of rounds: by day the team scavenges (a few walkers roam; the session's `preparing` phase
// runs the day clock), by night the horde comes for the Core (the session's `fighting` phase, round = night number).
// No points from kills. The Core stands where the map says (maps.json `shelter.core`, scene units) or at the player
// spawn; zombies at night go for a ring of points round it unless a player is close, and their swipes hurt it.
// Lose: the Core breaks, or you go down solo. Win: survive the chosen number of nights (0 = Endless).
// Step 2 (gathering: piles, the backpack, delivering to the Core) is gather.js.
// Later steps (building, tiers, fixtures, player tiers, specials, other maps) build on K.shelter.
import * as THREE from 'three';
import { roundPopulation } from '../../rules.js';
import { installGathering } from './gather.js';
import { installBuilding, TIERS } from './build.js';
import { installTiers } from './tiers.js';
import { installFixtures } from './fixtures.js';
import { installRoles } from './roles.js';
import { installCoop } from './coop.js';
import { installDefences } from './defences.js';
import { installExtras } from './extras.js';
import { installEvents } from './events.js';
import { installVantage } from './vantage.js';
import { installSpecials } from './specials.js';
import { installNight } from './night.js';
import { binds } from '../../settings.js';
import { shelterSite, scrapDoors } from './site.js';
import { installPlacement } from './place.js';
import { installShelterTerminal } from './terminal.js';

export const SHELTER_KEY='kino.mods.shelter';
const DUSK=30,DAWN_FADE=15,CORE_MAX=2500,RING=80,PULL=260;
const clock=s=>{s=Math.max(0,Math.ceil(s));return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');};
const read=()=>{try{const v=JSON.parse(localStorage.getItem(SHELTER_KEY));return v&&typeof v==='object'?v:{};}catch{return {};}};
const smooth=t=>{t=Math.min(1,Math.max(0,t));return t*t*(3-2*t);};

export function installShelter(api,O){
  const {host,session,enemies,world,scene,data,toast,audio,player}=api,K=window.kino;
  try{shelterSite(api);}catch(e){console.warn('[shelter] site',e);}   // step 8: a Core spot on custom maps without one (site.js)
  const entry=api.map??{},cfg=entry.shelter??{},mapId=entry.id??new URLSearchParams(location.search).get('map')??'kino';
  const goal=O.shNights|0,dayScale=(O.shDay??100)/100;
  const dayLen=n=>(n<=1?240:n<=5?210:180)*dayScale;
  const nightCap=n=>Math.min(240,120+15*(n-1));
  const players=()=>Math.max(1,(K.coop?.players?.size??0)+(K.coop?.id?1:0));
  const S={day:1,night:0,coreHp:CORE_MAX,coreMax:CORE_MAX,nightT:0,carry:0,done:false,dark:0,get phase(){return session.phase==='fighting'?'night':'day';}};
  K.shelter=S;
  session.nextDogRound=Infinity;session.countdown=dayLen(1);
  if(!cfg.core)setTimeout(()=>toast('Shelter on this map is a preview: the Core stands at the start (team-placed Cores come later)',7),4000);
  else if(cfg.auto)setTimeout(()=>toast('This map was not built for Shelter: the Core picked an open spot in the start area, and doors cost Scrap'+(world.lockArea?'. The teleporters are off':''),7),4000);

  // ---- the Core: a melon-green crystal over the map's housing, one light driven by its health -------------------
  const sp=world.spawn?.position??new THREE.Vector3();
  const corePos=cfg.core?new THREE.Vector3(...cfg.core):sp.clone().add(new THREE.Vector3(0,49,0));
  S.ground=cfg.ground??(cfg.core?sp.y:corePos.y-49);   // live: place.js moves the Core on maps not built for Shelter
  const core=new THREE.Group();core.name='SHELTER_core';core.position.copy(corePos);core.userData.noMerge=true;core.userData.noVisCull=true;
  const gemMat=new THREE.MeshStandardMaterial({color:0x2f6b1f,emissive:0x7cff4a,emissiveIntensity:1.6,roughness:.35,metalness:.1});
  const ringMat=new THREE.MeshStandardMaterial({color:0x3b4045,emissive:0x7cff4a,emissiveIntensity:.5,roughness:.5,metalness:.6});
  const gem=new THREE.Mesh(new THREE.OctahedronGeometry(15),gemMat);gem.position.y=30;gem.scale.y=1.5;
  const ring=new THREE.Mesh(new THREE.TorusGeometry(25,1.6,8,40),ringMat);ring.position.y=30;ring.rotation.x=Math.PI/2;
  const glow=new THREE.PointLight(0x8dff6a,0,560,2);glow.position.y=34;   // made at setup, driven by intensity only
  core.add(gem,ring,glow);scene.add(core);
  Object.defineProperty(S,'dbg',{value:{session,enemies,corePos,core}});   // tests and the console
  const gather=installGathering(api,S,{corePos,get ground(){return S.ground;},entry,paint});   // step 2: Scrap, Parts, Fuel (gather.js)
  S.dbg.gather=gather;
  S.dbg.build=installBuilding(api,S,{corePos,get ground(){return S.ground;},paint});   // step 4: walls, barricades, floors, Ammo Crates (build.js)
  S.goal=goal;S.dbg.tiers=installTiers(api,S,{corePos,build:S.dbg.build,paint});   // step 5: tier projects, the SHELTER app (tiers.js)
  S.dbg.fx=installFixtures(api,S,{build:S.dbg.build,paint});   // step 5: Weapon Mounts, Perk Machines, Mystery Box, Pack-a-Punch (fixtures.js)
  S.dbg.def=installDefences(api,S,{build:S.dbg.build,paint});   // step 5: gates, spikes, fences, turrets, generators, MEDIC, RADIO (defences.js)
  S.dbg.ext=installExtras(api,S,{build:S.dbg.build,paint});   // watchtowers, fire barrels, the alarm bell, the scrap press and fuel still (extras.js)
  S.events=installEvents(api,S,{build:S.dbg.build,paint,dusk:DUSK});   // supply drops, a fuel truck, a house fire, a survivor, a horde crossing by day (events.js)
  S.vantage=installVantage(api,S,{build:S.dbg.build,paint,entry});   // lookouts whose ladders can be repaired (vantage.js)
  S.dbg.roles=installRoles(api,S,{corePos,paint,pack:S.packMax});   // step 6: Scavenger, Engineer, Guard (roles.js)
  S.nightCap=nightCap;S.dbg.spec=installSpecials(api,S,{build:S.dbg.build,corePos,paint});   // step 7: Breakers, Climbers, Spitters, the Wrecker (specials.js)
  if(cfg.auto)S.dbg.doors=scrapDoors(api,S,paint);   // step 8: the map's doors cost Scrap (site.js)
  if(cfg.auto)S.dbg.place=installPlacement(api,S,{core,corePos,paint});   // step 8: the team moves the Core in the first minute (place.js)
  S.dbg.coop=installCoop(api,S,{build:S.dbg.build,gather,tiers:S.dbg.tiers,def:S.dbg.def,roles:S.dbg.roles,paint});   // step 7: the host's Core, pool and pieces for everyone (coop.js)
  S.dbg.page=installShelterTerminal(api,S);   // SHELTER OS: the Core's own terminal page, seven apps (terminal.js)
  const GLOW=40*39.37*39.37,green=new THREE.Color(0x7cff4a),red=new THREE.Color(0xff3020);
  let flash=0;

  // ---- night targeting: a ring point per zombie round the Core, unless a player is close -----------------------
  let innerTarget=null,innerDamage=null;
  function ringPoint(z){
    if(!z.shelterVictim){const a=Math.floor(Math.random()*4)*Math.PI/2+(Math.random()-.5)*.95;   // on the sides, clear of the corner bollards
      z.shelterVictim={core:true,position:new THREE.Vector3(corePos.x+Math.cos(a)*RING,S.ground,corePos.z+Math.sin(a)*RING)};}
    return z.shelterVictim;
  }
  const myTarget=(z,p)=>{
    const base=innerTarget?innerTarget.call(enemies,z,p):null;
    if(z.shWalk){const w=S.evTarget?.(z);if(w)return w;}   // events.js: a horde crossing walks its road
    if(S.done||z.tempo||session.phase!=='fighting')return base;
    const v=base??{position:p};
    return v.position&&v.position.distanceTo(z.root.position)<PULL&&!(v.id?v.down:session.phase==='reviving')?base:(S.decoy?.(z)??S.dbg.build?.barrierFor?.(z)??ringPoint(z));   // a rung alarm bell (extras.js), else a closed barricade first (build.js), then the Core
  };
  const myDamage=(amount,z,victim)=>victim?.barrier?undefined:victim?.core?hurtCore(amount*.5*(S.spec?.core?.(z)??1),z):innerDamage?.call(enemies,amount,z,victim);
  function ensureWraps(){   // the co-op mod sets its own at becomeHost, which can come later (host migration)
    if(enemies.targetFor!==myTarget){innerTarget=enemies.targetFor??null;enemies.targetFor=myTarget;}
    if(enemies.onDamage!==myDamage){innerDamage=enemies.onDamage;enemies.onDamage=myDamage;}
  }
  ensureWraps();
  let warnAt=-99;
  function hurtCore(n){
    if(S.done)return;S.coreHp=Math.max(0,S.coreHp-n);flash=1;host.emit('shelterCoreHit',{n});   // roles.js: the Guard's shield wave
    if(session.time-warnAt>8&&S.coreHp<S.coreMax*.6){warnAt=session.time;toast(`The Core is under attack · ${Math.round(S.coreHp/S.coreMax*100)}%`,3);}
    if(S.coreHp<=0)finish(false,'The Core was destroyed');
    paint();
  }

  // ---- no points from kills: materials instead (gather.js) -------------------------------------------------------
  const scoreHit=session.scoreHit.bind(session);
  session.scoreHit=(...a)=>{if(S.done)return scoreHit(...a);const p=session.points,t=session.totalScore,r=scoreHit(...a);session.points=p;session.totalScore=t;return r;};

  // ---- day walkers: a few roam by day, chasing players; they don't count toward a night -------------------------
  let walkT=4;
  function dayWalkers(dt){
    if(S.client||(walkT-=dt)>0)return;walkT=6+Math.random()*3;   // a guest's zombies come from the host
    const alive=enemies.list.filter(z=>z.dayWalker&&z.state!=='dead').length;
    if(alive>=4+2*(players()-1))return;
    const ch=enemies.spawnChoices(player.getFeetPosition?.()??sp);if(!ch.length)return;
    const z=enemies.spawn(null,ch[Math.floor(Math.random()*ch.length)].b,'zombie');
    if(z){z.tempo=true;z.dayWalker=true;session.spawned--;}
  }

  // night zombies are spawned as a later round's (speed and health): night 1 plays like round 4, night 10 like round 18,
  // so a horde from the town wall (about 65 m out) reaches the Core inside the night
  const nightRound=n=>Math.round(2+n*1.6),spawn0=enemies.spawn;
  enemies.spawn=function(...a){
    if(S.done||session.phase!=='fighting')return spawn0.apply(this,a);
    const r=session.round;session.round=Math.max(r,nightRound(r));try{return spawn0.apply(this,a);}finally{session.round=r;}
  };
  installNight(api,S,{players});   // bigger, faster nights: surges, runners, a siren at dusk (night.js)

  // ---- day and night ----------------------------------------------------------------------------------------
  let prev=session.phase;
  function nightStarts(){
    S.night=session.round;S.nightT=0;S.capped=false;
    session.spawned=enemies.list.filter(z=>!z.tempo&&z.state!=='dead').length;session.killed=0;session.total=roundPopulation(S.night+2,data.rules,players());
    S.horde?.start();   // night.js: the night's own (bigger) horde
    host.emit('shelterDusk',{night:S.night});   // defences.js: generators burn their Fuel
  }
  function nightEnds(){   // dawn: the night cap ran out, so the rest of the horde falls back
    if(S.client)return;   // the host removes them; the snapshot takes them here
    for(const z of [...enemies.list])if(!z.tempo&&z.state!=='dead')enemies.remove(z);
    session.spawned=session.total;
  }
  function dawn(){
    S.horde?.end();
    S.carry=S.capped?0:Math.min(60,Math.max(0,nightCap(S.night)-S.nightT));
    if(goal&&S.night>=goal){finish(true);return;}
    S.day=session.round;session.countdown=dayLen(S.day)+S.carry;
    if(!S.client)S.coreHp=Math.min(S.coreMax,S.coreHp+S.coreMax*.2);   // the rest is repaired with Scrap at the terminal (SHELTER app)
    if(!S.pieces?.some(p=>p.kind==='ammo'))session.powerup?.('full_ammo');   // until the team has an Ammo Crate
    host.emit('shelterDawn',{night:S.night,day:S.day});   // gather.js refills the piles
    if(S.carry>=1)toast(`Held the night early · +${Math.round(S.carry)} s of daylight`,4);
  }
  host.on('update',dt=>{
    if(S.done||!api.getState?.().started)return;
    ensureWraps();
    const ph=session.phase;
    if(ph!==prev){if(ph==='fighting'&&prev==='preparing')nightStarts();else if(ph==='preparing'&&prev==='fighting')dawn();prev=ph;}
    if(S.done)return;
    if(ph==='preparing')dayWalkers(dt);
    else if(ph==='fighting'&&!S.capped&&!S.boss&&(S.nightT+=dt)>=nightCap(S.night)){S.capped=true;nightEnds();}
    // how dark it is: dusk is the day's last 30 s, the first 15 s of a day fade in from the night
    const dl=session.countdown,full=dayLen(S.day)+S.carry;
    S.dayLeft=dl;S.dayFull=full;   // (a map's look moves its sun over the day: fallow/look.js)
    S.dark=ph==='fighting'?1:ph==='preparing'?Math.max(smooth(1-dl/DUSK),S.day>1?smooth(1-(full-dl)/DAWN_FADE):0):S.dark;
    light(dt);
    if(++tick%10===0)paint();
  });
  let tick=0;

  // ---- light: engine lights, sky and fog dim by night, the map's LAMP_ lights come on at dusk -------------------
  const sky0=scene.background?.isColor?scene.background.clone():new THREE.Color(0x8f9ba3);
  const fog0=scene.fog?{color:scene.fog.color.clone(),density:scene.fog.density??0}:null;
  const DUSK_SKY=new THREE.Color(0x9a7458),NIGHT_SKY=new THREE.Color(0x0b1018),tmp=new THREE.Color();
  const NIGHT_GAIN={AmbientLight:.16,HemisphereLight:.16,DirectionalLight:.06};
  let globals=[],lamps=[];
  function collectLights(){
    globals=scene.children.filter(o=>NIGHT_GAIN[o.type]).map(l=>({l,base:l.intensity,set:l.intensity,k:NIGHT_GAIN[l.type]}));
    lamps=[];scene.traverse(o=>{if(o.isLight&&o!==glow&&/LAMP/i.test(o.name+'|'+(o.parent?.name??'')))lamps.push({l:o,base:o.intensity});});
  }
  function light(dt){
    const d=S.dark,own=K.mapLook?.owns;   // a map look that owns the scene lights, sky and fog (fallow/look.js) drives them itself
    if(!own)for(const g of globals){if(g.l.intensity!==g.set)g.base=g.l.intensity;g.set=g.l.intensity=g.base*(1-d*(1-g.k));}   // someone else changed it (power, reset): that's the new base
    const lampOn=smooth((d-.25)/.4);if(!own)for(const m of lamps)m.l.intensity=m.base*lampOn;
    if(own);else if(d<.5)tmp.copy(sky0).lerp(DUSK_SKY,d/.5*.4);else tmp.copy(sky0).lerp(DUSK_SKY,.4).lerp(NIGHT_SKY,(d-.5)/.5);
    if(!own&&scene.background?.isColor)scene.background.copy(tmp);
    if(!own&&fog0&&scene.fog){scene.fog.color.copy(tmp);if('density' in scene.fog)scene.fog.density=fog0.density*(1+d*2);}
    flash=Math.max(0,flash-dt*3);const hp=S.coreHp/S.coreMax;
    gemMat.emissive.copy(green).lerp(red,Math.max(flash,(1-hp)*.6));ringMat.emissive.copy(gemMat.emissive);
    gemMat.emissiveIntensity=1.2+.8*hp+flash;glow.color.copy(gemMat.emissive);glow.intensity=GLOW*(.35+.65*hp)*(.5+.5*d)*(1+flash)*(K.mapLook?.glow??1);
    const t=session.time;gem.rotation.y=t*.6;gem.position.y=30+Math.sin(t*1.3)*3;ring.rotation.z=-t*.3;
    gem.updateMatrix();ring.updateMatrix();core.updateMatrixWorld(true);
  }

  // ---- the engine's round banners and game-over line, in Shelter's words -------------------------------------
  const $=id=>document.getElementById(id);
  let fixing=false;
  const fix=()=>{
    if(fixing||S.done&&!lostSolo)return;fixing=true;
    const t=$('announcement-title'),s=$('announcement-small'),m=$('menu-status');
    if(t){const tx=t.textContent;
      if(/^Round survived$/.test(tx)){t.textContent='Dawn';if(s)s.textContent=`DAY ${session.round} · SCAVENGE AND BUILD`;}
      else if(/^(Round \d+|Fetch their souls)$/.test(tx)){
        if(session.phase==='fighting'){t.textContent='Night '+session.round;if(s)s.textContent=goal?`OF ${goal} · HOLD THE CORE`:'HOLD THE CORE';}
        else{t.textContent='Day '+session.round;if(s)s.textContent=session.round===1?'SCAVENGE BY DAY · HOLD THE CORE BY NIGHT':'SCAVENGE AND BUILD';}}}
    if(m&&/^You survived \d+ rounds$/.test(m.textContent)){lostSolo=true;S.done=true;if(!K.cheats?.used)saveBest(Math.max(0,S.night-(S.phase==='night'?1:0)));host.emit('shelterEnd',{won:false,nights:S.night});m.textContent=S.phase==='night'?`Shelter lost · overrun on night ${S.night}`:`Shelter lost · down on day ${S.day}`;}
    if(m&&/^Paused · Round \d+$/.test(m.textContent))m.textContent=`Paused · ${S.phase==='night'?'Night '+S.night:'Day '+S.day} · Shelter`;
    fixing=false;
  };
  let lostSolo=false;
  const watch=new MutationObserver(fix);
  for(const id of ['announcement-title','menu-status'])if($(id))watch.observe($(id),{childList:true,characterData:true,subtree:true});

  // ---- skip to night: anyone at the Core (or the SHELTER app) can call the dusk early ------------------------
  S.callNight=()=>{if(S.done)return 'The match is over';if(session.phase!=='preparing')return 'The night is already here';if(session.countdown<=DUSK+1)return 'Dusk is already falling';
    session.countdown=DUSK;S.carry=0;audio?.play?.('buy');toast('Dusk falls · the night is coming',3);return true;};
  (host.prompts??=[]).push({
    find(cam){
      if(S.done||session.phase!=='preparing'||session.countdown<=DUSK+1)return null;
      const d=cam.position.distanceTo(corePos);if(d>170)return null;
      return {text:'Call the night (skip to dusk)',distance:d};
    },
    use(){return S.callNight()===true;}
  });

  // ---- HUD: DAY n · time, or NIGHT n of N · left, and the Core's health ---------------------------------------
  const hud=document.createElement('div');hud.id='shelter-hud';
  const css=document.createElement('style');css.textContent=`#shelter-hud{--acc:#7cff4a;position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:20;pointer-events:none;width:310px;box-sizing:border-box;padding:7px 12px 8px;background:rgba(8,10,12,.66);border:1px solid rgba(255,255,255,.1);border-top:2px solid var(--acc);font:600 10px/1.3 inherit;letter-spacing:1px;color:#e9e4da;text-transform:uppercase;font-variant-numeric:tabular-nums}
#shelter-hud.night{--acc:#ff7a5c}
#shelter-hud .row{display:flex;align-items:center;gap:8px}
#shelter-hud .top{justify-content:space-between;align-items:baseline;white-space:nowrap}
#shelter-hud .tag{color:var(--acc);font-size:9px;letter-spacing:2px}
#shelter-hud .time{font-size:14px;letter-spacing:1px}
#shelter-hud .dim{color:#a9a296;font-size:9px}
#shelter-hud .sub{justify-content:flex-end;margin-top:1px}
#shelter-hud .core{margin-top:6px}
#shelter-hud .bar{flex:1;height:4px;background:rgba(255,255,255,.12)}
#shelter-hud .bar>i{display:block;height:100%}
#shelter-hud .sec{margin-top:7px;padding-top:6px;border-top:1px solid rgba(255,255,255,.08)}
#shelter-hud .grid{display:grid;gap:4px 8px}
#shelter-hud .g4{grid-template-columns:repeat(4,1fr)}
#shelter-hud .g3{grid-template-columns:repeat(3,1fr);margin-top:6px}
#shelter-hud .cell b{display:block;font-size:13px;letter-spacing:0}
#shelter-hud .cell b small{font-size:9px;color:#fff;opacity:.7}
#shelter-hud .cell span{display:block;font-size:8px;letter-spacing:2px;color:#a9a296}
#shelter-hud .role{font-size:8px;letter-spacing:1.5px}
#shelter-hud .role .bar{height:2px;margin-top:2px}
#shelter-hud .hint{margin-top:7px;font-size:8px;letter-spacing:2px;color:#8d877c;text-align:center}
#shelter-hud .hint b{color:var(--acc)}`;
  document.head.append(css);document.body.append(hud);
  function paint(){
    const night=session.phase==='fighting',hp=S.coreHp/S.coreMax,dusk=!night&&session.countdown<=DUSK;
    hud.classList.toggle('night',night||dusk);
    const head=night?`NIGHT ${S.night}${goal?' / '+goal:''}`:`DAY ${S.day}`;
    const time=night?`dawn in ${clock(Math.max(0,nightCap(S.night)-S.nightT))}`:`night in ${clock(session.countdown)}`;
    const sub=night?`${S.horde?.surging?'<span style="color:#ff4a3a">SURGE</span> · ':''}${Math.max(0,session.total-session.killed)} left`:'';
    const cell=(n,l,c)=>`<div class="cell"><b style="color:${c}">${n}</b><span>${l}</span></div>`;
    hud.innerHTML=`<div class="row top"><span class="tag">SHELTER · ${head}${dusk?' · DUSK':''}</span><span class="time">${time}</span></div>`
      +(sub?`<div class="row sub dim">${sub}</div>`:'')
      +`<div class="row core"><span class="dim">CORE</span><div class="bar"><i style="width:${(hp*100).toFixed(1)}%;background:${hp>.5?'#7cff4a':hp>.25?'#f3c03a':'#ff4a3a'}"></i></div><span class="dim">${Math.ceil(S.coreHp)} · ${(TIERS[S.tier??1]?.name??'').toUpperCase()}</span></div>`
      +(S.project?`<div class="dim" style="margin-top:3px;color:${S.project.paused?'#a9a296':'#f3c03a'}">BUILDING ${S.project.name.toUpperCase()} · ${S.project.paused?'PAUSED TILL DAY':Math.ceil(S.project.need-S.project.t)+' S'}</div>`:'')
      +(S.mats?`<div class="sec"><div class="grid g4">`
        +[['SCRAP','scrap','#d8c49a'],['PARTS','parts','#9dff7a'],['FUEL','fuel','#ff8a5c']].map(([l,k,c])=>cell(`${S.mats[k]}${S.pack[k]?`<small> +${S.pack[k]}</small>`:''}`,l,c)).join('')
        +cell(`${S.pack.scrap+S.pack.parts+S.pack.fuel}<small> / ${S.packMax}</small>`,'PACK','#e9e4da')+`</div>`+(S.roles?.hud?.()??'')+`</div>`:(S.roles?.hud?.()??''))
      +(S.dbg.build?.on?'':`<div class="hint"><b>${buildKey()}</b> BUILD${night?'':' · HOLD <b>ALT</b> OFF THE GRID'}</div>`);   // always on screen: the user couldn't find build mode
  }
  const buildKey=()=>String(binds().build??'KeyB').replace(/^Key|^Digit/,'');
  host.on('warmHud',on=>{if(on)paint();});

  function saveBest(nights){   // best nights held per map, goal, day length and difficulty; returns the old best
    const st=read(),key=[mapId,goal,O.shDay??100,O.difficulty??'normal'].join('|');st.best??={};const best=st.best[key]??null;
    if(!(best>=nights)){st.best[key]=nights;try{localStorage.setItem(SHELTER_KEY,JSON.stringify(st));}catch{}}
    return best;
  }
  // ---- the end ------------------------------------------------------------------------------------------------
  function finish(won,why){
    if(S.done)return;S.done=true;const cheat=!!K.cheats?.used;
    const nights=won?S.night:Math.max(0,S.night-(session.phase==='fighting'?1:0));
    const best=cheat?null:saveBest(nights);
    session.phase='gameover';session.lastEvent=won?'Shelter held':'Shelter lost';
    api.setActive?.(false);document.exitPointerLock?.();
    if($('start'))$('start').innerHTML=(won?'PLAY AGAIN':'TRY AGAIN')+' <span>→</span>';if($('restart'))$('restart').hidden=true;
    if($('menu-status'))$('menu-status').textContent=won?`Shelter held · ${goal} nights`:`Shelter lost · ${why} on night ${S.night}`;
    if($('results')){$('results').hidden=false;$('results').textContent=`${session.kills} kills · ${session.headshots} headshots · ${nights} night${nights===1?'':'s'} held`
      +(cheat?' · no record (cheats were used)':best!=null&&best>=nights&&!won?` · best ${best}`:nights>0?' · new best':'');}
    host.emit('shelterEnd',{won,nights,why});
    host.emit('gameOver',{round:session.round,kills:session.kills});
    api.announce?.(won?'SHELTER HELD':'SHELTER LOST',won?`${goal} NIGHTS SURVIVED`:String(why).toUpperCase(),6);
    paint();
  }

  S.finish=finish;   // coop.js: the host's end, on a guest
  host.on('ready',()=>{collectLights();ensureWraps();paint();});
  host.on('reset',()=>{
    Object.assign(S,{day:1,night:0,coreHp:CORE_MAX,coreMax:CORE_MAX,project:null,nightT:0,carry:0,done:false,dark:0});lostSolo=false;flash=0;walkT=4;
    session.nextDogRound=Infinity;session.countdown=dayLen(1);prev=session.phase;paint();
  });
  host.on('start',()=>{prev=session.phase;paint();});
  paint();
  return S;
}
