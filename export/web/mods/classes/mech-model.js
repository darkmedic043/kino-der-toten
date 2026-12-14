// The Pilot class's mech, built in code (no game assets): a Titanfall-style chassis about twice a player's height:
// armoured hull with a cockpit hatch and visor, pauldrons, digitigrade legs, a reactor pack on the back and, with
// the Rear Hardpoint passive, a gunner's machine gun on top of it. Each arm ends in a swappable weapon. Faces +Z,
// stands on y=0. Also the first-person cockpit arms (mechArms). The arm weapons themselves are mech-weapons.js.
//   createMech({mount}) -> {root, setWeapons(left, right), setMount(on), update(dt, pose), recoil(arm, k), muzzle(arm),
//                           phase, onStep(side, stride)}   (onStep: set by the caller, called as each foot lands)
//   mechArms()          -> {root, setWeapons(left, right), update(dt, pose), recoil(arm, k), muzzle(arm)}
// pose: {speed (units/s), pitch (rad), spin/charge/heat/fire/punch: {left, right}, and for the cockpit arms phase (the
// mech's stride), thud (the footfall jolt), yawRate/pitchRate (rad/s, for the arms' sway)}.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { buildWeapon, disposeWeapon, forearm, weaponIds } from './mech-weapons.js';

// ---- the Marcy model (RainOnTheMoon, CC-BY-4.0; .tools/build_mech.sh, git-ignored) -----------------------------------
// When it's there, createMech/mechArms use it, animated in code: its bones are turned each frame (walk, aim, recoil),
// the loadout's weapons sit on its cut forearm stumps, and the pilot sits in the opened cockpit. Without it, the
// procedural chassis below.
const MECH_URL=new URL('models/mech.glb',import.meta.url).href;
const SCALE=105;          // model units (the mesh is ~1.35 tall with its fins) to game units: the body tops out at ~120, like the first (procedural) mech; 175 and 130 were too tall
const PILOT_SCALE=.72;   // the seated operator (and the cockpit's panel and sticks); a little larger than the mech's own scale (105/175) so the pilot stays readable
const STUMP=.17;          // forearm left past the elbow by the build (model units)
let mechGltf=null,mechLoad=null;
export function loadMechModel(){mechLoad??=new GLTFLoader().loadAsync(MECH_URL).then(g=>{mechGltf=g;return g;}).catch(()=>null);return mechLoad;}
export const mechModelReady=()=>!!mechGltf;

