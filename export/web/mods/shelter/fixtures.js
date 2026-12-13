// Shelter mode, step 5 (fixtures): the shop the team builds. Five pieces in the BUILD menu (PIECES / FIX_LIMIT in build.js),
// placed like walls, with their own limit per kind and tier:
//   Weapon Mount  sells one kit gun for Parts by rarity (the tier sets the rarities), ammo for Scrap
//   Perk Machine  one perk each (G picks it while placing, each perk once), a drink costs Parts; retune by day for 5 Parts
//   Mystery Box   a roll for 6 Parts from the roller's own box list; the teddy bear locks it till dawn
//   Pack-a-Punch  30 Parts an upgrade, through the engine's own pack (shop.usePack)
//   Perk Mixer    one per base from Stronghold: offers each player 3 perks they lack (every drinkable perk), look at a bottle
//                 and drink it for 1.5x a machine's price; the offer rerolls after each drink
// A fixture never breaks: at 0 HP it goes offline until repaired (build.js). S.fx is the interface build.js and the
// SHELTER app read: choice/next/choiceLabel/none while placing, placed/removed, prompt/use near a placed one.
// The kit (the guns mounts can sell): each player's Shelter kit, up to 6 own guns picked in the menu (game-options.js readKit,
// home.js openKitEditor), or their Mystery Box list while it is empty; in co-op the host merges everyone's (S.teamKit, coop.js).
// The kit's first pistol replaces the loadout's starting gun.
import * as THREE from 'three';
import { rarityOf, unlocks, unlockLvl, loadProfile, noBox } from '../../profile.js';
import { fmtMats } from './gather.js';
import { readKit } from '../../game-options.js';
import { weaponClass } from '../weapon-levels/camo.js';
import { makeWeapon } from '../../rules.js';
import { loadModel } from '../../animation.js';
import { restoreImages } from '../../texture-memory.js';
import { skinnedBox } from '../../skinned-bounds.js';

const RARS=['common','uncommon','rare','epic','legendary'],MOUNT_PARTS={common:3,uncommon:5,rare:8,epic:12,legendary:18};
const AMMO_SCRAP=3,PERK_BASE=6,PERK_STEP=3,RETUNE={parts:5},RETUNE_S=10,BOX={parts:6},BOX_SPIN=3,BOX_OFFER=10,PAP={parts:30};

