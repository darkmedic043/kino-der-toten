// Player characters (not part of upstream), used by the main menu preview and
// the third-person view. Registry: mods/characters/characters.json.
//   type "mannequin": built-in placeholder figure ({color})
//   type "gltf":      any .glb/.gltf ({model, height, yaw}); animation clips whose
//                     names contain idle / walk / run|sprint are used automatically
//   type "t5":        a body/head pair from game-data characters ({body, head, walk, run})
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { Rig, loadModel, loadAnimation } from './animation.js';
import { bo1Rig } from './bo1-motion.js';
import { SpringBones } from './spring-bones.js';
import { poseIdle } from './mods/bo3-weapons/pose.js';
import { restoreImages } from './texture-memory.js';

// opts.all: every operator on the server, the ones this player can't wear marked `locked` (the menu lists them greyed out
// for a preview; co-op needs a teammate's operator whether or not this player owns it). Without it, only wearable ones.
export async function loadCharacterRegistry(opts={}){
  const url=new URL('mods/characters/characters.json',document.baseURI);
  const list=await fetch(url).then(r=>r.ok?r.json():{characters:[]}).catch(()=>({characters:[]}));
  const base=new URL('./',url);
  const all=list.characters.map(c=>({...c,type:c.type??(c.model?'gltf':'mannequin'),url:c.model?new URL(c.model,base).href:null,image:c.image?new URL(c.image,base).href:null}));
  // `optional` entries are built locally (git-ignored models): skip them when the file isn't there
  // Their URL also carries the file's modification time: binaries are cached for a day, and a
  // rebuilt model must not be served stale.
  const present=await Promise.all(all.map(c=>c.optional&&c.url?fetch(c.url,{method:'HEAD',cache:'no-store'}).then(r=>{
    if(!r.ok)return false;const m=r.headers.get('last-modified');if(m)c.url+=(c.url.includes('?')?'&':'?')+'v='+Date.parse(m);return true;}).catch(()=>false):true));
  // Shop outfits (Phase 6, entries with "shop": <catalog item id>) are listed once owned (kino.mods.shop)
  let owned=new Set();try{owned=new Set(JSON.parse(localStorage.getItem('kino.mods.shop'))?.owned??[]);}catch{}
  // `soon` entries (operators for a pass season not out yet) can't be worn (the menu shows them locked, for a preview);
  // localStorage kino.dev.soon = '1' makes them wearable, owned or not, for testing (as for the classes and melee)
  let dev=false;try{dev=localStorage.getItem('kino.dev.soon')==='1';}catch{}
  const wearable=c=>c.soon?dev:(!c.shop||owned.has(c.shop));
  const found=all.filter((c,i)=>present[i]);
  if(!opts.all)return found.filter(wearable);
  for(const c of found)if(!wearable(c))c.locked=c.soon?'soon':c.pass?'pass':'shop';
  return found;
}

// First-person arms. They must be rigged to the T5 viewmodel skeleton, so a
// character picks one of the game's arm sets (or a compatible file) and
// recolours it: handsTint maps material-name fragments ("sleeve", "glove",
// or "*" for all) to colours; handsFlat drops the texture for solid colours.
export const ARM_SETS={pow:'models/viewmodel_usa_pow_arms.glb',usmc:'models/viewhands_usmc.glb',pressure_suit:'moon/models/viewmodel_zom_pressure_suit_arms.glb'};
export function armsUrl(entry){const h=entry?.hands;if(!h)return null;return ARM_SETS[h]??new URL(h,new URL('mods/characters/',document.baseURI)).href;}
export async function tintArms(entry){
  const url=armsUrl(entry);if(!url)return;
  // Clones share materials, so recolouring the cached source recolours every
  // copy. Originals are kept so another character can restore them.
  const root=await loadModel(url),tint=entry.handsTint??{},keys=Object.keys(tint).sort((a,b)=>b.length-a.length);
  root.traverse(o=>{if(!o.isMesh)return;for(const m of [o.material].flat()){
    m.userData.original??={color:m.color.clone(),map:m.map,roughness:m.roughness};
    m.color.copy(m.userData.original.color);m.map=m.userData.original.map;m.roughness=m.userData.original.roughness;m.needsUpdate=true;
    const name=(m.name??'').toLowerCase(),k=keys.find(k=>k!=='*'&&name.includes(k.toLowerCase()))??(keys.includes('*')?'*':null);if(!k)continue;
    m.color.set(entry.handsTint[k]);if(entry.handsFlat){m.map=null;m.roughness=.65;}m.needsUpdate=true;}});
}

const gltfCache=new Map();
// Customisation (characters.json `variants`): groups of options. An option can set
//   morphs   {shapeKey: weight, "Mesh/shapeKey": weight}   (unnamed shape keys go to 0; a mesh-prefixed key
//             wins on that mesh, for shape keys several meshes share, e.g. Transform/ClawShrinkL)
//   bones    {bone: {scale, rot:[x,y,z]° added to the rest pose, pos:[x,y,z] added}}
//   meshes   {node: visible}
//   surfaces {mesh node or material name: {map, normalMap, emissiveMap, alphaMap (files next to
//             the model), alphaTest, emissiveIntensity, uvOffset [u,v] (shifts map and emissiveMap, wrapping: picks
//             a cell of an atlas, e.g. the Experiment's eye styles)}}
//   when     {"group:option": {...same keys}}   extra settings when another group has that pick
// `variantBase` holds the same keys applied first (the model's own defaults). `choice` is
// {group: option id} (profile.variants[character id]); a missing pick uses the option marked
// default, else the first.
export function variantPick(entry,choice={}){
  return Object.fromEntries((entry.variants??[]).map(g=>[g.id,g.options.find(o=>o.id===choice?.[g.id])??g.options.find(o=>o.default)??g.options[0]]));
}
export function variantSpec(entry,choice={}){
  const spec={morphs:{},bones:{},meshes:{},surfaces:{}},pick=variantPick(entry,choice);
  const merge=o=>{if(!o)return;Object.assign(spec.morphs,o.morphs);Object.assign(spec.meshes,o.meshes);
    for(const [k,v] of Object.entries(o.bones??{}))spec.bones[k]={...spec.bones[k],...v};
    for(const [k,v] of Object.entries(o.surfaces??{}))spec.surfaces[k]={...spec.surfaces[k],...v};};
  merge(entry.variantBase);for(const o of Object.values(pick))merge(o);
  for(const o of Object.values(pick))for(const [cond,extra] of Object.entries(o?.when??{})){const [g,id]=cond.split(':');if(pick[g]?.id===id)merge(extra);}
  return spec;
}
export function variantMorphs(entry,choice={}){return variantSpec(entry,choice).morphs;}
const variantTextures=new Map(),pendingTextures=new Set();
// Resolves when every variant texture asked for so far has loaded (or failed): one-shot renders (portraits) wait for
// it, or a picked fur or eye colour shows as black.
export function variantTexturesReady(){return Promise.all([...pendingTextures].map(t=>new Promise(r=>{const prev=t.userData.ready;t.userData.ready=()=>{prev?.();r();};})));}
function variantTexture(entry,file,colour,offset){
  const url=new URL(file,entry.url).href.replace(/\?.*$/,''),key=offset?url+'@'+offset:url;
  if(!variantTextures.has(key)){const t=new THREE.TextureLoader().load(url,done,undefined,done);t.flipY=false;pendingTextures.add(t);function done(){pendingTextures.delete(t);t.userData.ready?.();}if(colour)t.colorSpace=THREE.SRGBColorSpace;
    if(offset){t.wrapS=t.wrapT=THREE.RepeatWrapping;t.offset.set(...offset);}variantTextures.set(key,t);}
  return variantTextures.get(key);
}
// the model's own (already loaded) texture, shifted: a clone sharing its image
function offsetTexture(t,offset){
  const key=t.uuid+'@'+offset;
  if(!variantTextures.has(key)){const c=t.clone();c.wrapS=c.wrapT=THREE.RepeatWrapping;c.offset.set(...offset);c.needsUpdate=true;variantTextures.set(key,c);}
  return variantTextures.get(key);
}
export function applyVariants(root,entry,choice=entry.choice){
  if(!entry.variants&&!entry.variantBase)return;
  const spec=variantSpec(entry,choice),touched=new Set([...[entry.variantBase],...(entry.variants??[]).flatMap(g=>g.options)].flatMap(o=>o?[o,...Object.values(o.when??{})]:[]));
  const all={bones:new Set(),meshes:new Set()};for(const o of touched){Object.keys(o.bones??{}).forEach(k=>all.bones.add(k));Object.keys(o.meshes??{}).forEach(k=>all.meshes.add(k));}
  root.traverse(o=>{
    if(o.morphTargetDictionary){const mesh=o.name.replace(/_\d+$/,'');for(const [k,i] of Object.entries(o.morphTargetDictionary))o.morphTargetInfluences[i]=spec.morphs[mesh+'/'+k]??spec.morphs[k]??0;}
    if(all.bones.has(o.name)){
      const r=o.userData.variantRest??={q:o.quaternion.clone(),p:o.position.clone(),s:o.scale.clone()},b=spec.bones[o.name]??{};
      o.quaternion.copy(r.q);o.position.copy(r.p);o.scale.copy(r.s);
      if(b.rot)o.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...b.rot.map(THREE.MathUtils.degToRad))));
      if(b.pos)o.position.add(new THREE.Vector3(...b.pos));
      if(b.scale!=null)o.scale.multiplyScalar(b.scale);
    }
    const node=o.isMesh?o.name.replace(/_\d+$/,''):null;   // three renames a mesh that shares a bone's name (Tank → Tank_1)
    if(o.isMesh&&(all.meshes.has(o.name)||all.meshes.has(node)))o.visible=spec.meshes[o.name]??spec.meshes[node]??true;
    if(o.isMesh){
      const base=o.userData.variantMaterial??=o.material,mats=[base].flat();
      const looks=mats.map(m=>spec.surfaces[o.name]??spec.surfaces[node]??spec.surfaces[m.name]??spec.surfaces[m.name.replace(/\.\d+$/,'')]);
      if(!looks.some(Boolean)){o.material=base;return;}
      const made=mats.map((m,i)=>{const l=looks[i];if(!l)return m;const c=m.clone();
        for(const k of ['map','emissiveMap'])if(l[k])c[k]=variantTexture(entry,l[k],true,l.uvOffset);else if(l.uvOffset&&c[k])c[k]=offsetTexture(c[k],l.uvOffset);
        for(const k of ['normalMap','alphaMap'])if(l[k])c[k]=variantTexture(entry,l[k],false);
        if(l.alphaTest!=null)c.alphaTest=l.alphaTest;if(l.emissiveIntensity!=null)c.emissiveIntensity=l.emissiveIntensity;
        if(l.visible===false)c.visible=false;return c;});
      o.material=Array.isArray(base)?made:made[0];
    }
  });
}
export function loadCharacterGltf(entry){return loadGltf(entry.url);}
// Records textures or buffers that fail to load (common with .gltf files whose
// side files were not copied along, or textures not embedded in a .glb).
function loadGltf(url){
  if(!gltfCache.has(url)){const manager=new THREE.LoadingManager(),missing=[];manager.onError=u=>missing.push(u.split('/').pop());
    gltfCache.set(url,new GLTFLoader(manager).loadAsync(url).then(g=>{g.missing=missing;return g;}));}
  return gltfCache.get(url);
}

