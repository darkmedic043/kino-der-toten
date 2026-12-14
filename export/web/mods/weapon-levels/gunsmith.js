// Weapon levels and attachments, shared by the weapon-levels mod (in game)
// and the main menu's Gunsmith. Kills with a gun earn that gun XP; each weapon
// level unlocks the next attachment the gun's model actually carries (BO1
// viewmodels ship every attachment, hidden via def.hideTags). Imported BO3 guns
// add def.mounts {attId: {model, tag}} (separate models mounted on a tag) and
// def.statAttachments [ids] (no model). The profile
// (kino.mods.progression, cloud-synced) stores
//   profile.weaponXp[id]    = {level, xp}
//   profile.attachments[id] = [attachment ids]   (one per slot)
// applyAttachments() rewrites the game's weapon definitions to match.

import { flamerDef } from './flamer.js';

export async function loadCatalog(base=import.meta.url){
  const r=await fetch(new URL('attachments.json',base));
  if(!r.ok)throw new Error('attachments.json HTTP '+r.status);
  return r.json();
}

const pristine=new WeakMap();   // def → its fields before any attachment was applied

export const xpToNext=(cat,level)=>Math.round(cat.curve.base*level**cat.curve.exponent);

// Attachments this weapon can take, in unlock order: the ones its model carries, then (for guns with fewer than
// cat.padTo) stat-only generic ones in the barrel / stock / grip / ammo slots. Guns with none of their own and no
// Gunsmith flag (wonder weapons) get nothing.
export function available(cat,def,id){
  const own=ownAttachments(cat,def,id);
  // pad only guns that have a Gunsmith: their own parts, the flag, imported mounts/stat unlocks, or attachment tags at all
  // (the crossbow carries a scope tag its built-in optic rules out)
  const hidden=new Set((pristine.get(def)?.hideTags)??def?.hideTags??[]);
  const smith=own.length||def?.gunsmith===true||Object.keys(def?.mounts??{}).length||def?.statAttachments?.length||cat.attachments.some(a=>!a.generic&&a.tags.some(t=>hidden.has(t)));
  if(def?.attachOrder){const o=def.attachOrder,at=a=>{const i=o.indexOf(a.id);return i<0?o.length:i;};own.sort((a,b)=>at(a)-at(b));}   // the BO7 rips: their own unlock order
  if(!smith)return own;
  const pad=def?.gunsmithPad===false?0:Math.max(0,(cat.padTo??0)-own.length);   // a gun with its own full kit opts out (the GKZ-45 Mk3)
  return pad?[...own,...cat.attachments.filter(a=>a.generic).slice(0,pad)]:own;
}
function ownAttachments(cat,def,id){
  if(!def)return [];
  // the gun's own attachment parts: its original hidden tags (applying attachments un-hides some)
  const hidden=new Set((pristine.get(def)?.hideTags)??def.hideTags??[]);
  const oneRound=((pristine.get(def)?.clipSize)??def.clipSize)<=1;
  return cat.attachments.filter(a=>{
    // one-round weapons (the bows, launchers) have no magazine to extend: a saved Extended Mag stops applying too
    if(oneRound&&a.slot==='mag')return false;
    // guns with a built-in scope only take optics made to replace it
    if(a.slot==='optic'&&cat.builtInOptic.includes(id)!==!!a.builtIn)return false;
    // imported guns (mods/bo3-weapons): attachment models mounted on the gun's tags, and stat-only unlocks
    if(def.mounts?.[a.id]||def.statAttachments?.includes(a.id))return true;
    if(a.generic)return false;
    return a.tags.some(t=>hidden.has(t));
  });
}
// The level track (2026-10-14): cat.levels levels; the attachments are spread from level 2 to levels-2 and every other
// level is filler. Returns [{level, att}] in order. Guns with nothing to unlock have one level.
const trackCache=new WeakMap();
export function track(cat,def,id){
  const all=available(cat,def,id),key=all.map(a=>a.id).join(),L=cat.levels??all.length+1;
  const cached=def&&trackCache.get(def);if(cached?.key===key&&cached.L===L)return cached.t;
  const n=all.length,t=[];let last=1;
  all.forEach((a,i)=>{let lv=n===1?2:Math.round(2+i*(Math.max(2,L-4))/(n-1));lv=Math.max(lv,last+1);last=lv;t.push({level:lv,att:a});});
  if(def)trackCache.set(def,{key,L,t});return t;
}
export const unlockLevelOf=(cat,def,id,attId)=>track(cat,def,id).find(x=>x.att.id===attId)?.level??null;
// the next attachment on the track after `level` (null when everything is unlocked)
export const nextUnlock=(cat,def,id,level)=>track(cat,def,id).find(x=>x.level>level)??null;