// ---- materials ---------------------------------------------------------------------------------------------------
let mats=null;
function panelTexture(){
  const c=document.createElement('canvas');c.width=c.height=256;const g=c.getContext('2d');
  g.fillStyle='#7b8063';g.fillRect(0,0,256,256);
  // grime and panel seams
  for(let i=0;i<900;i++){g.fillStyle=`rgba(${20+Math.random()*30},${20+Math.random()*30},${15},${Math.random()*.08})`;g.fillRect(Math.random()*256,Math.random()*256,2+Math.random()*10,1+Math.random()*4);}
  g.strokeStyle='#2c2f26';g.lineWidth=2;
  for(const [x,y,w,h] of [[8,8,112,72],[136,8,112,72],[8,96,240,56],[8,168,72,80],[96,168,152,80]])g.strokeRect(x,y,w,h);
  g.fillStyle='#3a3d33';for(const [x,y] of [[14,14],[114,14],[142,14],[242,14],[14,74],[242,74],[14,102],[242,146]]){g.beginPath();g.arc(x,y,2.2,0,7);g.fill();}
  // hazard stripes and a stencil
  g.save();g.beginPath();g.rect(96,176,152,22);g.clip();for(let x=80;x<260;x+=18){g.fillStyle='#d9772e';g.beginPath();g.moveTo(x,176);g.lineTo(x+9,176);g.lineTo(x-3,198);g.lineTo(x-12,198);g.fill();}g.restore();
  g.fillStyle='#e8e2cf';g.font='bold 26px Arial Narrow, Arial, sans-serif';g.fillText('KD-07',150,232);
  g.fillStyle='#d9772e';g.fillRect(8,120,240,6);
  const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=4;return t;
}
function materials(){
  if(mats)return mats;
  const panel=panelTexture();
  mats={
    hull:new THREE.MeshStandardMaterial({color:0xffffff,map:panel,metalness:.45,roughness:.62}),
    plate:new THREE.MeshStandardMaterial({color:0x4f5840,metalness:.55,roughness:.55}),
    paint:new THREE.MeshStandardMaterial({color:0x9a5a2e,metalness:.35,roughness:.65}),   // rust, to sit with the Marcy model
    dark:new THREE.MeshStandardMaterial({color:0x22252a,metalness:.7,roughness:.45}),
    steel:new THREE.MeshStandardMaterial({color:0x8c9196,metalness:.85,roughness:.32}),
    visor:new THREE.MeshStandardMaterial({color:0x0b1a20,emissive:0x5fe0ff,emissiveIntensity:1.6,metalness:.2,roughness:.2}),
    glowBlue:new THREE.MeshStandardMaterial({color:0x103040,emissive:0x58c8ff,emissiveIntensity:2.2}),
    glowOrange:new THREE.MeshStandardMaterial({color:0x301808,emissive:0xff8a2a,emissiveIntensity:2}),
    tube:new THREE.MeshStandardMaterial({color:0x0c0d0f,metalness:.4,roughness:.8}),
  };
  return mats;
}
const box=(w,h,d,m,r=Math.min(w,h,d)*.18)=>new THREE.Mesh(new RoundedBoxGeometry(w,h,d,2,Math.max(.2,r)),m);
const cyl=(r1,r2,h,m,seg=14)=>new THREE.Mesh(new THREE.CylinderGeometry(r1,r2,h,seg),m);
const at=(o,x,y,z,rx=0,ry=0,rz=0)=>{o.position.set(x,y,z);o.rotation.set(rx,ry,rz);return o;};
const group=(name,...kids)=>{const g=new THREE.Group();g.name=name;kids.forEach(k=>g.add(k));return g;};

// The hull: a chamfered octagon (front view) extruded front to back, bevelled.
function hullGeometry(w,h,d){
  const s=new THREE.Shape(),cx=w/2,cy=h/2,c=w*.18;
  s.moveTo(-cx+c,-cy);s.lineTo(cx-c,-cy);s.lineTo(cx,-cy+c*.8);s.lineTo(cx,cy-c*1.4);s.lineTo(cx-c*1.2,cy);s.lineTo(-cx+c*1.2,cy);s.lineTo(-cx,cy-c*1.4);s.lineTo(-cx,-cy+c*.8);s.closePath();
  const g=new THREE.ExtrudeGeometry(s,{depth:d,bevelEnabled:true,bevelThickness:2.2,bevelSize:2.2,bevelSegments:2});
  g.translate(0,0,-d/2);
  // box-project UVs so the panel texture lands on the faces
  const p=g.attributes.position,n=g.attributes.normal,uv=g.attributes.uv;
  for(let i=0;i<p.count;i++){const ax=Math.abs(n.getX(i)),ay=Math.abs(n.getY(i)),az=Math.abs(n.getZ(i));
    if(az>=ax&&az>=ay)uv.setXY(i,p.getX(i)/w+.5,p.getY(i)/h+.5);else if(ax>=ay)uv.setXY(i,p.getZ(i)/d+.5,p.getY(i)/h+.5);else uv.setXY(i,p.getX(i)/w+.5,p.getZ(i)/d+.5);}
  return g;
}