function fitHeight(root,height){
  root.updateMatrixWorld(true);
  const box=new THREE.Box3().setFromObject(root),size=box.getSize(new THREE.Vector3());
  if(size.y>0)root.scale.multiplyScalar(height/size.y);
  root.updateMatrixWorld(true);
  const fitted=new THREE.Box3().setFromObject(root);root.position.y-=fitted.min.y;
}

// Returns {root, update(dt, speed), dispose()}. The root stands on y=0 facing +Z.
export async function createCharacter(entry,data){
  const holder=new THREE.Group();holder.name='character_'+entry.id;
  if(entry.type==='gltf'){
    const gltf=await loadGltf(entry.url),model=clone(gltf.scene);
    model.rotation.y=THREE.MathUtils.degToRad(entry.yaw??0);
    const inner=new THREE.Group();inner.add(model);
    if(entry.scale)inner.scale.setScalar(entry.scale);else fitHeight(inner,entry.height??72);
    if(entry.scale){inner.updateMatrixWorld(true);inner.position.y-=new THREE.Box3().setFromObject(inner).min.y;}
    holder.add(inner);
    // Customisation after fitting: a grown tail or long coat must not shrink the character.
    applyVariants(model,entry);
    model.traverse(o=>{if(o.isMesh){o.frustumCulled=false;o.castShadow=true;}});
    // "springBones": dangling chains (coat tails) simulated after the body is posed (spring-bones.js).
    // (one group or a list, e.g. a coat and a tail with their own settings)
    const springs=[entry.springBones??[]].flat().map(cfg=>new SpringBones(model,cfg));
    // chains only swing on a body that's drawn (your own is hidden in first person: Bondrewd's coat cost ~7 ms a frame there)
    const withSprings=c=>{c.springs=springs;if(springs.length){const u=c.update;c.update=(dt,...a)=>{u.call(c,dt,...a);if(c.root.visible)for(const sp of springs)sp.update(dt);};}return c;};
    // "motion": "bo1": Black Ops' own player animations, retargeted (bo1-motion.js).
    if(entry.motion==='bo1'){
      const rig=await bo1Rig(model,holder,entry,data).catch(e=>{console.warn('[bo1-motion]',e);return null;});
      if(rig)return withSprings({root:holder,hand:rig.hand,bo1:true,stanceAnimated:true,clips:[],matched:{idle:'bo1',walk:'bo1',run:'bo1'},missing:gltf.missing??[],
        hold:rig.hold,setStance:rig.setStance,act:rig.act,pose:rig.pose,update:rig.update,bones:rig.bones,aimTurn:rig.aimTurn,dispose(){holder.removeFromParent();}});
    }
    // A rigged model with no animation clips is animated procedurally.
    if(!gltf.animations.length&&entry.procedural!==false){
      let skinned=false;model.traverse(o=>{if(o.isSkinnedMesh)skinned=true;});
      const rig=skinned?proceduralRig(model,holder,entry):null;
      if(rig)return withSprings({root:holder,hand:rig.hand,procedural:true,clips:[],matched:{idle:'procedural',walk:'procedural',run:'procedural'},missing:gltf.missing??[],
        hold:rig.hold,update:rig.update,dispose(){holder.removeFromParent();}});
    }
    const mixer=new THREE.AnimationMixer(model),pick=re=>gltf.animations.find(a=>re.test(a.name));
    const clips={idle:pick(/idle/i),walk:pick(/walk/i),run:pick(/run|sprint/i)};
    const actions=Object.fromEntries(Object.entries(clips).filter(([,c])=>c).map(([k,c])=>[k,mixer.clipAction(c)]));
    if(!Object.keys(actions).length&&gltf.animations[0])actions.idle=mixer.clipAction(gltf.animations[0]);
    let current=null;
    const play=key=>{const a=actions[key]??actions.walk??actions.idle;if(!a||a===current)return;a.reset().fadeIn(.2).play();current?.fadeOut(.2);current=a;};
    let hand=null;model.traverse(o=>{if(!hand&&/(right.?hand|hand.?r(ight)?$|hand_r$|r_hand)/i.test(o.name))hand=o;});
    if(entry.handBone)hand=model.getObjectByName(entry.handBone)??hand;
    return withSprings({root:holder,hand,clips:gltf.animations.map(a=>a.name),missing:gltf.missing??[],matched:Object.fromEntries(Object.entries(clips).map(([k,c])=>[k,c?.name??null])),
      update(dt,speed=0){play(speed>230?'run':speed>20?'walk':'idle');mixer.update(dt);},dispose(){mixer.stopAllAction();holder.removeFromParent();}});
  }
  if(entry.type==='t5'){
    const chars=data.characters,body=await loadModel(chars[entry.body]),head=entry.head?await loadModel(chars[entry.head]):null;
    const root=new THREE.Group();root.add(body);
    if(head){root.add(head);root.updateMatrixWorld(true);const mount=body.getObjectByName('j_spine4'),anchor=head.getObjectByName('j_spine4');if(mount&&anchor){head.matrixAutoUpdate=false;head.matrix.copy(anchor.matrixWorld).invert();mount.add(head);anchor.userData.animationAnchor=true;}}
    // T5 models face +X; turn them to the shared +Z convention.
    root.rotation.y=-Math.PI/2;holder.add(root);
    const rig=new Rig(root);
    // T5 characters only have zombie animations; idle holds the first frame of
    // `idle` (default: the walk), which for ai_zombie_walk_v1 is a neutral stance.
    for(const [key,name] of [['idle',entry.idle??entry.walk],['walk',entry.walk],['run',entry.run]])if(name&&data.animations[name])rig.add(key,await loadAnimation(data.animations[name]),true);
    rig.play('idle');rig.update(0);
    root.traverse(o=>{if(o.isMesh)o.frustumCulled=false;});
    const hand=body.getObjectByName(entry.handBone??'j_wrist_ri');
    return {root:holder,hand,update(dt,speed=0){
      const key=speed>230&&rig.actions.run?'run':speed>20?'walk':'idle';rig.play(key);
      const a=rig.actions[key];if(a)a.timeScale=key==='idle'?0:key==='walk'?THREE.MathUtils.clamp(speed/170,.6,1.4):1;
      if(key==='idle'&&a)a.time=(entry.idleTime??0);rig.update(dt);
    },dispose(){holder.removeFromParent();}};
  }
  return mannequin(entry,holder);
}

