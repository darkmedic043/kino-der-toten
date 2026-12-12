// Shelter mode, step 5: the Core's tier. A project at the terminal (the SHELTER app in MelonTerm, booth beside the Core) takes
// the next tier's materials from the team pool, then builds for 20 s of daylight (it waits through a night). A new tier
// grows the build radius and limit, adds Core health and unlocks upgrades (TIERS and GRADES in build.js). The app also
// repairs the Core with Scrap and calls the night early. K.shelter.app = {status(), act(action)} for terminal-booth/mod.js.
import { TIERS } from './build.js';
import { fmtMats } from './gather.js';

const BUILD_S=20,CORE_FIX={scrap:5},CORE_FIX_K=.1;

export function installTiers(api,S,ctx){
  const {host,session,audio,toast}=api;
  const {build,paint}=ctx;
  S.project=null;
  const next=()=>TIERS[(S.tier??1)+1]??null;
  const day=()=>session.phase!=='fighting';
  const missing=c=>{const out={};for(const [k,n] of Object.entries(c))if((S.mats[k]|0)<n)out[k]=n-(S.mats[k]|0);return out;};
  const afford=c=>!Object.keys(missing(c)).length;
  const pay=c=>{for(const [k,n] of Object.entries(c))S.mats[k]-=n;};

  function whyNot(){
    if(S.done)return 'The match is over';
    const T=next();if(!T)return 'The Core is at its highest tier';
    if(S.project)return `The ${S.project.name} is already being built`;
    if(!day())return 'Projects start by day';
    if(!afford(T.cost))return `Needs ${fmtMats(missing(T.cost))} more`;
    return '';
  }
  function start(){
    const why=whyNot();if(why)return why;
    const T=next();pay(T.cost);S.project={tier:S.tier+1,name:T.name,t:0,need:BUILD_S,paused:false};
    audio?.play?.('buy');toast(`Building the ${T.name} · ${BUILD_S} s of daylight · keep the Core safe`,3.5);
    host.emit('shelterProject',{tier:S.project.tier,cost:T.cost,need:BUILD_S});paint();return true;
  }
  function finish(){
    const p=S.project;S.project=null;S.tier=p.tier;const T=TIERS[S.tier],add=Math.max(0,T.core-S.coreMax);
    S.coreMax=T.core;S.coreHp=Math.min(S.coreMax,S.coreHp+add);build?.ring?.();
    audio?.play?.('buy');toast(`${T.name} built · build radius ${T.radius}, ${T.limit} pieces, Core ${T.core}`,5);
    host.emit('shelterTier',{tier:S.tier});paint();
  }
  function fixCore(){
    if(S.done)return 'The match is over';
    if(S.coreHp>=S.coreMax)return 'The Core is not damaged';
    if(!afford(CORE_FIX))return `Needs ${fmtMats(missing(CORE_FIX))} more`;
    const heal=S.coreMax*CORE_FIX_K;pay(CORE_FIX);S.coreHp=Math.min(S.coreMax,S.coreHp+heal);audio?.play?.('board',.6);host.emit('shelterRepair',{kind:'core',cost:CORE_FIX,heal});paint();return true;
  }
  let tick=0;
  host.on('update',dt=>{
    const p=S.project;if(!p||S.done)return;
    const was=p.paused;p.paused=!day();if(p.paused!==was)paint();
    if(p.paused||S.client)return;p.t+=dt;   // a guest's project clock is the host's (coop.js)
    if(p.t>=p.need)finish();else if((tick+=dt)>.5){tick=0;paint();}
  });
  host.on('reset',()=>{S.project=null;S.tier=1;S.coreMax=TIERS[1].core;});

  const app={
    status(){
      const T=TIERS[S.tier??1],N=next(),night=!day();
      return {tier:S.tier,name:T.name,radius:T.radius,limit:T.limit,pieces:S.structures?.()??S.pieces?.length??0,core:[Math.ceil(S.coreHp),S.coreMax],
        mats:{scrap:S.mats?.scrap|0,parts:S.mats?.parts|0,fuel:S.mats?.fuel|0},night,day:S.day,nights:S.night,goal:S.goal|0,left:Math.ceil(session.countdown),
        project:S.project&&{name:S.project.name,left:Math.ceil(S.project.need-S.project.t),paused:S.project.paused},
        next:N&&{name:N.name,cost:N.cost,radius:N.radius,limit:N.limit,core:N.core,unlocks:N.unlocks??[]},
        why:whyNot(),fix:{cost:CORE_FIX,pct:CORE_FIX_K*100},done:!!S.done,
        unlocked:TIERS.slice(1,(S.tier??1)+1).flatMap(t=>t.unlocks??[])};
    },
    act(a){
      if(a==='start')return start();
      if(a==='fix')return fixCore();
      if(a==='night')return S.callNight?.()??'Not available';
      return 'Unknown action';
    },
  };
  window.kino.shelter.app=app;
  return {start,finish,fixCore,app};
}