// ---- weapons (mech-weapons.js): the right arm's copy is mirrored so both show their outer details --------------------
export const WEAPON_BUILDERS=Object.fromEntries([...weaponIds,'mg'].map(id=>[id,()=>buildWeapon(id)]));
export const weaponFor=id=>buildWeapon(id);
// put weapon `id` on arm `a` (its mount), replacing and disposing the old one
function equip(a,side,id,scale=1){
  if(a.id===id)return;disposeWeapon(a.weapon);a.weapon?.removeFromParent();
  a.weapon=buildWeapon(id);a.weapon.scale.set(side==='right'?-scale:scale,scale,scale);a.id=id;a.mount.add(a.weapon);
}
const tick=(a,side,dt,pose)=>a.weapon?.userData.tick?.(dt,{spin:pose.spin?.[side]??0,charge:pose.charge?.[side]??0,heat:pose.heat?.[side]??0,fire:!!pose.fire?.[side],kick:a.kick});
// a foot lands at every half stride (phase = pi/2 + k pi): call onStep once per landing
function stepper(api){let last=null;return (phase,stride)=>{const k=Math.floor((phase-Math.PI/2)/Math.PI);if(last!==null&&k!==last&&stride>.15)api.onStep?.(k&1?'right':'left',stride);last=k;};}