// Shared motion model for the procedural characters. update(dt, speed, m)
// takes optional m = {forward, side, vy, grounded, turn}: velocity in the
// character's frame (+side is its left), vertical speed, and yaw rate.
function motionModel(){
  const st={phase:0,blend:0,run:0,moving:0,breath:0,air:0,land:0,lean:0,strafe:0,dirSign:1,wasGrounded:true,lastVy:0,
    speed:0,accel:0,accelV:0,landV:0,leanV:0,sway:0,swayV:0};
  // Damped spring: slight overshoot gives motion some weight and follow-through.
  const spring=(x,v,target,freq,damping,dt)=>{v+=(freq*freq*(target-x)-2*damping*freq*v)*dt;return [x+v*dt,v];};
  st.step=(dt,speed,m={})=>{
    dt=Math.min(dt,.05);st.breath+=dt;
    const target=Math.min(1.4,speed/190);st.blend+=(target-st.blend)*Math.min(1,dt*4.5);
    // Acceleration lean: forward when speeding up, back when stopping (sprung).
    const acc=THREE.MathUtils.clamp((speed-st.speed)/Math.max(dt,1e-3)/700,-1,1);st.speed=speed;
    [st.accel,st.accelV]=spring(st.accel,st.accelV,acc,7,.45,dt);
    st.run=Math.max(0,st.blend-1)/.4;st.moving=Math.min(1,st.blend);
    const f=m.forward??speed,sd=m.side??0;
    if(speed>20){st.dirSign=f<-.35*speed?-1:1;const want=THREE.MathUtils.clamp(Math.atan2(sd,Math.abs(f))*st.dirSign,-1.1,1.1);st.strafe+=(want-st.strafe)*Math.min(1,dt*5);}
    else st.strafe*=Math.max(0,1-dt*4);
    if(st.moving>.02)st.phase+=dt*(4.2+speed/32)*st.dirSign;
    const grounded=m.grounded??true;
    st.air+=((grounded?0:1)-st.air)*Math.min(1,dt*(grounded?16:7));
    // Landing: an impulse into a spring, so the crouch sinks and recovers.
    if(grounded&&!st.wasGrounded&&st.lastVy<-300)st.landV+=Math.min(9,-st.lastVy/80);
    [st.land,st.landV]=spring(st.land,st.landV,0,9,.55,dt);st.land=Math.max(-.15,Math.min(1.2,st.land));st.wasGrounded=grounded;st.lastVy=m.vy??0;
    [st.lean,st.leanV]=spring(st.lean,st.leanV,THREE.MathUtils.clamp((m.turn??0)*.09,-.28,.28),5,.6,dt);
    // Secondary sway that lags behind the body (tail).
    [st.sway,st.swayV]=spring(st.sway,st.swayV,st.lean+st.strafe*.3-st.accel*.3,4,.35,dt);
    // Action layer: sprung impulses (recoil, flinch, reload slap) and eased
    // envelopes (reload, drink, weapon swap, sprint carry, aim) that the rigs
    // blend over the locomotion pose.
    [st.recoil,st.recoilV]=spring(st.recoil,st.recoilV,0,16,.42,dt);
    [st.flinchX,st.flinchXV]=spring(st.flinchX,st.flinchXV,0,10,.38,dt);
    [st.flinchZ,st.flinchZV]=spring(st.flinchZ,st.flinchZV,0,10,.38,dt);
    [st.slap,st.slapV]=spring(st.slap,st.slapV,0,14,.4,dt);
    for(const k in st.env){const rate=k==='swap'?14:k==='ads'?12:8;st.env[k]+=(st.envTarget[k]-st.env[k])*Math.min(1,dt*rate);}
    return st;
  };
  Object.assign(st,{recoil:0,recoilV:0,flinchX:0,flinchXV:0,flinchZ:0,flinchZV:0,slap:0,slapV:0,melee:0,throw:0,
    env:{reload:0,drink:0,swap:0,sprint:0,ads:0},envTarget:{reload:0,drink:0,swap:0,sprint:0,ads:0}});
  // Impulses: recoil (weapon kick), flinch ({x,z} away from the hit, character frame), slap (reload).
  st.act=(kind,amount=1,dir)=>{
    if(kind==='recoil')st.recoilV+=amount*12;
    if(kind==='slap')st.slapV+=amount*9;
    if(kind==='flinch'){st.flinchXV+=(dir?.x??0)*amount*9;st.flinchZV+=(dir?.z??-1)*amount*9;}
  };
  // Held states: envelopes 0..1 (reload, drink, swap, sprint, ads) or phases 0..1 (melee, throw; 0 = idle).
  st.pose=(values)=>{for(const [k,v] of Object.entries(values)){if(k in st.envTarget)st.envTarget[k]=v;else st[k]=v;}};
  return st;
}
// Action-layer offsets shared by the rigs, in the rigs' aim-direction terms.
function actionPose(st){
  const {recoil:R,slap,flinchX,flinchZ,melee,throw:th}=st,{reload:rel,drink,swap,sprint,ads}=st.env;
  // Knife: wind up across the body, then slash through (phase 0..1).
  const swing=melee>0?(melee<.35?-Math.sin(melee/.35*Math.PI/2):Math.sin((melee-.35)/.65*Math.PI)*1.2-(1-(melee-.35)/.65)*.2):0;
  // Grenade: arm back and up, then over and forward.
  const toss=th>0?(th<.4?th/.4:1-(th-.4)/.6):0,release=th>.4?Math.sin((th-.4)/.6*Math.PI):0;
  return {R,slap,rel,drink,swap,sprint,ads,swing,toss,release,flinchX,flinchZ,melee,th,
    torsoPitch:-R*.08+flinchZ*.22+rel*.08+sprint*.1-drink*.1,torsoTwist:swing*.45+toss*.3-release*.4,torsoRoll:flinchX*.25,
    headPitch:rel*.35-drink*.45+ads*.08+flinchZ*.2,headYaw:rel*.15-swing*.2};
}

