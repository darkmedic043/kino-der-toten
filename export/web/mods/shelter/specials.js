// Shelter step 7, special night zombies and boss nights (2026-12-11, docs/fork/shelter.md). The host turns some night
// spawns into specials and adds the boss; guests get the look from the Shelter snapshot (coop.js `sp`) and the spit
// and slam effects as `spfx` messages. Nothing here makes a material: specials are scaled zombies, the acid is fx sprites.
//   Breaker (from night 2): bigger and slower, 3x health, tears at structures 3x as hard, hits the Core twice as hard
//   Climber (from night 3): leaner and quicker, goes over a wall, half wall, barricade or gate instead of tearing at it
//           (never over an electric fence, a turret or a fixture)
//   Spitter (from night 4, once a turret stands): stops in range of a turret it can see and spits acid at it
// A special killed puts 2 Parts in the team's stores. Boss nights: night 5, every 5th after it, and the last night of a
// set length bring the Wrecker (huge, slow, about 18 + 12 a player zombies' health, slams the ground every 7 s: pieces
// and players next to it are hurt); the night clock waits while it lives, and killed it leaves a cache at the Core
// (25 Parts and 40 Scrap; the final one twice that, and 1.6x the health).
import * as THREE from 'three';

export const SPECIALS={
  breaker:{name:'Breaker',from:1,w:4,scale:1.22,hp:3,speed:.72,bash:3,core:2},
  climber:{name:'Climber',from:2,w:3,scale:.9,hp:.8,speed:1.2,bash:1,core:1},
  spitter:{name:'Spitter',from:3,w:3,scale:1.05,hp:1.5,speed:.9,bash:1,core:1,turret:true},
  boss:{name:'Wrecker',scale:1.9,bash:6,core:4},
};
export const SPIT={range:640,near:120,every:2.6,windup:.55,fly:.75,dmg:80};
export const SLAM={every:7,r:180,piece:260,wind:.9,player:45,pieceDmg:240};
export const BOSS={at:18,speed:52,hp:18,hpPer:12,final:1.6,cache:{parts:25,scrap:40},flee:200};
// a map with a boss of its own brings it on boss nights instead of the Wrecker (it hunts the team with its own AI: the
// night's zombies keep the Core busy); kino.shelterBoss = {name, spawn(at)=>enemy, hp, perPlayer} lets any map add one
export const MAP_BOSSES=[
  {name:'Mangler',has:K=>K.gorod?.spawn&&K.gorodKrovi,spawn:(K,at)=>K.gorod.spawn('raz',{at,count:true}),hp:2.5,perPlayer:0},   // its own health already grows 15% a player
  {name:'Panzersoldat',has:K=>K.castle?.panzer?.spawn,spawn:(K,at)=>K.castle.panzer.spawn(at),hp:2.5,perPlayer:.3},
];
const CLIMB=new Set(['wall','half','barricade','gate']),TURRETS=new Set(['turret','twin','heavy']),ZR=15;