// ---- the mech ----------------------------------------------------------------------------------------------------
export function createMech(opts={}){return mechGltf?marcyMech(opts):proceduralMech(opts);}
function proceduralMech({mount=false}={}){
  const M=materials(),root=group('mech');
  const hips=group('hips');hips.position.y=64;root.add(hips);
  hips.add(at(box(40,16,26,M.dark),0,0,0),at(box(34,9,22,M.plate),0,-6,2));
  const legs={};
  for(const [side,x] of [['left',1],['right',-1]]){
    const thigh=group('thigh_'+side);thigh.position.set(x*15,-4,0);hips.add(thigh);
    thigh.add(at(cyl(8.5,8.5,12,M.dark,12),0,0,0,0,0,Math.PI/2),at(box(19,36,21,M.plate,3.5),x*1,-18,2,.12),at(box(21,14,22,M.hull,3.5),x*1,-10,3,.12));
    const shin=group('shin_'+side);shin.position.set(x*1,-34,5);thigh.add(shin);
    shin.add(at(cyl(7.5,7.5,14,M.dark,12),0,0,0,0,0,Math.PI/2),at(box(17,36,19,M.plate,3.5),0,-16,-4,-.32),at(box(18,16,9,M.paint,2),0,-6,5,-.32),at(box(10,22,6,M.dark,2),0,-18,-14,-.32));
    const foot=group('foot_'+side);foot.position.set(0,-31,-10);shin.add(foot);
    foot.add(at(box(24,8,36,M.dark,3),0,-6,6),at(box(22,6,14,M.plate,2),0,-2,16,.2),at(box(18,6,11,M.plate,2),0,-4,-9));
    legs[side]={thigh,shin,foot};
  }
  // torso: turns with the aim; the hull, cockpit, pauldrons, reactor pack
  const torso=group('torso');torso.position.y=8;hips.add(torso);
  const hull=new THREE.Mesh(hullGeometry(54,44,34),M.hull);hull.position.set(0,26,0);torso.add(hull);
  torso.add(at(box(30,26,7,M.plate,2.5),0,30,19,-.18),at(box(23,3.2,2,M.visor,1),0,34,22.6,-.18),at(box(32,4,8,M.paint,1.5),0,45,17,-.3));   // hatch + visor
  torso.add(at(box(14,10,12,M.dark,2),0,52,4),at(box(8,2,2,M.visor,.6),0,53,10.2));   // sensor head
  for(const x of [1,-1])torso.add(at(box(10,22,30,M.plate,2.5),x*29,22,0),at(box(3,16,24,M.paint,1),x*34.5,22,0));   // side plates
  const pack=group('pack');pack.position.set(0,28,-21);torso.add(pack);
  pack.add(at(box(36,32,14,M.plate,3),0,0,-2));
  for(let i=0;i<5;i++)pack.add(at(box(28,2,3,M.dark,.6),0,-10+i*5,-9.5));
  pack.add(at(cyl(5,5,4,M.glowOrange,16),0,10,-9.5,Math.PI/2));
  // rear hardpoint: a post, the gun and a seat for a co-op gunner
  const hard=group('hardpoint');hard.position.set(0,18,-8);pack.add(hard);
  hard.add(at(cyl(2.2,2.2,12,M.dark,10),0,6,0),at(box(18,3,14,M.dark,1),0,-1,-10));   // seat
  const mg=buildWeapon('mg');mg.position.set(0,14,2);hard.add(mg);hard.visible=mount;
  const arms={};
  for(const [side,x] of [['left',1],['right',-1]]){
    const pauldron=at(box(24,16,28,M.hull,3),x*39,48,0,0,0,x*-.18);torso.add(pauldron);
    torso.add(at(box(25,4,20,M.paint,1.5),x*40,56,0,0,0,x*-.18));
    const shoulder=group('shoulder_'+side);shoulder.position.set(x*38,40,0);torso.add(shoulder);
    shoulder.add(at(cyl(9,9,12,M.dark,14),0,0,0,0,0,Math.PI/2),at(box(17,36,17,M.plate,3),x*1,-20,0));
    const elbow=group('elbow_'+side);elbow.position.set(x*1,-38,0);shoulder.add(elbow);
    elbow.add(at(cyl(7.5,7.5,15,M.dark,12),0,0,0,0,0,Math.PI/2),at(box(20,20,32,M.plate,3),0,0,13),at(box(21,5,24,M.paint,1.5),0,10.5,11));
    const mountPt=group('weapon_'+side);mountPt.position.set(0,0,28);elbow.add(mountPt);
    arms[side]={shoulder,elbow,mount:mountPt,weapon:null,kick:0};
  }
  root.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;}});

  let phase=0,bob=0,step=null;
  const api={root,arms,legs,torso,
    setWeapons(left,right){equip(arms.left,'left',left);equip(arms.right,'right',right);},
    setMount(on){hard.visible=on;},
    mountGun:mg,seat:hard,onStep:null,get phase(){return phase;},
    recoil(side,k=1){arms[side].kick=Math.min(1.5,arms[side].kick+k);},
    muzzle(side,out=new THREE.Vector3()){const m=arms[side].weapon?.getObjectByName('muzzle');root.updateMatrixWorld(true);return m?m.getWorldPosition(out):arms[side].mount.getWorldPosition(out);},
    update(dt,pose={}){
      const speed=pose.speed??0,stride=Math.min(1,speed/120);
      phase+=dt*(1.2+speed/70);bob+=dt;step(phase,stride);
      for(const [side,s] of [['left',0],['right',Math.PI]]){
        const L=legs[side],p=Math.sin(phase+s)*stride,lift=Math.max(0,Math.cos(phase+s))*stride;
        L.thigh.rotation.x=-p*.45-lift*.25;L.shin.rotation.x=lift*.7;L.foot.rotation.x=-L.thigh.rotation.x*.6-lift*.3;
      }
      hips.position.y=64-Math.abs(Math.sin(phase))*3*stride+Math.sin(bob*1.3)*.4*(1-stride);
      torso.rotation.z=Math.sin(phase)*.03*stride;torso.rotation.y=Math.sin(phase)*.05*stride;
      for(const [side,a] of Object.entries(arms)){
        a.kick=Math.max(0,a.kick-dt*8);
        const pitch=pose.pitch??0;a.shoulder.rotation.x=-.3+a.kick*.12;   // upper arm hangs a little forward; the forearm aims (+Z, tilted by the look pitch)
        a.elbow.rotation.x=.3-pitch*.9-a.kick*.05;a.elbow.position.z=-a.kick*2;
        tick(a,side,dt,pose);
      }
    }};
  step=stepper(api);
  return api;
}