export function weaponProgress(profile,id){return profile.weaponXp?.[id]??{level:1,xp:0};}
export function unlockedAttachments(cat,def,id,profile){
  const lv=weaponProgress(profile,id).level;
  return track(cat,def,id).filter(x=>x.level<=lv).map(x=>x.att);
}
export const maxLevel=(cat,def,id)=>available(cat,def,id).length?Math.max(cat.levels??0,available(cat,def,id).length+1):1;
// Saves from before the level track (version 1: level n = n-1 attachments unlocked, no generics): keep exactly the
// attachments a gun had, at the level that unlocks them on the new track. Runs once per profile (weaponXpVersion 2).
// Each entry is marked v:2 once it's on the new track (grantWeaponXp marks new ones), so a copy of the profile saved by
// another page can never make an entry migrate twice.
export function migrateWeaponLevels(cat,weapons,profile){
  let changed=false;
  for(const [id,p] of Object.entries(profile.weaponXp??{})){
    if(!p||typeof p!=='object'||p.v>=2)continue;const def=weapons?.[id];if(!def)continue;
    if(p.level>1){const had=Math.min(p.level-1,ownAttachments(cat,def,id).length),t=track(cat,def,id);p.level=had>0?t[had-1]?.level??p.level:1;p.xp=0;}
    p.v=2;changed=true;
  }
  return changed;
}

// Equipped attachment ids, minus any the gun no longer qualifies for.
export function equipped(cat,def,id,profile){
  const ok=new Set(unlockedAttachments(cat,def,id,profile).map(a=>a.id)),seen=new Set();
  return (profile.attachments?.[id]??[]).filter(a=>{
    const at=cat.attachments.find(x=>x.id===a);if(!at||!ok.has(a)||seen.has(at.slot))return false;seen.add(at.slot);return true;
  }).filter((a,_,list)=>{   // an attachment's excludes (the XM325's Titan Wield: no underbarrel or magazine) drop those slots
    const slot=cat.attachments.find(x=>x.id===a).slot;
    return !list.some(b=>b!==a&&cat.attachments.find(x=>x.id===b).excludes?.includes(slot));
  });
}

// Equip (or unequip) one attachment; one per slot.
export function toggle(cat,def,id,profile,attId){
  const at=cat.attachments.find(a=>a.id===attId);if(!at)return;
  const cur=equipped(cat,def,id,profile);
  profile.attachments??={};
  // fitting one clears its slot, the slots it excludes, and anything that excludes its slot
  const clash=a=>{const x=cat.attachments.find(y=>y.id===a);return x?.slot===at.slot||at.excludes?.includes(x?.slot)||x?.excludes?.includes(at.slot);};
  profile.attachments[id]=cur.includes(attId)?cur.filter(a=>a!==attId):[...cur.filter(a=>!clash(a)),attId];
}

// Grant XP to one weapon. Returns the attachments newly unlocked (may be []).
export function grantWeaponXp(cat,def,id,profile,amount){
  profile.weaponXp??={};
  const p=profile.weaponXp[id]??={level:1,xp:0,v:2},cap=maxLevel(cat,def,id),before=unlockedAttachments(cat,def,id,profile).length;
  if(p.level>=cap)return [];
  p.xp+=amount;
  while(p.level<cap&&p.xp>=xpToNext(cat,p.level)){p.xp-=xpToNext(cat,p.level);p.level++;}
  if(p.level>=cap)p.xp=0;
  return unlockedAttachments(cat,def,id,profile).slice(before);
}

