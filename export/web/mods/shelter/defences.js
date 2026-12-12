// Shelter step 5, defences and services (2026-12-11, docs/fork/shelter.md). The pieces are placed from build.js's
// DEFENCES tab (and the Gate from STRUCTURES); this file runs them:
//   Light turret (Outpost), Twin turret (Stronghold, needs power), Heavy turret (Fortress, needs power, splash):
//     a tripod base (build.js instance) and a turning head (an instanced mesh here, the same material, so nothing
//     compiles mid-game); they shoot the nearest zombie in sight, tracers from one pooled line set.
//   Generator (Stronghold): powers what needs power within POWER_R; burns 1 Fuel from the stores at each dusk
//     (a dry one stays off that night), runs free by day.
//   Spike strip (Outpost): zombies crossing it walk at 45% and bleed; each tick wears the strip.
//   Electric fence (Stronghold, needs power): a zombie tearing at it is shocked (damage, a bolt) and the fence
//     takes half the hit.
//   MEDIC (Outpost, SHELTER app): a kit for 10 Parts, one held, one a day; the hit that would put you down leaves
//     you at 60% with 3 s of cover instead.
//   RADIO (Stronghold, SHELTER app): 3 Fuel by day calls a supply drop that lands at dawn (Scrap, Parts, max ammo).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { zombieHealth } from '../../rules.js';
import { boxGeo, fmtMats } from './gather.js';
import { PIECES, TURRET_Y } from './build.js';

export const TURRETS={   // range in units, rate in shots a second, damage = zombie health x k + c
  turret:{range:700,rate:4,k:.1,c:18,turn:7,slots:4},
  twin:{range:850,rate:9,k:.09,c:16,turn:8,slots:3,power:true,barrels:2},
  heavy:{range:1100,rate:1.2,k:.55,c:80,turn:3,slots:2,power:true,splash:110},
};
export const POWER_R=900,MEDIC={parts:10},RADIO={fuel:3},DROP={scrap:35,parts:15};
const SLOW=.45,UP=new THREE.Vector3(0,1,0);

function head(kind){   // pointing +x, pivot at the origin
  const p=[];
  if(kind==='turret'){p.push(boxGeo(22,12,14,2,0,0,0x4b5320),boxGeo(26,3,3,24,1,0,0x2a2a2a),boxGeo(8,8,6,-2,-3,10,0x3d4a2c),boxGeo(6,4,3,4,8,0,0x1f1f1f),boxGeo(4,6,4,36,1,0,0x1a1a1a));}
  else if(kind==='twin'){p.push(boxGeo(26,14,20,0,0,0,0x5a6236),boxGeo(3,24,32,14,2,0,0x5d666c));for(const z of [-5,5])p.push(boxGeo(28,3,3,27,1,z,0x2a2a2a),boxGeo(4,5,5,40,1,z,0x1a1a1a));p.push(boxGeo(10,10,8,-12,0,0,0x3d4a2c));}
  else{p.push(boxGeo(34,18,26,0,0,0,0x3b4248),boxGeo(44,6,6,36,2,0,0x2a2a2a),boxGeo(6,9,9,60,2,0,0x1a1a1a),boxGeo(12,12,18,-18,0,0,0x2f3438),boxGeo(10,6,3,2,12,8,0x6b7a3a));}
  const g=mergeGeometries(p);for(const x of p)x.dispose();return g;
}
const MUZZLE={turret:[[38,1,0]],twin:[[42,1,-5],[42,1,5]],heavy:[[63,2,0]]};