// Procedural animation for a rigged humanoid that ships without clips. Bones
// are found from the skeleton's shape (not names): legs hang below the hips,
// arms are the "arm" chains, sides come from rest positions (+X is the
// character's left, since characters face +Z). Each bone is aimed along a
// direction in character space, which works for any bone axis convention.
function proceduralRig(model,holder,entry){
  holder.updateMatrixWorld(true);
  const bones=[];model.traverse(o=>{if(o.isBone)bones.push(o);});
  // Positions in character space (the holder moves in game, so always use its current matrix).
  const local=b=>holder.worldToLocal(b.getWorldPosition(new THREE.Vector3()));
  const firstChild=b=>b?.children.find(c=>c.isBone)??null;
  const hips=bones.find(b=>/hips|pelvis/i.test(b.name))??bones.find(b=>b.children.filter(c=>c.isBone).length>=3);
  if(!hips)return null;
  const hipY=local(hips).y;
  const legs=hips.children.filter(c=>c.isBone&&firstChild(c)&&local(firstChild(c)).y<hipY-2&&!/tail/i.test(c.name));
  const arms=bones.filter(b=>/arm/i.test(b.name)&&!/fore|lower|armature/i.test(b.name)&&firstChild(b)&&firstChild(firstChild(b)));
  const side=b=>local(b).x>0?1:-1;   // +1 left, -1 right
  const limb=(list,s)=>list.filter(b=>side(b)===s).sort((a,b)=>Math.abs(local(b).x)-Math.abs(local(a).x))[0];
  const L={arm:limb(arms,1),leg:limb(legs,1)},R={arm:limb(arms,-1),leg:limb(legs,-1)};
  if(!L.arm||!R.arm||!L.leg||!R.leg){console.warn('[character] could not find arms and legs for procedural animation');return null;}
  for(const S of [L,R]){S.fore=firstChild(S.arm);S.hand=firstChild(S.fore);S.shin=firstChild(S.leg);S.foot=firstChild(S.shin);}
  const spine=hips.children.find(c=>c.isBone&&/spine|chest/i.test(c.name))??hips.children.find(c=>c.isBone&&local(firstChild(c)??c).y>hipY);
  const chest=firstChild(spine)&&/chest|spine/i.test(firstChild(spine).name)?firstChild(spine):null;
  const head=bones.find(b=>/^head/i.test(b.name)),neck=bones.find(b=>/neck/i.test(b.name));
  const tail=bones.filter(b=>/tail/i.test(b.name));
  const rest=new Map(bones.map(b=>[b,b.quaternion.clone()]));
  const height=new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3()).y||1;
  const inner=model.parent,baseY=inner.position.y,baseX=inner.position.x;
  const hq=new THREE.Quaternion(),pq=new THREE.Quaternion(),q=new THREE.Quaternion(),v=new THREE.Vector3(),w=new THREE.Vector3();
  const parentQ=b=>{holder.getWorldQuaternion(hq).invert();b.parent.getWorldQuaternion(pq);return hq.multiply(pq);};
  function aim(bone,child,dir){
    bone.updateWorldMatrix(true,true);
    v.copy(local(child)).sub(local(bone)).normalize();w.copy(dir).normalize();
    q.setFromUnitVectors(v,w);const P=parentQ(bone);
    bone.quaternion.premultiply(P.clone().invert().multiply(q).multiply(P)).normalize();
  }
  function turn(bone,axis,angle){if(!bone||!angle)return;bone.updateWorldMatrix(true,false);const P=parentQ(bone);q.setFromAxisAngle(axis,angle);bone.quaternion.premultiply(P.clone().invert().multiply(q).multiply(P));}
  const X=new THREE.Vector3(1,0,0),Y=new THREE.Vector3(0,1,0),Z=new THREE.Vector3(0,0,1);
  // Pitch angle a (+ forward) plus sideways x, then rotated by the strafe heading.
  const dir=(x,a,yaw=0)=>new THREE.Vector3(x,-Math.cos(a),Math.sin(a)).applyAxisAngle(Y,yaw);
  const M=motionModel();let holding=false,stance='';
  // Lying prone, the aim pose is turned past the head so the gun points forward.
  const hold=v=>stance==='prone'?v.applyAxisAngle(X,-1.45):v;
  return {hand:R.hand,hold(value){holding=value;},setStance(value){stance=value;},act:M.act,pose:M.pose,update(dt,speed=0,m){
    const st=M.step(dt,speed,m),{phase,run,moving,breath,air,lean,strafe,accel,sway:lag}=st,land=Math.max(0,st.land);
    const A=actionPose(st);
    for(const [b,r] of rest)b.quaternion.copy(r);
    const idle=1-moving,sway=Math.sin(breath*.55);
    // Pelvis: bob twice per stride, shift over the stance leg, twist with the stride.
    // Heavy footfalls: the body drops sharply as each foot lands and rises through the pass.
    inner.position.y=baseY+((Math.abs(Math.cos(phase))**1.8-.45)*height*(.026+.024*run)*moving-land*height*.1-air*height*.02);
    inner.position.x=baseX+Math.sin(phase)*height*.012*moving+sway*height*.006*idle;
    turn(hips,Y,Math.sin(phase)*.14*moving+strafe*.45);
    turn(hips,Z,Math.sin(phase)*.06*moving+sway*.04*idle+lean*.5);
    // Torso: counter-twist, lean into speed and turns, breathe at rest.
    const pitch=.04+.22*run+.06*moving+land*.3-air*.1+accel*.22+Math.sin(breath*1.8)*.02*idle;
    turn(spine,X,pitch*.6+A.torsoPitch*.6);turn(spine,Y,-Math.sin(phase)*.2*moving-strafe*.3+A.torsoTwist*.6);turn(spine,Z,-lean*.9+A.torsoRoll);
    turn(chest,X,pitch*.4+Math.sin(breath*1.8)*.015+A.torsoPitch*.4);turn(chest,Y,A.torsoTwist*.4);
    // Head: stays level, glances around when idle, follows the hands when busy.
    const look=(Math.sin(breath*.37)*.28+Math.sin(breath*.13+1)*.18)*idle*(holding?.2:1);
    turn(neck,X,-pitch*.5-A.torsoPitch*.5);turn(head??neck,Y,look+Math.sin(phase)*.06*moving+A.headYaw);turn(head??neck,X,Math.sin(breath*.29)*.08*idle-land*.15+A.headPitch-A.flinchZ*.3);turn(head??neck,Z,-A.flinchX*.35);
    for(const [S,s] of [[L,1],[R,-1]]){
      const off=s>0?0:Math.PI,thigh=Math.sin(phase+off)*(.5+.32*run)*moving;
      const knee=(Math.max(0,Math.sin(phase+off+1.1))*(.75+.9*run)+.1)*moving+.05*idle+land*1.35+air*(.9+.3*Math.sin(off));
      const tuck=air*(.55+.25*Math.sin(off))+land*.35;
      aim(S.leg,S.shin,dir(s*(.03+.02*idle),thigh+tuck,strafe));aim(S.shin,S.foot,dir(0,thigh+tuck-knee,strafe));
      turn(S.foot,X,(Math.sin(phase+off-.6)*.35*moving+air*.5)*(st.dirSign));
      if(holding){
        const bob=Math.sin(phase*2)*.03*moving+Math.sin(breath*1.8)*.015;
        // Gun hand: recoil kicks up and back, reload tips the gun down and in,
        // sprint carries it low across the chest, a swap drops it, aiming lifts it.
        const lift=A.R*.22-A.rel*.32-A.swap*.7-A.sprint*.42+A.ads*.12,inward=A.rel*.2+A.sprint*.28;
        if(s<0){
          let up=new THREE.Vector3(-.12+inward,-.18+bob+lift,1-A.R*.25),fore=new THREE.Vector3(.05+inward*1.6,-.05+bob+lift*1.3,1);
          if(A.drink){up.lerp(new THREE.Vector3(-.35,.35,.55),A.drink);fore.lerp(new THREE.Vector3(.9,.55,.1),A.drink);}
          if(A.melee){up.lerp(new THREE.Vector3(-.8+A.swing*1.4,.1+A.swing*.1,.6),.9);fore.lerp(new THREE.Vector3(.2+A.swing,-.1,1),.9);}
          if(A.th){up.lerp(new THREE.Vector3(-.4,.8*A.toss-.2*A.release,-.4*A.toss+.9*A.release),.95);fore.lerp(new THREE.Vector3(.1,.9*A.toss,.3+A.release),.95);}
          aim(S.arm,S.fore,hold(up));aim(S.fore,S.hand,hold(fore));
        }else{
          // Support hand: under the gun, down to the magazine and back with a slap on reload.
          const mag=A.rel,slap=A.slap;
          const up=new THREE.Vector3(-.3+mag*.12,-.35+bob+lift*.8-mag*.28+slap*.12,.9-mag*.15),fore=new THREE.Vector3(-.85+mag*.35,-.02+bob+lift-mag*.45+slap*.5,.55+mag*.1);
          aim(S.arm,S.fore,hold(up));aim(S.fore,S.hand,hold(fore));
        }
      }else{
        const a=-thigh*(.85+.45*run)+air*.35,out=s*(.13+.03*Math.sin(breath*1.3+off)+.08*run+air*.5);
        const bend=.2+.3*moving+1.15*run+air*.6+land*.4;
        aim(S.arm,S.fore,dir(out,a,strafe*.5));aim(S.fore,S.hand,dir(out*.4,a+bend,strafe*.5));
      }
    }
    tail.forEach((b,i)=>{turn(b,Y,Math.sin(breath*2.4-i*.7)*(.1+.12*moving)-lag*(.7+i*.15));turn(b,X,Math.sin(phase*2-i*.5)*.06*moving+air*.14-accel*.12+land*.2);});
  }};
}

