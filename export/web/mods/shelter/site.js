// Shelter step 8 (2026-12-11): Shelter on custom maps that were not made for it.
//   shelterSite(api): picks a Core spot in the start area when the map entry has no shelter.core: navmesh points round the
//     spawn that walk back to it with the doors shut, far from the zombies' barriers, flat and open round about, not on a
//     machine or wall buy; the SHELTER terminal stands about 200 away in the most open direction, facing the Core. Writes
//     api.map.shelter {core, ground, terminal, auto:true} once (terminal-booth's setup and installShelter both call it).
//   siteTools(api): the checks behind it (start area, flat, open, off the machines), also used by place.js.
//   scrapDoors(api,S): the map's bought doors cost Scrap instead of points (1 Scrap per 50 points, at least 5); electric
//     and scripted doors are left as they are. The map's own perk machines lose their prompts.
import * as THREE from 'three';
import { TIERS } from './build.js';
const V=(x,y,z)=>new THREE.Vector3(x,y,z);

export function siteTools(api){   // the checks a Core spot must pass, shared by shelterSite and the team placement (place.js)
  const world=api.world;if(!world?.query||!world.closest)return null;   // Kino and Moon: the old preview at the spawn
  const sp=world.spawn?.position??V(0,0,0),start=world.closest(sp,{x:120,y:220,z:120});if(!start)return null;
  const bars=(world.windows??world.barriers??[]).flatMap(b=>[b.inside,b.outside].filter(Boolean));
  const spots=(world.interactions??[]).filter(e=>e.kind!=='door'&&!e.shelterDoor).map(e=>e.position?.isVector3?e.position:e.position?V(...e.position):null).filter(Boolean);
  const down=V(0,-1,0),ray=new THREE.Ray();
  const hitDist=(o,d,far)=>{ray.origin.copy(o);ray.direction.copy(d);return world.raycast(ray,0,far)?.distance??Infinity;};
  const reaches=p=>{const pa=world.path(p,start);return pa.length>0&&pa.at(-1).distanceTo(start)<40;};
  const DIRS=12,dirs=Array.from({length:DIRS},(_,k)=>{const a=k/DIRS*Math.PI*2;return V(Math.cos(a),0,Math.sin(a));});
  function judge(p){   // a navmesh point -> {ok, why, open, avg, minOpen, bar, thing}
    const r={ok:false,why:'',p};
    if(Math.abs(p.y-start.y)>400||!reaches(p)){r.why='Outside the start area';return r;}   // walks back to the spawn with the doors shut
    for(let k=0;k<DIRS;k+=2){const d=dirs[k],h=hitDist(V(p.x+d.x*110,p.y+70,p.z+d.z*110),down,200);if(!(Math.abs(70-h)<22)){r.why='The ground is not flat here';return r;}}   // a ring of floor 110 out, within 22 of the spot's height
    r.open=dirs.map(d=>Math.min(600,hitDist(V(p.x,p.y+40,p.z),d,600)));
    r.minOpen=Math.min(...r.open);r.avg=r.open.reduce((s,v)=>s+v,0)/DIRS;if(r.minOpen<110){r.why='Too cramped here';return r;}
    r.bar=bars.length?Math.min(...bars.map(b=>Math.hypot(b.x-p.x,b.z-p.z))):1500;r.thing=spots.length?Math.min(...spots.map(s=>Math.hypot(s.x-p.x,s.z-p.z))):999;
    if(r.thing<140){r.why='Too close to a machine';return r;}
    r.ok=true;return r;
  }
  return {world,sp,start,dirs,hitDist,reaches,judge};
}

export function shelterSite(api){
  const map=api.map??{};
  if(api.world?.stayAt&&!api.world.lockArea)api.world.stayAt(map.shelter?.home??'receiving');   // Moon: the game stays in Griffin Station (no teleporter), from Receiving Bay
  if(map.shelter?.core)return map.shelter;
  const T=siteTools(api);if(!T)return null;
  const t0=performance.now(),{world,sp,dirs,reaches}=T;
  const cands=[];const seen=new Set();
  for(let r=0;r<=2000;r+=125)for(let k=0;k<(r?16:1);k++){
    const a=k/16*Math.PI*2+r*.001,p=world.closest(V(sp.x+Math.cos(a)*r,sp.y,sp.z+Math.sin(a)*r),{x:70,y:260,z:70});if(!p)continue;
    const key=Math.round(p.x/60)+','+Math.round(p.z/60);if(seen.has(key))continue;seen.add(key);
    const c=T.judge(p);if(!c.ok)continue;
    const spawnD=Math.hypot(p.x-sp.x,p.z-sp.z);if(spawnD<120)continue;   // not on the players' spawn
    cands.push({...c,score:c.avg+.6*Math.min(c.bar,1400)-(c.bar<600?600:0)-.15*spawnD});
  }
  if(!cands.length){console.warn('[shelter] no open spot for the Core: it stands at the spawn');return null;}
  cands.sort((a,b)=>b.score-a.score);const c=cands[0],p=c.p;
  // the terminal: 200 out in the most open direction (needs 280 clear), on the navmesh, facing the Core
  let term=null;
  for(const k of [...dirs.keys()].sort((a,b)=>c.open[b]-c.open[a])){if(c.open[k]<280)break;
    const q=world.closest(p.clone().addScaledVector(dirs[k],200),{x:30,y:120,z:30});if(q&&Math.abs(q.y-p.y)<40&&reaches(q)){term=q;break;}}
  term??=world.closest(p.clone().add(V(0,0,200)),{x:60,y:120,z:60})??p.clone().add(V(0,0,200));
  const yaw=Math.atan2(p.x-term.x,p.z-term.z)*180/Math.PI;
  map.shelter={...map.shelter,core:[p.x,p.y+49,p.z],ground:p.y,terminal:{position:[term.x,term.y,term.z],yaw},auto:true};
  console.log(`[shelter] Core site ${p.x.toFixed(0)},${p.y.toFixed(0)},${p.z.toFixed(0)}: open ${c.avg.toFixed(0)} (min ${c.minOpen.toFixed(0)}), barrier ${c.bar.toFixed(0)}, ${cands.length} candidates, ${(performance.now()-t0).toFixed(0)} ms`);
  return map.shelter;
}

