// Shelter step 6, player tiers (2026-12-11, docs/fork/shelter.md). No role pick: every player has three skill lines
// that level during the match by doing that thing, three levels each:
//   Scavenger (Materials delivered to the Core):  +10 pack | piles give +1 | piles marked through walls
//   Engineer  (build, upgrade and repair value):  builds 10% cheaper | repairs restore twice as much | turrets +25%
//   Guard     (night kills, a revive counts 5):    +15% damage at night | revives 30% faster | a shield wave when the
//                                                  Core is hit hard (stuns and shoves the zombies round it; 90 s)
// Only two lines can go past level 1 in a match: the third stops there. Lines are per player and per match.
import * as THREE from 'three';
import { zombieHealth } from '../../rules.js';
import { sumMats } from './gather.js';

export const LINES={
  scav:{name:'Scavenger',short:'SCAV',col:'#d8c49a',need:[60,200,500],perks:['+10 pack space','Piles give +1','Piles marked through walls']},
  eng:{name:'Engineer',short:'ENG',col:'#9dd6ff',need:[40,150,400],perks:['Builds 10% cheaper','Repairs restore twice as much','Your turrets hit 25% harder']},
  guard:{name:'Guard',short:'GUARD',col:'#ff8a5c',need:[30,120,300],perks:['+15% damage at night','Revives 30% faster','Shield wave when the Core is hit hard']},
};
const MARK={scrap:'#d8c49a',wreck:'#d8c49a',crate:'#9dff7a',fuel:'#ff8a5c'};
export const WAVE={r:420,shove:110,stun:2.5,cool:90,hit:.06,window:4};   // the wave: radius, shove, stun s, cooldown s; trigger = 6% of the Core in 4 s

