// Shelter: events out in the open by day (2026-12-13, docs/fork/shelter.md "Events"). One at a time, run by the host:
// - Supply drop: a crate floats down under a canopy with a red smoke flare; open it (3 s) for Scrap, Parts and Fuel. Walkers come.
// - Stalled fuel truck: siphon it (5 s, twice) for Fuel; the noise draws walkers.
// - House fire: salvage from the burning house (4 s, three times) before it burns out.
// - Survivor's radio: answer it (5 s, walkers come); the survivor walks to the shelter and brings 3 Scrap every dawn after.
// - Horde crossing: a pack walks the road from one end of town to the other; break it (6 of 8 down) for Parts.
// Spots come from the map's EVENT_DROP_n / EVENT_ROAD_n / EVENT_FIRE_n nodes, else from the gathering piles far from the Core.
// Every model is built at load and warmed (host.warmObjects); nothing adds a light. Guests see the host's event through the
// snapshot (coop.js 'ev') and send what they finish as op 'ev'; the materials they earn go through the usual deltas.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createFlames } from '../fx/flames.js';
import { settings } from '../../settings.js';

const REACH=110,FIRST=45,GAP=[45,75],LIFE=110,FALL=8,DROP_H=1100,HORDE=8,HORDE_BREAK=6,AGGRO=520;
const TYPES={
  drop:{name:'Supply drop',start:'A supply drop is coming down',verb:'Open the supply crate',busy:'Opening',need:3,uses:1,col:'#e0503c'},
  truck:{name:'Stalled fuel truck',start:'A fuel truck stalled out on the road',verb:'Siphon fuel',busy:'Siphoning',need:5,uses:2,col:'#e8a23c'},
  fire:{name:'House fire',start:'A house is burning · salvage what you can',verb:'Salvage from the fire',busy:'Salvaging',need:4,uses:3,col:'#ff7a2a'},
  radio:{name:'Survivor',start:'A survivor is calling on the radio',verb:'Answer the radio',busy:'Talking them out',need:5,uses:1,col:'#7ad0ff'},
  horde:{name:'Horde crossing',start:'A horde is crossing the town',col:'#c84040'},
};
const REWARD={drop:{scrap:20,parts:8,fuel:3},truck:{fuel:5},fire:{scrap:12,parts:4},radio:{}};
const NOISE={drop:4,truck:3,fire:0,radio:3};