// A jointed placeholder figure with procedural idle, walk, run, jump and
// landing poses. Faces +Z (the visor side), feet on y=0, about 72 units tall.
function mannequin(entry,holder){
  const mat=(color,rough=.6,metal=0)=>new THREE.MeshStandardMaterial({color:new THREE.Color(color),roughness:rough,metalness:metal});
  const skin=mat(entry.color??'#8d8a80',.55),accent=mat(entry.accent??'#932e25',.6),dark=mat('#2a2d2c',.8),boot=mat('#161817',.7),visor=mat('#0c0d0d',.25,.6);
  const mesh=(geometry,material,parent,x=0,y=0,z=0)=>{const m=new THREE.Mesh(geometry,material);m.position.set(x,y,z);m.castShadow=true;parent.add(m);return m;};
  const joint=(parent,x,y,z=0)=>{const g=new THREE.Group();g.position.set(x,y,z);parent.add(g);return g;};
  // Capsule hanging down from a joint: length is joint-to-joint.
  const bone=(parent,length,r0,r1,material)=>{const g=new THREE.CylinderGeometry(r0,r1,length,14,1);g.translate(0,-length/2,0);mesh(g,material,parent);mesh(new THREE.SphereGeometry(r0,14,10),material,parent);return joint(parent,0,-length);};

  const pelvisRoot=joint(holder,0,37.5),hips=joint(pelvisRoot,0,0);
  const pelvis=mesh(new THREE.CylinderGeometry(7.4,6.6,7,16),dark,hips,0,-1);pelvis.scale.z=.72;
  const spine=joint(hips,0,2.5);
  const torso=mesh(new THREE.CylinderGeometry(9.6,7.2,21,18),accent,spine,0,10.5);torso.scale.z=.6;
  mesh(new THREE.CylinderGeometry(7.5,7.5,1.6,16),dark,spine,0,1).scale.z=.66;           // belt
  const chest=joint(spine,0,21);
  const neck=joint(chest,0,.5);mesh(new THREE.CylinderGeometry(2.4,2.8,5,12),skin,neck,0,2.5);
  const head=joint(neck,0,5);head.name='head';
  const skull=mesh(new THREE.SphereGeometry(5.5,20,16),skin,head,0,4.6);skull.scale.set(.9,1.1,.98);
  const v=mesh(new THREE.SphereGeometry(5.6,20,12,Math.PI*.14,Math.PI*.72,Math.PI*.36,Math.PI*.22),visor,head,0,4.8,.1);v.scale.set(.93,1.1,1.02);
  const limbs={};
  for(const side of [-1,1]){
    const shoulder=joint(chest,side*10.4,-1.5);mesh(new THREE.SphereGeometry(3.4,14,10),accent,shoulder);
    const elbow=bone(shoulder,12.5,2.8,2.4,skin),wrist=bone(elbow,11,2.3,1.9,skin);
    mesh(new THREE.BoxGeometry(3.2,4.6,2),skin,wrist,0,-2.2).rotation.x=.1;
    const hip=joint(hips,side*4.4,-2.5),knee=bone(hip,16.5,3.9,3.1,dark),ankle=bone(knee,16,3,2.4,dark);
    mesh(new THREE.BoxGeometry(4.2,3,9.5),boot,ankle,0,-1.2,2.4);
    limbs[side]={shoulder,elbow,wrist,hip,knee,ankle};
  }
  const M=motionModel();let holding=false,stance='';
  // The figure faces +Z, so its right hand is on the -X side.
  const right=limbs[-1],left=limbs[1];
  return {root:holder,hand:right.wrist,joints:{pelvisRoot,hips,spine,chest,neck,head,limbs},hold(value){holding=value;},setStance(value){stance=value;},act:M.act,pose:M.pose,update(dt,speed=0,m){
    const st=M.step(dt,speed,m),{phase,run,moving,breath,air,lean,strafe,accel}=st,land=Math.max(0,st.land),idle=1-moving,sway=Math.sin(breath*.55);
    const A=actionPose(st);
    pelvisRoot.position.set(Math.sin(phase)*.9*moving+sway*.45*idle,37.5+(Math.abs(Math.cos(phase))**1.8-.45)*(1.9+1.7*run)*moving-land*7-air*1.4,0);
    hips.rotation.set(0,Math.sin(phase)*.14*moving+strafe*.45,Math.sin(phase)*.06*moving+sway*.04*idle+lean*.5);
    const pitch=.04+.22*run+.06*moving+land*.3-air*.1+accel*.22+Math.sin(breath*1.8)*.02*idle;
    spine.rotation.set(pitch*.6+A.torsoPitch*.6,-Math.sin(phase)*.2*moving-strafe*.3+A.torsoTwist*.6,-lean*.9+A.torsoRoll);
    chest.rotation.set(pitch*.4+A.torsoPitch*.4,A.torsoTwist*.4,0);chest.scale.set(1,1+Math.sin(breath*1.8)*.012*idle,1+Math.sin(breath*1.8)*.02*idle);
    const look=(Math.sin(breath*.37)*.28+Math.sin(breath*.13+1)*.18)*idle*(holding?.2:1);
    neck.rotation.x=-pitch*.5-A.torsoPitch*.5;head.rotation.set(Math.sin(breath*.29)*.08*idle-land*.15+A.headPitch-A.flinchZ*.3,look+Math.sin(phase)*.06*moving+A.headYaw,-A.flinchX*.35);
    for(const side of [-1,1]){
      const l=limbs[side],off=side>0?0:Math.PI,thigh=Math.sin(phase+off)*(.5+.32*run)*moving;
      const knee=(Math.max(0,Math.sin(phase+off+1.1))*(.75+.9*run)+.1)*moving+.05*idle+land*1.35+air*(.9+.3*Math.sin(off));
      const tuck=air*(.55+.25*Math.sin(off))+land*.35;
      l.hip.rotation.set(-(thigh+tuck),strafe*.5,side*(.03+.02*idle));l.knee.rotation.x=knee;
      l.ankle.rotation.x=-(Math.sin(phase+off-.6)*.35*moving+air*.5)*st.dirSign;
      const armSwing=thigh*(.85+.45*run)-air*.35;   // +x swings the arm back
      l.shoulder.rotation.set(armSwing,0,side*(.13+.03*Math.sin(breath*1.3+off)+.08*run+air*.5));
      l.elbow.rotation.x=-(.2+.3*moving+1.15*run+air*.6+land*.4);
    }
    if(holding){
      // Aim the weapon forward with both hands; the legs keep walking.
      const bob=Math.sin(phase*2)*.03*moving+Math.sin(breath*1.8)*.015;
      const over=stance==='prone'?-1.45:0;   // lying prone: arms reach past the head
      // Action layer: recoil lifts the arms, reload drops the gun and works the
      // magazine, sprint carries it low, a swap drops it, aiming raises it.
      const lift=A.R*.25-A.rel*.35-A.swap*.8-A.sprint*.55+A.ads*.12;
      right.shoulder.rotation.set(-1.32+bob+over-lift,A.rel*.25+A.sprint*.3,.12+A.rel*.1);right.elbow.rotation.x=-.12-A.R*.25-A.rel*.35;
      left.shoulder.rotation.set(-1.18+bob+over-lift+A.rel*.3-A.slap*.25,0,-.62+A.rel*.2);left.elbow.rotation.x=-.75-A.rel*.6-A.slap*.4;
      if(A.drink){right.shoulder.rotation.x+=( -2.3-right.shoulder.rotation.x)*A.drink;right.shoulder.rotation.z+=(.45-right.shoulder.rotation.z)*A.drink;right.elbow.rotation.x+=(-1.9-right.elbow.rotation.x)*A.drink;}
      if(A.melee){right.shoulder.rotation.set(-1.1-A.swing*.25,-.9+A.swing*1.5,.3);right.elbow.rotation.x=-.5+A.swing*.3;}
      if(A.th){right.shoulder.rotation.set(-2.6*A.toss+(-1.2)*A.release,0,.2);right.elbow.rotation.x=-1.4*A.toss*(1-A.release);}
    }
  },dispose(){holder.removeFromParent();}};
}

// Whole-body stance on top of the animation: prone lies forward from the
// feet, a slide leans back, a mantle hunches forward. `k` blends smoothly.
export function applyStance(character,stance,dt){
  // Animated stances (bo1 rigs) lie down, crouch and slide in the clips themselves.
  if(character.stanceAnimated){character.setStance?.(stance);return;}
  const r=character.root,s=r.userData.stance??={pitch:0,lift:0};
  // Characters face +Z, so a positive pitch tips the head forward (face down).
  const target=stance==='prone'?1.45:stance==='dive'?1.25:stance==='slide'?-.85:stance==='mantle'?.35:0;   // dive: flat, face-down leap
  s.pitch+=(target-s.pitch)*Math.min(1,dt*9);
  r.rotation.order='YXZ';r.rotation.x=s.pitch;
  // Lying down pivots around the feet; lift the pivot a little so the body rests on the floor.
  r.position.y+=Math.max(0,s.pitch)*6+Math.max(0,-s.pitch)*3;
  character.setStance?.(stance);
}

// Puts a weapon's world model in a character's right hand (third person and
// co-op players). Per-character "weapon": {position, rotation (deg), scale}.
const GRIPS={mannequin:{position:[0,-3.4,1.2],basis:true},t5:{position:[0,0,0],rotation:[0,0,0]},gltf:{position:[0,0,0],rotation:[0,0,0]}};
export async function holdWeapon(character,entry,def,hideTags=def?.hideTags){
  if(!character.hand||!def?.worldModel)return null;
  const model=await loadModel(def.worldModel);if(!model)return null;
  await poseIdle(model,def);   // imported BO3 guns: parts sit where the idle animation puts them
  restoreImages(model).catch(()=>{});   // (their textures' images may have been freed after the viewmodel's upload: black guns)
  for(const tag of hideTags??[]){const bone=model.getObjectByName(tag);if(bone)bone.scale.setScalar(1e-6);}
  const grip={...GRIPS[entry.type]??GRIPS.gltf,...entry.weapon},pivot=new THREE.Group();pivot.add(model);
  if(character.aimTurn&&!entry.weapon?.rotation){
    // BO1-motion rigs (2026-11-13): the grip's tag turn put the gun sideways, so as for the procedural rigs the barrel
    // points forward and the sights up at the standing aim pose (bo1-motion aimTurn), and the gun keeps that turn in the hand
    const want=new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0,0,1),new THREE.Vector3(0,1,0),new THREE.Vector3(-1,0,0)));
    pivot.quaternion.copy((character.gunTurn??=character.aimTurn()).clone().invert().multiply(want));
  }else if(character.procedural&&!entry.weapon?.rotation){
    // Procedural rigs: settle the aim pose, then point the barrel forward and
    // the sights up in character space, whatever the hand bone's axes are.
    character.hold(true);character.update(0,0);character.root.updateMatrixWorld(true);
    const hand=character.root.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(character.hand.getWorldQuaternion(new THREE.Quaternion()));
    const want=new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0,0,1),new THREE.Vector3(0,1,0),new THREE.Vector3(-1,0,0)));
    pivot.quaternion.copy(hand.invert().multiply(want));
  }else if(grip.basis&&!entry.weapon?.rotation){
    // Mannequin wrist: barrel (+X) along the arm (-Y), sights up (+Z when aiming).
    pivot.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0,-1,0),new THREE.Vector3(0,0,1),new THREE.Vector3(-1,0,0)));
  }else pivot.rotation.set(...(grip.rotation??[0,0,0]).map(THREE.MathUtils.degToRad));
  pivot.position.fromArray(grip.position??[0,0,0]);
  // Undo the hand's scale (models are resized to fit), so the gun stays true to size.
  character.root.updateMatrixWorld(true);const hs=character.hand.getWorldScale(new THREE.Vector3()),rs=character.root.getWorldScale(new THREE.Vector3());
  // imported BO3 rigs are about 2.2x BO1's scale (an AK read 83 inches long): def.worldScale, or that factor for them
  const ws=def.worldScale??(/bo3-weapons|wpn_t7|_vmgun/.test(def.worldModel)?1/2.2:1);
  pivot.scale.set(rs.x/hs.x,rs.y/hs.y,rs.z/hs.z).multiplyScalar((grip.scale??1)*ws);
  pivot.userData.base={position:pivot.position.clone(),quaternion:pivot.quaternion.clone()};   // the motion layer sways it from here
  character.hand.add(pivot);character.hold?.(true);return pivot;
}