const STAT_FIELDS=['damage','minDamage','range','fireTime','clipSize','maxAmmo','startAmmo','reloadTime','reloadEmptyTime','adsFov','headMultiplier','hideTags','scope','hipSpread','pellets','pelletSpread','pierce','adsRecoilScale','explosionRadius','projectileSpeed','suppressed','automatic','fireType','attachments','attachment','mounted','clipLeft','fireTimeLeft','thunderRange','thunderCone','noSelfSplash',
  'projectileType','projectileModel','projectileSpeedUp','projectileLifetime','fuseTime','explosionInnerDamage','explosionOuterDamage','rechamberTime','incendiary','backlash','chargeTime','beltFed','overheat','overheatLock','fabricator',   // BO7 fire mods, ammo and kits (mods/bo7-rips)
  'animations','raiseTime','dropTime','sprintInTime','sprintLoopTime','sprintOutTime','reloadStartTime','reloadEndTime'];   // the last row: attachments with their own clips (attachClips)
function snapshot(obj){if(!pristine.has(obj)){const s={};for(const k of STAT_FIELDS)s[k]=obj[k]===undefined?undefined:structuredClone(obj[k]);pristine.set(obj,s);}return pristine.get(obj);}
function restore(obj){const s=snapshot(obj);for(const k of STAT_FIELDS){if(s[k]===undefined)delete obj[k];else obj[k]=structuredClone(s[k]);}}
// The Akimbo attachment (akimbo.js): obj.akimbo holds what the folded dual-wield pair does differently (models, clips,
// magazine, name). wearLook puts it on before the other stats; restoreLook takes it off again (its own snapshot,
// since the look reaches fields outside STAT_FIELDS). obj.akimboOn tells the viewmodel code (mod.js) which is worn.
const single=new WeakMap();
function restoreLook(obj){
  if(!obj?.akimbo)return;
  if(!single.has(obj)){const s={};for(const k of Object.keys(obj.akimbo))s[k]=obj[k]===undefined?undefined:structuredClone(obj[k]);single.set(obj,s);}
  for(const [k,v] of Object.entries(single.get(obj))){if(v===undefined)delete obj[k];else obj[k]=structuredClone(v);}
  obj.akimboOn=false;
}
function wearLook(obj,list){if(obj?.akimbo&&list.some(a=>a?.akimbo)){Object.assign(obj,structuredClone(obj.akimbo));obj.akimboOn=true;}}

// Tags an attachment shows on this gun: the first of its alternative tags the
// model has (the Galil carries both the Elbit and PKA reflex sights), plus
// its extra parts and, for optics, the rail mounts.
function shownTags(def,list,cat){
  const has=new Set(def.hideTags??[]),show=new Set();
  for(const a of list){
    const main=a.tags.find(t=>has.has(t));if(main)show.add(main);
    for(const t of a.extraTags??[])if(has.has(t))show.add(t);
    if(a.slot==='optic')for(const t of cat.mountTags)if(has.has(t))show.add(t);
    for(const t of def.slotParts?.[a.slot]?.show??[])show.add(t);   // BO7 rips: a rail or plate drawn only with something in that slot (build_bo7_rips.py split)
  }
  return show;
}

