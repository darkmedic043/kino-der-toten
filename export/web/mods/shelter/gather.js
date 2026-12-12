// Shelter step 2, gathering (2026-12-11, docs/fork/shelter.md): Scrap, Parts and Fuel instead of points.
// Piles stand round the map (a Shelter map lists them in <dir>/piles.json; other maps get spots picked off the navmesh):
// melee one (or press the use key) to take a share into your backpack, which holds 20; it only counts once you carry it
// to the Core (walk up to it). Day kills sometimes drop Scrap or Parts; night kills drop nothing. Going down in co-op
// drops the pack where you fell. Every dawn the emptied piles come back, from night 2 only the ones further out.
// Materials aren't spent yet: building (step 4) and the tiers (step 5) spend S.mats.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CollisionWorld } from '../../collision-world.js';

export const KINDS={
  scrap:{label:'Scrap heap',hits:3,size:2,r:50,give:()=>({scrap:2+(Math.random()<.5)})},
  wreck:{label:'Wreck',hits:5,size:2.3,r:100,give:last=>({scrap:3,parts:last||Math.random()<.2?1:0})},
  crate:{label:'Parts crate',hits:2,size:1.3,r:28,give:last=>({parts:1,scrap:last?1+(Math.random()<.5):0})},
  fuel:{label:'Fuel can',hits:1,size:1.4,r:14,give:()=>({fuel:1})},
};
const PACK=20,REACH=80,DELIVER=210,PICK=70,SWING_DELAY=.15;
const MATS=['scrap','parts','fuel'],NAME={scrap:'Scrap',parts:'Parts',fuel:'Fuel'};
export const sumMats=m=>MATS.reduce((a,k)=>a+(m[k]|0),0);
export const fmtMats=m=>MATS.filter(k=>m[k]>0).map(k=>`${m[k]} ${NAME[k]}`).join(' · ');

// ---- models: boxes with vertex colours, one merged geometry per kind, drawn as one InstancedMesh each ------------
export function boxGeo(w,h,d,x,y,z,col,ry=0,rz=0){
  const g=new THREE.BoxGeometry(w,h,d);g.rotateZ(rz);g.rotateY(ry);g.translate(x,y,z);
  const c=new THREE.Color(col),n=g.attributes.position.count,a=new Float32Array(n*3);
  for(let i=0;i<n;i++){a[i*3]=c.r;a[i*3+1]=c.g;a[i*3+2]=c.b;}
  g.setAttribute('color',new THREE.BufferAttribute(a,3));return g;
}
function model(kind){
  const r=(()=>{let s=kind.length*977;return()=>(s=(s*16807)%2147483647)/2147483647;})();   // the same heap every time
  const parts=[];
  if(kind==='scrap'||kind==='wreck'){
    const big=kind==='wreck',n=big?14:8,R=big?44:24;
    for(let i=0;i<n;i++){const a=r()*Math.PI*2,d=r()*R*.7,w=(8+r()*16)*(big?1.5:1),h=(3+r()*8)*(big?1.4:1);
      parts.push(boxGeo(w,h,(6+r()*12)*(big?1.4:1),Math.cos(a)*d,h/2+r()*(big?14:6)*(1-d/R),Math.sin(a)*d,[0x6b5a48,0x7a4426,0x4d5257,0x8a7a5a,0x5c3a22][i%5],r()*3,(r()-.5)*.6));}
    if(big)parts.push(boxGeo(70,22,34,0,11,0,0x3a3633,.3,.08),boxGeo(30,4,30,8,24,-4,0x6b2a1e,.5,.2));   // a car shell under the junk
  }else if(kind==='crate'){
    parts.push(boxGeo(34,26,24,0,13,0,0x3f5a3a),boxGeo(35,3,25,0,22,0,0x2c3f29),boxGeo(10,6,25.5,0,13,0,0xd6b23a));   // olive crate, lid band, yellow stencil
    parts.push(boxGeo(14,9,12,26,4.5,6,0x4d5257,.4));
  }else{
    parts.push(boxGeo(13,20,7,0,10,0,0xa3241a),boxGeo(4,4,3,3,22,0,0x2a2a2a),boxGeo(9,2,2,-1,21.5,0,0xa3241a));   // a red jerry can
  }
  const g=mergeGeometries(parts);for(const p of parts)p.dispose();g.scale(KINDS[kind].size,KINDS[kind].size,KINDS[kind].size);return g;
}