// A 3/4 head-and-shoulders portrait of a character as an image URL (for the HUD).
export async function renderPortrait(entry,data,size=160){
  const c=await createCharacter(entry,data);await variantTexturesReady();await restoreImages(c.root).catch(()=>{});c.hold?.(false);c.update(.016,0);
  const scene=new THREE.Scene();scene.add(c.root);c.root.updateMatrixWorld(true);
  scene.add(new THREE.HemisphereLight(0xe6ddd0,0x2a1d17,1.8));
  const key=new THREE.DirectionalLight(0xffe6c8,2.4);key.position.set(80,120,140);scene.add(key);
  const rim=new THREE.DirectionalLight(0xd04a38,1.6);rim.position.set(-120,60,-80);scene.add(rim);
  const box=new THREE.Box3().setFromObject(c.root),height=box.max.y-box.min.y;
  let head=null;c.root.traverse(o=>{if(!head&&/^(head|j_head)$|head/i.test(o.name)&&!/headtop|end/i.test(o.name))head=o;});
  const center=head?head.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0,height*.02,0)):new THREE.Vector3(0,box.max.y-height*.1,0);
  // Frame by the character's set height: a raised tail or wings would blow up the bounding box.
  const span=(entry.type==='gltf'&&entry.height?entry.height:height)*(entry.portraitSpan??.15);
  const camera=new THREE.PerspectiveCamera(28,1,1,5000),dir=new THREE.Vector3(Math.sin(.62),.12,Math.cos(.62)).normalize();
  camera.position.copy(center).addScaledVector(dir,span/Math.tan(THREE.MathUtils.degToRad(14)));camera.lookAt(center);
  const renderer=new THREE.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true});
  renderer.setSize(size,size);renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.25;
  renderer.render(scene,camera);const url=renderer.domElement.toDataURL('image/png');
  renderer.dispose();renderer.forceContextLoss();c.dispose();return url;
}

// A waist-up hero shot of a character shouldering a weapon, seen from a low 3/4 angle on the gun side, as an image URL
// (Armory preset cards, 2026-11-13). def is the weapon's def (null: empty hands). Transparent background.
// entry.heroPose (characters.json, 2026-11-13): the operator's own pose for the Armory preset cards. Keys:
//   clip ('idle' 'ads' 'crouch' 'crouchAds' 'sprint' 'slide'... = bo1-motion CLIPS), t (0..1 frame), bones
//   ({hips|low|chest|neck|head|ri.arm|le.fore...: [x,y,z]}, bo1 rigs, bo1-motion.js), raw ({bone name: [x,y,z]} for
//   rigs without bo1 motion, applied after the clip), yaw (deg, turns the body), gun (false = empty hands),
//   prop ('steelball' in the left hand), cam {angle deg from the front towards its right, tilt, zoom, center (of height)}
export async function renderHeroShot(entry,data,def,{width=300,height=380}={}){
  const hp=entry.heroPose??null,cam=hp?.cam??{};
  const c=await createCharacter(entry,data);await variantTexturesReady();
  // the menu's operator stage (the primary renderer) frees each texture's pixels after its upload, so this throwaway
  // context drew a character it had shown black with only the rim lights (2026-11-13): bring them back first
  await restoreImages(c.root).catch(()=>{});
  c.root.updateMatrixWorld(true);const box=new THREE.Box3().setFromObject(c.root);
  const tall=entry.type==='gltf'&&entry.height?entry.height:box.max.y-box.min.y,base=box.min.y;
  c.update(0,0);   // a bo1 rig's grip takes its scale on the first update: before it, the gun came out ~1/30 size
  const gun=def&&hp?.gun!==false?await holdWeapon(c,entry,def).catch(()=>null):null;
  if(gun)await restoreImages(gun).catch(()=>{});
  c.hold?.(!!gun);try{c.pose?.(hp&&c.bo1?{ads:0,hero:hp}:{ads:gun?1:0});}catch{}
  for(let i=0;i<6;i++)c.update(.2,0);   // let the aim envelope settle
  if(hp?.yaw)c.root.rotation.y+=THREE.MathUtils.degToRad(hp.yaw);
  c.root.updateMatrixWorld(true);
  if(hp?.raw)for(const [n,r] of Object.entries(hp.raw)){const b=c.root.getObjectByName(n);if(!b?.parent)continue;
    const d=new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0]??0,r[1]??0,r[2]??0)),hq=c.root.getWorldQuaternion(new THREE.Quaternion());
    d.premultiply(hq).multiply(hq.clone().invert());   // character space -> world
    const pq=b.parent.getWorldQuaternion(new THREE.Quaternion());b.quaternion.premultiply(pq.clone().invert().multiply(d).multiply(pq)).normalize();b.updateWorldMatrix(false,true);}
  const scene=new THREE.Scene();scene.add(c.root);c.root.updateMatrixWorld(true);
  if(hp?.prop==='steelball'&&c.bones){   // Gyro's steel ball, resting in the left palm
    const S=c.bones.sides.le,h=S.hand.getWorldPosition(new THREE.Vector3()),f=(S.fingers.mid?.[0]??S.fingers.index?.[0])?.getWorldPosition(new THREE.Vector3());
    const ball=new THREE.Mesh(new THREE.SphereGeometry(tall*.022,32,20),new THREE.MeshStandardMaterial({color:0xd6d9de,metalness:.85,roughness:.22,emissive:0x26303a}));
    ball.position.copy(f?h.clone().lerp(f,1.3):h).add(new THREE.Vector3(0,tall*.012,0));scene.add(ball);
    const ring=new THREE.Mesh(new THREE.TorusGeometry(tall*.034,tall*.0025,6,40),new THREE.MeshBasicMaterial({color:0xffd27a,transparent:true,opacity:.55}));   // the Spin
    ring.position.copy(ball.position);ring.rotation.set(1.2,.3,.4);scene.add(ring);
  }
  scene.add(new THREE.HemisphereLight(0xe6ddd0,0x2a1d17,1.5));
  const key=new THREE.DirectionalLight(0xffe6c8,2.6);key.position.set(-110,150,130);scene.add(key);
  const rim=new THREE.DirectionalLight(0xd04a38,2.4);rim.position.set(140,70,-110);scene.add(rim);
  const back=new THREE.DirectionalLight(0x8fb0ff,1.1);back.position.set(-60,40,-160);scene.add(back);
  // default: the character faces +Z and holds the gun in the right hand (-X), so the camera sits front-right and a little low
  const center=new THREE.Vector3(0,base+tall*(cam.center??.66),0),half=tall*.37*(cam.zoom??1),fov=30,ang=THREE.MathUtils.degToRad(cam.angle??35.5);
  const camera=new THREE.PerspectiveCamera(fov,width/height,1,5000),dir=new THREE.Vector3(-Math.sin(ang),cam.tilt??-.1,Math.cos(ang)).normalize();
  camera.position.copy(center).addScaledVector(dir,half/Math.tan(THREE.MathUtils.degToRad(fov/2)));camera.lookAt(center.clone().add(new THREE.Vector3(0,tall*.02,0)));
  const renderer=new THREE.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true});
  renderer.setSize(width,height);renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.2;
  try{renderer.render(scene,camera);return renderer.domElement.toDataURL('image/webp',.85);}
  finally{renderer.dispose();renderer.forceContextLoss();c.dispose();scene.traverse(o=>{if(o.isMesh&&!o.isSkinnedMesh&&o.parent===scene){o.geometry.dispose();o.material.dispose();}});}
}

// Third-person camera that orbits behind the gameplay (eye) camera.
export class ThirdPersonCamera {
  constructor(camera){this.camera=new THREE.PerspectiveCamera();this.source=camera;this.distance=105;this.shoulder=38;}
  update(world){
    const s=this.source,c=this.camera;c.copy(s);
    const back=new THREE.Vector3(0,0,1).applyQuaternion(s.quaternion),right=new THREE.Vector3(1,0,0).applyQuaternion(s.quaternion);
    const wanted=back.multiplyScalar(this.distance).addScaledVector(right,this.shoulder).add(new THREE.Vector3(0,10,0));
    const length=wanted.length(),hit=world?.raycast?.(new THREE.Ray(s.position.clone(),wanted.clone().normalize()),0,length+8);
    c.position.copy(s.position).addScaledVector(wanted.normalize(),hit?Math.max(8,hit.distance-10):length);
    // Shots travel along the eye camera's forward ray, so point this camera at
    // where that ray lands: the screen-centre crosshair then matches the shot.
    const forward=new THREE.Vector3(0,0,-1).applyQuaternion(s.quaternion);
    const wall=world?.raycast?.(new THREE.Ray(s.position.clone(),forward),1,6000);
    const aim=s.position.clone().addScaledVector(forward,Math.max(60,wall?.distance??3000));
    c.up.set(0,1,0);c.lookAt(aim);
    c.updateMatrixWorld(true);return c;
  }
}