function applyStats(obj,list,cat,show){
  if(!obj)return;
  for(const a of list){
    const s=a.stats??{};
    if(s.damageMul){if(obj.damage)obj.damage=Math.round(obj.damage*s.damageMul);if(obj.minDamage)obj.minDamage=Math.round(obj.minDamage*s.damageMul);}
    if(s.rangeMul&&obj.range)obj.range=Math.round(obj.range*s.rangeMul);
    if(s.clipMul&&obj.clipSize){const before=obj.clipSize,left=obj.clipLeft??0;obj.clipSize=left+Math.round((before-left)*s.clipMul);if(obj.maxAmmo)obj.maxAmmo+=obj.clipSize-before;}   // a pair with its own left mag (clipLeft): the right gun's
    if(s.reloadMul){if(obj.reloadTime)obj.reloadTime=+(obj.reloadTime*s.reloadMul).toFixed(2);if(obj.reloadEmptyTime)obj.reloadEmptyTime=+(obj.reloadEmptyTime*s.reloadMul).toFixed(2);}
    if(s.adsFov)obj.adsFov=s.adsFov;else if(s.adsFovMul&&obj.adsFov)obj.adsFov=Math.round(obj.adsFov*s.adsFovMul);
    if(s.headMul&&obj.headMultiplier)obj.headMultiplier=+(obj.headMultiplier*s.headMul).toFixed(2);
    if(s.hipSpreadMul)obj.hipSpread=+((obj.hipSpread??.012)*s.hipSpreadMul).toFixed(4);   // stacks (grip + stock); .012 is the engine's default
    if(s.pelletMul&&obj.pellets)obj.pellets=Math.round(obj.pellets*s.pelletMul);
    if(s.pelletSpreadMul)obj.pelletSpread=+((obj.pelletSpread??.055)*s.pelletSpreadMul).toFixed(4);   // .055 is the engine's default
    if(s.pierce)obj.pierce=Math.max(obj.pierce??0,s.pierce);
    if(s.pierceAdd)obj.pierce=(obj.pierce??0)+s.pierceAdd;   // on top of the gun's own (the BO7 rifles already pierce one: FMJ makes it two)
    if(s.adsRecoilScale)obj.adsRecoilScale=s.adsRecoilScale;
    if(s.blastMul&&obj.explosionRadius)obj.explosionRadius=Math.round(obj.explosionRadius*s.blastMul);
    if(s.projectileMul&&obj.projectileSpeed)obj.projectileSpeed=Math.round(obj.projectileSpeed*s.projectileMul);
    if(s.suppressed)obj.suppressed=true;
    if(s.fireMul&&obj.fireTime)obj.fireTime=+(obj.fireTime/s.fireMul).toFixed(4);
    if(s.clipLeftAdd&&obj.clipLeft!=null){obj.clipLeft+=s.clipLeftAdd;obj.clipSize+=s.clipLeftAdd;if(obj.maxAmmo)obj.maxAmmo+=s.clipLeftAdd;}   // a pair whose guns differ (rules.js leftClip): the left gun's own mag
    if(s.fireLeftMul&&obj.fireTimeLeft)obj.fireTimeLeft=+(obj.fireTimeLeft/s.fireLeftMul).toFixed(4);
    if(s.auto){obj.automatic=true;obj.fireType='Full Auto';}   // the ROC's MFS Warhead Autoloader
    if(s.reserveMul){if(obj.maxAmmo)obj.maxAmmo=Math.round(obj.maxAmmo*s.reserveMul);if(obj.startAmmo)obj.startAmmo=Math.round(obj.startAmmo*s.reserveMul);}   // the Havoc's Bandolier
    if(s.set)for(const [k,v] of Object.entries(s.set))obj[k]=v;   // plain def fields a gun's own code reads (the Thundergun's Storm Choke: thunderRange); each one in STAT_FIELDS
    if(a.scope)obj.scope=a.scope;
  }
  if(obj.hideTags)obj.hideTags=obj.hideTags.filter(t=>!show.has(t));
  // optics that replace the stock scope hide it
  for(const a of list)for(const t of a.replaces??[])if(obj.hideTags&&!obj.hideTags.includes(t))obj.hideTags.push(t);
  for(const a of list)for(const t of obj.slotParts?.[a.slot]?.hide??[])if(obj.hideTags&&!obj.hideTags.includes(t))obj.hideTags.push(t);   // and the cover or built-in part drawn only while it is empty
  obj.attachments=list.map(a=>a.id).join('+');
  // attachment models the weapon-levels mod mounts on the viewmodel's tags
  if(obj.mounts)obj.mounted=list.filter(a=>obj.mounts[a.id]).map(a=>a.id);
  return show;
}