// ---- first person: the mech's forearms coming up from below the screen, each weapon bolted on its end ---------------
// The arms carry the mech's weight: they trail the look when it turns (a spring on the turn rate), sway with the
// stride, sink with each footfall (pose.thud) and kick back hard on recoil.
export function mechArms(){
  const root=group('mech_arms'),arms={};
  for(const [side,x] of [['left',-1],['right',1]]){
    const pivot=group('fp_'+side);pivot.position.set(x*20,-14.5,-42);root.add(pivot);
    const fore=group('fore');pivot.add(fore);fore.rotation.set(.03,Math.PI+x*.17,x*.25);   // weapons point down +Z: turned to face away from the camera, angled in, rolled to show their inner sides
    const arm=forearm(side);arm.rotation.x=-.3;fore.add(arm);   // bent down at the wrist: the forearm drops away towards the shoulder, the weapon stays level
    const mountPt=group('weapon');fore.add(mountPt);
    pivot.scale.setScalar(.42);
    arms[side]={pivot,fore,mount:mountPt,weapon:null,kick:0,base:pivot.position.clone()};
  }
  let t=0,sx=0,sy=0;
  const clamp=THREE.MathUtils.clamp;
  return {root,arms,
    setWeapons(left,right){equip(arms.left,'left',left);equip(arms.right,'right',right);},
    recoil(side,k=1){arms[side].kick=Math.min(1.5,arms[side].kick+k);},
    update(dt,pose={}){
      t+=dt;const speed=pose.speed??0,stride=Math.min(1,speed/110),ph=pose.phase??t*2.4,thud=pose.thud??0,k=Math.min(1,dt*6);
      sx+=(clamp((pose.yawRate??0)*1.1,-3,3)-sx)*k;sy+=(clamp(-(pose.pitchRate??0)*.9,-2.4,2.4)-sy)*k;
      for(const [side,a] of Object.entries(arms)){
        a.kick=Math.max(0,a.kick-dt*7);const s=side==='left'?0:Math.PI;
        a.pivot.position.copy(a.base);
        a.pivot.position.x+=sx+Math.sin(ph+s)*.45*stride;
        a.pivot.position.y+=sy+thud*.3-Math.pow(Math.abs(Math.sin(ph)),4)*.9*stride+Math.sin(t*1.3+s)*.12;
        a.pivot.position.z+=a.kick*3.4;
        a.pivot.rotation.set(a.kick*.12+sy*.02,sx*.02,-sx*.035+Math.sin(ph+s)*.02*stride);
        const p=pose.punch?.[side];if(p)a.pivot.position.z-=Math.sin(p*Math.PI)*12;
        tick(a,side,dt,pose);
      }
    },
    muzzle(side,out=new THREE.Vector3()){const m=arms[side].weapon?.getObjectByName('muzzle');root.updateMatrixWorld(true);return m?m.getWorldPosition(out):arms[side].mount.getWorldPosition(out);}};
}