export function scrapDoors(api,S,paint){
  const {world,session,toast,audio}=api;
  if(!world?.doors||!world.interactions)return 0;
  const price=d=>Math.max(5,Math.round((d.cost|0)/50)),near=new THREE.Vector3(),cam=api.camera;
  let n=0;
  const no=()=>true,hidePerks=()=>{for(const e of world.interactions)if(e.kind==='perk')Object.defineProperty(e,'hidden',{configurable:true,get:()=>no,set(){}});};hidePerks();setTimeout(hidePerks,3000);   // (a getter, so a map script that sets its own `hidden` later can't bring one back; again after 3 s for late ones) the map's own perk machines sell for points, which Shelter never gives: their prompts go (Shelter's Perk Machines are fixtures)
  // big maps (6+ doors): the base grows outward with the Core's tier. Doors ranked by distance from the Core (live: the team can
  // move it at the start); Camp opens the nearest quarter, Outpost half, Stronghold three quarters, Fortress all (2026-12-12:
  // Der Eisendrache's 16 doors sit 550-3430 from its Core, Gorod Krovi's 17 at 1840-4950, so a fixed distance per tier fits neither)
  const ours=[],SHARE=[0,.25,.5,.75,1];let rankKey='',rank=new Map();
  function needTier(d){
    const names=[...new Set(ours.map(o=>o.d.name))];if(names.length<6)return 0;
    const c=S.dbg?.corePos,key=c?`${c.x|0},${c.z|0},${names.length}`:'';
    if(key!==rankKey){rankKey=key;const far=new Map(),m=new THREE.Vector3();
      for(const o of ours){o.box.getCenter(m);const dd=c?Math.hypot(m.x-c.x,m.z-c.z):0;far.set(o.d.name,Math.min(far.get(o.d.name)??1e9,dd));}
      rank=new Map([...far].sort((a,b)=>a[1]-b[1]).map(([nm],i)=>[nm,i]));}
    const i=rank.get(d.name)??0;return SHARE.findIndex(f=>Math.ceil(names.length*f)>i);}
  const tierName=t=>TIERS[t]?.name??'a higher tier';
  for(const e of world.interactions){if(e.kind!=='door')continue;const d=world.doors.get(e.door);if(!d||d.electric)continue;
    const box=e.box;n++;ours.push({d,box});
    Object.assign(e,{kind:'custom',shelterDoor:true,
      hidden:()=>world.isOpen(d,session),
      text:()=>{const t=needTier(d);if(t>(S.tier|0))return `Door · opens at ${tierName(t)} (raise the Core's tier)`;
        return 'Open door · '+price(d)+' Scrap'+((S.mats?.scrap|0)<price(d)?' (have '+(S.mats?.scrap|0)+')':'');},
      use:()=>{const t=needTier(d);if(t>(S.tier|0)){toast(`This door opens at ${tierName(t)}`,2);return false;}
        const k=price(d);if((S.mats?.scrap|0)<k){toast(`Needs ${k-(S.mats.scrap|0)} more Scrap`,2);return false;}
        S.mats.scrap-=k;session.openDoors.add(d.name);if(d.flag)session.flags?.add?.(d.flag);world.setDoors(session);audio?.play?.('buy');toast(d.zone?'Door opened · '+d.zone:'Door opened',2);paint?.();return true;}});
    Object.defineProperty(e,'position',{configurable:true,get(){   // the prompt measures to the door's box, 50 further, as doors do
      const c=cam.position;box.clampPoint(c,near);const dd=near.distanceTo(c);return dd<1e-3?near.clone().setY(near.y+50):c.clone().addScaledVector(near.sub(c).normalize(),dd+50);}});
  }
  S.doorTier=d=>needTier(d);   // tests
  S.doorInfo=()=>{const seen=new Map();for(const o of ours)if(!seen.has(o.d.name))seen.set(o.d.name,{name:o.d.name,zone:o.d.zone??'',tier:needTier(o.d),open:world.isOpen(o.d,session),cost:price(o.d)});return [...seen.values()];};   // the SHELTER OS BASE app
  return n;
}