// Underbarrel modes reuse the upstream attachment toggle (key 5): a full
// weapon definition on def.attachment. Templates come from the M16's Pack-a-
// Punch grenade launcher and the AUG's Masterkey; guns without their own
// underbarrel animations keep their normal ones.
function underbarrel(kind,def,weapons,id,shownTags,att,upgraded){
  if(kind==='awgl')return energyLauncher(def,weapons,att,upgraded);
  if(kind==='ft'){const f=flamerDef(def);f.hideTags=(def.hideTags??[]).filter(t=>!shownTags.has(t));return f;}
  const src=kind==='gl'?weapons.m16_zm?.upgrade?.attachment:weapons.aug_acog_zm?.upgrade?.attachment;
  if(!src)return undefined;
  const own=(kind==='gl'&&id==='m16_zm')||(kind==='mk'&&id==='aug_acog_zm');
  const u={...structuredClone(src),model:def.model,worldModel:def.worldModel,
    hideTags:(def.hideTags??[]).filter(t=>!shownTags.has(t)),animations:own?src.animations:def.animations};
  if(kind==='gl'){Object.assign(u,{name:'Grenade Launcher',damage:450,clipSize:1,maxAmmo:6,startAmmo:6});}
  else{Object.assign(u,{name:'Masterkey',damage:150,clipSize:4,maxAmmo:20,startAmmo:20});}
  for(const k of ['sprintOffset','sprintRotation','adsInTime','adsOutTime'])if(u[k]===undefined&&def[k]!==undefined)u[k]=def[k];
  return u;
}

// The AW rifles' Energy Launcher (aw_ugl, underbarrel 'awgl'): a second form on the same model, like the OHM's shotgun,
// with the gun's own in_gl_* clips (def.attachAnims.aw_ugl.alt, mods/bo3-weapons build) and our launcher part on the
// mount. It fires the BO1 M203's grenade (Pack-a-Punched: the upgraded one's blast), under its own id for the AW sounds.
const GL_FIELDS=['damage','minDamage','range','fireTime','automatic','fireType','pellets','headMultiplier','explosionRadius','explosionInnerDamage',
  'explosionOuterDamage','projectileSpeed','projectileSpeedUp','projectileLifetime','projectileType','projectileModel','fuseTime','reloadAmmoAdd','reloadStartAdd'];
const GL_DROP=new Set(['attachment','attachAnims','statAttachments','upgrade','animations','akimbo','akimboOf','price','id','baseId','name','gunsmith','segmentedReload']);
function energyLauncher(def,weapons,att,upgraded){
  const x=def.attachAnims?.[att?.id]?.alt,src=weapons.m16_zm?.upgrade?.attachment;if(!x||!src)return undefined;
  const {animations,upgrade:up,...t}=x,u={};   // the BO7 launchers (mods/bo7-rips) name themselves and carry their own blast and Pack-a-Punch figures
  for(const [k,v] of Object.entries(def))if(!GL_DROP.has(k))u[k]=v;
  for(const k of GL_FIELDS)if(src[k]!==undefined)u[k]=structuredClone(src[k]);
  Object.assign(u,t,{id:t.id??'aw_energy_launcher',name:t.name??'Energy Launcher',altForm:true,segmentedReload:false,clipSize:1,
    maxAmmo:upgraded?8:6,startAmmo:upgraded?8:6,...(upgraded||t.damage!=null?{}:{damage:450,explosionInnerDamage:300}),
    hideTags:[...(def.hideTags??[])],mounted:[...(def.mounted??[])],
    animations:{...structuredClone(animations),adsUpAnim:def.animations?.adsUpAnim,adsDownAnim:def.animations?.adsDownAnim}},upgraded&&up?up:{});
  return u;
}