export function installDefences(api,S,ctx){
  const {host,session,data,enemies,world,scene,toast,audio}=api,K=window.kino,B=ctx.build,paint=ctx.paint??(()=>{});
  const root=new THREE.Group();root.name='SHELTER_defences';root.userData.noMerge=true;root.userData.noVisCull=true;scene.add(root);
  const m4=new THREE.Matrix4(),q=new THREE.Quaternion(),one=new THREE.Vector3(1,1,1),zero=new THREE.Matrix4().makeScale(0,0,0),white=new THREE.Color(1,1,1);
  const heads={};
  for(const [k,T] of Object.entries(TURRETS)){   // made now (zero scale, colours set) so the program is the bases' own and links at load
    const im=new THREE.InstancedMesh(head(k),B.mat,T.slots);im.frustumCulled=false;im.castShadow=im.receiveShadow=true;im.userData.noMerge=true;
    for(let i=0;i<T.slots;i++){im.setMatrixAt(i,zero);im.setColorAt(i,white);}
    heads[k]={im,free:[...Array(T.slots).keys()].reverse(),live:[]};root.add(im);
  }
  // tracers: one line set, segments written per frame while any is alive
  const NT=48,tPos=new Float32Array(NT*6),tGeo=new THREE.BufferGeometry();tGeo.setAttribute('position',new THREE.BufferAttribute(tPos,3));tGeo.setDrawRange(0,0);
  const tMat=new THREE.LineBasicMaterial({color:0xffe2a0,transparent:true,opacity:.9,blending:THREE.AdditiveBlending,depthWrite:false});
  const lines=new THREE.LineSegments(tGeo,tMat);lines.frustumCulled=false;lines.renderOrder=6;root.add(lines);
  {const w=new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(),new THREE.Vector3(0,10,0)]),tMat);w.frustumCulled=false;host.warmObjects?.push(w);}
  const tracers=[];
  function tracer(a,b){if(tracers.length>=NT)tracers.shift();tracers.push({a:a.clone(),b:b.clone(),t:.06});}

  // ---- power ------------------------------------------------------------------------------------------------------
  const gens=()=>S.pieces.filter(p=>p.kind==='gen');
  const running=g=>!g.off&&g.run!==false;
  const powered=p=>gens().some(g=>running(g)&&Math.hypot(g.x-p.x,g.z-p.z)<POWER_R);
  const dim=new THREE.Color(.5,.56,.72),dry=new THREE.Color(.45,.42,.38);
  let powerT=0;
  function powerLook(){   // pieces that need power look cold blue-grey without it; a dry generator looks dull
    for(const p of S.pieces){const P=PIECES[p.kind];let want=p.col;
      if(P.power)want=powered(p)?null:dim;else if(p.kind==='gen')want=running(p)||p.off?null:dry;else continue;
      if(want!==p.col){p.col=want;B.shade(p);}}
  }
  host.on('shelterDusk',()=>{
    const gs=gens().filter(g=>!g.off);if(!gs.length||S.client)return;let burned=0,out=0;   // a guest: the host burns the team's Fuel
    for(const g of gs){if((S.mats.fuel|0)>=1){S.mats.fuel-=1;burned++;g.run=true;}else{g.run=false;out++;}}
    toast(out?`No Fuel for ${out===gs.length?'the generator':out+' generator'+(out>1?'s':'')} · it stays off tonight`:`Generator${burned>1?'s':''} running · ${burned} Fuel burned`,3);
    host.emit('shelterPower',{burned,dry:out});paint();powerLook();
  });
  host.on('shelterBuild',({kind})=>{
    if(kind!=='gen')return;const g=S.pieces.filter(p=>p.kind==='gen').at(-1);if(!g)return;
    if(session.phase==='fighting'){if((S.mats.fuel|0)>=1){S.mats.fuel-=1;g.run=true;toast('Generator running · 1 Fuel burned',2);}else{g.run=false;toast('No Fuel · the generator starts at dawn',2.4);}paint();}
    else g.run=true;
    powerLook();
  });

  // ---- turrets ----------------------------------------------------------------------------------------------------
  const zh=()=>zombieHealth(session.round,data.rules);
  const alive=z=>z.state!=='dead'&&z.health>0&&enemies.list.includes(z);
  const shotSnd=k=>k==='heavy'?data.weapons?.l96a1_zm??data.weapons?.hk21_zm:data.weapons?.hk21_zm;
  function sync(){   // a head for every turret piece; freed when its piece is gone
    for(const [k,H] of Object.entries(heads)){
      for(let i=H.live.length-1;i>=0;i--){const t=H.live[i];if(S.pieces.includes(t.p))continue;H.im.setMatrixAt(t.slot,zero);H.im.instanceMatrix.needsUpdate=true;H.free.push(t.slot);H.live.splice(i,1);}
      for(const p of S.pieces)if(p.kind===k&&!p.head){const slot=H.free.pop();if(slot==null)continue;
        const t={p,slot,yaw:p.rot*Math.PI/2,target:null,re:0,fire:.3,bar:0,snd:0};p.head=t;H.live.push(t);place(k,t);}
    }
  }
  function place(k,t){const p=t.p;q.setFromAxisAngle(UP,t.yaw);heads[k].im.setMatrixAt(t.slot,m4.compose(new THREE.Vector3(p.x,p.y+TURRET_Y[k],p.z),q,one));heads[k].im.instanceMatrix.needsUpdate=true;
    heads[k].im.setColorAt(t.slot,p.off?dry:p.col??white);heads[k].im.instanceColor.needsUpdate=true;}
  function muzzles(k,t){return MUZZLE[k].map(([x,y,z])=>new THREE.Vector3(x,y,z).applyAxisAngle(UP,t.yaw).add(new THREE.Vector3(t.p.x,t.p.y+TURRET_Y[k],t.p.z)));}
  function hit(z,dmg){if(S.client)return;S.turretHit=true;try{enemies.hurt(z,dmg,false,false,'turret',false);}finally{S.turretHit=false;}}   // turretHit: not the player's kill (roles.js)
  const stats={shots:0,kills:0,shocks:0,spiked:0};
  // threat (2026-12-12): lower is shot first. Bosses, then Breakers (they smash walls), Spitters (they shoot turrets), Climbers;
  // anything at the Core or on a player counts double. Multiplies the squared distance, so a close zombie still beats a far special.
  const THREAT={boss:.15,breaker:.3,spitter:.4,climber:.6};
  function threat(z,feet){const c=S.dbg?.corePos,q=z.root.position;let w=THREAT[z.shSpec]??1;
    if(c&&Math.hypot(q.x-c.x,q.z-c.z)<300)w*=.5;else if(feet&&Math.hypot(q.x-feet.x,q.z-feet.z)<160)w*=.6;return w;}
  function turretTick(k,t,dt,feet){
    const T=TURRETS[k],p=t.p;
    if(p.off||(T.power&&!powered(p))){place(k,t);return;}   // offline or unpowered: the head stays still
    const eye=new THREE.Vector3(p.x,p.y+TURRET_Y[k]+2,p.z);
    if((t.re-=dt)<=0||(t.target&&!alive(t.target))){t.re=.2;const was=t.target&&alive(t.target)?t.target:null;t.target=null;const R2=T.range*T.range;let bs=Infinity;const own=p.dyn.enabled;p.dyn.enabled=false;   // the sight line starts inside the turret's own collider
      for(const z of enemies.list){if(!alive(z))continue;const d=z.root.position.distanceToSquared(eye);if(d>=R2)continue;const sc=d*threat(z,feet)*(z===was?.75:1);   // the biggest threat in range, not just the nearest; the current target is kept unless another is clearly worse
        if(sc<bs&&world.lineClear(eye,z.root.position.clone().addScaledVector(UP,35))){bs=sc;t.target=z;}}
      p.dyn.enabled=own;}
    const z=t.target;if(!z){place(k,t);return;}
    const to=z.root.position.clone().addScaledVector(UP,35),want=Math.atan2(-(to.z-p.z),to.x-p.x);
    let d=want-t.yaw;d=Math.atan2(Math.sin(d),Math.cos(d));t.yaw+=Math.sign(d)*Math.min(Math.abs(d),dt*T.turn);place(k,t);
    if(Math.abs(d)>.15||(t.fire-=dt)>0)return;t.fire+=1/T.rate;if(t.fire<0)t.fire=0;
    const ms=muzzles(k,t),m=ms[t.bar++%ms.length],was=z.health;
    tracer(m,to);window.kino.fx?.muzzle?.(m);stats.shots++;
    if((t.snd-=1)<=0&&feet.distanceTo(eye)<1800){t.snd=k==='twin'?2:1;audio?.weapon?.('shot',shotSnd(k));}
    const dmg=(zh()*T.k+T.c)*(S.roles?.turretMul?.()??1);hit(z,dmg);
    if(T.splash){window.kino.fx?.explosion?.([to.x,to.y-20,to.z],.3);
      for(const o of [...enemies.list])if(o!==z&&alive(o)&&o.root.position.distanceTo(z.root.position)<T.splash)hit(o,dmg*.5);}
    if(was>0&&!alive(z))stats.kills++;
  }

  // ---- spike strips and the fence -----------------------------------------------------------------------------------
  const slowed=new Map();let spikeT=0;
  function spikes(dt){
    const strips=S.pieces.filter(p=>p.kind==='spikes'),on=new Set(),tick=(spikeT+=dt)>=.5;if(tick)spikeT=0;
    if(strips.length)for(const z of enemies.list){if(!alive(z))continue;const v=z.root.position;
      const p=strips.find(s=>v.x>s.box.min.x-4&&v.x<s.box.max.x+4&&v.z>s.box.min.z-4&&v.z<s.box.max.z+4&&Math.abs(v.y-s.box.min.y)<24);if(!p)continue;
      on.add(z);if(!slowed.has(z)){slowed.set(z,z.speed);z.speed*=SLOW;}
      if(tick){hit(z,zh()*.05+8);B.damage(p,10);stats.spiked++;}}
    for(const [z,s] of slowed)if(!on.has(z)){z.speed=s;slowed.delete(z);}
  }
  S.def={   // build.js asks this on every hit a zombie lands on a piece: the damage factor for that piece
    bashHit(z,p){
      if(p.kind!=='fence'||!powered(p))return 1;
      const at=z.root.position.clone().addScaledVector(UP,40);hit(z,zh()*.45+40);stats.shocks++;
      window.kino.fx?.bolt?.('ground',z.root.position.clone(),{height:110,width:46,life:.25,color:0x9fe0ff});
      z.shT=(z.shT??0)+.7;host.emit('shelterShock',{at:[at.x,at.y,at.z]});return .5;   // stunned a moment: the next swing comes late
    },
  };

  // ---- floodlights: FL_N spot lights made now (the light count is in every lit program), lent to the powered floodlights nearest
  // the player at night; every powered one marks the zombies in its cone (shLit), who take FLOOD_DMG more from anyone
  const FL_N=2,FL_RANGE=700,FL_I=60*39.37*39.37,FL_COS=Math.cos(.55),FL_DMG=1.2,FL_Y=142,FRONT=[[0,1],[1,0],[0,-1],[-1,0]];
  const flood=[...Array(FL_N)].map(()=>{const l=new THREE.SpotLight(0xfff0d0,0,FL_RANGE*1.3,.6,.55,2);l.castShadow=false;root.add(l);root.add(l.target);return {l,p:null,k:0};});
  let floodT=0;
  function floods(dt,feet){
    const night=session.phase==='fighting'&&!S.done,list=night?S.pieces.filter(p=>p.kind==='flood'&&!p.off&&powered(p)):[];
    if((floodT-=dt)<=0){floodT=.25;
      const want=list.map(p=>({p,d:Math.hypot(p.x-feet.x,p.z-feet.z)})).sort((a,b)=>a.d-b.d).slice(0,FL_N).map(o=>o.p);
      for(const f of flood)if(f.p&&!want.includes(f.p))f.p=null;   // let go first, then hand the free lights out
      for(const p of want)if(!flood.some(f=>f.p===p)){const f=flood.find(f=>!f.p&&f.k<.05)??flood.find(f=>!f.p);if(!f)break;f.p=p;
        const [fx,fz]=FRONT[p.rot&3];f.l.position.set(p.x+fx*10,p.y+FL_Y,p.z+fz*10);f.l.target.position.set(p.x+fx*380,p.y,p.z+fz*380);f.l.updateMatrixWorld(true);f.l.target.updateMatrixWorld(true);}
      if(list.length)for(const z of enemies.list){if(!alive(z))continue;const v=z.root.position;
        for(const p of list){const [fx,fz]=FRONT[p.rot&3],dx=v.x-p.x,dz=v.z-p.z,d=Math.hypot(dx,dz);if(d>FL_RANGE||d<1)continue;
          if((dx*fx+dz*fz)/d>=FL_COS){z.shLit=session.time+.4;break;}}}}
    for(const f of flood){f.k+=((f.p?1:0)-f.k)*Math.min(1,dt*4);f.l.intensity=f.k<.01?0:f.k*FL_I;}
  }
  host.on('beforeEnemyDamage',e=>{if(e.enemy?.shLit>session.time)e.amount*=FL_DMG;});   // co-op: every player's own hits, as roles.js does

  // ---- MEDIC and RADIO ----------------------------------------------------------------------------------------------
  const afford=c=>Object.entries(c).every(([k,n])=>(S.mats[k]|0)>=n),pay=c=>{for(const [k,n] of Object.entries(c))S.mats[k]-=n;};
  const medicWhy=()=>S.done?'The match is over':(S.tier|0)<2?'Unlocks at Outpost':S.medic?'You carry a MEDIC kit':S.medicDay===S.day?'One kit a day: the next at dawn':!afford(MEDIC)?`Needs ${fmtMats(MEDIC)}`:'';
  const radioWhy=()=>S.done?'The match is over':(S.tier|0)<3?'Unlocks at Stronghold':S.radio?'A drop is on its way: it lands at dawn':session.phase==='fighting'?'Call it by day':S.radioDay===S.day?'One drop a day':!afford(RADIO)?`Needs ${fmtMats(RADIO)}`:'';
  function buyMedic(){const w=medicWhy();if(w)return w;pay(MEDIC);S.medic=1;S.medicDay=S.day;audio?.play?.('buy',.7);toast('MEDIC kit · it gets you up once',2);host.emit('shelterMedic',{bought:true});paint();return true;}
  function callRadio(){const w=radioWhy();if(w)return w;pay(RADIO);S.radio=true;S.radioDay=S.day;audio?.play?.('buy',.7);toast('Supply drop called · it lands at dawn',2.4);host.emit('shelterRadio',{called:true});paint();return true;}
  const dmg0=session.damage;
  session.damage=function(n){   // the MEDIC kit: the hit that would end you leaves you standing
    if(S.medic&&!S.done&&this.phase!=='gameover'&&this.phase!=='reviving'&&!(this.effects?.invulnerable>this.time)&&this.health-n<=0){
      S.medic=0;this.health=Math.round((this.maxHealth??100)*.6);this.damageTime=this.time;this.effects.invulnerable=this.time+3;
      toast('MEDIC kit used · back on your feet',2.6);audio?.play?.('buy',.5);host.emit('shelterMedic',{used:true});paint();return true;}
    return dmg0.call(this,n);
  };
  host.on('shelterDawn',()=>{
    for(const g of gens())g.run=true;powerLook();
    if(!S.radio||S.client)return;S.radio=false;for(const [k,n] of Object.entries(DROP))S.mats[k]=(S.mats[k]|0)+n;
    landed();host.emit('shelterRadio',{landed:DROP});
  });
  function landed(){session.powerup?.('full_ammo');toast(`Supply drop at the Core · +${fmtMats(DROP)} · max ammo`,4);paint();}   // co-op: guests run this when the host's drop lands
  const app=K.shelter?.app;
  if(app){const st0=app.status.bind(app),act0=app.act.bind(app);
    app.status=()=>{const g=gens();return {...st0(),medic:{held:!!S.medic,cost:MEDIC,why:medicWhy()},radio:{pending:!!S.radio,cost:RADIO,drop:DROP,why:radioWhy()},
      power:{gens:g.length,running:g.filter(running).length,offline:g.filter(x=>x.off).length},
      turrets:Object.keys(TURRETS).reduce((n,k)=>n+S.pieces.filter(p=>p.kind===k).length,0)};};
    app.act=a=>a==='medic'?buyMedic():a==='radio'?callRadio():act0(a);}

  // ---- the loop ------------------------------------------------------------------------------------------------------
  host.on('update',dt=>{
    if(!api.getState?.().started||S.done)return;
    sync();
    if((powerT-=dt)<=0){powerT=.5;powerLook();}
    const feet=B.feet();
    for(const [k,H] of Object.entries(heads))for(const t of H.live)turretTick(k,t,dt,feet);
    spikes(dt);floods(dt,feet);
    if(tracers.length){let n=0;for(let i=tracers.length-1;i>=0;i--){const r=tracers[i];if((r.t-=dt)<=0){tracers.splice(i,1);continue;}tPos.set([r.a.x,r.a.y,r.a.z,r.b.x,r.b.y,r.b.z],n*6);n++;}
      tGeo.attributes.position.needsUpdate=true;tGeo.setDrawRange(0,n*2);}else if(tGeo.drawRange.count)tGeo.setDrawRange(0,0);
  });
  host.on('reset',()=>{for(const f of flood){f.p=null;f.k=0;f.l.intensity=0;}for(const [z,s] of slowed)z.speed=s;slowed.clear();tracers.length=0;tGeo.setDrawRange(0,0);S.medic=0;S.radio=false;S.medicDay=S.radioDay=null;
    for(const H of Object.values(heads))for(const t of H.live){t.p.head=null;}sync();});
  return {landed,flood,heads,powered,gens,stats,buyMedic,callRadio,medicWhy,radioWhy,tracers};
}