export function installFixtures(api,S,ctx){
  const {host,session,data,shop,toast,audio,equipView,scene,camera}=api,K=window.kino;
  const perkInfo=api.perkInfo??{};
  let config={weapons:[],rarities:[]};
  const cfgReady=fetch('/mods/progression/progression.json').then(r=>r.json()).then(c=>{config=c;}).catch(()=>{});
  const rarity=id=>rarityOf(config,id),rarCol=id=>config.rarities?.find(r=>r.id===rarity(id))?.color??'#c8c8c8';
  const missing=c=>{const out={};for(const [k,n] of Object.entries(c))if((S.mats[k]|0)<n)out[k]=n-(S.mats[k]|0);return out;};
  const afford=c=>!Object.keys(missing(c)).length;
  const pay=c=>{for(const [k,n] of Object.entries(c))S.mats[k]-=n;ctx.paint?.();};
  const needs=c=>{toast(`Needs ${fmtMats(missing(c))} more`,1.6);return false;};
  const day=()=>session.phase!=='fighting';
  const name=id=>data.weapons[id]?.name??data.equipment?.[id]?.name??id;
  const placedOf=kind=>S.pieces.filter(p=>p.kind===kind);
  // runs an engine shop call that charges points and wants power: Shelter pays in materials instead
  const free=fn=>{const pts=session.points,pow=session.power;session.points=1e9;session.power=true;try{return fn();}finally{session.points=pts;session.power=pow;}};

  // ---- choices while placing ----
  const gunOk=id=>!!data.weapons[id]&&!data.weapons[id].meleeSlot&&RARS.includes(rarity(id));   // never wonder weapons
  let mine=null;const owns=id=>{mine??=new Set(config.weapons.length?unlocks(config,unlockLvl(loadProfile()),data.weapons).weapons.filter(k=>!noBox(config.weapons.find(w=>w.id===k))):[]);return mine.has(id);};   // owned guns (the menu's kit editor checks the same)
  const ownKit=()=>{const L=K.boxList,k=readKit().filter(id=>gunOk(id)&&owns(id));return k.length?k:(L?.extra??[]).filter(id=>gunOk(id)&&L.allowed?.(id)!==false);};
  S.ownKit=ownKit;   // coop.js sends it in the hello
  S.kits??=new Map();   // host: each guest's kit
  const kit=()=>{if(S.client&&S.teamKit)return S.teamKit.filter(gunOk);const all=new Set(ownKit());for(const l of S.kits.values())for(const id of l)if(gunOk(id))all.add(id);return [...all];};
  S.teamKitNow=kit;
  // the starting gun: the kit's first pistol in place of the loadout's
  const startGun=()=>readKit().find(id=>gunOk(id)&&owns(id)&&weaponClass(data.weapons[id])==='Pistol');
  function arm(view){
    const id=startGun(),w0=session.inventory[0];if(!id||!w0||w0.id===id||session.inventory.length>1)return;
    session.inventory[0]=makeWeapon(data.weapons[id],!!w0.reserve&&w0.reserve>=(data.weapons[w0.id]?.maxAmmo??1e9));session.slot=0;
    session.cancelReload?.();if(view)api.equipView?.();
  }
  host.on('warmWeapons',ids=>{for(const id of readKit())if(data.weapons[id])ids.add(id);});
  // ---- the gun on a mount's board: its world model, laid flat on the pegboard (the wall-buy look) -----------------
  const shelf=new THREE.Group();shelf.name='SHELTER_mount_guns';shelf.userData.noMerge=true;shelf.userData.noVisCull=true;scene.add(shelf);
  const BOARD_Y=46,BOARD_W=52,BOARD_Z=1.5,_b=new THREE.Box3(),_m=new THREE.Matrix4();
  function gunBox(o){o.updateMatrixWorld(true);const inv=new THREE.Matrix4().copy(o.matrixWorld).invert(),box=new THREE.Box3();   // visible parts only, in o's parent space
    o.traverse(c=>{if(!c.isMesh||!c.visible)return;if(c.isSkinnedMesh)skinnedBox(c,_b);else{c.geometry.boundingBox||c.geometry.computeBoundingBox();_b.copy(c.geometry.boundingBox);}
      if(!_b.isEmpty())box.union(_b.applyMatrix4(_m.multiplyMatrices(inv,c.matrixWorld)));});
    return box.isEmpty()?null:box.applyMatrix4(o.matrix);}
  async function gunModel(id){   // a world model with its attachments hidden, turned and sized to lie along the board (x), thin side out (z)
    const def=data.weapons[id];if(!def?.worldModel)return null;const o=await loadModel(def.worldModel).catch(()=>null);if(!o)return null;
    for(const tag of def.hideTags??[]){const b=o.getObjectByName(tag);if(b)b.scale.setScalar(1e-6);}
    o.traverse(c=>{if(!c.isSkinnedMesh||!c.skeleton||!c.geometry.attributes.skinIndex)return;const g=c.geometry,v=g.index?g.index.getX(0):0,si=g.attributes.skinIndex,sw=g.attributes.skinWeight;let best=0,bw=-1;   // a hidden attachment is still a draw
      for(let k=0;k<4;k++){const w=sw.getComponent(v,k);if(w>bw){bw=w;best=si.getComponent(v,k);}}
      for(let b=c.skeleton.bones[best];b;b=b.parent){if(b.scale.x<1e-4){c.visible=false;break;}if(b===o)break;}});
    const holder=new THREE.Group();holder.add(o);o.scale.multiplyScalar(def.worldScale??(/bo3-weapons|wpn_t7|_vmgun/.test(def.worldModel)?1/2.2:1));
    let b=gunBox(o);if(!b)return null;let sz=b.getSize(new THREE.Vector3());
    if(sz.z>sz.x){o.rotation.y+=Math.PI/2;b=gunBox(o);sz=b.getSize(new THREE.Vector3());}   // the long side along the board
    if(sz.y>sz.z&&sz.y>sz.x*.6){o.rotation.x+=Math.PI/2;b=gunBox(o);sz=b.getSize(new THREE.Vector3());}   // a model standing up: lay it down
    const k=Math.min(1,BOARD_W/sz.x,34/sz.y);o.scale.multiplyScalar(k);b=gunBox(o);
    const c=b.getCenter(new THREE.Vector3());o.position.sub(c).add(new THREE.Vector3(0,BOARD_Y,BOARD_Z+(b.max.z-b.min.z)/2+.8));
    await restoreImages(o).catch(()=>{});return holder;}
  const hung=new Map();   // piece -> holder
  function unhang(p){const h=hung.get(p);if(h){shelf.remove(h);hung.delete(p);}p.gunTok=(p.gunTok|0)+1;}
  async function hang(p){
    unhang(p);if(p.kind!=='mount'||!p.sel)return;const tok=p.gunTok,h=await gunModel(p.sel);
    if(!h||tok!==p.gunTok||!S.pieces.includes(p))return;
    h.position.set(p.x,p.y,p.z);h.rotation.y=p.rot*Math.PI/2;shelf.add(h);hung.set(p,h);h.updateMatrixWorld(true);
    h.traverse(c=>{if(!c.isMesh)return;if(c.isSkinnedMesh)c.computeBoundingSphere();else c.geometry.boundingSphere||c.geometry.computeBoundingSphere();c.frustumCulled=true;});   // rigged models load uncullable; this one never moves
  }
  // ---- the Perk Mixer's three bottles: plain meshes in the shelf group, coloured by this player's offer ----
  const bottleGeo=(()=>{const a=new THREE.CylinderGeometry(4.2,4.2,16,10),b=new THREE.CylinderGeometry(1.6,2.6,6,8);b.translate(0,11,0);a.translate(0,0,0);
    const g=new THREE.BufferGeometry(),pa=[...a.attributes.position.array,...b.attributes.position.array],na=[...a.attributes.normal.array,...b.attributes.normal.array],n0=a.attributes.position.count;
    g.setAttribute('position',new THREE.Float32BufferAttribute(pa,3));g.setAttribute('normal',new THREE.Float32BufferAttribute(na,3));g.setIndex([...a.index.array,...[...b.index.array].map(i=>i+n0)]);a.dispose();b.dispose();return g;})();
  const BAYS=[-26,0,26],BOTTLE_Y=26,MIX_D=38,_c=new THREE.Color(),mixMat=()=>new THREE.MeshStandardMaterial({color:0x444444,emissive:0x000000,roughness:.25,metalness:.1});
  function dressMixer(p){
    unhang(p);const g=new THREE.Group();g.name='SHELTER_mixer_bottles';g.userData.bottles=BAYS.map(x=>{const m=new THREE.Mesh(bottleGeo,mixMat());m.position.set(x,BOTTLE_Y,MIX_D/2+5);g.add(m);return m;});
    g.position.set(p.x,p.y,p.z);g.rotation.y=p.rot*Math.PI/2;shelf.add(g);hung.set(p,g);g.updateMatrixWorld(true);paintMix(p);}
  host.warmObjects?.push(new THREE.Mesh(bottleGeo,mixMat()));   // its program at load
  const offers=new Map();   // mixer piece -> this player's 3 perk ids
  function offerOf(p){
    let o=offers.get(p);if(o&&o.every(id=>!session.perks.has(id)))return o;
    const pool=perks().filter(id=>!session.perks.has(id)&&!(id==='specialty_quickrevive'&&session.revives>=3));o=[];
    while(o.length<3&&pool.length)o.push(pool.splice(Math.floor(Math.random()*pool.length),1)[0]);
    offers.set(p,o);paintMix(p,o);return o;}
  const _r=new THREE.Ray(),_pl=new THREE.Plane(),_v=new THREE.Vector3(),_n=new THREE.Vector3();
  function slotOf(p){   // the bay the camera looks at: the ray against the cabinet's front plane, thirds of its width
    const a=p.rot*Math.PI/2,c=Math.cos(a),sn=Math.sin(a);_n.set(sn,0,c);camera.getWorldPosition(_r.origin);camera.getWorldDirection(_r.direction);
    _pl.setFromNormalAndCoplanarPoint(_n,_v.set(p.x+sn*MIX_D/2,0,p.z+c*MIX_D/2));
    const hit=_r.intersectPlane(_pl,_v);if(!hit)return 1;const lx=(hit.x-p.x)*c-(hit.z-p.z)*sn;return lx<-13?0:lx>13?2:1;}
  function paintMix(p,o=offers.get(p),sel=-1){const g=hung.get(p);if(!g?.userData.bottles)return;
    g.userData.bottles.forEach((m,i)=>{const id=o?.[i],col=_c.set(id?perkInfo[id]?.color??'#ffffff':'#333333');m.visible=!!id;
      m.material.color.copy(col);m.material.emissive.copy(col).multiplyScalar(i===sel?.9:.35);m.scale.setScalar(i===sel?1.15:1);});}
  const mixPrice=()=>({parts:Math.ceil(fx.perkPrice().parts*1.5)});
  const warmGuns=Promise.all(readKit().slice(0,6).map(id=>gunModel(id).then(h=>{if(h)host.warmObjects?.push(h);}))).catch(()=>{});   // their programs and textures at load, not at the first mount
  (host.pending??=[]).push(warmGuns);
  S.dbg&&(S.dbg.hung=hung);
  const perks=()=>Object.keys(perkInfo).filter(id=>data.perkDrinks?.[id]);
  const options={
    mount:()=>{const ok=RARS.slice(0,(S.tier??1)+1),used=new Set(placedOf('mount').map(p=>p.sel));
      return kit().filter(id=>ok.includes(rarity(id))&&!used.has(id)).sort((a,b)=>RARS.indexOf(rarity(a))-RARS.indexOf(rarity(b)));},
    perk:()=>{const used=new Set(placedOf('perk').flatMap(p=>[p.sel,p.retune?.to]));return perks().filter(id=>!used.has(id));},
  };
  const idx={mount:0,perk:0};
  const choice=kind=>{const l=options[kind]?.()??[];return l.length?l[idx[kind]%l.length]:null;};
  const label=(kind,id)=>!id?'-':kind==='perk'?perkInfo[id]?.name??id:`${name(id)} (${rarity(id)})`;
  const fx=S.fx={
    choice,
    choiceLabel:kind=>label(kind,choice(kind)),
    next(kind){if(!options[kind])return;idx[kind]++;const c=choice(kind);if(c)toast(`${kind==='perk'?'Perk':'Gun'}: ${label(kind,c)}`,1.2);},
    none:kind=>kind==='perk'?'Every perk already has a machine':'No kit gun of a rarity this tier allows',
    placed(p){if(S.ext?.has(p.kind)){S.ext.placed(p);host.emit('shelterFixture',{kind:p.kind,sel:p.sel});return;}   // extras.js: towers, barrels, bells, presses, stills
      if(p.kind==='perk'&&p.sel)p.col=new THREE.Color(perkInfo[p.sel]?.color??'#ffffff').lerp(new THREE.Color(1,1,1),.15);
      if(p.kind==='mount'&&p.sel)p.col=new THREE.Color(rarCol(p.sel)).lerp(new THREE.Color(1,1,1),.35);
      if(p.kind==='mount')hang(p);if(p.kind==='mixer')dressMixer(p);host.emit('shelterFixture',{kind:p.kind,sel:p.sel});
    },
    removed(p){S.ext?.removed?.(p);if(p.kind==='box')box.roll=null;if(p.kind==='mount'||p.kind==='mixer')unhang(p);offers.delete(p);},
    moved(p){S.ext?.moved?.(p);const h=hung.get(p);if(h){h.position.set(p.x,p.y,p.z);h.rotation.y=p.rot*Math.PI/2;h.updateMatrixWorld(true);h.traverse(c=>{if(c.isSkinnedMesh)c.computeBoundingSphere();});}if(p.kind==='box'&&box.roll)box.roll=null;host.emit('shelterFixture',{kind:p.kind,sel:p.sel,moved:true});},
    prompt,use,
    perkPrice:()=>({parts:PERK_BASE+PERK_STEP*session.perks.size}),
    kitInfo:()=>kit().map(id=>({id,name:name(id),rarity:config.rarities?.find(r=>r.id===rarity(id))?.name??rarity(id),col:rarCol(id)})),   // the SHELTER OS KIT app (terminal.js)
    status:()=>({mounts:placedOf('mount').map(p=>p.sel),perks:placedOf('perk').map(p=>p.sel),box:placedOf('box').length,pap:placedOf('pap').length,mixer:placedOf('mixer').length,boxLock:box.lock}),
  };

  // ---- the box: its own roll (the map's Mystery Box is off in Shelter) ----
  const box={roll:null,uses:0,lock:false};
  function boxPool(){
    const L=K.boxList,mb=api.mysteryBox,owned=k=>session.inventory.some(w=>w.id===k&&!w.lost)||L?.owned?.(k);
    const all=[...new Set([...(data.boxPool??Object.keys(mb?.models??{})),...(L?.extra??[])])].filter(k=>k!=='teddy'&&(data.weapons[k]||k==='zombie_cymbal_monkey'));
    const mine=all.filter(k=>(!L||L.allowed(k))&&!owned(k));return mine.length?mine:all.filter(k=>!owned(k));
  }
  function spin(){
    const pool=boxPool();if(!pool.length){toast('The box has nothing left for you',1.6);return false;}
    box.uses++;const chance=box.uses<4?0:box.uses<8?.15:.3,teddy=session.random()<chance;
    const w=pool.map(k=>K.boxList?.weight?.(k)??1);let r=session.random()*w.reduce((a,b)=>a+b,0),weapon=pool.at(-1);
    for(let i=0;i<pool.length;i++){r-=w[i];if(r<0){weapon=pool[i];break;}}
    box.roll={weapon,teddy,ready:session.time+BOX_SPIN,expires:session.time+BOX_SPIN+BOX_OFFER};
    audio?.event?.('box/open/open_00');audio?.event?.('box/music_box/music_box_00',.7);return true;
  }
  const retuneTo=p=>{const used=new Set(placedOf('perk').flatMap(q=>[q.sel,q.retune?.to]));const l=perks().filter(id=>!used.has(id));return l.find(id=>!session.perks.has(id))??l[0]??null;};
  const ammoOf=(w,id)=>{const d=data.weapons[id];return w.upgraded?d.upgrade?.maxAmmo??d.maxAmmo:d.maxAmmo;};

  function prompt(p){
    if(S.ext?.has(p.kind))return S.ext.prompt(p);
    if(p.kind==='mixer'){
      const o=offerOf(p);if(!o.length)return 'You hold every perk';const i=Math.min(slotOf(p),o.length-1);paintMix(p,o,i);
      return `Perk Mixer · ${perkInfo[o[i]]?.name??o[i]} (${i+1}/${o.length}) · ${fmtMats(mixPrice())}`;
    }
    if(p.kind==='mount'){
      if(!p.sel)return '';const w=session.inventory.find(x=>x.id===p.sel&&!x.lost);
      if(w)return w.reserve>=ammoOf(w,p.sel)?`${name(p.sel)} · ammo full`:`Ammo · ${name(p.sel)} · ${w.upgraded?AMMO_SCRAP*2:AMMO_SCRAP} Scrap`;
      return `${name(p.sel)} · ${MOUNT_PARTS[rarity(p.sel)]??5} Parts`;
    }
    if(p.kind==='perk'){
      if(p.retune)return `Retuning to ${perkInfo[p.retune.to]?.name} · ${Math.ceil(p.retune.t)}s`;
      if(!p.sel)return '';
      if(session.perks.has(p.sel)){const to=retuneTo(p);return day()&&to?`Retune to ${perkInfo[to].name} · ${fmtMats(RETUNE)}`:`${perkInfo[p.sel].name} equipped`;}
      return `${perkInfo[p.sel].name} · ${fmtMats(fx.perkPrice())}`;
    }
    if(p.kind==='box'){
      if(box.lock)return 'The teddy bear locked the box till dawn';
      const r=box.roll;if(r)return session.time<r.ready?'Choosing your weapon…':r.teddy?'':`Take ${name(r.weapon)}`;
      return `Mystery Box · ${fmtMats(BOX)}`;
    }
    if(p.kind==='pap'){
      const pk=session.pack;if(pk)return session.time<pk.readyAt?'Upgrading weapon…':`Take ${data.weapons[pk.weapon.id]?.upgrade?.name??'weapon'} · ${Math.ceil(pk.expires-session.time)}s`;
      const d=data.weapons[session.weapon?.id];if(!d?.upgrade||session.weapon?.upgraded)return 'This weapon cannot be upgraded';
      return `Pack-a-Punch · ${fmtMats(PAP)}`;
    }
    return '';
  }
  function use(p){
    if(S.ext?.has(p.kind))return S.ext.use(p);
    if(p.kind==='mixer'){
      const o=offerOf(p);if(!o.length)return false;const id=o[Math.min(slotOf(p),o.length-1)],c=mixPrice();if(!afford(c))return needs(c);
      if(!free(()=>shop.buyPerk(id)))return false;pay(c);offers.delete(p);host.emit('shelterShop',{kind:'mixer',id});return true;
    }
    if(p.kind==='mount'){
      if(!p.sel)return false;const w=session.inventory.find(x=>x.id===p.sel&&!x.lost);
      if(w){const max=ammoOf(w,p.sel),c={scrap:w.upgraded?AMMO_SCRAP*2:AMMO_SCRAP};if(w.reserve>=max)return false;if(!afford(c))return needs(c);
        pay(c);w.reserve=max;audio?.play?.('buy',.7);toast('Ammo refilled',1.2);return true;}
      const c={parts:MOUNT_PARTS[rarity(p.sel)]??5};if(!afford(c))return needs(c);
      if(!session.giveWeapon(p.sel))return false;pay(c);equipView?.();audio?.play?.('buy',.7);toast(name(p.sel),1.4);host.emit('shelterShop',{kind:'mount',id:p.sel});return true;
    }
    if(p.kind==='perk'){
      if(p.retune||!p.sel)return false;
      if(session.perks.has(p.sel)){
        const to=retuneTo(p);if(!day()||!to)return false;if(!afford(RETUNE))return needs(RETUNE);
        pay(RETUNE);p.retune={to,t:RETUNE_S};host.emit('shelterRetune',{p,to,t:RETUNE_S});toast(`Retuning to ${perkInfo[to].name}…`,1.4);return true;
      }
      const c=fx.perkPrice();if(!afford(c))return needs(c);
      if(!free(()=>shop.buyPerk(p.sel)))return false;pay(c);host.emit('shelterShop',{kind:'perk',id:p.sel});return true;
    }
    if(p.kind==='box'){
      if(box.lock)return false;const r=box.roll;
      if(r){if(session.time<r.ready||r.teddy)return false;if(session.pack?.weapon===session.weapon)return false;
        box.roll=null;if(r.weapon==='zombie_cymbal_monkey'){session.giveMonkeys?.();toast('Monkey Bombs · X to throw');}
        else{session.giveWeapon(r.weapon);equipView?.();toast(name(r.weapon),1.4);}
        host.emit('shelterShop',{kind:'box',id:r.weapon});return true;}
      if(!afford(BOX))return needs(BOX);if(!spin())return false;pay(BOX);return true;
    }
    if(p.kind==='pap'){
      if(session.pack)return shop.usePack();
      const d=data.weapons[session.weapon?.id];if(!d?.upgrade||session.weapon?.upgraded)return false;if(!afford(PAP))return needs(PAP);
      const own=Object.prototype.hasOwnProperty.call(session,'beginPack')?session.beginPack:null;   // game-options switches the map's Pack-a-Punch off on the instance
      if(own)delete session.beginPack;let ok=false;try{ok=free(()=>shop.usePack());}finally{if(own)session.beginPack=own;}
      if(ok){pay(PAP);host.emit('shelterShop',{kind:'pap',id:session.pack?.weapon?.id});}return ok;
    }
    return false;
  }

  host.on('update',dt=>{
    const r=box.roll;
    if(r&&session.time>=r.ready){
      if(r.teddy){box.roll=null;box.lock=true;audio?.event?.('box/whoosh/whoosh_00');toast('The teddy bear locks the Mystery Box till dawn',2.4);}
      else if(session.time>=r.expires)box.roll=null;
    }
    for(const p of S.pieces){
      if(!p.retune)continue;
      if(p.off)continue;   // a wrecked machine waits for its repair
      p.retune.t-=dt;if(p.retune.t>0)continue;
      p.sel=p.retune.to;p.retune=null;fx.placed(p);ctx.build?.shade?.(p);toast(`The machine now serves ${perkInfo[p.sel]?.name}`,1.6);
    }
  });
  host.on('shelterDawn',()=>{if(box.lock){box.lock=false;box.uses=0;}});
  host.on('reset',()=>{offers.clear();box.roll=null;box.uses=0;box.lock=false;idx.mount=idx.perk=0;arm(false);});
  cfgReady.then(()=>arm(true));   // progression (loaded first) has handed out the loadout gun by now; ownership needs the config
  return fx;
}