export function installRoles(api,S,ctx){
  const {host,session,data,enemies,world,camera,toast,audio}=api,K=window.kino,paint=ctx.paint??(()=>{}),corePos=ctx.corePos;
  const R={xp:{scav:0,eng:0,guard:0},lv:{scav:0,eng:0,guard:0}};S.roles=R;
  const cap=k=>Object.keys(LINES).filter(o=>o!==k&&R.lv[o]>=2).length>=2?1:3;   // two lines past level 1 already: this one stops at 1
  R.has=(k,n)=>R.lv[k]>=n;
  function gain(k,n){
    if(S.done||!(n>0))return;R.xp[k]+=n;const L=LINES[k];let up=0;
    while(R.lv[k]<cap(k)&&R.xp[k]>=L.need[R.lv[k]]){R.lv[k]++;up=R.lv[k];}
    if(up){audio?.play?.('buy',.9);api.announce?.(`${L.name.toUpperCase()} ${up}`,L.perks[up-1].toUpperCase(),3.5);
      if(k==='scav'&&up>=1)S.packMax=Math.max(S.packMax,ctx.pack+10);
      host.emit('shelterRole',{line:k,level:up});}
    paint();
  }

  // ---- earning -------------------------------------------------------------------------------------------------------
  host.on('shelterDeliver',d=>gain('scav',sumMats(d)));
  for(const ev of ['shelterBuild','shelterUpgrade','shelterRepair'])host.on(ev,e=>gain('eng',sumMats(e?.cost??{})));
  host.on('kill',e=>{if(!e.remote&&session.phase==='fighting'&&!S.turretHit&&!e.enemy?.tempo)gain('guard',1);});
  host.on('reviveDone',()=>gain('guard',5));

  // ---- Scavenger: piles give +1 of what they gave most of (gather.js calls this) --------------------------------------------
  R.pileBonus=got=>{if(R.lv.scav<2)return got;let best=null;for(const k in got)if((got[k]|0)>0&&(!best||got[k]>got[best]))best=k;if(best)got[best]+=1;return got;};
  // ---- Engineer: build.js asks for the cost and the repair share; defences.js for the turret damage ----------------------------
  R.costMul=()=>R.lv.eng>=1?.9:1;
  R.repairMul=()=>R.lv.eng>=2?2:1;
  R.turretMul=()=>R.lv.eng>=3?1.25:1;
  // ---- Guard: night damage and revive speed ------------------------------------------------------------------------------
  host.on('beforeEnemyDamage',e=>{if(!host.remoteDamage&&R.lv.guard>=1&&session.phase==='fighting'&&!S.done&&e.cause!=='turret'&&e.cause!=='shelter')e.amount*=1.15;});   // an event, not a wrap: a co-op guest's enemies.hurt is the multiplayer mod's; remoteDamage: a teammate's hit on the host
  const rate0=K.reviveRate;K.reviveRate=c=>(rate0?.(c)??1)*(R.lv.guard>=2?1/.7:1);

  // ---- the shield wave -------------------------------------------------------------------------------------------------------
  const hits=[];let waveAt=-1e9;const held=new Map();
  const alive=z=>z.state!=='dead'&&z.health>0&&enemies.list.includes(z);
  host.on('shelterCoreHit',({n})=>{
    const t=session.time;hits.push([t,n]);while(hits.length&&hits[0][0]<t-WAVE.window)hits.shift();
    if(R.lv.guard<3||t-waveAt<WAVE.cool)return;
    if(hits.reduce((a,h)=>a+h[1],0)>=S.coreMax*WAVE.hit)wave();
  });
  function wave(remote){   // remote: a guest's wave, raised on the host where the zombies are (coop.js)
    if(!remote){waveAt=session.time;hits.length=0;}const zh=zombieHealth(session.round,data.rules);let n=0;
    if(S.client){S.coop?.op?.({a:'wave'});n=enemies.list.filter(z=>alive(z)&&!z.thrall&&Math.hypot(z.root.position.x-corePos.x,z.root.position.z-corePos.z)<=WAVE.r).length;}
    else
    for(const z of [...enemies.list]){if(!alive(z)||z.thrall)continue;const p=z.root.position,d=Math.hypot(p.x-corePos.x,p.z-corePos.z);if(d>WAVE.r)continue;
      const to=new THREE.Vector3(p.x-corePos.x,0,p.z-corePos.z);if(to.lengthSq()<1)to.set(1,0,0);to.setLength(Math.min(WAVE.r,d+WAVE.shove)).add(new THREE.Vector3(corePos.x,p.y,corePos.z));
      const a=p.clone(),b=to.clone();a.y+=40;b.y+=40;if(world.lineClear(a,b))p.copy(to);z.repath=0;
      S.turretHit=true;enemies.hurt(z,zh*.25,false,false,'shelter',false);S.turretHit=false;n++;
      if(alive(z)){held.set(z,{until:session.time+WAVE.stun,at:p.clone(),scale:z.rig?.mixer?.timeScale??1});if(z.rig?.mixer)z.rig.mixer.timeScale=.15;z.vel=0;}}
    for(let i=0;i<8;i++){const a=i/8*Math.PI*2;K.fx?.bolt?.('ground',[corePos.x+Math.cos(a)*WAVE.r*.6,corePos.y-40,corePos.z+Math.sin(a)*WAVE.r*.6],{height:160,width:22,life:.5,color:0x7cff4a});}
    audio?.play?.('explosion',.6);if(remote)return;toast(`Shield wave · ${n} zombie${n===1?'':'s'} thrown back`,2.4);R.waves=(R.waves|0)+1;host.emit('shelterWave',{n});
  }
  const eu=enemies.update.bind(enemies);
  enemies.update=function(dt,...a){const r=eu(dt,...a);
    if(held.size){const t=session.time;for(const [z,h] of held){if(!alive(z)||h.until<=t){if(z.rig?.mixer)z.rig.mixer.timeScale=h.scale;held.delete(z);z.repath=0;continue;}
      z.root.position.x=h.at.x;z.root.position.z=h.at.z;z.vel=0;if(z.state==='attack')z.attackDealt=true;}}
    return r;};   // after the zombies' own step, so nothing walks them in between

  // ---- Scavenger 3: pile markers through walls (plain HUD diamonds, no blur) ---------------------------------------------------
  const marks=document.createElement('div');marks.id='shelter-piles';marks.style.cssText='position:fixed;inset:0;pointer-events:none;z-index:15';document.body.append(marks);
  const pool=[];const v=new THREE.Vector3();let warm=false;
  function mark(i){let m=pool[i];if(!m){m=document.createElement('div');m.style.cssText='position:absolute;width:8px;height:8px;margin:-5px 0 0 -5px;border:1px solid;transform:rotate(45deg);opacity:.85';marks.append(m);pool[i]=m;}return m;}
  function markers(){
    let n=0;
    if(warm||(R.lv.scav>=3&&!S.done&&api.getState?.().started)){
      const W=innerWidth,H=innerHeight,f=camera.position,list=[];
      for(const s of S.piles??[]){if(s.hits<=0)continue;const d=s.pos.distanceTo(f);if(d<200||d>3000)continue;list.push([d,s]);}
      list.sort((a,b)=>a[0]-b[0]);
      for(const [,s] of list.slice(0,12)){v.copy(s.pos);v.y+=30;v.project(camera);if(v.z>1||Math.abs(v.x)>1||Math.abs(v.y)>1)continue;
        const m=mark(n++);m.style.left=((v.x+1)/2*W).toFixed(0)+'px';m.style.top=((1-v.y)/2*H).toFixed(0)+'px';m.style.borderColor=MARK[s.kind]??'#d8c49a';m.hidden=false;}
      if(warm&&!n){const m=mark(n++);m.style.left='50%';m.style.top='50%';m.hidden=false;}
    }
    for(let i=n;i<pool.length;i++)if(!pool[i].hidden)pool[i].hidden=true;
  }
  host.on('update',()=>markers());
  host.on('warmHud',on=>{warm=!!on;markers();});

  // ---- the HUD rows (shelter.js paint) and the SHELTER app ---------------------------------------------------------------------
  R.hud=()=>`<div style="display:flex;gap:8px;justify-content:center;font-size:8px;letter-spacing:1px;margin-top:4px">`+Object.entries(LINES).map(([k,L])=>{
    const lv=R.lv[k],top=lv>=cap(k),lo=lv?L.need[lv-1]:0,hi=L.need[lv],f=top?1:Math.min(1,(R.xp[k]-lo)/(hi-lo));
    return `<span style="color:${L.col};min-width:56px">${L.short} ${lv}${top&&lv<3?' (cap)':''}<div style="height:2px;margin-top:1px;background:rgba(255,255,255,.12)"><div style="height:100%;width:${(f*100).toFixed(0)}%;background:${L.col}"></div></div></span>`;}).join('')+`</div>`;
  R.status=()=>Object.entries(LINES).map(([k,L])=>({line:k,name:L.name,lv:R.lv[k],xp:R.xp[k],next:R.lv[k]<cap(k)?L.need[R.lv[k]]:null,capped:cap(k)<3,perks:L.perks.slice(0,R.lv[k])}));
  const app=K.shelter?.app;if(app?.status){const st0=app.status;app.status=()=>({...st0(),roles:R.status()});}

  host.on('reset',()=>{for(const k in R.xp){R.xp[k]=0;R.lv[k]=0;}S.packMax=ctx.pack;hits.length=0;waveAt=-1e9;
    for(const [z,h] of held)if(z.rig?.mixer)z.rig.mixer.timeScale=h.scale;held.clear();R.waves=0;});
  return {R,gain,wave,held,markers:pool};
}