// Seated (the Pilot class's mech): a pose for a character instance that isn't otherwise animated (don't call its update).
// Thighs forward, shins down, hands forward on two control sticks, the head following the aim; `kick` jolts an arm
// (recoil), `jolt` the body (landing, hits). Works on the mannequin (its joints) and on rigged models (bones found by
// shape, like the procedural rig). hipHeight: the hips above the feet standing, so the seat can place the hips.
// seatCharacter(character) -> {hipHeight, update(dt, {pitch, kick:{left,right}, jolt})} or null
// {fire:true} (the main menu's campfire, 2026-12-08): elbows on the knees, hands out to the fire; update then also takes
// look (head yaw, radians, + = its left) and breathe (-1..1, the chest rising). By the fire the right hand holds a
// roasting stick out to the flames (a fist, wrist turned in) and the left rests over the knee; fist(out) gives the
// right fist's centre in world space for the stick, or null when the rig has no hand to hold it (2026-12-08)
export function seatCharacter(character,{fire=false}={}){
  const holder=character.root;holder.updateMatrixWorld(true);
  if(character.joints){
    const J=character.joints,hipHeight=J.pelvisRoot.position.y;
    let T=0;const wrist=J.limbs[-1].wrist;
    return {hipHeight,fist:out=>wrist.localToWorld(out.set(0,-2.4,.4)),update(dt,{pitch=0,kick={},jolt=0,look=0,breathe=0}={}){
      T+=dt;J.pelvisRoot.position.set(0,hipHeight-jolt*2,0);J.hips.rotation.set(0,0,0);
      J.spine.rotation.set((fire?.32:.12)+jolt*.15,0,0);J.chest.rotation.set(.05-breathe*.03,0,0);J.neck.rotation.set(0,look*.4,0);J.head.rotation.set(-pitch*.7-(fire?.2:0),look*.6,0);
      for(const side of [-1,1]){
        const l=J.limbs[side],k=(side<0?kick.right:kick.left)??0;
        l.hip.rotation.set(-1.5,0,side*(fire?.18:.08));l.knee.rotation.x=1.45;l.ankle.rotation.x=.1;
        if(fire&&side<0){l.shoulder.rotation.set(-1.05+.04*Math.sin(T*.7),0,-.12);l.elbow.rotation.x=-.45;l.wrist.rotation.set(.35,.5,0);}   // the stick hand, out to the fire
        else if(fire){l.shoulder.rotation.set(-.55,0,side*.05);l.elbow.rotation.x=-1.1;l.wrist.rotation.set(-.5,0,0);}
        else{l.shoulder.rotation.set(-.85-pitch*.3+k*.2,0,side*.12);l.elbow.rotation.x=-1+k*.3;}
      }
    }};
  }
  // only the bones the visible meshes are skinned to: bo1 rigs also carry Black Ops' own (hidden) skeleton, whose
  // "pelvis" was found first for Gyro
  const skin=new Set();holder.traverse(o=>{if(o.isSkinnedMesh&&o.visible)o.skeleton.bones.forEach(b=>skin.add(b));});
  const bones=[];holder.traverse(o=>{if(o.isBone&&(!skin.size||skin.has(o)))bones.push(o);});if(!bones.length)return null;
  const local=b=>holder.worldToLocal(b.getWorldPosition(new THREE.Vector3()));
  const firstChild=b=>b?.children.find(c=>c.isBone&&(!skin.size||skin.has(c)))??null;
  // legs: bones named leg/thigh at the top of their chain when there are two (Gyro's holsters also hang off his hips,
  // further out than his thighs; Zoroark has no hips bone, its legs' parent stands in), else the hips' children going down
  const namedLegs=bones.filter(b=>/leg|thigh/i.test(b.name)&&!/coat|tail|skirt/i.test(b.name)&&!/leg|thigh/i.test(b.parent?.name??'')&&firstChild(b));
  const hips=bones.find(b=>/hips|pelvis/i.test(b.name))??(namedLegs.length>=2?namedLegs[0].parent:null)??bones.find(b=>b.children.filter(c=>c.isBone).length>=3);if(!hips)return null;
  const hipY=local(hips).y;
  const legs=namedLegs.length>=2?namedLegs:hips.children.filter(c=>c.isBone&&firstChild(c)&&local(firstChild(c)).y<hipY-2&&!/tail/i.test(c.name));
  const arms=bones.filter(b=>/arm/i.test(b.name)&&!/fore|lower|armature/i.test(b.name)&&!/arm/i.test(b.parent?.name??'')&&firstChild(b)&&firstChild(firstChild(b)));
  const side=b=>local(b).x>0?1:-1;
  const limb=(list,s)=>list.filter(b=>side(b)===s).sort((a,b)=>Math.abs(local(b).x)-Math.abs(local(a).x))[0];
  // BO1 rigs (the Honor Guard) name their arms j_shoulder/j_elbow/j_wrist, with twist and bulge bones beside them
  const j5=s=>{const t=s>0?'le':'ri',a=bones.find(b=>b.name==='j_shoulder_'+t);return a&&{arm:a,fore:bones.find(b=>b.name==='j_elbow_'+t),hand:bones.find(b=>b.name==='j_wrist_'+t)};};
  const L={arm:limb(arms,1),leg:limb(legs,1),s:1},R={arm:limb(arms,-1),leg:limb(legs,-1),s:-1};
  if(!L.leg||!R.leg)return null;
  for(const S of [L,R])if(fire&&!S.arm){const j=j5(S.s);if(j?.fore&&j.hand)Object.assign(S,j,{bo1:true});}
  const FING=[['thumb',/thumb/i],['index',/index|point/i],['mid',/mid/i],['ring',/ring/i],['pinky',/little|pinky/i]];
  for(const S of [L,R]){S.shin=firstChild(S.leg);S.foot=firstChild(S.shin);if(S.arm&&!S.bo1){S.fore=firstChild(S.arm);S.hand=firstChild(S.fore);}
    S.fingers={};for(const base of S.hand?.children.filter(c=>c.isBone&&(!skin.size||skin.has(c)))??[]){const k=FING.find(([,re])=>re.test(base.name));if(!k||S.fingers[k[0]])continue;
      const chain=[base];while(chain.length<3&&firstChild(chain.at(-1)))chain.push(firstChild(chain.at(-1)));S.fingers[k[0]]=chain;}
    S.tip=S.fingers.mid?.[0]??S.fingers.index?.[0]??S.fingers.ring?.[0]??(S.hand&&firstChild(S.hand));}
  const head=bones.find(b=>/^head/i.test(b.name))??bones.find(b=>/head/i.test(b.name)&&!/end|top/i.test(b.name));
  const spine=hips.children.find(c=>c.isBone&&/spine|chest|torso/i.test(c.name));
  const used=[hips,spine,head,...[L,R].flatMap(S=>[S.leg,S.shin,S.foot,S.arm,S.fore,...(fire?[S.hand,...Object.values(S.fingers).flat()]:[])])].filter(Boolean);
  const rest=new Map(used.map(b=>[b,b.quaternion.clone()]));
  const hq=new THREE.Quaternion(),pq=new THREE.Quaternion(),q=new THREE.Quaternion(),v=new THREE.Vector3(),w=new THREE.Vector3(),X=new THREE.Vector3(1,0,0);
  const parentQ=b=>{holder.getWorldQuaternion(hq).invert();b.parent.getWorldQuaternion(pq);return hq.multiply(pq);};
  function aim(bone,child,dir){
    if(!bone||!child)return;bone.updateWorldMatrix(true,true);
    v.copy(local(child)).sub(local(bone)).normalize();w.copy(dir).normalize();q.setFromUnitVectors(v,w);
    const P=parentQ(bone);bone.quaternion.premultiply(P.clone().invert().multiply(q).multiply(P)).normalize();
  }
  function turn(bone,axis,angle){if(!bone||!angle)return;bone.updateWorldMatrix(true,false);const P=parentQ(bone);q.setFromAxisAngle(axis,angle);bone.quaternion.premultiply(P.clone().invert().multiply(q).multiply(P));}
  const D=(x,y,z)=>new THREE.Vector3(x,y,z);
  const Y=new THREE.Vector3(0,1,0),neck=head?.parent!==spine&&head?.parent?.isBone?head.parent:null;if(neck&&!rest.has(neck))rest.set(neck,neck.quaternion.clone());
  // the hand's frame in holder space: F along the fingers, n out of the palm (index to pinky gives the side; +X is the
  // character's left, so for a right hand F x (index-pinky) points out of the back of the hand)
  const fresh=b=>b.updateWorldMatrix(true,true);
  // Knuckles (each finger's second bone) give the side: some rigs (Bondrewd) start every finger at the wrist. The thumb,
  // which sits on the palm side, settles the sign when it is clear (a mirrored rig flips the cross product).
  function palm(S){
    const f=S.fingers,a=f.index??f.mid,b=f.pinky??f.ring;if(!S.hand||!S.tip||!a||!b||a===b)return null;
    const ka=a[1]??a[0],kb=b[1]??b[0];
    fresh(S.hand);const h=local(S.hand),F=local(S.tip).sub(h),len=F.length();F.normalize();
    const n=F.clone().cross(local(ka).sub(local(kb))).multiplyScalar(S.s);if(n.lengthSq()<1e-8)return null;n.normalize();
    if(S.palmRef){if(n.dot(S.palmRef.clone().applyQuaternion(parentQ(S.hand).multiply(S.hand.quaternion)))<0)n.negate();}   // the bind pose's own curl decides
    else{const th=f.thumb?.at(-1);if(th){const d=local(th).sub(h).dot(n);if(Math.abs(d)>len*.12&&d<0)n.negate();}}
    return {F,n,len};
  }
  // The hand from the skin's bind pose, where a relaxed hand's finger joints bend towards the palm (2026-12-08, Seven's
  // resting fingers curled backwards: the rest pose may hold a gun grip, and the thumb's place varies too much between
  // rigs to say which side the palm is). Per finger: each bone's bind rotation and the hinge it bends about (the sum of
  // its joints' bends, else the hand's, else across the knuckles towards the thumb's side), expressed in the bone's
  // parent; palmRef = the palm side in the hand bone's frame. Rotating about a hinge leaves the hinge where it is, so one
  // axis per finger serves every joint. Null without a skeleton (the old absolute curl then).
  function bindHand(S){
    let sk;holder.traverse(o=>{if(!sk&&o.isSkinnedMesh&&o.skeleton.bones.includes(S.hand))sk=o.skeleton;});if(!sk)return null;
    const W=b=>{const i=sk.bones.indexOf(b);return i<0?null:new THREE.Matrix4().copy(sk.boneInverses[i]).invert();};
    const toHand=sk.boneInverses[sk.bones.indexOf(S.hand)],inHand=b=>{const m=W(b);return m&&new THREE.Matrix4().multiplyMatrices(toHand,m);};
    const pos=m=>new THREE.Vector3().setFromMatrixPosition(m),rot=m=>new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(m));
    const fingers={},sum=new THREE.Vector3();
    for(const [k,chain] of Object.entries(S.fingers)){
      const bones=[...chain],end=firstChild(chain.at(-1));if(end&&sk.bones.includes(end))bones.push(end);
      const M=bones.map(inHand);if(M.some(m=>!m)||!W(chain[0].parent))continue;
      const P=M.map(pos),axis=new THREE.Vector3();
      for(let i=0;i+2<P.length;i++)axis.add(P[i+1].clone().sub(P[i]).normalize().cross(P[i+2].clone().sub(P[i+1]).normalize()));
      const reach=P.at(-1).length(),meta=P[0].length()<reach*.25?1:0;   // a first bone from the wrist (Bondrewd) is a metacarpal: it stays as bound
      fingers[k]={chain,P,M,axis,meta};if(k!=='thumb')sum.add(axis);
    }
    const nf=Object.keys(fingers).filter(k=>k!=='thumb');if(!nf.length)return null;
    let hand=sum.length()>.12*nf.length?sum.clone().normalize():null;
    if(!hand){   // straight bind fingers: across the knuckles, the palm on the thumb's side as before
      const f=fingers,a=f.index??f.mid,b=f.pinky??f.ring;if(!a||!b||a===b)return null;
      const F=nf.reduce((v,k)=>v.add(f[k].P[0]),new THREE.Vector3()).normalize(),lat=(a.P[1]??a.P[0]).clone().sub(b.P[1]??b.P[0]);
      const n=F.clone().cross(lat).multiplyScalar(S.s).normalize(),th=f.thumb?.P.at(-1);if(th&&th.dot(n)<0)n.negate();
      hand=F.clone().cross(n).normalize();
    }
    const out=[];
    for(const [k,f] of Object.entries(fingers)){
      const ax=(f.axis.length()>.12?f.axis.clone():k==='thumb'?null:hand.clone())?.normalize();if(!ax)continue;
      f.chain.forEach((b,i)=>{
        const parentInHand=i?f.M[i-1]:new THREE.Matrix4(),local=new THREE.Matrix4().copy(W(b.parent)).invert().multiply(W(b));
        out.push({b,k,i:i-f.meta,q:rot(local),ax:ax.clone().applyQuaternion(rot(parentInHand).invert())});
      });
    }
    // the palm side: the hinge turns the fingers from their line towards the palm
    const F=nf.reduce((v,k)=>v.add(fingers[k].P.at(-1)),new THREE.Vector3()).normalize();
    return {bones:out,palm:hand.clone().cross(F).normalize()};
  }
  for(const S of [L,R])if(fire&&S.hand){S.bind=bindHand(S);S.palmRef=S.bind?.palm??null;}
  // turn the forearm about its own line so the palm faces want (pronation), the hand following
  function twist(S,want){
    const p=palm(S);if(!p)return;const A=local(S.hand).sub(local(S.fore)).normalize();
    const a=p.n.projectOnPlane(A),b=want.clone().projectOnPlane(A);if(a.lengthSq()<1e-6||b.lengthSq()<1e-6)return;a.normalize();b.normalize();
    turn(S.fore,A,Math.atan2(A.dot(a.clone().cross(b)),a.dot(b)));
  }
  // Set the fingers' bend from the palm (absolute: many rest poses already hold a gun grip, so a relative curl overshot).
  // cum = each joint's total bend from the back of the hand; a finger whose first bone starts at the wrist (a metacarpal,
  // Bondrewd) keeps that bone straight. Sideways spread is kept from the rest pose.
  // add = extra bend per joint (radians, from the bind pose) for the fingers, thumb for the thumb
  function curl(S,cum,add,thumb){
    if(S.bind){const qa=new THREE.Quaternion();for(const f of S.bind.bones){const a=f.i<0?0:(f.k==='thumb'?thumb:add)[Math.min(f.i,2)];f.b.quaternion.copy(f.q).premultiply(qa.setFromAxisAngle(f.ax,a));}return;}
    const p=palm(S);if(!p)return;const lat=p.F.clone().cross(p.n).normalize(),h=local(S.hand);
    for(const [k,chain] of Object.entries(S.fingers)){
      if(k==='thumb')continue;const meta=local(chain[0]).distanceTo(h)<p.len*.35?1:0;
      chain.forEach((b,i)=>{
        const c=chain[i+1]??firstChild(b);if(!c)return;fresh(b);
        const r=local(c).sub(local(b)).normalize().dot(lat),a=i<meta?0:cum[Math.min(i-meta,cum.length-1)];
        aim(b,c,p.F.clone().multiplyScalar(Math.cos(a)).addScaledVector(p.n,Math.sin(a)).multiplyScalar(Math.sqrt(Math.max(0,1-r*r))).addScaledVector(lat,r));
      });
    }
  }
  const fw=new THREE.Vector3();let T=0;
  return {hipHeight:hipY,palms:()=>[L,R].map(S=>{const p=palm(S);return p&&{s:S.s,ref:!!S.palmRef,at:holder.localToWorld(local(S.hand)),n:p.n.clone().transformDirection(holder.matrixWorld),F:p.F.clone().transformDirection(holder.matrixWorld)};}),   // debugging: each hand's frame in world space
    fist(out){
    if(!fire||!R.hand)return null;const p=palm(R);if(!p)return holder.localToWorld(out.copy(local(R.hand)));
    return holder.localToWorld(out.copy(local(R.hand)).addScaledVector(p.F,p.len*.6).addScaledVector(p.n,p.len*.3));
  },update(dt,{pitch=0,kick={},jolt=0,look=0,breathe=0}={}){
    T+=dt;
    for(const [b,r] of rest)b.quaternion.copy(r);
    turn(spine??hips,X,(fire?.34:.1)+jolt*.15-breathe*.025);
    for(const S of [L,R]){
      const k=(S.s>0?kick.left:kick.right)??0;
      aim(S.leg,S.shin,D(S.s*(fire?.3:.12),-.12,1));aim(S.shin,S.foot,D(fire?-S.s*.08:0,-1,fire?.2:.12));
      if(!S.arm)continue;
      if(fire&&S.s<0){aim(S.arm,S.fore,D(-.1,-.62,.78));aim(S.fore,S.hand,D(.14,.1+.05*Math.sin(T*.7),1));}   // the stick arm, out to the fire (bobs a little)
      else if(fire){aim(S.arm,S.fore,D(.18,-.9,.4));aim(S.fore,S.hand,D(-.35,-.28,1));}   // the other elbow on its knee, the forearm across it
      else{aim(S.arm,S.fore,D(S.s*.32,-.78,.55-k*.2));aim(S.fore,S.hand,D(-S.s*.12,.05-k*.3,1));}
    }
    if(fire)for(const S of [L,R]){
      if(!S.hand||!S.tip)continue;const stick=S.s<0;
      twist(S,stick?D(0,-1,0):D(0,-.8,-.6));   // palms down
      fresh(S.hand);fw.copy(local(S.hand)).sub(local(S.fore)).normalize();
      aim(S.hand,S.tip,stick?fw.clone().add(D(1.1,-.1,0)):fw.clone().add(D(0,-.9,0)));   // stick hand: wrist turned in, so the stick leaves the fist forwards; the other droops over the knee
      curl(S,stick?[1.4,2.9,3.7]:[.35,.8,1.2],stick?[1.35,1.5,1.1]:[.2,.3,.3],stick?[.3,.6,.5]:[.05,.15,.15]);   // a fist round the stick; the resting hand loose
    }
    if(fire&&neck)turn(neck,Y,look*.4);
    if(head){turn(head,X,-pitch*.7-(fire?.28:0));if(fire)turn(head,Y,look*(neck?.6:1));}
    for(const sp of character.springs??[])sp.update(dt);
  }};
}