export function installGathering(api,S,ctx){
  const {host,session,world,scene,toast,audio,player,camera}=api,K=window.kino;
  const {corePos,entry,paint}=ctx;
  S.mats={scrap:0,parts:0,fuel:0};S.pack={scrap:0,parts:0,fuel:0};S.packMax=PACK;
  const piles=[];S.piles=piles;
  const mat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.85,metalness:.15});
  const root=new THREE.Group();root.name='SHELTER_piles';root.userData.noMerge=true;root.userData.noVisCull=true;scene.add(root);
  const meshes={},hidden=new THREE.Matrix4().makeScale(0,0,0),m4=new THREE.Matrix4(),q=new THREE.Quaternion(),v=new THREE.Vector3();
  const down=new THREE.Vector3(0,-1,0);
  const floorAt=p=>{const hit=world.raycast?.(new THREE.Ray(new THREE.Vector3(p.x,(p.y??ctx.ground)+90,p.z),down),0,400);return hit?.position?hit.position.y:(p.y??ctx.ground);};

  // drops (day kills) and dropped packs: a small pool of pickups made at setup
  const dropGeo=new THREE.OctahedronGeometry(6),dropMats={scrap:new THREE.MeshStandardMaterial({color:0x8a7a5a,emissive:0xb08a3a,emissiveIntensity:.9}),
    parts:new THREE.MeshStandardMaterial({color:0x3f5a3a,emissive:0x7cff4a,emissiveIntensity:.9}),pack:new THREE.MeshStandardMaterial({color:0x5c4a32,emissive:0xffb347,emissiveIntensity:.7})};
  const pickups=[];
  for(let i=0;i<14;i++){const o=new THREE.Mesh(dropGeo,Object.values(dropMats)[i%3]);   // each material on a mesh at load, so all three compile then
    o.visible=false;o.userData.noMerge=true;root.add(o);pickups.push({o,live:false,mats:null,t:0});}

  function build(spots){
    const byKind={};for(const s of spots)(byKind[s.kind]??=[]).push(s);
    for(const [kind,list] of Object.entries(byKind)){
      if(!KINDS[kind])continue;
      const im=new THREE.InstancedMesh(model(kind),mat,list.length);im.frustumCulled=false;im.castShadow=true;im.receiveShadow=true;im.userData.noMerge=true;
      meshes[kind]=im;root.add(im);
      list.forEach((s,i)=>{s.mesh=im;s.i=i;s.hits=KINDS[kind].hits;s.max=s.hits;s.yaw=((s.x*7.3+s.z*3.1)%6.283);s.pos.y=floorAt(s.pos);s.d=Math.hypot(s.pos.x-corePos.x,s.pos.z-corePos.z);piles.push(s);place(s);});
      im.instanceMatrix.needsUpdate=true;
    }
  }
  function place(s){   // a heap shrinks as it is picked over
    collide(s);
    if(s.hits<=0){s.mesh.setMatrixAt(s.i,hidden);return;}
    const k=.55+.45*s.hits/s.max;q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP,s.yaw);
    s.mesh.setMatrixAt(s.i,m4.compose(s.pos,q,v.set(.8+.2*k,k,.8+.2*k)));
  }
  // collision (players and bullets, not the zombies' routes): one box round the bulk of the pile, shrinking with it
  const COL={scrap:[36,14,36,0],wreck:[72,26,36,.3],crate:[36,27,26,0]};   // local w, h, d before KINDS.size, and the model's own turn
  function collide(s){
    if(s.dyn){const j=world.dynamic.indexOf(s.dyn);if(j>=0)world.dynamic.splice(j,1);s.dyn=null;}
    const c=COL[s.kind];if(!c||s.hits<=0)return;
    const k=.55+.45*s.hits/s.max,sz=KINDS[s.kind].size,xz=(.8+.2*k)*sz,h=c[1]*k*sz;
    const g=new THREE.BoxGeometry(c[0]*xz,h,c[2]*xz);g.translate(0,h/2,0);g.rotateY(s.yaw+c[3]);g.translate(s.pos.x,s.pos.y,s.pos.z);g.computeBoundingBox();
    s.dyn={name:'shelter pile',collider:new CollisionWorld(g),box:g.boundingBox.clone(),enabled:true,window:true,shoot:true};world.dynamic.push(s.dyn);
  }
  const ready=(async()=>{
    let spots=null;
    if(entry?.dir&&entry?.shelter?.piles){try{const r=await fetch(entry.dir+entry.shelter.piles);if(r.ok){const j=await r.json(),sc=j.scale??1;
      spots=j.piles.map(([x,z,kind])=>({kind,x,z,pos:new THREE.Vector3(x*sc,ctx.ground,z*sc)}));}}catch(e){console.warn('[shelter] piles',e);}}
    build(spots??autoSpots());
  })();
  (host.pending??=[]).push(ready);

  function autoSpots(){   // a map not made for Shelter: spots off the navmesh round the Core, kept apart; about 10 of them reachable with every door shut, since the doors cost Scrap and the team starts with none
    const kinds=['scrap','scrap','scrap','crate','scrap','wreck','crate','fuel'],home=[],far=[],HOME=10,ALL=28;
    const box=new THREE.Box3(),add=v=>{if(v&&Number.isFinite(v.x))box.expandByPoint(v);};   // custom maps: inside what the map's spawn, doors, machines and windows span, a guard against navmesh outside the play space (Cheese Cube is a tower: its floors climb to 4,700)
    add(world.spawn?.position);for(const e of world.interactions??[])if(e.kind&&e.kind!=="custom")add(e.box?.getCenter?e.box.getCenter(new THREE.Vector3()):e.position?.isVector3?e.position:null);for(const b of world.windows??world.barriers??[])add(b.position);
    box.expandByVector(new THREE.Vector3(500,250,500));
    const playable=p=>world.playableAt?world.playableAt(p):box.isEmpty()||box.containsPoint(p);   // Kino and Moon: inside a play zone (not the zombies' own spaces)
    const g=new THREE.Vector3(corePos.x,ctx.ground,corePos.z),reach=p=>{const pa=world.path?.(p,g);return !pa||pa.length>0&&pa.at(-1).distanceTo(g)<60;};
    const tp=api.map?.shelter?.terminal?.position,near=(p,d)=>home.some(o=>o.distanceTo(p)<d)||far.some(o=>o.distanceTo(p)<d)||!!tp&&Math.hypot(p.x-tp[0],p.z-tp[2])<120;   // and clear of the SHELTER terminal
    for(const [r0,gap] of [[250,160],[170,105]])for(let tries=0;tries<260&&home.length<HOME;tries++){   // first the home piles: close in and 160 apart, then tighter (170 from the Core, 105 apart), so a small first room (Moon's Receiving Bay, Kino's lobby) still gets its 10
      const a=Math.random()*Math.PI*2,r=r0+Math.random()*(1000-r0),p=world.closest?.(new THREE.Vector3(corePos.x+Math.cos(a)*r,ctx.ground,corePos.z+Math.sin(a)*r),{x:120,y:400,z:120});
      if(!p||Math.hypot(p.x-corePos.x,p.z-corePos.z)<r0||near(p,gap)||!playable(p)||!reach(p))continue;
      home.push(p);
    }
    for(let tries=0;tries<700&&home.length+far.length<ALL;tries++){
      const a=Math.random()*Math.PI*2,r=300+Math.random()*2200,p=world.closest?.(new THREE.Vector3(corePos.x+Math.cos(a)*r,ctx.ground,corePos.z+Math.sin(a)*r),{x:120,y:400,z:120});
      if(!p||Math.hypot(p.x-corePos.x,p.z-corePos.z)<250||near(p,220))continue;
      if(!playable(p))continue;
      if(reach(p)){if(home.length<HOME)home.push(p);else if(far.length<ALL-HOME)far.push(p);}
      else if(far.length<ALL-Math.max(home.length,HOME)||tries>500)far.push(p);
    }
    return [...home,...far].slice(0,ALL).map((p,i)=>({kind:kinds[i%kinds.length],x:p.x,z:p.z,pos:p}));
  }

  // ---- taking from a pile: a melee swing that lands near one, or the use key -----------------------------------
  const feet=()=>player.getFeetPosition?.()??camera.position;
  function nearest(maxD,facing){
    const f=feet(),fw=facing?camera.getWorldDirection(new THREE.Vector3()):null;let best=null,bd=maxD;
    for(const s of piles){if(s.hits<=0)continue;const dx=s.pos.x-f.x,dz=s.pos.z-f.z,d=Math.hypot(dx,dz)-KINDS[s.kind].r;
      if(d>=bd||Math.abs(s.pos.y-f.y)>110)continue;if(fw&&d>30&&(dx*fw.x+dz*fw.z)/Math.hypot(dx,dz)<.2)continue;best=s;bd=d;}
    return best;
  }
  const room=()=>S.packMax-sumMats(S.pack);
  let fullAt=-99;
  function takeFrom(s){
    if(!s||s.hits<=0||S.done)return false;
    if(room()<=0){if(session.time-fullAt>3){fullAt=session.time;toast('Backpack full · carry it to the Core',2.5);}return false;}
    const last=s.hits===1,got=S.roles?.pileBonus?.(KINDS[s.kind].give(last))??KINDS[s.kind].give(last);s.hits--;place(s);s.mesh.instanceMatrix.needsUpdate=true;
    const added=addToPack(got);audio?.play?.(s.kind==='fuel'?'buy':'board',.7);
    toast(`+${fmtMats(added)||'nothing'}${last?` · ${KINDS[s.kind].label} picked clean`:''} · pack ${sumMats(S.pack)}/${S.packMax}`,1.6);
    host.emit('shelterGather',{kind:s.kind,got:added,i:piles.indexOf(s),hits:s.hits});paint();return true;
  }
  function addToPack(got){const added={};for(const k of MATS){const n=Math.min(got[k]|0,room());if(n>0){S.pack[k]+=n;added[k]=n;}}return added;}

  let lastMelee=0,swingAt=-1;
  (host.prompts??=[]).push({
    find(){if(S.done)return null;const s=nearest(REACH,false);if(!s)return null;
      return {text:`${KINDS[s.kind].label} · melee or use to scavenge${room()<=0?' (pack full)':''}`,distance:Math.max(1,Math.hypot(s.pos.x-feet().x,s.pos.z-feet().z)-KINDS[s.kind].r)};},
    use(){return takeFrom(nearest(REACH,false));}
  });

  // ---- day-kill drops ------------------------------------------------------------------------------------------
  function drop(at,mats,pack=false){
    const p=pickups.find(x=>!x.live)??pickups.reduce((a,b)=>a.t<b.t?a:b);
    p.live=true;p.mats=mats;p.t=pack?Infinity:45;p.pack=pack;p.o.material=pack?dropMats.pack:mats.parts?dropMats.parts:dropMats.scrap;
    p.o.position.set(at.x,floorAt(at)+10,at.z);p.o.scale.setScalar(pack?1.8:1);p.o.visible=true;p.o.updateMatrix();p.o.updateMatrixWorld(true);
  }
  host.on('kill',e=>{
    if(e.remote||S.done||session.phase!=='preparing')return;   // night kills give nothing
    const at=e.enemy?.root?.position??e.at;if(!at)return;
    const r=Math.random();
    if(r<.04)drop(at,{parts:1});else if(r<.19)drop(at,{scrap:1+Math.floor(Math.random()*3)});
  });
  host.on('goingDown',()=>{if(sumMats(S.pack)>0){drop(feet(),{...S.pack},true);for(const k of MATS)S.pack[k]=0;toast('You dropped your pack',3);paint();}});

  // ---- delivering, pickups, the swing --------------------------------------------------------------------------
  host.on('update',dt=>{
    if(S.done||!api.getState?.().started)return;
    const f=feet(),now=session.time;
    const m=session.meleeLeft??0;if(m>lastMelee+.05)swingAt=now+SWING_DELAY;lastMelee=m;
    if(swingAt>0&&now>=swingAt){swingAt=-1;takeFrom(nearest(REACH,true));}
    if(sumMats(S.pack)>0&&session.phase!=='reviving'&&Math.hypot(f.x-corePos.x,f.z-corePos.z)<DELIVER&&Math.abs(f.y-ctx.ground)<150){
      const d={...S.pack};for(const k of MATS){S.mats[k]+=S.pack[k];S.pack[k]=0;}
      audio?.play?.('buy',.8);toast(`Delivered ${fmtMats(d)} to the Core`,2.5);host.emit('shelterDeliver',d);paint();
    }
    for(const p of pickups){if(!p.live)continue;
      p.o.rotation.y+=dt*2;p.o.position.y+=Math.sin(now*3+p.o.id)*dt*4;p.o.updateMatrix();p.o.updateMatrixWorld(true);
      if((p.t-=dt)<=0){p.live=false;p.o.visible=false;continue;}
      if(session.phase==='reviving'||Math.hypot(p.o.position.x-f.x,p.o.position.z-f.z)>PICK||Math.abs(p.o.position.y-f.y)>120)continue;
      if(room()<=0){if(now-fullAt>3){fullAt=now;toast('Backpack full · carry it to the Core',2.5);}continue;}
      const added=addToPack(p.mats);for(const k of MATS)p.mats[k]=(p.mats[k]|0)-(added[k]|0);
      audio?.play?.('buy',.5);toast(`+${fmtMats(added)} · pack ${sumMats(S.pack)}/${S.packMax}`,1.6);paint();
      if(sumMats(p.mats)<=0){p.live=false;p.o.visible=false;}
    }
  });

  // ---- dawn: emptied piles come back; from night 2 only those further out than the last ring -------------------
  function refill(night){
    if(!piles.length)return 0;
    const far=Math.max(...piles.map(s=>s.d)),minD=Math.min(far*.55,Math.max(0,night-1)*4*39.37);let n=0;
    for(const s of piles)if(s.hits<s.max&&s.d>=minD){s.hits=s.max;place(s);n++;}
    for(const im of Object.values(meshes))im.instanceMatrix.needsUpdate=true;
    return n;
  }
  host.on('shelterDawn',({night})=>{const n=refill(night);if(n)setTimeout(()=>toast(`${n} pile${n===1?'':'s'} turned up again${night>1?', further out':''}`,3),2500);});
  host.on('reset',()=>{
    for(const k of MATS){S.mats[k]=0;S.pack[k]=0;}
    for(const s of piles){s.hits=s.max;place(s);}for(const im of Object.values(meshes))im.instanceMatrix.needsUpdate=true;
    for(const p of pickups){p.live=false;p.o.visible=false;}
  });
  return {piles,place:s=>{place(s);s.mesh.instanceMatrix.needsUpdate=true;},refill,take:()=>takeFrom(nearest(REACH,false)),drop};   // take/drop: tests and the console
}