export function installSpecials(api,S,ctx){
  const {host,session,enemies,world,toast,audio}=api,K=window.kino,B=ctx.build,UP=new THREE.Vector3(0,1,0);
  const net=()=>K.coop?.id?K.coop:null,send=(to,m)=>net()?.send?.(to,{t:'shelter',...m});
  const goal=S.goal|0,bossNight=n=>n>=1&&((n>=5&&n%5===0)||(goal>0&&n===goal)),finalNight=n=>goal>0&&n===goal;
  const players=()=>Math.max(1,(K.coop?.players?.size??0)+(K.coop?.id?1:0));
  const stats={spawned:{},killed:{},spits:0,spitHits:0,climbs:0,slams:0,bosses:0,cache:0};
  let plan=false,bossT=0,lastBoss=null,guestMax=0,shakeV=0;

  // ---- the look: scale, hit box and a gait to match the new speed (the same clip rule as enemies.spawn) ------------
  function regait(z){
    const a=enemies.anims??{},s=z.speed,id=z.id|0;
    const clip=s<70?(id%2?'ai_zombie_walk_v1':'ai_zombie_walk_v2'):s<110?'ai_zombie_walk_fast_v1':s<165?'ai_zombie_run_v1':'ai_zombie_sprint_v1';
    if(!a[clip]||z.gait===clip)return;z.gait=clip;
    const old=z.rig.actions.walk,cur=z.rig.current==='walk';z.rig.add('walk',a[clip],true);
    if(cur){old?.stop();z.rig.current=null;z.rig.play('walk');}
  }
  function look(z,type){
    const D=SPECIALS[type];if(!D||!z)return;z.shSpec=type;if(z.kind&&z.kind!=='zombie')return;   // a map's own boss keeps its size
    z.root.scale.setScalar(D.scale);const s=D.scale;z.hit={head:10*s,r:18*s,h:58*s};
    regait(z);
  }
  function make(z,type){   // host: the numbers too
    const D=SPECIALS[type];look(z,type);
    if(D.hp){z.health=Math.round(z.health*D.hp);z.maxHealth=z.health;}
    if(D.speed){z.speed=Math.min(210,Math.max(30,z.speed*D.speed));regait(z);}
    stats.spawned[type]=(stats.spawned[type]|0)+1;
  }

  // ---- which night spawns turn special -----------------------------------------------------------------------------
  const alive=()=>enemies.list.filter(z=>z.shSpec&&z.shSpec!=='boss'&&z.state!=='dead');
  const turrets=()=>S.pieces.filter(p=>TURRETS.has(p.kind)&&p.hp>0&&!p.off);
  let forceNext=false;
  function roll(z){   // 2026-12-12: from night 1, more often, more at once (night.js forces one into every surge)
    const n=S.night|0,forced=forceNext;forceNext=false;
    if(n<1||(!forced&&Math.random()>=Math.min(.3,.08+.025*n))||alive().length>=3+Math.floor(n/2))return;
    const can=Object.entries(SPECIALS).filter(([k,D])=>D.from&&n>=D.from&&(!D.turret||turrets().length));
    let r=Math.random()*can.reduce((a,[,D])=>a+D.w,0);for(const [k,D] of can)if((r-=D.w)<=0){make(z,k);return;}
  }
  let quiet=false;const spawn0=enemies.spawn;
  enemies.spawn=function(...a){
    const z=spawn0.apply(this,a);
    if(z&&!quiet&&!S.client&&!S.done&&session.phase==='fighting'&&!z.tempo&&z.kind==='zombie')roll(z);
    return z;
  };

  // ---- Climber: over a low piece instead of tearing at it (build.js asks before a zombie starts to bash) ------------
  function over(z,p){
    if(z.shSpec!=='climber'||!CLIMB.has(p.kind)||p.open||B?.above?.(p).length)return false;   // a wall stacked two high stops a Climber
    const c=p.box.getCenter(new THREE.Vector3()),hx=(p.box.max.x-p.box.min.x)/2,hz=(p.box.max.z-p.box.min.z)/2,h=p.box.max.y-p.box.min.y;
    const from=z.root.position.clone(),to=from.clone();
    if(hx<hz)to.x=c.x-Math.sign(from.x-c.x||1)*(hx+ZR+14);else to.z=c.z-Math.sign(from.z-c.z||1)*(hz+ZR+14);   // straight across the thin side
    const land=world.closest?.(to,{x:40,y:120,z:40});if(land&&land.distanceTo(to)<40)to.y=land.y;
    const dur=.7+h/220,lift=h+10;let t=0;z.state='chase';z.vel=0;z.rig.play('attack',false,1.4);stats.climbs++;
    z.root.rotation.y=Math.atan2(-(to.z-from.z),to.x-from.x);
    z.ai=dt=>{
      t=Math.min(1,t+dt/dur);z.root.position.lerpVectors(from,to,t);z.root.position.y+=Math.sin(Math.PI*t)*lift;
      if(t>=1||S.done){z.ai=null;z.state='chase';z.repath=0;z.path=[];z.shPrev=null;z.rig.play('walk');}
    };
    return true;
  }

  // ---- Spitter: acid at a turret it can see --------------------------------------------------------------------------
  const globs=[];
  function glob(from,to,p){globs.push({from,to,p,t:0});}
  function headAt(z){return z.root.position.clone().addScaledVector(UP,52*(z.root.scale.y||1));}
  function feetOf(){return api.player?.getFeetPosition?.()??null;}
  function nearPlayer(z,r){const f=feetOf();if(f&&f.distanceTo(z.root.position)<r)return true;
    for(const q of K.coop?.remotes?.values?.()??[])if(!q.down&&!q.dead&&q.root&&q.root.position.distanceTo(z.root.position)<r)return true;return false;}
  function aimTurret(z){
    let best=null,bd=SPIT.range;const at=headAt(z);
    for(const p of turrets()){const c=p.box.getCenter(new THREE.Vector3()),d=c.distanceTo(z.root.position);if(d>=bd)continue;
      const own=p.dyn?.enabled;if(p.dyn)p.dyn.enabled=false;const ok=world.lineClear(at,c);if(p.dyn)p.dyn.enabled=own;if(ok){best=p;bd=d;}}
    return best;
  }
  function spit(z,p){
    let t=SPIT.windup,fired=false;z.state='chase';z.vel=0;z.rig.play('attack',false);
    z.ai=dt=>{
      if(S.done||p.hp<=0||p.off||!S.pieces.includes(p)||nearPlayer(z,SPIT.near)){z.ai=null;z.state='chase';z.repath=0;z.path=[];z.rig.play('walk');return;}
      const c=p.box.getCenter(new THREE.Vector3());z.root.rotation.y=Math.atan2(-(c.z-z.root.position.z),c.x-z.root.position.x);
      if(!fired&&(t-=dt)<=0){fired=true;const a=headAt(z);glob(a,c,p);stats.spits++;send('all',{a:'spfx',k:'spit',f:[a.x,a.y,a.z],to:[c.x,c.y,c.z]});}
      if(fired&&(t-=dt)<-(SPIT.every-SPIT.windup)){t=SPIT.windup;fired=false;z.rig.play('attack',false);}
    };
  }
  function flyGlobs(dt){
    for(let i=globs.length-1;i>=0;i--){const g=globs[i];g.t+=dt/SPIT.fly;
      const k=Math.min(1,g.t),at=g.from.clone().lerp(g.to,k);at.y+=Math.sin(Math.PI*k)*60;
      K.fx?.emit?.({key:'glow',at,size:[14,22],life:.18,fade:[.02,.6],additive:true,color:0x8dff6a});
      if(g.t>=1){globs.splice(i,1);host.emit('effect',{position:g.to.clone(),color:0x8dff6a,count:6});
        if(g.p&&!S.client&&g.p.hp>0&&S.pieces.includes(g.p)){B.damage(g.p,SPIT.dmg*(1+.08*Math.max(0,(S.night|0)-4)));stats.spitHits++;}}
    }
  }

  // ---- the boss -------------------------------------------------------------------------------------------------------
  function spawnBoss(){
    const core=ctx.corePos;let ch=enemies.spawnChoices(core).map(c=>c.b);
    if(!ch.length)ch=world.spawnBarriers?.(session)??[];   // none reachable from the Core: any open spawn point
    let at=null;if(!ch.length)for(let i=0;i<8&&!at;i++){const a=Math.random()*Math.PI*2,r=1600;at=world.closest(core.clone().add(new THREE.Vector3(Math.cos(a)*r,0,Math.sin(a)*r)),{x:200,y:300,z:200});}   // no spawn points at all (a map without them): a navmesh point well out
    if(!ch.length&&!at)return null;
    const far=ch.map(b=>({b,d:(b.outside??b.inside??core).distanceTo(core)})).sort((a,b)=>b.d-a.d);
    const fin=finalNight(S.night|0),pick=far.length?far[Math.floor(Math.random()*Math.min(2,far.length))].b:null;
    const mb=mapBoss();if(mb){const z=spawnMapBoss(mb,pick?(pick.outside??pick.inside):at,fin);if(z)return z;}   // falls back to the Wrecker
    session.total++;quiet=true;let z;
    try{z=pick?enemies.spawn(null,pick,'zombie'):enemies.spawn(at,null,'zombie');}finally{quiet=false;}
    if(!z){session.total--;return null;}
    look(z,'boss');z.shFinal=fin;z.health=Math.round(z.health*(BOSS.hp+BOSS.hpPer*players())*(fin?BOSS.final:1));z.maxHealth=z.health;
    z.speed=BOSS.speed;regait(z);z.slamT=SLAM.every*.6;z.noDeathPhysics=false;
    S.boss=z;z.shName='Wrecker';bossT=0;stats.bosses++;
    const msg=fin?'The last night · a Wrecker is coming for the Core':'A Wrecker is coming for the Core';
    toast(msg,5);audio?.play?.('round',.8);send('all',{a:'spfx',k:'boss',msg});
    return z;
  }
  function mapBoss(){const own=K.shelterBoss;if(own?.spawn)return {hp:1,perPlayer:0,...own,spawn:(K,at)=>own.spawn(at)};return MAP_BOSSES.find(b=>{try{return b.has(K);}catch{return false;}})??null;}
  function spawnMapBoss(mb,at,fin){
    if(!at)return null;let z=null;try{z=mb.spawn(K,at.clone());}catch(e){console.warn('[shelter] map boss',mb.name,e);}
    if(!z||!enemies.list.includes(z))return null;
    const k=(mb.hp??1)*(1+(mb.perPlayer??0)*(players()-1))*(fin?BOSS.final:1);
    for(const f of ['health','maxHealth','face','cap'])if(typeof z[f]==='number')z[f]=Math.round(z[f]*k);   // the Panzer's face plate and helmet, the Mangler's armour pools: the same share of the new health
    if(z.pools)for(const f in z.pools)z.pools[f]*=k;
    z.shSpec='boss';z.shMap=true;z.shName=mb.name;z.shFinal=fin;S.boss=z;bossT=0;stats.bosses++;stats.mapBoss=mb.name;
    const msg=(fin?'The last night · ':'')+`The ${mb.name} is hunting the team`;
    toast(msg,5);audio?.play?.('round',.8);send('all',{a:'spfx',k:'boss',msg});
    return z;
  }
  function slam(z){
    let t=SLAM.wind;z.state='chase';z.vel=0;z.rig.play('attack',false,.7);
    z.ai=dt=>{
      if(S.done||z.state==='dead'){z.ai=null;return;}
      if((t-=dt)>0)return;
      z.ai=null;z.state='chase';z.repath=0;z.path=[];z.rig.play('walk');stats.slams++;
      const at=z.root.position.clone();blast(at);send('all',{a:'spfx',k:'slam',at:[at.x,at.y,at.z]});
      for(const p of [...S.pieces]){const c=p.box.getCenter(new THREE.Vector3());if(Math.hypot(c.x-at.x,c.z-at.z)<SLAM.piece)B.damage(p,SLAM.pieceDmg+30*(S.night|0));}
      const f=feetOf();if(f&&f.distanceTo(at)<SLAM.r)enemies.onDamage?.(SLAM.player,z,null);
      for(const q of K.coop?.remotes?.values?.()??[])if(!q.down&&!q.dead&&q.root&&q.root.position.distanceTo(at)<SLAM.r)enemies.onDamage?.(SLAM.player,z,{id:q.id,position:q.root.position.clone()});
    };
  }
  function blast(at){host.emit('effect',{position:at.clone().addScaledVector(UP,8),color:0xffb34d,count:24});const f=feetOf();if(f)audio?.play?.('explosion',Math.max(.1,.8-f.distanceTo(at)/1500));
    if(f&&f.distanceTo(at)<700)shakeV=Math.max(shakeV,.8*(1-f.distanceTo(at)/700));}

  // ---- the boss bar ---------------------------------------------------------------------------------------------------
  const bar=document.createElement('div');bar.id='shelter-boss';
  bar.style.cssText='position:fixed;top:64px;left:50%;transform:translateX(-50%);width:340px;display:none;z-index:6;pointer-events:none;font:bold 10px Arial;letter-spacing:3px;color:#ffb38a;text-align:center';
  bar.innerHTML='<div class="n">WRECKER</div><div style="height:7px;margin-top:3px;background:#0009;border:1px solid #ffb38a66"><div class="f" style="height:100%;width:100%;background:#e0552f"></div></div>';
  document.body.appendChild(bar);const fill=bar.querySelector('.f'),label=bar.querySelector('.n');let warmBar=false,lastW=-1;
  function paintBar(){
    const z=S.boss??(S.client?enemies.list.find(q=>q.shSpec==='boss'&&q.state!=='dead'):null);
    const show=warmBar||(!!z&&!S.done);bar.style.display=show?'block':'none';if(!show){lastW=-1;return;}
    const max=S.client?(guestMax||z?.maxHealth||1):(z?.maxHealth||1),w=warmBar?.6:Math.max(0,Math.min(1,(z?.health??0)/max));
    if(Math.abs(w-lastW)>.004){lastW=w;fill.style.width=(w*100).toFixed(1)+'%';}
    const name=((z?.shFinal?'THE LAST ':'')+(z?.shName??'Wrecker')).toUpperCase();if(label.textContent!==name)label.textContent=name;
  }
  host.on('warmHud',on=>{warmBar=!!on;paintBar();});

  // ---- the night ------------------------------------------------------------------------------------------------------
  host.on('shelterDusk',({night})=>{plan=!S.client&&bossNight(night|0);});
  host.on('kill',e=>{
    const z=e.enemy;if(!z?.shSpec||S.client)return;
    stats.killed[z.shSpec]=(stats.killed[z.shSpec]|0)+1;
    if(z.shSpec==='boss'){
      if(S.boss===z)S.boss=null;lastBoss=z;if(z.shFled)return;
      const k=z.shFinal?2:1,got={};for(const [m,n] of Object.entries(BOSS.cache)){S.mats[m]=(S.mats[m]|0)+n*k;got[m]=n*k;}stats.cache++;
      const msg=`The ${z.shName??'Wrecker'} is down · its cache at the Core: ${got.parts} Parts, ${got.scrap} Scrap`;toast(msg,5);send('all',{a:'spfx',k:'bossDown',msg});
      host.emit('shelterBoss',{dead:true,final:!!z.shFinal});ctx.paint?.();return;
    }
    S.mats.parts=(S.mats.parts|0)+2;ctx.paint?.();
  });
  host.on('update',dt=>{
    if(!api.getState?.().started)return;
    if(globs.length)flyGlobs(dt);
    if(shakeV>0&&K.fpMotion){shakeV=Math.max(0,shakeV-dt*1.6);K.fpMotion.shake=shakeV;}   // fp.js reads it each frame: back to 0 when done
    paintBar();
    if(S.client||S.done)return;
    const night=session.phase==='fighting';
    if(plan&&night&&(S.nightT??0)>=BOSS.at){plan=false;spawnBoss();}
    if(!night){plan=false;}
    const z=S.boss;
    if(z){
      if(z.state==='dead'||!enemies.list.includes(z)){S.boss=null;}
      else{
        if(z.shFled||(bossT+=dt)>(S.nightCap?.(S.night)??240)+BOSS.flee){   // never a night that cannot end
          if(!z.shFled){z.shFled=true;toast(`The ${z.shName??'Wrecker'} fell back into the dark`,4);}
          z.health=Math.min(z.health,1);enemies.hurt(z,1e9,false,false,'explosion',false);}   // past a map boss's armour (the Mangler's plates take 90%; the Panzer takes nothing while it flies): every frame until it is gone
        else if(!z.shMap&&!z.ai&&(z.state==='chase'||z.state==='attack')&&(z.slamT-=dt)<=0){   // attack too: at a wall it bashes it the whole time
          const pos=z.root.position,near=nearPlayer(z,SLAM.r+30)||S.pieces.some(p=>p.box.distanceToPoint(pos)<SLAM.r*.6);
          if(near){z.slamT=SLAM.every;slam(z);}else z.slamT=.5;
        }
      }
    }
    if(night)for(const q of enemies.list)if(q.shSpec==='spitter'&&!q.ai&&q.state==='chase'&&(q.spitLook=(q.spitLook??Math.random()*.5)-dt)<=0){
      q.spitLook=.5;if(nearPlayer(q,SPIT.near*2))continue;const p=aimTurret(q);if(p)spit(q,p);
    }
  });
  host.on('reset',()=>{plan=false;S.boss=null;globs.length=0;guestMax=0;lastW=-1;bar.style.display='none';for(const k in stats)if(typeof stats[k]==='object')stats[k]={};else stats[k]=0;});

  // ---- co-op: the host's list, the guest's look ---------------------------------------------------------------------------
  const list=()=>enemies.list.filter(z=>z.shSpec&&z.state!=='dead').map(z=>z.shSpec==='boss'?[z.id,'boss',z.maxHealth|0,z.shFinal?1:0,z.shName??'Wrecker']:[z.id,z.shSpec]);
  function apply(sp){
    for(const [id,type,max,fin,name] of sp){const z=enemies.list.find(q=>q.id===id);if(!z)continue;
      if(z.shSpec!==type)look(z,type);if(type==='boss'){guestMax=max||guestMax;z.shFinal=!!fin;if(name)z.shName=name;}}
  }
  function fx(m){
    if(m.k==='spit'){glob(new THREE.Vector3(...m.f),new THREE.Vector3(...m.to),null);return;}
    if(m.k==='slam'){blast(new THREE.Vector3(...m.at));return;}
    if(m.k==='surge'){S.horde?.announce?.(m.n);return;}   // night.js: the host's surge
    if(m.k==='boss'||m.k==='bossDown'){toast(m.msg,5);if(m.k==='boss')audio?.play?.('round',.8);}
  }
  S.spec={list,apply,fx,look,over,regait,force:()=>{const n=S.night|0;if(n<1||alive().length>=3+Math.floor(n/2))return false;forceNext=true;return true;},core:z=>SPECIALS[z?.shSpec]?.core??1,bash:z=>SPECIALS[z?.shSpec]?.bash??1,stats,spawnBoss,make,
    get plan(){return plan;},set plan(v){plan=v;},get lastBoss(){return lastBoss;}};
  return S.spec;
}