// With an optic fitted, the gun's rear iron sight comes off (where that bone
// is only the rear sight; see attachments.json ironSights).
function foldIronSights(obj,list,cat,id){
  const tags=[cat.ironSights?.[id]].flat().filter(Boolean);if(!obj||!tags.length||!list.some(a=>a.slot==='optic'))return;
  obj.hideTags=[...(obj.hideTags??[]).filter(t=>!tags.includes(t)),...tags];
}

// A copy of the weapon's pristine definition with the given attachments
// applied: for stat previews in the Gunsmith (doesn't touch the game data).
export function previewDef(cat,def,id,ids){
  const base=structuredClone(pristine.has(def)?{...def,...single.get(def),...pristine.get(def)}:def);
  const list=ids.map(a=>cat.attachments.find(x=>x.id===a)).filter(Boolean);
  wearLook(base,list);
  applyStats(base,list,cat,shownTags(base,list,cat));
  foldIronSights(base,list,cat,id);
  return base;
}

// Attachments that bring their own clips (imported AW guns, def.attachAnims {attId: {animations, ...times}}: the
// Tac-19's foregrip swaps in its grip clip set, the red dot its own aim clips). A second form on the same model
// (def.attachment.altForm, the OHM's shotgun) keeps the fitted parts and takes the aim clips it shares.
function attachClips(obj,list){
  for(const a of list){const x=obj.attachAnims?.[a.id];if(!x)continue;const {animations,alt,...times}=x;
    obj.animations={...obj.animations,...animations};Object.assign(obj,times);}
  const alt=obj.attachment;
  if(alt?.altForm){Object.assign(alt,{mounts:obj.mounts,mounted:obj.mounted,hideTags:obj.hideTags,scope:obj.scope,adsFov:obj.adsFov});
    alt.animations={...alt.animations,adsUpAnim:obj.animations.adsUpAnim,adsDownAnim:obj.animations.adsDownAnim};}
}

// Rewrite weapon definitions from the profile. Safe to call repeatedly.
export function applyAttachments(cat,weapons,profile){
  for(const [id,def] of Object.entries(weapons)){
    if(!def||typeof def!=='object')continue;
    restore(def);restoreLook(def);if(def.upgrade){restore(def.upgrade);restoreLook(def.upgrade);}
    const ids=[...equipped(cat,def,weapons[def.progressAs]?def.progressAs:id,profile),...(def.builtInAtts??[]).filter(a=>cat.attachments.some(x=>x.id===a))];   // other forms wear the gun's (the Zap Guns); builtInAtts: always fitted (the DS20 Mirage's launcher)
    if(!ids.length)continue;
    const list=ids.map(a=>cat.attachments.find(x=>x.id===a));
    wearLook(def,list);if(def.upgrade)wearLook(def.upgrade,list);
    const shown=shownTags(def,list,cat);
    applyStats(def,list,cat,shown);foldIronSights(def,list,cat,id);attachClips(def,list);
    if(def.upgrade){const keep=def.upgrade.attachment;applyStats(def.upgrade,list.filter(a=>!a.underbarrel),cat,shown);foldIronSights(def.upgrade,list,cat,id);attachClips(def.upgrade,list);if(keep)def.upgrade.attachment=keep;}
    const ub=list.find(a=>a.underbarrel);
    if(ub)def.attachment=underbarrel(ub.underbarrel,def,weapons,id,shown,ub);
    if(ub?.underbarrel==='awgl'&&def.upgrade){   // the Pack-a-Punched gun keeps the launcher (applyStats left underbarrels off it)
      const u=def.upgrade;if(u.mounts?.[ub.id]&&!u.mounted?.includes(ub.id))u.mounted=[...(u.mounted??[]),ub.id];
      u.attachment=underbarrel('awgl',u,weapons,id,shown,ub,true);}
  }
}