// ---- the Marcy mech, bones turned in code ------------------------------------------------------------------------
// Facing +Z, feet on y=0 (the build exports it so). Pose each frame: every driven bone back to its rest rotation, then
// turned about the mech's own axes (turn()): digitigrade walk (thigh, knee joint, shin, ankle kept level), the pelvis
// bobbing, the ribcage swaying, upper arms and forearms raised so the stumps aim along the look pitch, recoil. The
// weapons aren't children of the bones: each frame they're put at the stump's end, pointing along the aim.
function marcyMech({mount=false}={}){
  const root=group('mech'),model=cloneSkinned(mechGltf.scene);
  for(const o of [...model.children])if(/^(FP_Arm|KIT_)/.test(o.name))o.removeFromParent();   // first-person stumps and the weapon kit live in the same file
  model.scale.setScalar(SCALE);root.add(model);
  model.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;o.frustumCulled=false;}});
  const B=n=>model.getObjectByName(n);
  const bones={pelvis:B('MechPelvis_01'),ribcage:B('MechRibcage_016'),engine:B('EngineHead_045'),
    flaps:[B('MechBoosterFlapL_049'),B('MechBoosterFlapR_047')],fins:[B('MechTopFinL2_053'),B('MechTopFinR2_051')]};
  const legs={left:{thigh:B('ThighL_02'),mid:B('MiddleLegL_03'),shin:B('ShinL_04'),ankle:B('AnkleL_00')},right:{thigh:B('ThighR_08'),mid:B('MiddleLegR_09'),shin:B('ShinR_010'),ankle:B('AnkleR_011')}};
  const arms={left:{upper:B('MechArmL1_018'),fore:B('MechArmL2_019'),palm:B('MechPalmL_020'),kick:0},
    right:{upper:B('MechArmR1_031'),fore:B('MechArmR2_032'),palm:B('MechPalmR_033'),kick:0}};
  const driven=[bones.pelvis,bones.ribcage,...bones.flaps,...bones.fins,...Object.values(legs).flatMap(l=>Object.values(l)),...Object.values(arms).flatMap(a=>[a.upper,a.fore])].filter(Boolean);
  const rest=new Map(driven.map(b=>[b,b.quaternion.clone()])),restModelY=model.position.y;
  root.updateMatrixWorld(true);
  const local=o=>root.worldToLocal(o.getWorldPosition(new THREE.Vector3()));
  // each forearm's rest aim (elbow -> palm, mech space): its downward slope and outward yaw, taken out so the stump aims
  // straight ahead; the stump's end in the forearm bone's own frame (the weapon mount)
  for(const [side,a] of Object.entries(arms)){
    const e=local(a.fore),d=local(a.palm).sub(e).normalize();
    a.slope=Math.asin(-d.y);a.yaw=Math.atan2(d.x,d.z);
    a.end=a.fore.worldToLocal(root.localToWorld(e.clone().addScaledVector(d,STUMP*SCALE)));
    a.mount=group('weapon_'+side);root.add(a.mount);a.weapon=null;a.id=null;
  }
  const seat=group('seat');seat.position.set(0,.76*SCALE,-.1*SCALE);seat.scale.setScalar(PILOT_SCALE);root.add(seat);   // the pilot's hips (cockpit, under the brow)
  // the cockpit: a padded back panel over the model's unseen interior (opened by the build) and two control sticks
  {const M=materials();seat.add(at(box(40,50,4,M.dark,2),0,20,-15),at(box(30,5,26,M.dark,2),0,-2,-2),at(box(26,30,3,M.tube,1.5),0,22,-12.8));   // back panel, seat, padding
    for(const x of [-11,11])seat.add(at(cyl(1.2,1.2,16,M.steel,8),x,6,15,-.35),at(box(3.2,4.5,3.2,M.dark,1),x,13,17.5));}
  const hard=group('hardpoint');root.add(hard);hard.visible=mount;
  hard.add(at(cyl(2.2,2.2,12,materials().dark,10),0,6,0),at(box(18,3,14,materials().dark,1),0,-1,-10));
  const mg=buildWeapon('mg');mg.position.set(0,14,2);hard.add(mg);
  const X=new THREE.Vector3(1,0,0),Y=new THREE.Vector3(0,1,0),Z=new THREE.Vector3(0,0,1),tq=new THREE.Quaternion(),rq=new THREE.Quaternion(),q=new THREE.Quaternion(),ax=new THREE.Vector3();
  // turn a bone about an axis given in the mech's frame
  function turn(bone,axis,angle){
    if(!bone||!angle)return;bone.parent.updateWorldMatrix(true,false);
    bone.parent.getWorldQuaternion(tq).invert();root.getWorldQuaternion(rq);
    ax.copy(axis).applyQuaternion(rq).applyQuaternion(tq).normalize();bone.quaternion.premultiply(q.setFromAxisAngle(ax,angle));
  }
  let phase=0,t=0,step=null;
  const v=new THREE.Vector3(),wq=new THREE.Quaternion();
  const api={root,arms,legs,seat,seatFacing:0,pilotScale:PILOT_SCALE,
    eye:.98*SCALE,   // the pilot's eye above the feet (first person)
    gunnerSeat:new THREE.Vector3(0,1.09*SCALE,-.33*SCALE),
    setWeapons(left,right){equip(arms.left,'left',left,1.05);equip(arms.right,'right',right,1.05);},
    onStep:null,get phase(){return phase;},
    setMount(on){hard.visible=on;},
    mountGun:mg,
    recoil(side,k=1){arms[side].kick=Math.min(1.5,arms[side].kick+k);},
    muzzle(side,out=new THREE.Vector3()){const m=arms[side].weapon?.getObjectByName('muzzle');root.updateMatrixWorld(true);return m?m.getWorldPosition(out):arms[side].mount.getWorldPosition(out);},
    update(dt,pose={}){
      const speed=pose.speed??0,stride=Math.min(1,speed/110),pitch=pose.pitch??0;
      // heavy strides: slower, the body drops hard as each foot lands (plant: |sin| = 1) and rolls onto that leg
      phase+=dt*(1.2+speed/62);t+=dt;step(phase,stride);
      const plant=Math.pow(Math.abs(Math.sin(phase)),5)*stride;
      for(const [b,r] of rest)b.quaternion.copy(r);
      model.position.y=restModelY-plant*6.5-Math.abs(Math.sin(phase))*1.5*stride+Math.sin(t*1.2)*.6*(1-stride);
      turn(bones.pelvis,Y,Math.sin(phase)*.06*stride);turn(bones.pelvis,Z,Math.cos(phase)*.045*stride);
      for(const [side,s] of [['left',0],['right',Math.PI]]){
        const L=legs[side],p=Math.sin(phase+s)*stride,lift=Math.max(0,Math.cos(phase+s))*stride;
        const th=-p*.4-lift*.2,mid=lift*.45,sh=-lift*.35;
        turn(L.thigh,X,th);turn(L.mid,X,mid);turn(L.shin,X,sh);turn(L.ankle,X,-(th+mid+sh)*.9);
      }
      turn(bones.ribcage,Y,-Math.sin(phase)*.05*stride);turn(bones.ribcage,X,Math.sin(t*1.2)*.01-pitch*.12+plant*.06);turn(bones.ribcage,Z,-Math.cos(phase)*.03*stride);
      bones.flaps.forEach((f,i)=>turn(f,X,-(.2+.35*stride)*Math.abs(Math.sin(t*9+i))));
      bones.fins.forEach((f,i)=>turn(f,X,Math.sin(t*2+i)*.03+stride*.06));
      for(const [side,a] of Object.entries(arms)){
        a.kick=Math.max(0,a.kick-dt*8);
        // upper arm lifts a little with the aim, the forearm the rest of the way: the stump points along the look
        turn(a.upper,X,-pitch*.35+a.kick*.1+plant*.07);
        turn(a.fore,Y,-a.yaw);turn(a.fore,X,a.slope-pitch*.65-a.kick*.05);
        root.updateMatrixWorld(true);
        a.mount.position.copy(root.worldToLocal(a.fore.localToWorld(v.copy(a.end))));
        a.mount.quaternion.setFromAxisAngle(X,-pitch+a.kick*.06);a.mount.position.z-=a.kick*5;
        tick(a,side,dt,pose);
      }
      // rear hardpoint rides the engine
      if(bones.engine){root.updateMatrixWorld(true);hard.position.copy(root.worldToLocal(bones.engine.getWorldPosition(v))).add(new THREE.Vector3(0,12,-4));}
    }};
  step=stepper(api);
  return api;
}