export function installEvents(api,S,ctx){
  const {host,session,enemies,scene,toast,audio,player,camera,world}=api,B=ctx.build;
  const feet=()=>B.feet(),day=()=>session.phase==='preparing'&&!S.done,DUSK=ctx.dusk??30;
  const down=new THREE.Vector3(0,-1,0);
  const floorAt=p=>{const h=world.raycast?.(new THREE.Ray(new THREE.Vector3(p.x,(p.y??S.ground)+120,p.z),down),0,500);return h?.position?h.position.y:(p.y??S.ground);};

  // ---- spots: the map's EVENT_* nodes, else far piles ----------------------------------------------------------
  let spots=null;
  function findSpots(){
    const out={drop:[],road:[],fire:[]},re=/^EVENT_(DROP|ROAD|FIRE)(?:_|$)/i,seen=new Set();
    for(const root of [world.root,scene])root?.traverse?.(o=>{const m=re.exec(o.name??'');if(!m||seen.has(o.name))return;seen.add(o.name);
      const p=o.getWorldPosition(new THREE.Vector3());out[m[1].toLowerCase()].push({pos:p,yaw:new THREE.Euler().setFromQuaternion(o.getWorldQuaternion(new THREE.Quaternion()),'YXZ').y});});
    const far=(S.piles??[]).filter(s=>s.d>520).map(s=>{const p=s.pos.clone(),k=160/Math.max(1,s.d);p.x+=(S.dbg.corePos.x-p.x)*k;p.z+=(S.dbg.corePos.z-p.z)*k;return {pos:p,yaw:s.yaw??0};}).filter(o=>!(S.piles??[]).some(q=>Math.hypot(q.pos.x-o.pos.x,q.pos.z-o.pos.z)<130));   // clear of every pile's prompt   // maps without event spots: 160 in from a far pile, toward the Core
    if(!out.drop.length)out.drop=far;if(!out.fire.length)out.fire=far;
    if(out.road.length<2)out.road=far.length>=2?far:out.road;
    for(const k in out)for(const s of out[k])s.pos.y=floorAt(s.pos);
    return out;
  }

  // ---- models (built now, warmed now, added to the scene when an event starts) ----------------------------------
  const tmp=new THREE.Color();
  function vbox(w,h,d,x,y,z,c,ry=0){const g=new THREE.BoxGeometry(w,h,d);if(ry)g.rotateY(ry);g.translate(x,y,z);return paintG(g,c);}
  function vcyl(r,h,x,y,z,c,ax=null,seg=12,r2=r){const g=new THREE.CylinderGeometry(r2,r,h,seg);if(ax==='x')g.rotateZ(Math.PI/2);if(ax==='z')g.rotateX(Math.PI/2);g.translate(x,y,z);return paintG(g,c);}
  function paintG(g,c){g.deleteAttribute('uv');tmp.set(c);const n=g.attributes.position.count,a=new Float32Array(n*3);for(let i=0;i<n;i++){a[i*3]=tmp.r;a[i*3+1]=tmp.g;a[i*3+2]=tmp.b;}g.setAttribute('color',new THREE.BufferAttribute(a,3));return g;}
  const lit=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.85,metalness:.1});
  const glowMat=c=>new THREE.MeshBasicMaterial({color:c,transparent:true,blending:THREE.AdditiveBlending,depthWrite:false,toneMapped:false});
  const mesh=(g,m)=>{const o=new THREE.Mesh(g,m);o.userData.noVisCull=true;return o;};
  const group=name=>{const g=new THREE.Group();g.name=name;g.userData.noMerge=true;g.userData.noVisCull=true;return g;};

  // supply crate under a canopy, its flare and red smoke on the ground
  const crate=group('SHELTER_ev_drop'),crateBody=group('crate'),canopy=group('canopy');
  crateBody.add(mesh(mergeGeometries([vbox(44,30,32,0,15,0,'#4d5a34'),vbox(46,4,34,0,4,0,'#3a4426'),vbox(46,4,34,0,27,0,'#3a4426'),vbox(4,31,34,-12,15,0,'#3a4426'),vbox(4,31,34,12,15,0,'#3a4426'),
    vbox(18,9,1,0,16,16.6,'#d8c040'),vbox(1,9,18,22.6,16,0,'#d8c040')]),lit));
  canopy.add(mesh(mergeGeometries([paintG(new THREE.SphereGeometry(70,12,6,0,Math.PI*2,0,Math.PI*.42).translate(0,64,0),'#d26a2a'),
    ...[[1,1],[1,-1],[-1,1],[-1,-1]].map(([a,b])=>{const g=new THREE.CylinderGeometry(.5,.5,120,4);g.rotateZ(b*.42);g.rotateX(a*.42);g.translate(a*24,62,b*24);return paintG(g,'#d8d0c0');})]),
    new THREE.MeshStandardMaterial({vertexColors:true,roughness:.9,side:THREE.DoubleSide})));
  crate.add(crateBody,canopy);
  const flare=group('SHELTER_ev_flare'),flareGlow=mesh(new THREE.SphereGeometry(3,10,8),glowMat(0xff4030));
  flare.add(mesh(vcyl(1.6,10,0,5,0,'#a02018'),lit),flareGlow);flareGlow.position.y=11;

  // the tanker: cab, tank, wheels, hazard lamps that blink
  const truck=group('SHELTER_ev_truck');
  truck.add(mesh(mergeGeometries([vbox(70,46,84,0,48,118,'#6d2a22'),vbox(66,20,4,0,60,160,'#30363a'),vbox(72,10,86,0,24,118,'#2a2a2a'),vbox(64,8,230,0,20,-14,'#2a2a2a'),
    vcyl(36,200,0,62,-30,'#b8bcc0','z',16),vcyl(37,4,0,62,70,'#8a8e92','z',16),vcyl(37,4,0,62,-130,'#8a8e92','z',16),vbox(10,10,30,0,100,-30,'#8a8e92'),
    ...[[-34,120],[34,120],[-34,-60],[34,-60],[-34,-100],[34,-100]].map(([x,z])=>vcyl(17,12,x,17,z,'#151515','x',14)),
    vbox(70,8,4,0,26,162,'#9a9a9a'),vbox(4,30,4,-26,32,-130,'#5a5a5a')]),lit));
  const lamps=mesh(mergeGeometries([new THREE.SphereGeometry(3.2,8,6).translate(-30,40,161),new THREE.SphereGeometry(3.2,8,6).translate(30,40,161),new THREE.SphereGeometry(3.2,8,6).translate(-30,40,-132),new THREE.SphereGeometry(3.2,8,6).translate(30,40,-132)]),glowMat(0xffa020));
  truck.add(lamps);

  // fire (the house fire, the flare's flame): the fx mod's flames, embers, smoke and glow; one fire far under the map at
  // load so its programs compile in the warm-up, cleared at the first frame of play
  const fx=createFlames({scene,renderer:api.renderer,low:(settings.graphics??2)<1,name:'shelter_event_fire'});
  fx.add(new THREE.Vector3(0,-9000,0),'fire');fx.build();let fxLoad=true;
  function fxSet(list){fx.fires.length=0;for(const [p,k,o] of list)fx.add(p,k,o);fx.build();}
  const fire=group('SHELTER_ev_fire');   // stays empty: the house is the map's
  // the survivor's radio: a crate, a field radio, an aerial with a blinking tip (and the flare)
  const radio=group('SHELTER_ev_radio');
  radio.add(mesh(mergeGeometries([vbox(30,22,24,0,11,0,'#6a5a3a'),vbox(20,12,12,0,28,0,'#3d4434'),vbox(16,6,1,0,29,6.2,'#202020'),vcyl(.6,46,7,56,-3,'#202020'),vbox(26,2,20,0,22.5,0,'#55482e')]),lit));
  const radioLamp=mesh(new THREE.SphereGeometry(2.2,8,6).translate(7,80,-3),glowMat(0x50c0ff));radio.add(radioLamp);

  for(const o of [crate,flare,truck,radio])host.warmObjects?.push(o);
  const MODEL={drop:[crate,flare],truck:[truck],fire:[],radio:[radio,flare],horde:[]};

  // ---- the waypoint on the HUD ---------------------------------------------------------------------------------
  const mk=document.createElement('div');mk.id='shelter-event';mk.hidden=true;
  mk.style.cssText='position:fixed;pointer-events:none;z-index:15;transform:translate(-50%,-100%);text-align:center;font:600 11px/1.25 Inter,system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#f2e6cf;text-shadow:0 1px 2px #000';
  mk.innerHTML='<div class="n"></div><div class="d" style="opacity:.75;font-weight:500"></div><div class="g" style="width:9px;height:9px;margin:3px auto 0;border:2px solid;transform:rotate(45deg)"></div>';
  document.body.append(mk);const mkN=mk.querySelector('.n'),mkD=mk.querySelector('.d'),mkG=mk.querySelector('.g');
  const pv=new THREE.Vector3();let warm=false;
  function marker(){
    const e=ev;if(!(warm||e&&e.stage<9&&api.getState?.().started)){if(!mk.hidden)mk.hidden=true;return;}
    const at=warm?camera.position.clone().add(new THREE.Vector3(0,0,-300).applyQuaternion(camera.quaternion)):e.type==='horde'?hordeCentre(e)??e.pos:e.pos;
    pv.copy(at);pv.y+=e?.type==='drop'&&e.stage===0?80:110;const d=Math.round(at.distanceTo(camera.position)/39.37);pv.project(camera);
    const W=innerWidth,H=innerHeight;let x=(pv.x+1)/2*W,y=(1-pv.y)/2*H;if(pv.z>1){x=W-x;y=H-12;}x=Math.max(40,Math.min(W-40,x));y=Math.max(40,Math.min(H-12,y));
    mk.style.left=x.toFixed(0)+'px';mk.style.top=y.toFixed(0)+'px';const T=TYPES[e?.type??'drop'];
    mkN.textContent=T.name;mkD.textContent=`${d} m`+(e&&e.type!=='horde'&&e.uses>0&&T.uses>1?` · ${e.uses} left`:'');mkG.style.borderColor=T.col;if(mk.hidden)mk.hidden=false;
  }
  host.on('warmHud',on=>{warm=!!on;marker();});

  // ---- the event ---------------------------------------------------------------------------------------------
  let ev=null,next=FIRST,seq=0,act=null,flicker=0;S.survivors=S.survivors|0;
  function show(e,on){for(const o of MODEL[e.type]??[]){if(on){if(!o.parent)scene.add(o);}else o.parent?.remove(o);}}
  function place(e){
    fxSet(e.type==='fire'?fireList(e):[]);
    const [a,b]=MODEL[e.type]??[];if(!a)return;
    a.position.copy(e.pos);a.rotation.set(0,e.yaw,0);a.updateMatrixWorld(true);
    if(b===flare){flare.position.copy(e.pos).add(new THREE.Vector3(Math.cos(e.yaw)*55,0,-Math.sin(e.yaw)*55));flare.position.y=floorAt(flare.position);flare.updateMatrixWorld(true);}
  }
  function fireList(e){   // a ring of big fires round the spot (inside the house when the map's spot is there) and a bed of small ones
    const l=[[e.pos.clone().setY(e.pos.y+4),'fire',{size:150,sub:7,embers:26,smoke:8,glow:2.4}]];
    for(let i=0;i<5;i++){const a=e.yaw+i*1.26,r=110+(i%2)*40,p=new THREE.Vector3(e.pos.x+Math.cos(a)*r,0,e.pos.z+Math.sin(a)*r);p.y=floorAt(p)+2;l.push([p,'fire',{size:70+(i%3)*25,sub:4,embers:10,smoke:i%2?3:0}]);}
    return l;
  }
  function pick(type){
    const list=type==='truck'||type==='horde'?spots.road:type==='fire'?spots.fire:spots.drop;if(!list?.length)return null;
    const f=feet(),ok=list.filter(s=>s.pos.distanceTo(f)>500);const s=(ok.length?ok:list)[Math.floor(Math.random()*(ok.length?ok:list).length)];return s;
  }
  function start(type){
    spots??=findSpots();const s=pick(type);if(!s)return null;
    const e={id:++seq,type,pos:s.pos.clone(),yaw:s.yaw??0,t:0,life:LIFE,stage:type==='drop'?0:1,uses:TYPES[type].uses??0,zs:[]};
    if(type==='horde'){const far=spots.road.filter(r=>r!==s&&r.pos.distanceTo(s.pos)<3500).sort((a,b)=>b.pos.distanceTo(s.pos)-a.pos.distanceTo(s.pos))[0];if(!far)return null;e.to=far.pos.clone();e.life=150;
      for(let i=0;i<HORDE;i++){const at=s.pos.clone().add(new THREE.Vector3((i%4)*40-60,0,Math.floor(i/4)*40-20));const z=walker(at);if(z){z.shWalk={to:e.to,id:e.id};e.zs.push(z);}}
      if(!e.zs.length)return null;}
    ev=e;show(e,true);place(e);announce(e);return e;
  }
  function announce(e){toast(TYPES[e.type].start,3.2);audio?.play?.('buy',.5);}
  function walker(at){if(S.client)return null;let z=null;try{z=enemies.spawn(at.clone(),null,'zombie');}catch{}if(z){z.tempo=true;session.spawned--;}return z;}
  function noise(e,n){if(S.client||!n)return;for(let i=0;i<n;i++){const a=Math.random()*Math.PI*2,r=420+Math.random()*200;walker(new THREE.Vector3(e.pos.x+Math.cos(a)*r,e.pos.y,e.pos.z+Math.sin(a)*r));}}
  function end(why){if(!ev)return;show(ev,false);if(ev.type==='fire'||fx.fires.length)fxSet([]);if(why)toast(why,2.4);for(const z of ev.zs)if(z.shWalk)z.shWalk=null;act=null;ev=null;next=GAP[0]+Math.random()*(GAP[1]-GAP[0]);}
  const hordeCentre=e=>{const zs=e.zs.filter(z=>z.state!=='dead'&&enemies.list.includes(z));if(!zs.length)return null;const c=new THREE.Vector3();for(const z of zs)c.add(z.root.position);return c.multiplyScalar(1/zs.length);};

  // the horde walks the road; a player close by turns them on him (shelter.js asks S.evTarget for zombies with shWalk)
  S.evTarget=z=>{
    const w=z.shWalk;if(!w)return null;const p=z.root.position,f=feet();
    if(Math.hypot(f.x-p.x,f.z-p.z)<AGGRO||Math.hypot(w.to.x-p.x,w.to.z-p.z)<140||!day()){z.shWalk=null;return null;}
    return w.t??={barrier:true,position:w.to};
  };

  // what one use gives (on whoever finished it; guests' materials reach the host as deltas)
  function grant(type){
    const r=REWARD[type],got=[];for(const k in r){S.mats[k]=(S.mats[k]|0)+r[k];got.push(`+${r[k]} ${k[0].toUpperCase()+k.slice(1)}`);}
    if(type==='radio')toast('A survivor is on the way · 3 Scrap each dawn',3);else toast(got.join('  ')+' · to the stores',2.4);
    audio?.play?.('board',.8);ctx.paint?.();
  }
  function used(e,remote){   // host: one use of the event spent
    if(!e||e.uses<=0)return false;e.uses--;noise(e,NOISE[e.type]);if(e.type==='radio')S.survivors=(S.survivors|0)+1;
    if(e.uses<=0)setTimeout(()=>{if(ev===e)end(e.type==='drop'?'':e.type==='truck'?'The truck is dry':e.type==='fire'?'Nothing left to salvage':'');},remote?0:600);
    return true;
  }
  const P={
    find(){
      const e=ev;if(!e||e.type==='horde'||e.stage!==1||e.uses<=0||!day())return null;
      const f=feet(),d=Math.hypot(e.pos.x-f.x,e.pos.z-f.z);if(d>REACH)return null;const T=TYPES[e.type];
      if(act)return {text:`${T.busy} · ${Math.max(0,T.need-act.t).toFixed(1)} s · stay close`,distance:1};   // an event outranks the scrap piles and pieces round it
      return {text:`${T.verb} · ${T.need} s${e.type==='truck'?' (noisy)':''}`,distance:1};
    },
    use(){const e=ev;if(!e||act||e.stage!==1||e.uses<=0)return false;act={id:e.id,t:0};audio?.play?.('board',.5);return true;}
  };(host.prompts??=[]).push(P);

  // ---- each frame ----------------------------------------------------------------------------------------------
  host.on('update',dt=>{
    if(fxLoad&&api.getState?.().started){fxLoad=false;if(!ev)fxSet([]);}
    if(dt&&fx.fires.length)fx.update(dt,{fog:scene.fog});
    if(!dt)return;flicker+=dt;
    if(ev&&!day()&&!S.client)end(ev.type==='horde'?'':`Dusk · the ${TYPES[ev.type].name.toLowerCase()} is lost`);
    if(!S.client&&day()&&!ev&&session.countdown>DUSK+70&&(next-=dt)<=0){const pool=['drop','truck','fire','radio','horde'];start(pool[Math.floor(Math.random()*pool.length)]);if(!ev)next=20;}
    const e=ev;
    if(e){
      e.t+=dt;
      if(e.type==='drop'){const k=Math.min(1,e.t/FALL);if(e.stage===0&&k>=1&&!S.client){e.stage=1;e.life=e.t+LIFE;noise(e,2);toast('The supply drop is down',2);}
        crate.position.set(e.pos.x,e.pos.y+(e.stage===0?DROP_H*(1-k):0),e.pos.z);crate.rotation.z=e.stage===0?Math.sin(e.t*1.3)*.08:0;canopy.visible=e.stage===0;crate.updateMatrixWorld(true);}
      if(MODEL[e.type]?.includes(flare)){flareGlow.scale.setScalar(1+.35*Math.sin(flicker*23)+.2*Math.sin(flicker*7));flare.updateMatrixWorld(true);if(!fx.fires.length)fxSet([[flare.position.clone().setY(flare.position.y+11),'torch',{size:16,sub:2,embers:4,smoke:4,glow:2,hot:.6}]]);}
      if(e.type==='truck'){lamps.visible=Math.sin(flicker*6)>0;}
      if(e.type==='radio'){radioLamp.visible=Math.sin(flicker*4)>-.2;}
      if(e.type==='fire'&&!S.client){const k=e.t/e.life;if(k>.6&&!e.dim){e.dim=1;for(const f of fx.fires)f.size*=.7;fx.build();}}   // it burns down
      if(e.type==='horde'&&!S.client){const out=e.zs.filter(z=>z.state==='dead'||!enemies.list.includes(z)).length;
        if(out>=HORDE_BREAK&&!e.done){e.done=true;S.mats.parts=(S.mats.parts|0)+6;S.mats.scrap=(S.mats.scrap|0)+10;toast('The horde is broken · +6 Parts  +10 Scrap',3);audio?.play?.('buy');ctx.paint?.();end('');}
        else if(e.t>e.life)end('');}
      else if(!S.client&&e.stage===1&&e.t>e.life)end(`The ${TYPES[e.type].name.toLowerCase()} is gone`);
    }
    if(act){const f=feet();if(!ev||ev.id!==act.id||Math.hypot(ev.pos.x-f.x,ev.pos.z-f.z)>REACH+20||session.phase==='reviving'){act=null;toast('Stopped',1);}
      else if((act.t+=dt)>=TYPES[ev.type].need){const e=ev;act=null;grant(e.type);if(S.client)S.coop?.op?.({a:'ev',id:e.id});else used(e,false);}}
    marker();
  });

  host.on('shelterDawn',()=>{if(!S.client&&S.survivors>0){const n=3*S.survivors;S.mats.scrap=(S.mats.scrap|0)+n;toast(`Survivors scavenged ${n} Scrap overnight`,2.6);ctx.paint?.();}});
  host.on('reset',()=>{if(ev)end('');next=FIRST;S.survivors=0;});

  // ---- co-op: the host's event in the snapshot -------------------------------------------------------------------
  return {
    snap:()=>ev?[ev.id,ev.type,Math.round(ev.pos.x),Math.round(ev.pos.y),Math.round(ev.pos.z),Math.round(ev.yaw*100)/100,ev.stage,ev.uses,Math.round(ev.t*10)/10,Math.round(ev.life)]:0,
    sync(a){   // guest
      if(!a){if(ev){show(ev,false);fxSet([]);ev=null;act=null;}return;}
      const [id,type,x,y,z,yaw,stage,uses,t,life]=a;
      if(!ev||ev.id!==id){if(ev)show(ev,false);ev={id,type,pos:new THREE.Vector3(x,y,z),yaw,t,life,stage,uses,zs:[]};show(ev,true);place(ev);announce(ev);}
      if(ev.stage===0&&stage===1)toast('The supply drop is down',2);
      Object.assign(ev,{stage,uses,life});if(Math.abs(ev.t-t)>1)ev.t=t;
    },
    op(m){if(ev&&m.id===ev.id)used(ev,true);},   // host: a guest finished a use
    start,end,prompt:P,get ev(){return ev;},spots:()=>spots??=findSpots(),
  };
}