// ---- UI (menu detail panel and in-game pause panel) ---------------------------
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
export function renderGunsmith(el,{cat,def,id,profile,onChange,onOpen,compact=false}){
  const all=available(cat,def,id);
  if(!all.length&&def.gunsmith!==true){el.innerHTML=compact?'':'<div class="gunsmith"><span class="eyebrow">GUNSMITH</span><p class="muted">No attachments for this weapon.</p></div>';return;}   // gunsmith:true opens it for camos alone
  const p=weaponProgress(profile,id),cap=maxLevel(cat,def,id),need=xpToNext(cat,p.level),on=new Set(equipped(cat,def,id,profile));
  const unlocked=new Set(unlockedAttachments(cat,def,id,profile).map(a=>a.id));
  el.innerHTML=`<div class="gunsmith${compact?' compact':''}">
    <div class="gs-head"><span class="eyebrow">GUNSMITH${compact?' · '+esc(def.name.toUpperCase()):''}</span><b>WEAPON LV ${p.level}${p.level>=cap?' · MAX':''}</b></div>
    <div class="gs-bar"><i style="width:${p.level>=cap?100:(100*p.xp/need).toFixed(1)}%"></i></div>
    <small class="muted">${p.level>=cap?'Max level · prestige it in the Armory':`${p.xp} / ${need} weapon XP · kills with this gun${(n=>n?` · next: ${esc(n.att.name)} at LV ${n.level}`:'')(nextUnlock(cat,def,id,p.level))}`}</small>
    <div class="gs-eq">${Object.keys(cat.slots).filter(s=>all.some(a=>a.slot===s)).map(s=>{const a=all.find(x=>x.slot===s&&on.has(x.id));
      return `<span><i>${esc((def.slotNames?.[s]??cat.slots[s]).toUpperCase())}</i>${a?esc(a.name):'—'}</span>`;}).join('')}</div>
    <button class="gs-open">OPEN GUNSMITH  ›</button>
    <small class="muted">${all.length?`${unlocked.size} / ${all.length} attachments unlocked`:'Camos only'}</small></div>`;
  el.querySelector('.gs-open').addEventListener('click',e=>{e.stopPropagation();onOpen?.();});
}

export const GUNSMITH_CSS=`
.gunsmith{margin-top:14px;border-top:1px solid #ffffff14;padding-top:12px}
.gunsmith .gs-head{display:flex;justify-content:space-between;align-items:baseline;gap:8px}
.gunsmith .gs-head b{font-size:11px;letter-spacing:2px;color:#d6a94a}
.gunsmith .gs-bar{height:4px;background:#ffffff14;margin:6px 0 4px}.gunsmith .gs-bar i{display:block;height:100%;background:#d6a94a}
.gunsmith .gs-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:6px;margin-top:10px}
.gunsmith .gs-att{display:flex;flex-direction:column;text-align:left;padding:8px 9px;border:1px solid #776b5240;background:#0a0c0b;color:inherit;font:inherit;cursor:pointer}
.gunsmith .gs-att:hover{border-color:#776b52aa}
.gunsmith .gs-att.on{border-color:#d6a94a;background:#d6a94a14}
.gunsmith .gs-att.locked{cursor:not-allowed;opacity:.4}
.gunsmith .gs-slot{font-size:8px;letter-spacing:2px;color:#8f866f}
.gunsmith .gs-att strong{font-size:12px;margin:2px 0}
.gunsmith .gs-att small{font-size:10px;color:#9c9380;line-height:1.35}
.gunsmith .gs-eq{display:grid;grid-template-columns:1fr 1fr;gap:4px 12px;margin:10px 0}
.gunsmith .gs-eq span{font-size:12px}.gunsmith .gs-eq i{display:block;font-style:normal;font-size:8px;letter-spacing:2px;color:#8f866f}
.gunsmith .gs-open{display:block;width:100%;margin:6px 0 4px;padding:10px;border:1px solid #f3a33a;background:#f3a33a1a;color:#f3c27a;font:600 11px/1 system-ui,sans-serif;letter-spacing:3px;cursor:pointer}
.gunsmith .gs-open:hover{background:#f3a33a33}
`;
