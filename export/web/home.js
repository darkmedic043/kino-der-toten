// Main menu (not part of upstream): map browser, loadout, character and mods.
import { setPrimaryRenderer } from './texture-memory.js';   // first: frees decoded texture images once uploaded (menu previews, portraits, Gunsmith)
import './skinned-bounds.js';   // fast SkinnedMesh bounds (menu characters and gun previews)
import { installGamepadNav } from './gamepad-nav.js';   // early: it records click listeners as menu elements get them
import { identify as identifyPad, glyphUrl as padGlyph } from './mods/controller/glyphs.js';
import * as THREE from 'three';
import { loadModel, ViewWeapon } from './animation.js';
import { applyGlow, tickGlow } from './mods/bo3-weapons/glow.js';
import { poseIdle } from './mods/bo3-weapons/pose.js';
import { renderSettings } from './settings.js';
import { startSocial, onSocial, request, accept, decline, cancel, remove, statusText, setPartyMe, partyInvite, partyJoin, partyNew, partyLeave, partyKick, partyMap, partyOpts, partyStart, partyCancel } from './social.js';
import { OPTIONS, MUTATORS, EXCLUSIVE, POWERUPS, STD_DROPS, GOOD_DROPS, powerupIcon, defaults, encodeOpts, decodeOpts, describe, rewards, shown, MODES, MODE_INFO, GG_PACKS, GG_CUSTOM, GG_KEY, ladderOf, ggPoints, SH_KIT_MAX, readKit, saveKit } from './game-options.js';   // the Play screen's GAME OPTIONS (menu revamp phase 3)
import { mergePatch, resolveWeapons, withCore, isCoreMod } from './mod-loader.js';
import { loadProfile, saveProfile, loadProgression, soonLocked, packLocked, passLocked, ownsItem, xpToNext, levelNeed, unlocks, validLoadout, cloudReady, unlockLevel, unlockLvl, gunsmithLevel, rarityOf, isPistol, isRelic, relicLocked, noBox, boxItems, setBoxItem, boxMin } from './profile.js';
import { loadCatalog as loadGunsmith, renderGunsmith, GUNSMITH_CSS } from './mods/weapon-levels/gunsmith.js';
import { openGunsmith } from './mods/weapon-levels/gunsmith-view.js';
import { loadCamos, camoUnlocked, weaponClass, CLASSES, classOf as classOfIn } from './mods/weapon-levels/camo.js';
import { weaponProgress, maxLevel, migrateWeaponLevels } from './mods/weapon-levels/gunsmith.js';
import { loadPrestige, savePrestige, loadPrestigeRules, weaponTier, canPrestigeWeapon, prestigeWeapon, canPrestigePlayer, prestigePlayer, prestigeBadge, prestigeName, prestigeShort, prestigeColor, isPrestigeMaster, masterLook, nextMasterMilestone, milestoneText, awardMasterRewards, MASTER_MILESTONES, roman, RULES as PRESTIGE, TIER_NAMES, PRESTIGE_COLORS } from './mods/prestige/prestige.js';
import { camoById } from './mods/weapon-levels/camo.js';
import { loadGames } from './mods/weapon-levels/games.js';
import { loadCredits, grantCredits, loadCreditsConfig } from './mods/credits/credits.js';
import { loadCatalog as loadShopCatalog, cosmetics as shopCosmetics, installRewards } from './mods/shop/shop.js';
import { cardSvg, PLAIN_CARD } from './mods/shop/card.js';
installRewards();
let creditsCfg=null,shopCat=null;
loadCreditsConfig(new URL('mods/credits/',document.baseURI)).then(c=>{creditsCfg=c;}).catch(()=>{});
loadShopCatalog(new URL('mods/shop/',document.baseURI)).then(c=>{shopCat=c;applyMenuTheme();try{renderProfile();}catch{}}).catch(e=>console.warn('[shop]',e));
// a shop menu theme recolours the main menu's accent
function applyMenuTheme(){if(!shopCat)return;const m=shopCosmetics(shopCat).menu?.menu;document.documentElement.style.setProperty('--red-hi',m||'');if(!m)document.documentElement.style.removeProperty('--red-hi');}
addEventListener('kino-credits',()=>{try{renderProfile();}catch{}});
import { loadResearchConfig } from './mods/research/research.js';
import { renderResearch } from './mods/research/pane.js';
import { mountShop } from './mods/shop/shop-tab.js';
import { mountBarracks } from './mods/shop/barracks.js';
import { mountPresets, activePresetName } from './armory-presets.js';
import { mountPass, PASS_CSS } from './mods/pass/pass-tab.js';
import { mountXpTokens, fmtLeft, xpLeft, XP_TOKEN_NAMES } from './mods/pass/xp-tokens.js';
import { loadPass, savePass, loadSeasons, reconcile as reconcilePass, wrapUp as wrapUpPass, tokens as passTokens } from './mods/pass/pass.js';
{const st=document.createElement('style');st.textContent=PASS_CSS;document.head.append(st);}
let seasonCfg=null;loadSeasons(new URL('mods/pass/',document.baseURI)).then(async s=>{seasonCfg=s;await cloudReady;{const p=loadPass();reconcilePass(s,p);if(wrapUpPass(s,p))savePass(p);}try{renderProfile();}catch{}}).catch(()=>{});   // reconcile: claimed slots whose reward was swapped
let drawXp=null;   // the PLAY panel's DOUBLE XP strip (renderHero)
addEventListener('kino-pass',()=>{try{renderProfile();}catch{}try{drawXp?.();}catch{}});
let researchCfg=null;
loadResearchConfig(new URL('mods/research/',document.baseURI)).then(c=>{researchCfg=c;drawResearch();}).catch(e=>console.warn('[research]',e));
function drawResearch(){const el=document.getElementById('research-root');if(el&&researchCfg)renderResearch(el,{cfg:researchCfg,level:unlockLvl(loadProfile()),toast});}
import { getAccount, onAccountChange, renderSignInButton, signOut, setPicture, resetPicture } from './cloud.js';
import { renderCareer } from './career-view.js';
import { loadGums, loadGumProfile, saveGumProfile, activePack, packTiers, canAdd, canRemove, gumById, passGums, unlockedGums } from './mods/gobblegums/gums.js';
import { loadCharacterRegistry, createCharacter, armsUrl, tintArms, loadCharacterGltf, applyVariants, renderPortrait, renderHeroShot } from './characters.js';
import { FirstPersonArms } from './fp-arms.js';
import { createCampfire } from './menu-campfire.js';   // the Play screen's backdrop: your operator at a campfire (menu revamp 2026-12-08)
import { loadClasses, loadClassProfile, saveClassProfile } from './mods/classes/classes.js';
import { renderClasses, CLASS_CSS } from './mods/classes/tree-view.js';

const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const store={get(k){try{return localStorage.getItem(k);}catch{return null;}},set(k,v){try{localStorage.setItem(k,v);}catch{}}};
let toastTimer;
function toast(text){const t=$('toast');t.textContent=text;t.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.classList.remove('show'),2200);}

// ---- Data --------------------------------------------------------------------
const fetchJson=url=>fetch(url).then(r=>{if(!r.ok)throw new Error(url+' HTTP '+r.status);return r.json();});
// The map list draws as soon as maps.json is in (a first paint; the full menu, which needs weapons, mods and
// characters, replaces it a moment later): through the tunnel the rest takes a couple of seconds.
const mapsReady=fetchJson('mods/maps.json').then(d=>d.maps).catch(()=>[]);
mapsReady.then(list=>{
  if(!list.length||document.querySelector('#map-grid .map-card'))return;
  const pick=list.find(m=>m.id===store.get('kino.menu.map'))??list[0],g=document.getElementById('map-grid');
  const bg=m=>m.image?`linear-gradient(0deg,#050606cc,transparent 55%),url("${m.image}")`:'';
  if(g)g.innerHTML=list.map(m=>`<button class="map-card${m.id===pick.id?' active':''}"><div class="art" style='background-image:${bg(m)}'>${m.image?'':esc(m.title)}</div><div class="meta"><strong>${esc(m.title)}</strong></div></button>`).join('');
  const ha=document.getElementById('hero-art');if(ha){ha.className='hero-art';ha.style.backgroundImage=bg(pick);}
  const ht=document.getElementById('hero-title');if(ht)ht.textContent=pick.title;
  const hd=document.getElementById('hero-desc');if(hd)hd.textContent=pick.description??'';
});
const BOOT=window.kinoBoot??{track:(i,l,p)=>p,step(){},done(){}};BOOT.done('engine');   // the boot screen's checklist (home.html)
let lastSoc=null,camp=null;   // the party panel's last social state; the campfire backdrop (made once the profile is in)
const [mapList,modList,config,characters,baseData]=await Promise.all([
  BOOT.track('maps','Reading the map list',mapsReady),
  BOOT.track('mods','Loading mods',fetchJson('mods/mods.json').then(d=>withCore(d.enabled??[])).catch(()=>withCore([]))),
  BOOT.track('prog','Loading your progression',loadProgression()),BOOT.track('ops','Loading operators',loadCharacterRegistry({all:true})),BOOT.track('data','Loading weapons',fetchJson('game-data.json')),   // all: unowned operators listed greyed out, for a preview
]);
// Mod data patches are applied so custom weapons show up in the loadout.
const mods=await Promise.all(modList.map(async id=>{
  try{const manifest=await fetchJson(`mods/${id}/mod.json`);return {id,manifest};}catch(error){return {id,error:error.message};}
}));
// Fetch every mod's data patches and scripts at once (one after another took about 6 s through the tunnel: ~35
// round trips), then apply them in mods.json order as before.
const [patches,scripts]=await Promise.all([Promise.all(mods.map(m=>Promise.all([m.manifest?.data??[]].flat().map(file=>fetchJson(`mods/${m.id}/${file}`).catch(()=>null))))),
  Promise.all(mods.map(m=>m.manifest?.script?import(`./mods/${m.id}/${m.manifest.script}`).catch(()=>null):null))]);
const baseIds=new Set(Object.keys(baseData.weapons));   // the base game's own guns (BO1), before mods add theirs: games.js
let data={weapons:baseData.weapons,equipment:{...baseData.equipment},boxPool:baseData.boxPool,characters:{...baseData.characters}};
for(const list of patches)for(const patch of list){if(patch)try{data=mergePatch(data,patch);}catch{}}
// Mods that add weapons from a script (prepare) must show up here too.
for(const [k,m] of mods.entries())if(m.manifest?.script){try{const module=scripts[k];if(module?.prepare)data=(await module.prepare(data,{id:m.id,url:new URL(`mods/${m.id}/`,document.baseURI),manifest:m.manifest}))??data;}catch(error){console.warn('[menu] mod',m.id,error);}}
try{resolveWeapons(data);}catch{}
const weapons=data.weapons,bonusById=Object.fromEntries(config.bonuses.map(b=>[b.id,b]));
const weaponLevel=Object.fromEntries(config.weapons.map(w=>[w.id,unlockLevel(w)]));
const rarityById=Object.fromEntries((config.rarities??[]).map(r=>[r.id,r]));
await BOOT.track('cloud','Syncing your save',cloudReady);
await loadPrestigeRules();
let profile=loadProfile();
// Weapon XP is earned in game (maybe in another tab): keep the stored value.
// camo progress is earned in game too: keep the stored counts, the menu only picks which camo is on
const save=()=>{const stored=loadProfile();profile.weaponXp=stored.weaponXp;profile.rewards={...profile.rewards,...stored.rewards};   // map rewards (Cheese Cube camo) are earned in game too
  
  const camo={...stored.camo};for(const [id,e] of Object.entries(profile.camo??{}))camo[id]={...camo[id],on:e.on};profile.camo=camo;
  saveProfile(profile);renderProfile();};
addEventListener('focus',()=>{profile=loadProfile();renderProfile();renderLoadout();});

// ---- Tabs -------------------------------------------------------------------
const tabs=[...document.querySelectorAll('#tabs button')],panes=[...document.querySelectorAll('#armory-nav button')];
// Armory holds Loadout, Classes and Operator as panes. Old links (#loadout, #classes,
// #character) open the matching pane.
const PANES={presets:'presets',barracks:'barracks',loadout:'loadout',weapons:'weapons',gums:'gums',research:'research',classes:'classes',operator:'operator',character:'operator'};
let pane=PANES[location.hash.slice(1)]??'presets';   // the ARMORY tab opens on the presets (2026-11-13)
function showTab(name){
  if(PANES[name]){pane=PANES[name];name='armory';}else if(name==='armory')pane='presets';
  if(name==='mods')name='credits';   // the old MODS tab lives under CREDITS now (2026-12-08)
  for(const b of tabs)b.classList.toggle('active',b.dataset.tab===name);$('credits-link').classList.toggle('active',name==='credits');
  for(const s of document.querySelectorAll('.tab'))s.classList.toggle('active',s.id==='tab-'+name);
  for(const b of panes)b.classList.toggle('active',b.dataset.pane===pane);
  for(const s of document.querySelectorAll('.pane'))s.classList.toggle('active',s.id==='pane-'+pane);
  const hash=name==='armory'?pane:name;if(location.hash!=='#'+hash)history.replaceState(null,'','#'+hash);
  $('tab-armory').classList.toggle('at-presets',pane==='presets');
  const back=$('armory-back');back.hidden=!(name==='armory'&&pane!=='presets');if(!back.hidden)$('armory-back-name').textContent=activePresetName();
  stage.active=name==='armory'&&pane==='operator';if(stage.active)stage.start();
  document.body.classList.toggle('on-play',name==='play');camp?.setActive(name==='play');   // the campfire draws only behind the Play screen
  if(name==='armory'&&pane==='research')drawResearch();
  if(name==='armory'&&pane==='presets')drawPresets().catch(e=>console.warn('[presets]',e));
  if(name==='armory'&&pane==='barracks')mountBarracks($('barracks-root'),{toast,onChange:()=>{applyMenuTheme();renderProfile();}}).catch(e=>console.warn('[barracks]',e));
  if(name==='shop')mountShop($('shop-root'),{toast,data}).catch(e=>console.warn('[shop]',e));
  if(name==='pass')mountPass($('pass-root'),{toast,data,weaponThumb:thumb}).catch(e=>console.warn('[pass]',e));
  if(name==='career')renderCareer($('career-root'),{mapList,weapons:baseData?.weapons??{}});
}
for(const b of tabs)b.addEventListener('click',()=>showTab(b.dataset.tab));
addEventListener('kino-shop-pack',()=>renderLoadout());   // a weapon pack bought in the Shop unlocks its guns
for(const b of panes)b.addEventListener('click',()=>showTab(b.dataset.pane));
document.body.append($('armory-back'));$('armory-back').addEventListener('click',()=>showTab('armory'));   // fixed, outside the fading tab (its transform would carry the button)
renderSettings($('settings-panel'));

// ---- Profile card -------------------------------------------------------------
function renderProfile(){
  const need=levelNeed(config,profile.level),c=equippedChar();
  $('p-level').textContent='LEVEL '+profile.level;$('p-bar').style.width=(need===Infinity?100:100*profile.xp/need).toFixed(1)+'%';
  $('p-xp').textContent=need===Infinity?'MAX LEVEL':`${profile.xp.toLocaleString()} / ${need.toLocaleString()} XP`;$('p-char').textContent=c?.name??'';
  renderParty();
  $('p-stats').textContent=`${profile.kills.toLocaleString()} kills · best round ${profile.bestRound||'—'} · ${profile.games} games`;
  // Phase 4: player prestige (badge, tokens, the button from PRESTIGE.playerLevel)
  applyMenuTheme();
  const chip=document.getElementById('credits-chip');if(chip)chip.textContent=loadCredits().balance.toLocaleString()+' CR';
  {const pc=document.getElementById('pass-chip');if(pc&&seasonCfg){const n=passTokens(seasonCfg,loadPass());pc.textContent=n>0?n+' TOKEN'+(n>1?'S':''):'';}}
  {const cardEl=document.getElementById('p-card'),cos=shopCat?shopCosmetics(shopCat):{},cd=cos.card??(cos.emblem?PLAIN_CARD:null),tt=cos.title?.title;   // a title (Melon Pass) goes before the level, or alone when no card is on; an emblem alone gets a plain card
    if(cardEl)cardEl.innerHTML=cd?cardSvg(cd,$('p-char')?.textContent||'Survivor',(tt?tt.toUpperCase()+' · ':'')+'LEVEL '+profile.level+(isPrestigeMaster(loadPrestige().player.prestige)?' · '+masterLook(profile.level).title.toUpperCase():''),cos.emblem?.emblem)
      :tt?`<div class="p-title">${esc(tt)}</div>`:'';}
  const pr=loadPrestige(),n=pr.player.prestige,el=$('p-prestige');
  if(el){const can=canPrestigePlayer(pr,profile.level);
    const master=isPrestigeMaster(n),look=master?masterLook(profile.level):null;
    // Master levels (BO7): pay any milestone reached outside a match (e.g. this account just entered Master)
    if(master){const got=awardMasterRewards(profile.level,grantCredits);for(const m of got)toast(`Master level ${m.level} · ${milestoneText(m)}`);}
    $('p-level').innerHTML=(n?prestigeBadge(n,master?20:18,profile.level)+(master?'':`<span class="pr-n" style="color:${prestigeColor(n)}">${prestigeShort(n)}</span> `):'')+
      (master?`<span class="${look.legend?'lv-legend':''}" style="color:${look.color}">LEVEL ${profile.level}</span>`:'LEVEL '+profile.level);
    const nx=master?nextMasterMilestone(profile.level):null;
    el.innerHTML=(master?`<span class="pr-title" style="color:${look.color}">${esc(look.title.toUpperCase())}</span><span class="pr-next">${nx?`Next · level ${nx.level}: ${esc(milestoneText(nx))}`:'Every Master reward earned'}</span><button type="button" class="pr-rewards" data-master-rewards>MASTER REWARDS</button>`:'')+
      (pr.player.tokens?`<span class="pr-tok">${pr.player.tokens} PRESTIGE TOKEN${pr.player.tokens>1?'S':''}</span>`:'')+
      (can?`<button class="pr-btn" data-prestige="player">${isPrestigeMaster(n+1)?'ENTER PRESTIGE MASTER · OPENS THE BANK':prestigeName(n+1)}</button>`:n<=PRESTIGE.playerMax?`<span class="pr-next">${isPrestigeMaster(n+1)?'Prestige Master':'Prestige'} at level ${PRESTIGE.playerLevel}</span>`:'');}
}
// Prestige Master's reward track (BO7): every milestone, reached ones ticked
document.addEventListener('click',e=>{
  if(!e.target.closest('[data-master-rewards]'))return;
  const lvl=loadProfile().level,box=document.getElementById('master-rewards')??Object.assign(document.createElement('div'),{id:'master-rewards'});
  if(box.isConnected&&!box.hidden){box.hidden=true;return;}
  box.hidden=false;
  box.innerHTML=`<div class="mr-head"><b>MASTER REWARDS</b><span>LV ${lvl}</span></div><ol>${MASTER_MILESTONES.map(m=>{const l=masterLook(m.level);
    return `<li class="${m.level<=lvl?'got':''}"><span class="mr-lv" style="color:${l.color}">${m.level}</span>${m.icon?prestigeBadge(PRESTIGE.playerMax+1,22,m.level):'<i class="mr-cr">CR</i>'}<span>${esc(milestoneText(m))}</span>${m.level<=lvl?'<em>✓</em>':''}</li>`;}).join('')}</ol>`;
  document.getElementById('p-prestige')?.after(box);box.scrollIntoView({block:'nearest',behavior:'smooth'});
});
// two clicks: the first arms the button, the second does it
function armed(btn){if(btn.dataset.armed){return true;}btn.dataset.armed='1';const t=btn.textContent;btn.textContent='CONFIRM · '+t;setTimeout(()=>{if(btn.isConnected){delete btn.dataset.armed;btn.textContent=t;}},4000);return false;}
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-prestige]');if(!b)return;
  if(b.dataset.prestige==='player'){const pr=loadPrestige();if(!canPrestigePlayer(pr,profile.level)||!armed(b))return;
    prestigePlayer(pr,profile.level);savePrestige(pr);const lv1=isPrestigeMaster(pr.player.prestige)?PRESTIGE.accountMasterStart:1;   // Master: levels carry on from 56 (BO7)
    const st=loadProfile();st.level=lv1;st.xp=0;saveProfile(st);profile.level=lv1;profile.xp=0;
    const bonus=creditsCfg?.prestige?.player??0;if(bonus)grantCredits(bonus,`player prestige ${pr.player.prestige}`);
    renderProfile();toast(isPrestigeMaster(pr.player.prestige)?`PRESTIGE MASTER · the Bank is open (BANK.EXE on any terminal) · +1 prestige token${bonus?` · +${bonus} credits`:''}`
      :`Prestige ${roman(pr.player.prestige)} · +1 prestige token${bonus?` · +${bonus} credits`:''} · everything you unlocked stays`);return;}
  const id=b.dataset.prestige,d=weapons[id];if(!d||!gunsmith)return;
  const pr=loadPrestige(),p=weaponProgress(loadProfile(),id),cap=maxLevel(gunsmith,d,id);if(!canPrestigeWeapon(pr,id,p.level,cap)||!armed(b))return;
  const r=prestigeWeapon(pr,id);savePrestige(pr);
  {const bonus=creditsCfg?.prestige?.[r.tier]??0;if(bonus)grantCredits(bonus,`${d.name} ${TIER_NAMES[r.tier].toLowerCase()}`);}
  if(r.reset){const st=loadProfile();st.weaponXp={...st.weaponXp,[id]:{level:1,xp:0,v:2}};st.attachments={...st.attachments,[id]:[]};saveProfile(st);profile.weaponXp=st.weaponXp;profile.attachments=st.attachments;}
  toast(r.camo?`${d.name} · ${TIER_NAMES[r.tier]} · ${camoById(camoCats,r.camo)?.name} camo unlocked for every gun`:`${d.name} · PRESTIGE MASTER · earn Master levels for its animated camo`);
  b.closest('[data-prestige-for]')?.dispatchEvent(new CustomEvent('prestiged',{bubbles:true}));
  renderPrestigeSlots();
});
// the prestige panel under a weapon's detail
function prestigeSlot(id){
  const d=weapons[id];if(!gunsmith||!d||!gunsmithHas(id))return '';const cap=maxLevel(gunsmith,d,id);if(cap<=1)return '';
  const pr=loadPrestige(),w=pr.weapons[id]??{},tier=w.tier??0,p=weaponProgress(profile,id),can=canPrestigeWeapon(pr,id,p.level,cap);
  const line=tier>=3?`MASTER LEVEL ${w.mlevel} / ${PRESTIGE.masterMax} · animated camo at ${PRESTIGE.masterCamoAt}${w.mlevel>=PRESTIGE.masterCamoAt?' ✓':''}`:`${tier?TIER_NAMES[tier]+' · ':''}${p.level>=cap?'max level: ready to prestige':`level ${p.level} / ${cap} to prestige`}`;
  return `<div class="pr-slot" data-prestige-for="${id}"><span class="eyebrow">WEAPON PRESTIGE</span><div class="pr-line">${esc(line)}</div>
    ${can?`<button class="pr-btn" data-prestige="${id}">${tier<2?'PRESTIGE '+roman(tier+1)+' · RESETS LEVEL AND ATTACHMENTS':'ENTER PRESTIGE MASTER'}</button>`:''}</div>`;
}
function renderPrestigeSlots(){for(const el of document.querySelectorAll('[data-prestige-host]'))el.innerHTML=prestigeSlot(el.dataset.prestigeHost);}

// ---- Account ------------------------------------------------------------------
let wasSignedIn=getAccount().signedIn;
function renderAccount(){
  const a=getAccount(),el=$('account');
  if(a.signedIn){
    el.innerHTML=`<div class="acct">${a.picture?`<img src="${esc(a.picture)}" alt="" referrerpolicy="no-referrer">`:`<b class="acct-ph">${esc((a.name||'?').slice(0,1).toUpperCase())}</b>`}<span><strong>${esc(a.name)}</strong><small>Progress saved online</small></span></div><div id="acct-menu"><button type="button" id="pfp-change">CHANGE PICTURE</button>${a.customPicture?'<button type="button" id="pfp-reset">USE DISCORD PICTURE</button>':''}<button type="button" id="sign-out">SIGN OUT</button></div>`;
    $('sign-out').onclick=async()=>{await signOut();toast('Signed out · progress stays on this device');};
    $('pfp-change').onclick=pickPicture;
    if($('pfp-reset'))$('pfp-reset').onclick=async()=>{try{await resetPicture();toast('Back to your Discord picture');}catch(e){toast(e.message);}};
  }else{
    el.innerHTML='<p class="small muted">Sign in to save progress online and play on any device.</p><div id="signin"></div>';
    renderSignInButton($('signin'));
  }
}
// Own profile picture: any image file, centre-cropped to a 256 px square and sent as WebP (PNG where the browser
// can't encode WebP), after a preview. The server keeps it for friends, the party, co-op and Rind (cloud.js).
function cropPicture(img,size){
  const c=document.createElement('canvas');c.width=c.height=size;const side=Math.min(img.naturalWidth,img.naturalHeight);
  c.getContext('2d').drawImage(img,(img.naturalWidth-side)/2,(img.naturalHeight-side)/2,side,side,0,0,size,size);
  const webp=c.toDataURL('image/webp',.85);return webp.startsWith('data:image/webp')?webp:c.toDataURL('image/png');
}
function pickPicture(){
  const input=document.createElement('input');input.type='file';input.accept='image/*';
  input.onchange=()=>{
    const f=input.files?.[0];if(!f)return;const url=URL.createObjectURL(f),img=new Image();
    img.onerror=()=>{URL.revokeObjectURL(url);toast('That file is not a picture');};
    img.onload=()=>{
      URL.revokeObjectURL(url);let data=cropPicture(img,256);if(data.length>200000)data=cropPicture(img,128);   // a PNG fallback can be large
      const m=document.createElement('div');m.className='pfp-modal';
      m.innerHTML=`<div class="pfp-box"><h3>NEW PICTURE</h3><img src="${data}" alt=""><p class="small muted">Friends, your party and Rind will see this in place of your Discord picture.</p><div class="pfp-btns"><button type="button" class="pfp-save">SAVE</button><button type="button" class="pfp-cancel">CANCEL</button></div></div>`;
      const close=()=>{m.remove();removeEventListener('keydown',esc,true);},esc=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();}};
      m.querySelector('.pfp-cancel').onclick=close;m.onclick=e=>{if(e.target===m)close();};addEventListener('keydown',esc,true);
      m.querySelector('.pfp-save').onclick=async e=>{e.target.disabled=true;try{await setPicture(data);close();toast('Picture saved');}catch(err){e.target.disabled=false;toast(err.message);}};
      document.body.append(m);m.querySelector('.pfp-save').focus();
    };
    img.src=url;
  };
  input.click();
}
onAccountChange(a=>{wasSignedIn=a.signedIn;renderAccount();});
renderAccount();
// Discord sends players back here; ?signin=... reports a failed attempt.
{const msg=new URLSearchParams(location.search).get('signin');
  if(msg){toast({cancelled:'Sign-in cancelled',expired:'Sign-in expired, please try again',failed:'Discord sign-in failed, please try again'}[msg]??'Sign-in failed');history.replaceState(null,'',location.pathname+location.hash);}}

// ---- Social: friends, requests, status -------------------------------------------------
// social.js keeps the friend list live (presence pushes); this tab renders it. In game, friends are invited from the
// co-op lobby, and lobby cards have ADD FRIEND.
startSocial({status:'menu'});
let socMsg={text:'',cls:''};
function renderSocial(st){
  const root=$('social-root');if(!root)return;
  const badge=$('social-badge'),n=st.incoming?.length??0;badge.hidden=!n;badge.textContent=n;
  if(!st.signedIn){root.innerHTML='<div class="soc-panel"><h3>FRIENDS</h3><p class="soc-empty">Sign in with Discord (bottom left) to add friends, see when they are online and invite them to co-op games.</p></div>';return;}
  if(!st.me){root.innerHTML='<div class="soc-panel"><p class="soc-empty">Connecting…</p></div>';return;}
  const order={game:0,online:1,offline:2},friends=[...st.friends].sort((a,b)=>order[a.status]-order[b.status]||a.name.localeCompare(b.name));
  const on=friends.filter(f=>f.status!=='offline').length;
  const row=(f,act)=>`<div class="fr ${f.status??''}"><div class="pic"><img src="${esc(f.picture??'')}" alt="" referrerpolicy="no-referrer">${f.status?'<i></i>':''}</div>
    <div><strong>${esc(f.name)}${f.username?`<small>@${esc(f.username)}</small>`:''}</strong><div class="st">${esc(act==='friend'?statusText(f):act==='in'?'Wants to be friends':'Request sent')}</div></div>
    <div class="act">${act==='friend'?`${f.status==='game'&&f.joinable?`<button class="p" data-join="${esc(f.room)}" data-page="${esc(f.page)}">JOIN</button>`:''}<button data-remove="${esc(f.id)}" title="Remove friend">✕</button>`
      :act==='in'?`<button class="p" data-accept="${esc(f.id)}">ACCEPT</button><button data-decline="${esc(f.id)}">DECLINE</button>`:`<button data-cancel="${esc(f.id)}">CANCEL</button>`}</div></div>`;
  root.innerHTML=`<div class="soc"><div class="soc-panel"><h3>FRIENDS <b>${on} ONLINE · ${friends.length}</b></h3>
      ${friends.length?friends.map(f=>row(f,'friend')).join(''):'<p class="soc-empty">No friends yet. Add one by their username on the right, or press ADD FRIEND on a player in a co-op lobby.</p>'}</div>
    <div style="display:grid;gap:18px">
      <div class="soc-panel"><div class="soc-me"><img src="${esc(st.me.picture??'')}" alt="" referrerpolicy="no-referrer"><div><strong>${esc(st.me.name)}</strong><small>${st.me.username?'@'+esc(st.me.username):'Sign in again to get your @username'}</small></div></div>
        <div class="soc-id">FRIEND ID <code>${esc(st.me.id)}</code><button type="button" data-copy="${esc(st.me.username||st.me.id)}">COPY</button></div></div>
      <div class="soc-panel"><h3>ADD FRIEND</h3><form class="soc-add" id="soc-add"><input id="soc-name" placeholder="Username, name or friend ID" autocomplete="off" spellcheck="false"><button type="submit">SEND</button></form>
        <div class="soc-msg ${socMsg.cls}">${esc(socMsg.text)}</div></div>
      ${st.incoming.length?`<div class="soc-panel"><h3>REQUESTS <b>${st.incoming.length}</b></h3>${st.incoming.map(f=>row(f,'in')).join('')}</div>`:''}
      ${st.outgoing.length?`<div class="soc-panel"><h3>SENT <b>${st.outgoing.length}</b></h3>${st.outgoing.map(f=>row(f,'out')).join('')}</div>`:''}
    </div></div>`;
  $('soc-add').onsubmit=async e=>{e.preventDefault();const q=$('soc-name').value.trim();if(!q)return;
    try{const r=await request(q);socMsg=r.accepted?{text:'You are now friends',cls:'ok'}:r.already?{text:'Already friends',cls:'ok'}:{text:'Request sent',cls:'ok'};}catch(err){socMsg={text:err.message,cls:'err'};}renderSocial(st);};
}
$('social-root')?.addEventListener('click',async e=>{
  const b=e.target.closest('button');if(!b)return;const d=b.dataset;
  try{
    if(d.accept)await accept(d.accept);else if(d.decline)await decline(d.decline);else if(d.cancel)await cancel(d.cancel);
    else if(d.remove){if(confirm('Remove this friend?'))await remove(d.remove);}
    else if(d.join)location.href=d.page+(d.page.includes('?')?'&':'?')+'room='+d.join;
    else if(d.copy){await navigator.clipboard.writeText(d.copy).catch(()=>prompt('Your friend name',d.copy));b.textContent='COPIED';}
  }catch(err){toast(err.message);}
});
onSocial(renderSocial);onSocial(st=>{lastSoc=st;renderParty();});

// ---- Play: map browser --------------------------------------------------------
const modesOf=m=>m.modes??[(m.mode??'explore').toLowerCase()];
const zombiesUrl=m=>m.dir?`play.html?map=${encodeURIComponent(m.id)}`:m.url;   // every zombies map runs in the one engine (engine.js)
const exploreUrl=m=>m.dir?`explorer.html?map=${encodeURIComponent(m.id)}`:m.url;
function art(el,m,hero=false){
  el.className=(hero?'hero-art':'art')+(m.image?'':' generated');
  if(m.image){el.style.backgroundImage=`linear-gradient(0deg,#050606cc,transparent 55%),url("${m.image}")`;el.textContent='';}
  else{
    let h=0;for(const c of m.id)h=(h*31+c.charCodeAt(0))%360;
    el.style.backgroundImage=`linear-gradient(135deg,hsl(${h} 30% 16%),hsl(${(h+40)%360} 22% 7%))`;el.textContent=m.title;
  }
}
let filter='all',selectedMap=store.get('kino.menu.map')??mapList[0]?.id;
function best(m){const v=store.get(m.id==='kino'?'kino.best':'kino.best.'+m.id);return v?+v:0;}
function renderHero(){
  const m=mapList.find(m=>m.id===selectedMap)??mapList[0];if(!m)return;
  art($('hero-art'),m,true);
  $('hero-badges').innerHTML=modesOf(m).map(x=>`<span class="badge ${x}">${x.toUpperCase()}</span>`).join('')+(m.dir?'<span class="badge">CUSTOM</span>':'');
  $('hero-title').textContent=m.title;$('hero-desc').textContent=m.description??'';
  $('hero-best').textContent=modesOf(m).includes('zombies')&&best(m)?`Best: round ${best(m)}`:'';
  const actions=[];
  if(modesOf(m).includes('zombies')){const u=zombiesUrl(m);actions.push(`<a class="play-btn" href="${esc(u)}">PLAY ZOMBIES <span>→</span></a>`,`<a class="play-btn secondary" href="${esc(u+(u.includes('?')?'&':'?')+'mp=host')}">HOST CO-OP GAME <span>+</span></a>`);}
  if(modesOf(m).includes('explore'))actions.push(`<a class="play-btn ${actions.length?'secondary':''}" href="${esc(exploreUrl(m))}">EXPLORE THE MAP <span>→</span></a>`);
  actions.unshift(`<button type="button" class="play-btn" data-pick>USE THIS MAP <span>✓</span></button>`);   // the picker: back to the Play screen with this map
  $('hero-actions').innerHTML=actions.join('');$('hero-actions').querySelector('[data-pick]').onclick=()=>closePicker();
  renderPlay(m);
  // timed double XP tokens (Melon Pass rewards): use one before the match; the clock only runs in play
  if(modesOf(m).includes('zombies'))drawXp=mountXpTokens($('hero-xp'),{onUse:k=>toast(`Double ${XP_TOKEN_NAMES[k].toLowerCase()} on · ${fmtLeft(xpLeft(loadPass(),k))} of play`)});else{drawXp=null;$('hero-xp').innerHTML='';}
}
function renderMaps(){
  const grid=$('map-grid');grid.innerHTML='';
  for(const m of mapList.filter(m=>filter==='all'||modesOf(m).includes(filter))){
    const card=document.createElement('button');card.className='map-card'+(m.id===selectedMap?' active':'');
    card.innerHTML=`<div class="art"></div><div class="meta"><div class="badges">${modesOf(m).map(x=>`<span class="badge ${x}">${x.toUpperCase()}</span>`).join('')}</div><strong>${esc(m.title)}</strong></div>`;
    art(card.querySelector('.art'),m);
    card.addEventListener('click',()=>{const selectedMapWas=selectedMap;selectedMap=m.id;store.set('kino.menu.map',m.id);if(m.defaultMode&&m.id!==selectedMapWas&&!optsLocked()&&curOpts().mode!==m.defaultMode)setOpts({...curOpts(),mode:m.defaultMode});renderMaps();renderHero();$('map-grid').querySelector('.map-card.active')?.focus();});
    card.addEventListener('dblclick',()=>{location.href=modesOf(m).includes('zombies')?zombiesUrl(m):exploreUrl(m);});
    grid.append(card);
  }
}
// Join a friend's co-op game by its room code.
$('join-form').addEventListener('submit',async e=>{
  e.preventDefault();const code=$('join-code').value.trim().toUpperCase();if(!/^[A-Z]{4}$/.test(code)){toast('Room codes are 4 letters');return;}
  try{const r=await fetch('/api/rooms/'+code);const room=await r.json();if(!r.ok)throw new Error(room.error);
    if(room.players>=room.max)throw new Error('That game is full');
    location.href=room.page+(room.page.includes('?')?'&':'?')+'room='+code;}catch(error){toast(error.message||'Could not join');}
});
for(const b of document.querySelectorAll('#map-filter button'))b.addEventListener('click',()=>{filter=b.dataset.filter;for(const x of document.querySelectorAll('#map-filter button'))x.classList.toggle('active',x===b);renderMaps();});

// ---- Play screen (menu revamp 2026-12-08): actions on the left, the party top right, the map picker as an overlay ----
const curMap=()=>mapList.find(m=>m.id===selectedMap)??mapList[0];
const withQ=(u,q)=>u+(u.includes('?')?'&':'?')+q;
function renderPlay(m=curMap()){
  if(!m)return;const z=modesOf(m).includes('zombies'),ex=modesOf(m).includes('explore');
  art($('pm-art'),m);$('pm-art').className='pm-art'+(m.image?'':' generated');
  $('pm-title').textContent=m.title;$('pm-best').textContent=z?(best(m)?`BEST · ROUND ${best(m)}`:'NOT PLAYED YET'):'EXPLORE ONLY';
  renderStart();if(partyUiReady)partySync();
  for(const b of document.querySelectorAll('#play-actions [data-act=host]'))b.hidden=!z;
  $('pa-explore').hidden=!z||!ex;
}
function launch(act){
  const m=curMap();if(!m)return;const z=modesOf(m).includes('zombies');
  if(act==='opts')return openOpts();
  if(act==='host'&&lastSoc?.signedIn)return pickInvite();   // signed in: invites go to your party
  if(act==='explore'||!z)return void(location.href=exploreUrl(m));
  const code=encodeOpts(curOpts()),page=code?withQ(zombiesUrl(m),'opts='+encodeURIComponent(code)):zombiesUrl(m);
  if(inGroup()){
    if(!isLeader())return toast('The party leader starts the match');
    const P=partyNow();if(P.countdownAt>Date.now())return void partyCancel();
    if(!partyStart(page))toast('Not connected: try again in a moment');return;
  }
  location.href=act==='host'?withQ(page,'mp=host'):page;
}
function openPicker(){if(optsLocked())return toast('The party leader picks the map');const mp=$('map-picker');mp.hidden=false;camp?.setActive(false);mp.scrollTop=0;($('map-grid').querySelector('.map-card.active')??$('map-grid').querySelector('.map-card'))?.focus({preventScroll:true});}
function closePicker(){if($('map-picker').hidden)return false;$('map-picker').hidden=true;camp?.setActive($('tab-play').classList.contains('active'));$('play-start').focus();return true;}
$('play-start').addEventListener('click',()=>launch('start'));
for(const b of document.querySelectorAll('#tab-play [data-act]'))b.addEventListener('click',()=>b.dataset.act==='map'?openPicker():launch(b.dataset.act));
$('mp-back').addEventListener('click',closePicker);
$('credits-link').addEventListener('click',()=>showTab('credits'));
addEventListener('keydown',e=>{if(e.key==='Escape'&&!document.getElementById('gsv')&&(ggEdit||!$('map-picker').hidden||!$('opts-panel').hidden||!$('mode-panel').hidden)){e.preventDefault();closePackEditor()||closePicker()||closeOpts()||closeModes();}});
// ---- Party (menu revamp phase 2, 2026-12-08): the server keeps the party on the friends socket (social.js). Members sit at
// the campfire (seats 1-3), the leader's map and game options are everyone's, START counts down 5 s for the whole party,
// then the leader's page opens the co-op room (&mp=host&party=&pn=) and the others follow into it. Signed out: phase 1's
// open seats that open a co-op lobby.
globalThis.kinoHome=true;
var partyUiReady;   // var: renderParty runs from onSocial before this part of the file; set once the menu is drawn   // social.js: a party invite's JOIN joins here instead of coming back to the menu
const LAUNCHED='kino.party.launched';
let meSent='',seatKeys=[],cdTimer=null;
const partyNow=()=>lastSoc?.party??null,myId=()=>lastSoc?.me?.id;
const isLeader=()=>{const P=partyNow();return !!P&&P.leader===myId();};
const partyOthers=()=>(partyNow()?.members??[]).filter(m=>m.id!==myId());
const inGroup=()=>partyOthers().length>0;   // a party of one plays like solo
function meInfo(){const c=equippedChar();return {character:c?.id??null,variants:profile.variants?.[c?.id]??null,level:profile.level,prestige:loadPrestige().player.prestige||0};}
function syncMe(){if(!profile)return;const i=meInfo(),k=JSON.stringify(i);if(k!==meSent){meSent=k;setPartyMe(i);}}
const charEntry=id=>characters.find(c=>c.id===id)??characters.find(c=>c.id==='mannequin')??characters[0];
function seatParty(){
  if(!camp)return;const o=partyOthers();
  for(let i=1;i<4;i++){const m=o[i-1],key=m?m.character+'|'+JSON.stringify(m.variants??null):'';if(seatKeys[i]===key)continue;seatKeys[i]=key;
    if(!m){camp.clear(i);continue;}const e=charEntry(m.character);if(e)camp.seat(i,{...e,choice:m.variants??undefined}).catch(err=>console.warn('[campfire]',err));}
}
function partySync(){   // the leader's map and options are the party's; members follow them
  const P=partyNow();if(!P)return;
  if(isLeader()){const m=curMap();if(m&&P.map!==m.id)partyMap(m.id,m.title);const code=encodeOpts(soloOpts());if((P.opts||'')!==code)partyOpts(code);}
  else if(P.map&&P.map!==selectedMap&&mapList.some(m=>m.id===P.map)){selectedMap=P.map;renderMaps();renderHero();}
}
function followLaunch(){
  const P=partyNow(),L=P?.launch;if(!L||!inGroup()&&!isLeader())return;
  const tag=P.id+':'+L.n;if(sessionStorage.getItem(LAUNCHED)===tag)return;
  if(isLeader()){if(L.age>20000||P.game)return;sessionStorage.setItem(LAUNCHED,tag);location.href=withQ(L.page,`mp=host&party=${encodeURIComponent(P.id)}&pn=${L.pn}`);}
  else if(P.game&&P.game.n===L.n&&L.age<90000){sessionStorage.setItem(LAUNCHED,tag);location.href=withQ(P.game.page,'room='+P.game.room);}
}
function renderCountdown(){
  const P=partyNow(),el=$('party-cd');if(!el)return;
  const on=!!P&&P.countdownAt!=null&&P.countdownAt>Date.now()-500;el.hidden=!on;clearInterval(cdTimer);
  if(!on)return;
  $('party-cd-map').textContent=P.mapName??curMap()?.title??'';$('party-cd-cancel').hidden=!isLeader();$('party-cd-wait').hidden=isLeader();
  const tick=()=>{const s=Math.max(0,Math.ceil((P.countdownAt-Date.now())/1000));$('party-cd-n').textContent=s;if(s<=0)clearInterval(cdTimer);};
  tick();cdTimer=setInterval(tick,200);
}
function renderParty(){
  const ol=$('party-slots');if(!ol||!profile||!partyUiReady)return;
  syncMe();
  const st=lastSoc,P=partyNow(),others=partyOthers(),lead=isLeader();
  const a=getAccount(),c=equippedChar(),me=st?.me,pic=me?.picture??a.picture,name=me?.name??(a.signedIn?a.name:'You');
  const crown='<em class="crown" title="Party leader">♛</em>',av=(p,n)=>p?`<img src="${esc(p)}" alt="" referrerpolicy="no-referrer">`:`<span class="pav">${esc((n||'?')[0].toUpperCase())}</span>`;
  ol.innerHTML=`<li class="pslot me">${av(pic,name)}<span class="pn"><strong>${lead&&others.length?crown:''}${esc(name)}</strong><small>${esc(c?.name??'')}</small></span><span class="plv">${profile.level}</span></li>`
    +others.map(m=>`<li class="pslot mate${m.away?' away':''}">${av(m.picture,m.name)}<span class="pn"><strong>${P.leader===m.id?crown:''}${esc(m.name)}</strong><small>${m.away?'AWAY':esc(charEntry(m.character)?.name??'')}</small></span><span class="plv">${m.level??''}</span>${lead?`<button type="button" class="pkick" data-kick="${esc(m.id)}" title="Remove from the party">✕</button>`:''}</li>`).join('')
    +Array.from({length:3-others.length},()=>`<li><button type="button" class="pslot open" data-inv title="${st?.signedIn?'Invite a friend to your party':'Open a co-op lobby and invite friends'}"><span class="pav">+</span>INVITE</button></li>`).join('');
  for(const b of ol.querySelectorAll('[data-inv]'))b.onclick=()=>st?.signedIn?pickInvite():launch('host');
  for(const b of ol.querySelectorAll('[data-kick]'))b.onclick=()=>partyKick(b.dataset.kick);
  $('party-count').textContent=(1+others.length)+'/4';$('party-leave').hidden=!P;
  const lk=$('party-link');lk.hidden=others.length>=3;lk.title=st?.signedIn?'Copy a link that lets anyone who opens it join your party':'Open a co-op lobby and copy its invite link there';lk.onclick=()=>copyPartyLink(lk);
  $('play-party-n').textContent=others.length?`PARTY ${1+others.length}/4`:'SOLO';
  const g=P?.game&&others.length&&!lead;$('party-game').hidden=!g;if(g)$('party-game').onclick=()=>{location.href=withQ(P.game.page,'room='+P.game.room);};
  seatParty();partySync();renderStart();renderCountdown();followLaunch();
  const box=$('party-friends');
  if(!st?.signedIn){$('party-online').textContent='';box.innerHTML='<p class="party-note">Sign in with Discord to see your friends here.</p>';return;}
  const on=(st.friends??[]).filter(f=>f.status&&f.status!=='offline').sort((x,y)=>(x.status==='game'?0:1)-(y.status==='game'?0:1)||x.name.localeCompare(y.name));
  const mine=new Set((P?.members??[]).map(m=>m.id)),full=others.length>=3;
  $('party-online').textContent=on.length+' / '+(st.friends?.length??0);
  box.innerHTML=on.length?on.map(f=>{
    const btn=mine.has(f.id)?'<span class="pin">IN PARTY</span>'
      :f.status==='game'&&f.joinable?`<button type="button" data-join="${esc(f.room)}" data-page="${esc(f.page)}">JOIN</button>`
      :f.party&&f.party.n<4&&f.party.id!==P?.id&&!others.length?`<button type="button" data-jp="${esc(f.party.id)}">JOIN PARTY</button>`
      :f.status==='game'||full?'':`<button type="button" data-pinv="${esc(f.id)}">INVITE</button>`;
    return `<div class="pfriend ${esc(f.status)}"><i></i>${f.picture?`<img src="${esc(f.picture)}" alt="" referrerpolicy="no-referrer">`:'<span class="pav"></span>'}<span class="pn">${esc(f.name)}<small>${esc(f.party&&!mine.has(f.id)?`In a party (${f.party.n}/4)`+(f.party.map?' · '+f.party.map:''):statusText(f))}</small></span>${btn}</div>`;}).join('')
    :'<p class="party-note">No friends online. <button type="button" data-soc>Add friends</button></p>';
  for(const b of box.querySelectorAll('[data-join]'))b.onclick=()=>{location.href=withQ(b.dataset.page,'room='+b.dataset.join);};
  for(const b of box.querySelectorAll('[data-jp]'))b.onclick=()=>{partyJoin(b.dataset.jp);toast('Joining the party…');};
  for(const b of box.querySelectorAll('[data-pinv]'))b.onclick=()=>{b.disabled=true;b.textContent='SENT';partyInvite(b.dataset.pinv);};
  box.querySelector('[data-soc]')?.addEventListener('click',()=>showTab('social'));
}
// The party's invite link (2026-12-17, user: "make sure the ui still lets me invite ppl via link to my party"): /?joinParty=ID&k=KEY.
// Whoever opens it signed in joins, friend or not; a party of one is made first if there is none yet. Signed out, the menu has
// no party: the button opens a co-op lobby, whose COPY INVITE is the room's link.
async function copyPartyLink(b){
  if(!lastSoc?.signedIn)return launch('host');
  if(!partyNow()){if(!partyNew())return toast('Not connected: try again in a moment');for(let i=0;i<40&&!partyNow();i++)await new Promise(r=>setTimeout(r,75));}
  const P=partyNow();if(!P?.key)return toast('Could not make an invite link: try again in a moment');
  const link=`${location.origin}/?joinParty=${encodeURIComponent(P.id)}&k=${encodeURIComponent(P.key)}`;
  try{await navigator.clipboard.writeText(link);b.textContent='LINK COPIED';setTimeout(()=>{b.textContent='COPY INVITE LINK';},1800);}catch{prompt('Party invite link',link);}
}
function pickInvite(){const b=$('party-friends').querySelector('[data-pinv]');if(b){b.focus();b.closest('.pfriend').classList.add('flash');setTimeout(()=>b.closest('.pfriend')?.classList.remove('flash'),900);}else toast(lastSoc?.friends?.length?'None of your friends are free to invite right now':'Add friends on the Social tab to invite them');}
$('party-leave').addEventListener('click',()=>{partyLeave();seatKeys=[];});
$('party-cd-cancel').addEventListener('click',()=>partyCancel());
function renderStart(){   // members wait for the leader; the leader's START becomes CANCEL while counting down
  const b=$('play-start'),m=curMap();if(!b||!m)return;const z=modesOf(m).includes('zombies'),P=partyNow();
  b.classList.toggle('waiting',inGroup()&&!isLeader());
  b.firstChild.textContent=inGroup()&&!isLeader()?'WAITING FOR LEADER ':P?.countdownAt>Date.now()&&isLeader()?'CANCEL START ':z?'START MATCH ':'EXPLORE ';
  const h=document.querySelector('#play-actions [data-act=host] small');if(h)h.textContent=lastSoc?.signedIn?'to your party':'opens a co-op lobby';
  const o=curOpts();$('pa-opts-sum').textContent=describe(o);
  const md=MODES.find(m=>m[0]===o.mode)??MODES[0];$('pmode-title').textContent=md[1];$('pmode-tag').textContent=MODE_INFO[md[0]]?.tag??md[2];$('pmode-art').innerHTML=modeIcon(md[0]);
  if(!$('mode-panel').hidden)renderModes();
}

// ---- Game options (menu revamp phase 3): the leader's rules for the match, ?opts= on the game page (game-options.js) ----
const soloOpts=()=>withLadder(decodeOpts(store.get('kino.menu.opts')??''));
const curOpts=()=>inGroup()?decodeOpts(partyNow().opts):soloOpts();
const optsLocked=()=>inGroup()&&!isLeader();
// Power-ups: which ones zombies can drop, each with its picture (icons/powerups, rendered from the drop models), the
// presets DEFAULT (the normal six), OFF and ALL (every good one), extras that never drop normally (Free Perk, Bonus Points,
// Zombie Blood, Bonfire Sale) marked EXTRA, and bad ones (red drops that hurt, mods/game-options/drops.js) marked BAD
function dropsRow(o,lock){
  const same=a=>a.length===o.drops.length&&a.every(x=>o.drops.includes(x)),dis=lock?' disabled':'';
  return `<div class="opt-row opt-drops"><span class="opt-name">Drops</span><div class="opt-chips">`
    +`<button type="button" class="opt-preset${same(STD_DROPS)?' on':''}" data-pp="default" title="The normal six"${dis}>Default</button>`
    +`<button type="button" class="opt-preset${!o.drops.length?' on':''}" data-pp="off" title="Zombies drop nothing"${dis}>Off</button>`
    +`<button type="button" class="opt-preset${same(GOOD_DROPS)?' on':''}" data-pp="all" title="Every good power-up, the extras too (no records)"${dis}>All</button>`
    +POWERUPS.map(([id,name,tip,,std])=>`<button type="button" class="opt-pu${o.drops.includes(id)?' on':''}" data-pu="${id}" title="${esc(tip)}"${dis}><img src="${powerupIcon(id)}" alt="">${esc(name)}${std===1?'':std?'<i class="bad">BAD</i>':'<i>EXTRA</i>'}</button>`).join('')
    +`</div></div>`;
}
// ---- Gun Game (2026-12-09): weapon packs and the ladder the match plays (game-options.js ladderOf, mods/game-options/gungame.js) ----
// Presets: every gun of that game you can use (bought packs, earned relics and Pass rewards only once you have them;
// level locks don't count), pistols first and wonder weapons last, Guns picks that many spread over the list. Custom
// packs: three saved ladders (kino.mods.gungame packs, cloud-synced), edited in the pack editor below.
const GG_RANK=['Pistol','Submachine gun','Shotgun','Rifle','Light machine gun','Sniper rifle','Launcher','Special','Wonder weapon'],GG_MAX=40;
const ggStore=()=>{try{const v=JSON.parse(localStorage.getItem(GG_KEY));return v&&typeof v==='object'?v:{};}catch{return {};}};
const ggPacks=()=>{const p=ggStore().packs;return GG_CUSTOM.map((k,i)=>({name:typeof p?.[i]?.name==='string'&&p[i].name.trim()?p[i].name.slice(0,20):`Custom ${i+1}`,list:Array.isArray(p?.[i]?.list)?p[i].list.filter(id=>weapons[id.replace(/!$/,'')]).slice(0,GG_MAX):[]}));};
function ggSave(packs){const st=ggStore();st.packs=packs;try{localStorage.setItem(GG_KEY,JSON.stringify(st));}catch{}}
const ggUsable=w=>!gunSoon(weapons[w.id])&&!packLocked(w)&&!relicLocked(w)&&!noBox(w)&&!weapons[w.id]?.meleeSlot&&weaponClass(weapons[w.id])!=='Death Machine';
const ggNeed=e=>{const d=weapons[e.id];return ggPoints(d,d?weaponClass(d):'',e.packed);};   // the points each gun needs (game-options.js)
const ggRank=id=>{const i=GG_RANK.indexOf(weaponClass(weapons[id]));return i<0?GG_RANK.length-1.5:i;};
const ggSort=ids=>ids.map((id,i)=>({id,i})).sort((a,b)=>ggRank(a.id)-ggRank(b.id)||a.i-b.i).map(x=>x.id);
function ggPool(pack){return ggSort(weaponList().filter(w=>ggUsable(w)&&(pack==='mix'||gameOf(w.id)?.id===pack)).map(w=>w.id));}
const ggSpread=(ids,n)=>!n||ids.length<=n?ids:Array.from({length:n},(_,k)=>ids[Math.round(k*(ids.length-1)/(n-1))]);
// the ladder for o's pack (only the leader's menu builds it; guests play the code they're sent)
function withLadder(o){
  if(o.mode!=='gungame')return o;
  const c=GG_CUSTOM.indexOf(o.pack);
  const ladder=c>=0?ggPacks()[c].list:ggSpread(ggPool(o.pack),o.ggLen);
  return ladder.length||c>=0?{...o,ladder}:o;   // games.json not loaded yet: keep the last one
}
const ggName=e=>{const d=weapons[e.id];return d?(e.packed?(d.upgrade?.name??d.name+' • PaP'):d.name):e.id;};
function ggRows(o,lock){
  const dis=lock?' disabled':'',packs=ggPacks(),c=GG_CUSTOM.indexOf(o.pack),lad=ladderOf(o);
  const chip=(k,label,n,tip)=>`<button type="button" class="${o.pack===k?'on':''}" data-ggp="${k}" title="${esc(tip)}"${dis}>${esc(label)} <small>${n}</small></button>`;
  return `<div class="opt-row"><span class="opt-name">Weapon pack</span><div class="opt-chips">`
    +GG_PACKS.map(([k,label])=>chip(k,label,ggPool(k).length,k==='mix'?'Every game\'s guns':`The ${label} guns you have`)).join('')
    +packs.map((p,i)=>chip(GG_CUSTOM[i],p.name,p.list.length||'empty','Your own pack: pick its guns and their order')).join('')
    +(c>=0&&!lock?`<button type="button" class="opt-preset" data-gge="${c}">EDIT PACK</button>`:'')
    +`</div></div><div class="opt-row gg-row"><span class="opt-name">Ladder <small>${lad.length} guns · ${lad.reduce((a,e)=>a+ggNeed(e),0).toLocaleString('en-US')} points</small></span><div class="gg-strip">`
    +(lad.length?lad.map((e,i)=>`<span class="gg-step${e.packed?' packed':''}" title="${esc(ggName(e))}"><i class="gg-thumb" data-gt="${esc(e.id)}"></i><b>${i+1}</b>${e.packed?'<em>PAP</em>':''}<small>${esc(ggName(e))}</small><i class="gg-pts">${ggNeed(e).toLocaleString('en-US')} pts</i></span>`).join('')
      :`<p class="gg-empty">${c>=0?'This pack has no guns yet: EDIT PACK to add some':'No guns of this game are available to you yet'}</p>`)
    +`</div></div>`;
}
function ggThumbs(root){for(const el of root.querySelectorAll('[data-gt]'))if(el.dataset.weapon!==el.dataset.gt)fillThumb(el,el.dataset.gt);}
// the pack editor: the ladder on the left (order, packed, remove), every gun you can use on the right (click to add)
let ggEdit=null;
function openPackEditor(i){
  const packs=ggPacks(),pack=packs[i];let filter='all';
  const wrap=document.createElement('div');wrap.className='gg-edit';wrap.id='gg-edit';
  wrap.innerHTML=`<header class="tab-head"><button type="button" class="mp-back" data-x="back">&larr; DONE</button><span class="eyebrow">CUSTOM PACK ${i+1}</span>
    <input id="gg-name" maxlength="20" spellcheck="false" value="${esc(pack.name)}"></header>
    <div class="gg-cols"><section class="gg-lad"><h4>LADDER <b id="gg-n"></b></h4><div class="gg-tools"><button type="button" data-x="sort">SORT BY CLASS</button><button type="button" data-x="shuffle">SHUFFLE</button><button type="button" data-x="packall">PACK ALL</button><button type="button" data-x="clear">CLEAR</button></div><ol id="gg-list"></ol></section>
    <section class="gg-cat"><div class="chips" id="gg-filter">${[['all','ALL'],...GG_PACKS.filter(p=>p[0]!=='mix').map(([k,l])=>[k,l.toUpperCase()])].map(([k,l])=>`<button type="button" data-f="${k}" class="${k==='all'?'active':''}">${esc(l)}</button>`).join('')}</div><div id="gg-grid"></div></section></div>`;
  $('tab-play').append(wrap);ggEdit=wrap;
  const save=()=>{packs[i]=pack;ggSave(packs);if(curOpts().pack===GG_CUSTOM[i])setOpts(curOpts());};
  function list(){
    $('gg-n').textContent=`${pack.list.length} / ${GG_MAX}`;
    $('gg-list').innerHTML=pack.list.map((s,k)=>{const e={id:s.replace(/!$/,''),packed:s.endsWith('!')},up=!!weapons[e.id]?.upgrade;
      return `<li class="${e.packed?'packed':''}"><b>${k+1}</b><i class="gg-thumb" data-gt="${esc(e.id)}"></i><span>${esc(ggName(e))}<small>${esc(weaponClass(weapons[e.id]))}</small></span>`
        +`<button type="button" data-k="${k}" data-a="pk" class="${e.packed?'on':''}"${up?'':' disabled title="No Pack-a-Punch version"'}>PAP</button><button type="button" data-k="${k}" data-a="up" title="Move up"${k?'':' disabled'}>&uarr;</button><button type="button" data-k="${k}" data-a="dn" title="Move down"${k<pack.list.length-1?'':' disabled'}>&darr;</button><button type="button" data-k="${k}" data-a="rm" title="Remove">&times;</button></li>`;}).join('')||'<p class="gg-empty">Click guns on the right to add them, in the order you want to climb.</p>';
    ggThumbs($('gg-list'));
    for(const b of $('gg-list').querySelectorAll('[data-a]'))b.onclick=()=>{const k=+b.dataset.k,l=pack.list;
      if(b.dataset.a==='rm')l.splice(k,1);else if(b.dataset.a==='pk')l[k]=l[k].endsWith('!')?l[k].slice(0,-1):l[k]+'!';
      else{const j=b.dataset.a==='up'?k-1:k+1;[l[k],l[j]]=[l[j],l[k]];}
      save();list();grid();$('gg-list').querySelector(`[data-k="${b.dataset.a==='up'?k-1:b.dataset.a==='dn'?k+1:k}"][data-a="${b.dataset.a}"]`)?.focus();};
  }
  function grid(){
    const all=ggSort(weaponList().filter(w=>!weapons[w.id].meleeSlot&&weaponClass(weapons[w.id])!=='Death Machine'&&(filter==='all'||gameOf(w.id)?.id===filter)).map(w=>w.id)),n=id=>pack.list.filter(s=>s.replace(/!$/,'')===id).length;
    $('gg-grid').innerHTML=all.map(id=>{const w=cfgW(id),ok=ggUsable(w);
      return `<button type="button" class="gg-gun${n(id)?' in':''}" data-add="${esc(id)}"${ok?'':` disabled title="${esc(lockHint(w))}"`}><i class="gg-thumb" data-gt="${esc(id)}"></i><span>${esc(weapons[id].name)}</span>${ok?n(id)?`<em>&times;${n(id)}</em>`:'':`<em class="lk">${esc(lockLabel(w))}</em>`}</button>`;}).join('');
    ggThumbs($('gg-grid'));
    for(const b of $('gg-grid').querySelectorAll('[data-add]'))b.onclick=()=>{if(pack.list.length>=GG_MAX){toast(`A pack holds up to ${GG_MAX} guns`);return;}pack.list.push(b.dataset.add);save();list();grid();$('gg-grid').querySelector(`[data-add="${b.dataset.add}"]`)?.focus();};
  }
  for(const b of wrap.querySelectorAll('#gg-filter [data-f]'))b.onclick=()=>{filter=b.dataset.f;for(const x of wrap.querySelectorAll('#gg-filter button'))x.classList.toggle('active',x===b);grid();};
  wrap.querySelector('[data-x="back"]').onclick=closePackEditor;
  wrap.querySelector('[data-x="sort"]').onclick=()=>{pack.list=pack.list.map((s,k)=>({s,k})).sort((a,b)=>ggRank(a.s.replace(/!$/,''))-ggRank(b.s.replace(/!$/,''))||a.k-b.k).map(x=>x.s);save();list();};
  wrap.querySelector('[data-x="shuffle"]').onclick=()=>{const l=pack.list;for(let k=l.length-1;k>0;k--){const j=Math.floor(Math.random()*(k+1));[l[k],l[j]]=[l[j],l[k]];}save();list();};
  wrap.querySelector('[data-x="packall"]').onclick=()=>{const all=pack.list.every(s=>s.endsWith('!')||!weapons[s]?.upgrade);pack.list=pack.list.map(s=>{const id=s.replace(/!$/,'');return !all&&weapons[id]?.upgrade?id+'!':id;});save();list();};
  wrap.querySelector('[data-x="clear"]').onclick=()=>{if(!pack.list.length||confirm('Remove every gun from this pack?')){pack.list=[];save();list();grid();}};
  $('gg-name').oninput=e=>{pack.name=e.target.value.slice(0,20);save();};
  list();grid();wrap.querySelector('button')?.focus();
}
// ---- Shelter kit (2026-12-12): up to 6 of your guns the shelter's Weapon Mounts can sell; yours alone, so a party
// guest edits it too (game-options.js readKit, mods/shelter/fixtures.js). Never wonder weapons; the first pistol is the start gun.
const kitUsable=w=>ggUsable(w)&&rarityOf(config,w.id)!=='wonder'&&unlocks(config,unlockLvl(profile),weapons).weapons.includes(w.id);   // owned: level, packs and the Pass count here (Gun Game ignores levels)
const kitNow=()=>readKit().filter(id=>weapons[id]&&kitUsable(cfgW(id)));
function kitRow(){
  const k=kitNow(),start=k.find(id=>weaponClass(weapons[id])==='Pistol');
  return `<div class="opt-row gg-row kit-row"><span class="opt-name">Your kit <small>${k.length} / ${SH_KIT_MAX}</small></span><div class="gg-strip">`
    +(k.length?k.map((id,i)=>`<span class="gg-step${id===start?' packed':''}" title="${esc(weapons[id].name)}"><i class="gg-thumb" data-gt="${esc(id)}"></i><b>${i+1}</b>${id===start?'<em>START</em>':''}<small>${esc(weapons[id].name)}</small></span>`).join('')
      :`<p class="gg-empty">No kit yet: your Weapon Mounts sell guns from your Mystery Box list</p>`)
    +`</div><div class="opt-chips"><button type="button" class="opt-preset" data-kit>EDIT KIT</button></div></div>`;
}
function openKitEditor(){
  let list=kitNow(),filter='all';
  const wrap=document.createElement('div');wrap.className='gg-edit';wrap.id='gg-edit';
  wrap.innerHTML=`<header class="tab-head"><button type="button" class="mp-back" data-x="back">&larr; DONE</button><span class="eyebrow">SHELTER KIT</span><span class="kit-note">The guns your Weapon Mounts can sell · your first pistol is the gun you start with</span></header>
    <div class="gg-cols"><section class="gg-lad"><h4>KIT <b id="gg-n"></b></h4><div class="gg-tools"><button type="button" data-x="loadout">FROM LOADOUT</button><button type="button" data-x="clear">CLEAR</button></div><ol id="gg-list"></ol></section>
    <section class="gg-cat"><div class="chips" id="gg-filter">${[['all','ALL'],...GG_PACKS.filter(p=>p[0]!=='mix').map(([k,l])=>[k,l.toUpperCase()])].map(([k,l])=>`<button type="button" data-f="${k}" class="${k==='all'?'active':''}">${esc(l)}</button>`).join('')}</div><div id="gg-grid"></div></section></div>`;
  $('tab-play').append(wrap);ggEdit=wrap;
  const save=()=>{saveKit(list);list=kitNow();};
  function draw(){
    const start=list.find(id=>weaponClass(weapons[id])==='Pistol');
    $('gg-n').textContent=`${list.length} / ${SH_KIT_MAX}`;
    $('gg-list').innerHTML=list.map((id,k)=>`<li class="${id===start?'packed':''}"><b>${k+1}</b><i class="gg-thumb" data-gt="${esc(id)}"></i><span>${esc(weapons[id].name)}<small>${esc(weaponClass(weapons[id]))}${id===start?' · START':''} · ${esc(rarityOf(config,id))}</small></span>`
      +`<button type="button" data-k="${k}" data-a="up" title="Move up"${k?'':' disabled'}>&uarr;</button><button type="button" data-k="${k}" data-a="dn" title="Move down"${k<list.length-1?'':' disabled'}>&darr;</button><button type="button" data-k="${k}" data-a="rm" title="Remove">&times;</button></li>`).join('')
      ||'<p class="gg-empty">Pick up to 6 guns on the right</p>';
    ggThumbs($('gg-list'));
    for(const b of $('gg-list').querySelectorAll('[data-a]'))b.onclick=()=>{const k=+b.dataset.k;
      if(b.dataset.a==='rm')list.splice(k,1);else{const j=b.dataset.a==='up'?k-1:k+1;[list[k],list[j]]=[list[j],list[k]];}
      save();draw();};
    const all=ggSort(weaponList().filter(w=>!weapons[w.id].meleeSlot&&rarityOf(config,w.id)!=='wonder'&&weaponClass(weapons[w.id])!=='Death Machine'&&(filter==='all'||gameOf(w.id)?.id===filter)).map(w=>w.id));
    $('gg-grid').innerHTML=all.map(id=>{const w=cfgW(id),ok=kitUsable(w),inn=list.includes(id);
      return `<button type="button" class="gg-gun${inn?' in':''}" data-add="${esc(id)}"${ok?'':` disabled title="${esc(lockHint(w))}"`}><i class="gg-thumb" data-gt="${esc(id)}"></i><span>${esc(weapons[id].name)}</span>${ok?inn?'<em>&check;</em>':'':`<em class="lk">${esc(lockLabel(w))}</em>`}</button>`;}).join('');
    ggThumbs($('gg-grid'));
    for(const b of $('gg-grid').querySelectorAll('[data-add]'))b.onclick=()=>{const id=b.dataset.add;
      if(list.includes(id))list=list.filter(x=>x!==id);else if(list.length>=SH_KIT_MAX){toast(`A kit holds up to ${SH_KIT_MAX} guns`);return;}else list.push(id);
      save();draw();$('gg-grid').querySelector(`[data-add="${id}"]`)?.focus();};
  }
  for(const b of wrap.querySelectorAll('#gg-filter [data-f]'))b.onclick=()=>{filter=b.dataset.f;for(const x of wrap.querySelectorAll('#gg-filter button'))x.classList.toggle('active',x===b);draw();};
  wrap.querySelector('[data-x="back"]').onclick=closePackEditor;
  wrap.querySelector('[data-x="loadout"]').onclick=()=>{const l=profile.loadout??{};for(const id of [l.primary,l.secondary])if(id&&weapons[id]&&kitUsable(cfgW(id))&&!list.includes(id)&&list.length<SH_KIT_MAX)list.push(id);save();draw();};
  wrap.querySelector('[data-x="clear"]').onclick=()=>{list=[];save();draw();};
  draw();wrap.querySelector('button')?.focus();
}
function closePackEditor(){if(!ggEdit)return false;ggEdit.remove();ggEdit=null;renderOpts();return true;}
function renderOpts(){
  const el=$('opts-body');if(!el)return;const o=curOpts(),lock=optsLocked(),r=rewards(o);
  const rows=OPTIONS.filter(x=>shown(x,o)&&!(x.id==='ggLen'&&GG_CUSTOM.includes(o.pack))).sort((a,b)=>(b.only?1:0)-(a.only?1:0));   // Gun Game's rows first, its pack and ladder above them
  el.innerHTML=rows.map((x,i)=>`${x.group!==rows[i-1]?.group?`<h4 class="opt-group">${esc(x.group)}</h4>${x.group==='Power-ups'?dropsRow(o,lock):x.group==='Gun Game'?ggRows(o,lock):x.group==='Shelter'?kitRow():''}`:''}<div class="opt-row"><span class="opt-name">${esc(x.name)}</span><div class="opt-chips">${x.choices.map(([v,label,tip])=>`<button type="button" class="${o[x.id]===v?'on':''}" data-o="${x.id}" data-v="${esc(String(v))}" title="${esc(tip)}"${lock?' disabled':''}>${esc(label)}</button>`).join('')}</div></div>`).join('')
    +`<h4 class="opt-group">Mutators</h4><div class="opt-row"><span class="opt-name">Any number</span><div class="opt-chips">${MUTATORS.map(([id,label,tip])=>`<button type="button" class="${o.mut.includes(id)?'on':''}" data-m="${id}" title="${esc(tip)}"${lock?' disabled':''}>${esc(label)}</button>`).join('')}</div></div>`;
  const tip=OPTIONS.map(x=>shown(x,o)&&o[x.id]!==x.def&&x.choices.find(([v])=>v===o[x.id])?.[2]).filter(Boolean).concat(o.drops.length?o.drops.filter(id=>!STD_DROPS.includes(id)).map(id=>POWERUPS.find(p=>p[0]===id)[2]):['Zombies drop no power-ups'],o.mut.map(id=>MUTATORS.find(m=>m[0]===id)[2]));
  $('opts-foot').innerHTML=`${lock?'<b>Set by the party leader.</b> ':''}${r.custom?'<span class="opt-custom">CUSTOM GAME</span> ':''}${esc(r.notes.join(' · ')||'Standard rewards')}${tip.length?`<small>${esc(tip.join(' · '))}</small>`:''}`;
  for(const b of el.querySelectorAll('[data-o]'))b.onclick=()=>{const x=OPTIONS.find(x=>x.id===b.dataset.o),v=x.choices.find(([v])=>String(v)===b.dataset.v)[0];setOpts({...curOpts(),[x.id]:v});};
  for(const b of el.querySelectorAll('[data-pu]'))b.onclick=()=>{const o=curOpts(),id=b.dataset.pu;setOpts({...o,drops:o.drops.includes(id)?o.drops.filter(x=>x!==id):[...o.drops,id]});};
  for(const b of el.querySelectorAll('[data-pp]'))b.onclick=()=>setOpts({...curOpts(),drops:b.dataset.pp==='off'?[]:b.dataset.pp==='all'?GOOD_DROPS.slice():STD_DROPS.slice()});
  for(const b of el.querySelectorAll('[data-ggp]'))b.onclick=()=>{const k=b.dataset.ggp,c=GG_CUSTOM.indexOf(k);setOpts({...curOpts(),pack:k});if(c>=0&&!ggPacks()[c].list.length)openPackEditor(c);};
  for(const b of el.querySelectorAll('[data-gge]'))b.onclick=()=>openPackEditor(+b.dataset.gge);
  for(const b of el.querySelectorAll('[data-kit]'))b.onclick=openKitEditor;
  ggThumbs(el);
  for(const b of el.querySelectorAll('[data-m]'))b.onclick=()=>{const o=curOpts(),id=b.dataset.m;const off=EXCLUSIVE.flatMap(p=>p.includes(id)?p.filter(x=>x!==id):[]);setOpts({...o,mut:o.mut.includes(id)?o.mut.filter(x=>x!==id):[...o.mut.filter(x=>!off.includes(x)),id]});};
}
function setOpts(o){if(optsLocked())return;o=withLadder(o);store.set('kino.menu.opts',encodeOpts(o));if(isLeader())partyOpts(encodeOpts(o));renderOpts();renderStart();}
// ---- Mode menu (2026-12-12): the mode is picked on its own full screen of cards, each telling the basics (MODE_INFO) ----
function modeIcon(k){const I={   // hoisted: renderStart may run before this part of the module
  survival:'<path d="M10 14v36M20 14v36M30 14v36M40 14v36M4 42 46 20" stroke-width="5"/>',   // the round tally
  shelter:'<path d="M8 30 32 10l24 20M14 26v26h36V26" stroke-width="4"/><circle cx="32" cy="40" r="6" stroke-width="4"/>',   // a shelter round the Core
  gungame:'<path d="M10 54h12V42h12V30h12V18h10" stroke-width="5"/><path d="M48 10l8 8-8 8" stroke-width="4"/>',   // the ladder
};
  return `<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-linecap="square">${I[k]??''}</svg>`;}
function renderModes(){
  const o=curOpts(),lock=optsLocked();
  $('mode-cards').innerHTML=MODES.map(([k,label,tip])=>{const I=MODE_INFO[k]??{basics:[tip],notes:[]},on=o.mode===k;
    return `<button type="button" class="mode-card${on?' on':''}" data-mode="${k}"${lock&&!on?' disabled':''}><span class="mc-icon">${modeIcon(k)}</span><span class="mc-name">${esc(label)}</span><span class="mc-tag">${esc(I.tag??tip)}</span>`
      +`<span class="mc-h">THE BASICS</span><ul>${I.basics.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`
      +(I.goal?`<span class="mc-h">TO WIN</span><p class="mc-goal">${esc(I.goal)}</p>`:'')
      +`<span class="mc-notes">${(I.notes??[]).map(x=>`<small>${esc(x)}</small>`).join('')}</span><b class="mc-pick">${on?'SELECTED':lock?'':'PLAY '+esc(label.toUpperCase())}</b></button>`;}).join('');
  $('mode-foot').innerHTML=lock?'The party leader picks the mode.':'Only Survival sets best-round records. Each mode\'s own settings are in <b>Game Options</b>.';
  for(const b of $('mode-cards').querySelectorAll('[data-mode]'))b.onclick=()=>{if(optsLocked())return closeModes();if(curOpts().mode!==b.dataset.mode)setOpts({...curOpts(),mode:b.dataset.mode});closeModes();};
}
function openModes(){$('mode-panel').hidden=false;camp?.setActive(false);renderModes();($('mode-cards').querySelector('.mode-card.on')??$('mode-cards').querySelector('button'))?.focus();}
function closeModes(){if($('mode-panel').hidden)return false;$('mode-panel').hidden=true;camp?.setActive($('tab-play').classList.contains('active'));$('play-modeb').focus();return true;}
$('play-modeb').addEventListener('click',openModes);
$('mode-back').addEventListener('click',closeModes);
function openOpts(){$('opts-panel').hidden=false;camp?.setActive(false);renderOpts();$('opts-panel').querySelector('button:not([disabled])')?.focus();}
function closeOpts(){if($('opts-panel').hidden)return false;$('opts-panel').hidden=true;camp?.setActive($('tab-play').classList.contains('active'));$('play-start').focus();return true;}
$('opts-done').addEventListener('click',closeOpts);
$('opts-reset').addEventListener('click',()=>setOpts(defaults()));

// ---- Weapon thumbnails ---------------------------------------------------------
// One offscreen renderer draws each weapon's world model once; results are cached.
const thumbs=new Map(),thumbWaiters=new Map();
const thumbRenderer=new THREE.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true});
thumbRenderer.setSize(320,150);thumbRenderer.outputColorSpace=THREE.SRGBColorSpace;thumbRenderer.toneMapping=THREE.ACESFilmicToneMapping;thumbRenderer.toneMappingExposure=1.5;
const thumbScene=new THREE.Scene();thumbScene.add(new THREE.AmbientLight(0xffffff,1.6));
const tk=new THREE.DirectionalLight(0xfff1dc,2.4);tk.position.set(.3,1,1.4);thumbScene.add(tk);const tr=new THREE.DirectionalLight(0xa9c0d8,1.2);tr.position.set(-1,.4,-.6);thumbScene.add(tr);
const thumbCamera=new THREE.PerspectiveCamera(22,320/150,.1,5000);
let thumbQueue=Promise.resolve();
function thumb(id){
  if(thumbs.has(id))return Promise.resolve(thumbs.get(id));
  if(!thumbWaiters.has(id))thumbWaiters.set(id,thumbQueue=thumbQueue.then(async()=>{
    // melees: melee_<key> (the Grave Bell is a weapon def; the knife only has its catalog entry's worldModel, mods/melee)
    // model:<url>: any glb by itself (the Pass tab's weapon charms)
    const me=id.startsWith('melee_')?meleeCatalog?.melees[id.slice(6)]:null,def=id.startsWith('model:')?{worldModel:id.slice(6)}:weapons[id]??data.equipment?.[id]??me;let url='';
    try{
      const model=await loadModel(me?.thumbModel??def?.worldModel);   // thumbModel (melee.json): the knife's world model is a Bowie, its own is the viewmodel knife
      if(model){
        await poseIdle(model,def);
        for(const tag of def.hideTags??[]){const bone=model.getObjectByName(tag);if(bone)bone.scale.setScalar(1e-6);}
        if(def.glow)tickGlow(applyGlow(model,def.glow,{depthTest:true}),1);   // BO3 mod guns' lights, as in game
        // framed from the gun's own box turned with the pivot: every corner must fit the view, the near ones included
        // (a long barrel turned toward the camera was cut off when only the box's middle was fitted)
        const pivot=new THREE.Group();pivot.add(model);thumbScene.add(pivot);pivot.updateMatrixWorld(true);
        let box=new THREE.Box3().setFromObject(pivot),sz=box.getSize(new THREE.Vector3());
        const upright=me&&(def.thumbRoll??me.thumbRoll)==null&&sz.y>Math.max(sz.x,sz.z)*1.5;   // an upright melee (BO7's katana, mace, chainsaw) is laid on its side, as hud-bo7 does
        if(upright&&sz.x<sz.z){model.rotation.y+=Math.PI/2;pivot.updateMatrixWorld(true);box=new THREE.Box3().setFromObject(pivot);}   // ... flat side to the camera (the Flatline showed its tape, not its grip)
        const center=box.getCenter(new THREE.Vector3());
        pivot.rotation.set(.12,-.35,upright?-Math.PI/2:THREE.MathUtils.degToRad(def.thumbRoll??me?.thumbRoll??0));center.applyEuler(pivot.rotation);pivot.position.sub(center);pivot.updateMatrixWorld(true);   // thumbRoll (melee.json): a tall melee lies along the frame
        const tv=Math.tan(THREE.MathUtils.degToRad(thumbCamera.fov/2)),th=tv*thumbCamera.aspect,c=new THREE.Vector3();let dist=0;
        for(let i=0;i<8;i++){c.set(i&1?box.max.x:box.min.x,i&2?box.max.y:box.min.y,i&4?box.max.z:box.min.z).applyMatrix4(pivot.matrixWorld);dist=Math.max(dist,c.z+Math.abs(c.x)/th,c.z+Math.abs(c.y)/tv);}
        thumbCamera.position.set(0,0,dist*1.04);thumbCamera.lookAt(0,0,0);
        thumbRenderer.render(thumbScene,thumbCamera);url=thumbRenderer.domElement.toDataURL('image/png');pivot.removeFromParent();
      }
    }catch(error){console.warn('thumbnail',id,error);}
    thumbs.set(id,url);return url;
  }));
  return thumbWaiters.get(id);
}
// each weapon picture carries the logo of the game the gun comes from (mods/weapon-levels/games.json)
let gameOf=()=>null;
function gameLogo(el,id){el.querySelector(':scope>.game-logo')?.remove();const g=gameOf(id);if(g)el.insertAdjacentHTML('beforeend',`<i class="game-logo game-${g.id}" title="${esc(g.name)}" style="background-image:url(${g.url})"></i>`);}
function fillThumb(el,id){gameLogo(el,id);if(!id){el.style.backgroundImage='';return;}thumb(id).then(url=>{if(el.dataset.weapon===id&&url)el.style.backgroundImage=`url(${url})`;});el.dataset.weapon=id;}

// ---- Loadout ----------------------------------------------------------------------
let gunsmith=null,camoCats=null;
loadCamos(new URL('mods/weapon-levels/',document.baseURI)).then(c=>{camoCats=c;renderLoadout();}).catch(()=>{});
loadGames(baseIds).then(f=>{gameOf=f;renderLoadout();renderStart();if(!$('opts-panel').hidden)renderOpts();}).catch(()=>{});   // Gun Game's preset packs are by game
// Weapon classes, Black Ops style: the picker shows one class at a time.
const classOf=id=>classOfIn(weapons,id);
const activeClass={};
// Levelling up opens guns in the Gunsmith (a kit gun's `gunsmith` level, else its unlock level).
const smithOpen=id=>unlockLvl(profile)>=gunsmithLevel(config,id);
const gunSoon=d=>(!!d?.unlock&&!ownsItem(d.unlock))||passLocked(config.weapons.find(w=>w.id===d?.id))||!!d?.soon&&(()=>{try{return localStorage.getItem('kino.dev.soon')!=='1';}catch{return true;}})();   // a coming-soon gun (melon-weapons): no Gunsmith until it's out
const gunsmithHas=id=>gunsmith&&weapons[id]&&!gunSoon(weapons[id])&&(weapons[id].gunsmith===true||Object.keys(weapons[id].mounts??{}).length>0   // gunsmith:true = camos only (the Grimhawk)
  ||weapons[id].statAttachments?.length>0   // imported guns: mounted / stat-only attachments
  ||gunsmith.attachments.some(a=>a.tags.some(t=>(weapons[id].hideTags??[]).includes(t))));
// Opened from the loadout: the arrows go through every gun with attachments,
// loadout guns first, so box and wall guns can be set up before you find them
// (attachments are saved per gun and apply however you get it).
function openLoadoutGunsmith(id,onClose){
  const l=validLoadout(config,profile,weapons),own=[l.primary].filter(w=>w&&gunsmithHas(w)&&smithOpen(w));
  const ids=[...own,...Object.keys(weapons).filter(w=>!own.includes(w)&&!w.includes('upgraded')&&!weapons[w].meleeSlot&&gunsmithHas(w)&&smithOpen(w))];   // (melee weapons: their own Gunsmith, from the melee slot)
  openGunsmith({cat:gunsmith,weapons,profile,id,ids:ids.includes(id)?ids:[id],label:w=>w===l.primary?'STARTING PISTOL':noBox(cfgW(w))?'RELIC · FORGE UPGRADE':isRelic(cfgW(w))?'RELIC · BOX GUN':'BOX / WALL GUN',
    onChange:()=>save(),onClose:onClose??(()=>{focus={id,isWeapon:true};renderLoadout();})});
}
loadGunsmith(new URL('mods/weapon-levels/',document.baseURI)).then(c=>{gunsmith=c;{const st=loadProfile();if(migrateWeaponLevels(c,weapons,st)){saveProfile(st);profile.weaponXp=st.weaponXp;}}   // 30-level track: old saves keep their attachments
  const st=document.createElement('style');st.textContent=GUNSMITH_CSS;document.head.append(st);renderLoadout();}).catch(e=>console.warn('[gunsmith]',e));
// One starting slot, pistols only; the Mystery Box card edits what the box can give you.
const slots=[{key:'primary',label:'STARTING PISTOL'},{key:'melee',label:'MELEE'},{key:'box',label:'MYSTERY BOX'},{key:'bonus0',label:'BONUS 1'},{key:'bonus1',label:'BONUS 2'}];
let activeSlot='primary',focus=null,meleeCatalog=null;
const meleeArt=key=>{const m=meleeCatalog?.melees[key];return !!(m?.thumbModel??m?.worldModel??weapons['melee_'+key]?.worldModel);};   // BO7's melees (ownClips) have no model in melee.json: their picture is the rip's world model, on the melee_<key> def (mods/melee prepare)
fetchJson('mods/melee/melee.json').then(c=>{meleeCatalog=c;renderLoadout();}).catch(e=>console.warn('[melee]',e));
const weaponList=()=>config.weapons.filter(w=>weapons[w.id]).map(w=>({...w,level:unlockLevel(w)}));
// a weapon pack gun (progression.json pack): the lock names the pack, sold in the Shop's Weapon packs tab
const PACKS={aw:'Advanced Warfare Weapon Pack'},packOf=id=>{const w=config.weapons.find(x=>x.id===id);return packLocked(w)?w.pack:null;};
const pistolList=()=>weaponList().filter(w=>isPistol(weapons[w.id])&&!soonLocked(w)&&!passLocked(w));   // a coming-soon pistol isn't offered
const cfgW=id=>config.weapons.find(w=>w.id===id);
function slotState(key,u,l){
  if(key==='primary')return {value:l.primary};
  if(key==='box')return {value:''};
  if(key==='melee')return {value:l.melee};
  if(key==='tactical')return u.tacticalSlot?{value:l.tactical}:{locked:`Unlocks at level ${config.tacticalLevel}`};
  const i=+key.slice(5);return i<u.bonusSlots?{value:l.bonuses[i]??''}:{locked:`Unlocks at level ${config.secondBonusLevel}`};
}
function renderLoadout(){
  const u=unlocks(config,unlockLvl(profile),weapons),l=validLoadout(config,profile,weapons);
  if(slotState(activeSlot,u,l).locked)activeSlot='primary';
  $('slots').innerHTML='';
  for(const s of slots){
    const st=slotState(s.key,u,l),isTac=s.key==='tactical',isWeapon=!s.key.startsWith('bonus')&&!isTac,el=document.createElement('button');
    el.className='slot'+(s.key===activeSlot?' active':'')+(st.locked?' locked':'');
    if(s.key==='melee'){
      const m=meleeCatalog?.melees[st.value]&&!meleeSoon(meleeCatalog.melees[st.value])?meleeCatalog.melees[st.value]:meleeCatalog?.melees[meleeCatalog.default];   // a soon melee falls back (mods/melee)
      const mk=m===meleeCatalog?.melees[st.value]?st.value:meleeCatalog?.default,smith=meleeSmith(mk);
      el.innerHTML=`<span class="label">${s.label}</span><div class="thumb"></div><strong>${esc(m?.name??'')}</strong><small>${esc(m?.hint??'Tap melee to stab, hold it to draw')}</small>${smith?'<span class="slot-gs">GUNSMITH</span>':''}`;
      if(meleeArt(mk))fillThumb(el.querySelector('.thumb'),'melee_'+mk);
      el.addEventListener('click',e=>{if(smith&&e.target.closest('.slot-gs')){openMeleeGunsmith(mk);return;}activeSlot='melee';focus=null;renderLoadout();});$('slots').append(el);continue;
    }
    if(s.key==='box'){
      const items=boxItems(config,profile,data),on=items.filter(i=>i.on);
      const tiers=(config.rarities??[]).map(r=>[r,on.filter(i=>i.kind==='weapon'&&i.rarity===r.id).length]).filter(([,n])=>n).reverse();
      el.innerHTML=`<span class="label">${s.label}</span><strong>${on.filter(i=>i.kind==='weapon').length} weapons · ${on.filter(i=>i.kind!=='weapon').length} equipment</strong><div class="box-tiers">${tiers.map(([r,n])=>`<i style="--r:${r.color}" title="${esc(r.name)}">${n}</i>`).join('')}</div>`;
      el.addEventListener('click',()=>{activeSlot='box';focus=null;renderLoadout();});$('slots').append(el);continue;
    }
    const name=st.locked?'Locked':isWeapon?(st.value?weapons[st.value].name:'None'):isTac?(st.value?tacById[st.value].name:'None'):(st.value?bonusById[st.value].name:'None');
    const sub=st.locked??(isWeapon?'':isTac?(st.value?'':'No tactical'):st.value?bonusById[st.value].description:'No bonus equipped');
    const canMod=isWeapon&&!st.locked&&st.value&&gunsmith&&gunsmithHas(st.value)&&smithOpen(st.value);
    el.innerHTML=`<span class="label">${s.label}</span>${isWeapon||isTac&&st.value?'<div class="thumb"></div>':''}<strong>${esc(name)}</strong>${sub?`<small>${esc(sub)}</small>`:''}${canMod?'<span class="slot-gs">GUNSMITH  ›</span>':''}`;
    if(isWeapon||isTac&&st.value)fillThumb(el.querySelector('.thumb'),st.locked?'':st.value);
    el.addEventListener('click',e=>{if(st.locked){toast(st.locked);return;}if(e.target.closest('.slot-gs')){openLoadoutGunsmith(st.value);return;}activeSlot=s.key;focus=null;renderLoadout();});
    $('slots').append(el);
  }
  renderPicker(u,l);
  renderWeapons();
  renderGums();
}

// ---- Gobblegums pane: build the pack (mods/gobblegums/gums.js holds the rules) -----------------------------
let gumCfg=null,gumFocus=null;
loadGums(new URL('mods/gobblegums/',document.baseURI)).then(c=>{gumCfg=c;renderGums();}).catch(e=>console.warn('[gobblegums]',e));
function renderGums(){
  const grid=$('gum-grid');if(!grid||!gumCfg)return;
  const cfg=gumCfg,by=gumById(cfg),gp=loadGumProfile(),pack=activePack(cfg,unlockLvl(profile),gp.pack),inPack=new Set(pack.ids),tiers=packTiers(cfg,pack.ids);
  const setPack=ids=>{saveGumProfile({...loadGumProfile(),pack:ids});renderGums();};
  grid.innerHTML='';const openIds=new Set(unlockedGums(cfg,unlockLvl(profile)));   // pass gums only from the pass; soon ones not yet
  for(const r of [...cfg.rarities].reverse()){
    const gums=cfg.gums.filter(g=>g.rarity===r.id),t=tiers.find(t=>t.id===r.id);
    const head=document.createElement('div');head.className='gum-head';head.style.setProperty('--r',r.color);
    head.innerHTML=`<b>${esc(r.name.toUpperCase())}</b><small>${t.count} in pack${r.base!=null?` · next one needs ${t.next} lower-tier gums (pack has ${t.below})`:' · no requirement'}</small>`;
    grid.append(head);
    const row=document.createElement('div');row.className='picker-grid gum-row';grid.append(row);
    for(const g of gums){
      const open=openIds.has(g.id),on=inPack.has(g.id),el=document.createElement('button');   // pass gums: only from the Melon Pass
      el.className='opt gum-opt'+(on?' selected':'')+(open?'':' locked');el.style.setProperty('--r',r.color);
      el.innerHTML=`<div class="gum-ball"></div><strong>${esc(g.name)}</strong><small>${esc(g.type.toUpperCase())}</small>${open?`<span class="box-check">${on?'IN PACK':'OFF'}</span>`:`<span class="lock">${g.soon?'SOON':g.pass?'PASS':'LV '+g.level}</span>`}`;
      el.addEventListener('mouseenter',()=>{gumFocus=g.id;gumDetail(cfg,pack,tiers);});
      el.addEventListener('click',()=>{
        gumFocus=g.id;
        if(!open){toast(g.soon?'Coming soon: a reward in the next Melon Pass season':g.pass?'A Melon Pass reward: get it in the PASS tab':`Reach level ${g.level} to unlock`);return;}
        const why=on?canRemove(cfg,pack.ids,g.id):canAdd(cfg,pack.ids,g.id);if(why){toast(why);gumDetail(cfg,pack,tiers);return;}
        setPack(on?pack.ids.filter(x=>x!==g.id):[...pack.ids,g.id]);
      });
      row.append(el);
    }
  }
  gumDetail(cfg,pack,tiers);
}
function gumDetail(cfg,pack,tiers){
  const el=$('gum-detail'),by=gumById(cfg),g=by[gumFocus],r=g&&cfg.rarities.find(r=>r.id===g.rarity);
  el.innerHTML=`<span class="eyebrow">YOUR PACK</span><h2>${pack.ids.length} / ${cfg.packMin}+ gums</h2>
    ${pack.ok?`<p class="ok-line">Ready${pack.auto?' · automatic: every unlocked gum the ladder allows':''}</p>`:`<p class="gs-locked">${pack.problems.map(esc).join('<br>')}</p>`}
    <div class="gum-ladder">${tiers.map(t=>`<div style="--r:${t.color}"><b>${esc(t.name)}</b><span>${t.count}</span><small>${t.base!=null?(t.count?`need ${t.need} below · have ${t.below}`:'—'):'base tier'}</small></div>`).join('')}</div>
    <p class="muted">Not used up: the pack is the same every match. In a game you start with no gums: roll them at a terminal's GUMS app (${cfg.rollPrices.map(n=>n.toLocaleString()).join(' / ')} points, ${cfg.rollsPerRound} a round, a hand of ${cfg.handSize}). Rarer gums need more lower-tier gums in the pack, rising with each one.</p>
    <div class="wp-actions"><button data-auto ${pack.auto?'disabled':''}>${pack.auto?'AUTOMATIC PACK':'RESET TO AUTOMATIC'}</button></div>
    ${g?`<hr><span class="eyebrow" style="color:${r.color}">${esc(r.name.toUpperCase())} · ${esc(g.type.toUpperCase())}${g.duration?' · '+(g.duration>=60?Math.floor(g.duration/60)+':'+String(g.duration%60).padStart(2,'0'):g.duration+' s'):''}</span><h2>${esc(g.name)}</h2><p>${esc(g.desc)}</p><p class="muted">${g.soon?'Coming soon: a reward in the next Melon Pass season':g.pass?(passGums().includes(g.id)?'Unlocked (Melon Pass)':'A Melon Pass reward'):g.level<=profile.level?'Unlocked':'Unlocks at level '+g.level}</p>`:''}`;
  el.querySelector('[data-auto]').addEventListener('click',()=>{saveGumProfile({...loadGumProfile(),pack:null});renderGums();});
}
function renderPicker(u,l){
  const grid=$('picker-grid');grid.innerHTML='';
  if(activeSlot==='box'){renderBoxPicker(u);return;}
  if(activeSlot==='melee'){renderMeleePicker(l);return;}
  const isTac=activeSlot==='tactical',isWeapon=!activeSlot.startsWith('bonus')&&!isTac,current=slotState(activeSlot,u,l).value??'';
  $('picker-title').textContent={primary:'STARTING PISTOL',tactical:'TACTICAL',bonus0:'BONUS',bonus1:'SECOND BONUS'}[activeSlot];
  $('picker-hint').textContent=isWeapon?`${pistolList().filter(w=>u.weapons.includes(w.id)).length} / ${pistolList().length} unlocked · other guns come from the Mystery Box and walls`:isTac?`${u.tactical.length} / ${tacList().length} unlocked`:`${u.bonuses.length} / ${config.bonuses.length} unlocked`;
  let options=isWeapon?pistolList().map(w=>({id:w.id,level:w.level})):isTac?tacList().map(t=>({id:t.id,level:t.level})):config.bonuses.map(b=>({id:b.id,level:b.level}));
  $('picker-cats').hidden=true;   // one class now (pistols); the class tabs are used by the Mystery Box list
  if(activeSlot!=='primary')options.unshift({id:'',level:1});
  for(const o of options){
    const unlocked=!o.id||(isWeapon?u.weapons:isTac?u.tactical:u.bonuses).includes(o.id);
    const other=activeSlot.startsWith('bonus')?l.bonuses[activeSlot==='bonus0'?1:0]:'';
    const el=document.createElement('button');el.className='opt'+(isWeapon||isTac?'':' bonus')+(o.id===current?' selected':'')+(unlocked?'':' locked');
    if(isWeapon){const d=weapons[o.id];
      el.innerHTML=o.id?`<div class="thumb"></div><strong>${esc(d.name)}</strong><div class="badges">${weaponBadges(o.id)}</div>`:`<div class="thumb"></div><strong>None</strong><small>Start with one weapon</small>`;if(o.id)fillThumb(el.querySelector('.thumb'),o.id);}
    else if(isTac){el.innerHTML=o.id?`<div class="thumb"></div><strong>${esc(tacById[o.id].name)}</strong><small>${esc(tacById[o.id].description)}</small>`:`<div class="thumb"></div><strong>None</strong><small>No tactical</small>`;if(o.id)fillThumb(el.querySelector('.thumb'),o.id);}
    else el.innerHTML=o.id?`<strong>${esc(bonusById[o.id].name)}</strong><small>${esc(bonusById[o.id].description)}</small>`:'<strong>None</strong><small>No bonus</small>';
    if(!unlocked)el.insertAdjacentHTML('beforeend',isWeapon&&packOf(o.id)?`<span class="lock">${esc(packOf(o.id).toUpperCase())} PACK</span>`:`<span class="lock">LV ${o.level}</span>`);
    el.addEventListener('mouseenter',()=>isTac?renderTactical(o.id,unlocked):renderDetail(o.id,isWeapon,unlocked,o.level));
    // hovering previews; leaving goes back to the weapon actually in the slot (with its Gunsmith)
    el.addEventListener('mouseleave',()=>{const now=slotState(activeSlot,unlocks(config,unlockLvl(profile),weapons),validLoadout(config,profile,weapons)).value??'';isTac?renderTactical(now,true):renderDetail(now,isWeapon,true,1);});
    el.addEventListener('click',()=>{
      if(!unlocked){toast(isWeapon&&packOf(o.id)?`In the ${PACKS[packOf(o.id)]??'weapon pack'}: buy it in the Shop`:`Reach level ${o.level} to unlock`);return;}
      if(o.id&&o.id===other){toast('Already in your other slot');return;}
      const lo=profile.loadout;
      if(activeSlot==='primary'){lo.primary=o.id;lo.secondary='';}else if(isTac)lo.tactical=o.id;
      else{const b=[...l.bonuses];b[activeSlot==='bonus0'?0:1]=o.id;lo.bonuses=b.filter(Boolean);}
      focus={id:o.id,isWeapon};save();renderLoadout();
    });
    grid.append(el);
  }
  if(isTac)renderTactical(current,true);else renderDetail(current,isWeapon,true,1);
}
// Tacticals (box list only since 2026-10-28): Monkey Bombs, Gersh Device, QED (the latter two from the moon-equipment mod)
const tacById=Object.fromEntries((config.tactical??[]).map(t=>[t.id,t]));
const tacList=()=>(config.tactical??[]).filter(t=>data.equipment?.[t.id]);
function renderTactical(id,unlocked){
  const el=$('detail');
  if(!id){el.innerHTML='<h2>None</h2><p class="muted">Start without a tactical. You can still buy or find one in game.</p>';return;}
  const t=tacById[id];el.innerHTML=`<div class="thumb"></div><span class="eyebrow">TACTICAL</span><h2>${esc(t.name)}</h2><p>${esc(t.description)}</p><p>Mystery Box only · 3 per pickup · X to throw · Max Ammo refills them</p><p class="muted">${t.unlock?'A Melon Pass reward':'Unlocks at level '+t.level}${unlocked?'':' · locked'}</p>`;
  fillThumb(el.querySelector('.thumb'),id);
}
// what a locked Mystery Box entry says: shop packs and pass rewards have no level
const lockLabel=w=>soonLocked(w)?'COMING SOON':relicLocked(w)?'RELIC':passLocked(w)?'MELON PASS':packLocked(w)?w.pack.toUpperCase()+' PACK':'LV '+w.level;
const lockHint=w=>soonLocked(w)?'Coming soon':relicLocked(w)?'Relic · '+w.relic:passLocked(w)?'A Melon Pass reward: get it in the PASS tab':packLocked(w)?`In the ${PACKS[w.pack]??'weapon pack'}: buy it in the Shop`:`Reach level ${w.level} to unlock`;
const rarityLine=id=>{const r=rarityById[rarityOf(config,id)];return r?`<b class="rar-text" style="--r:${r.color}">${esc(r.name)}</b> · `:'';};

// ---- Mystery Box list -------------------------------------------------------------------
// Tabs are the rarity tiers (Wonder Weapon at the top, in its own tier), then
// tacticals and lethals. No tier has a cap; each weapon tier needs `box.minPerTier`
// weapons switched on. Locked items show with their unlock level.
const lethalById=Object.fromEntries((config.lethal??[]).map(t=>[t.id,t]));
let boxTab=null;
function boxTabs(){
  const tiers=[...(config.rarities??[])].reverse().map(r=>({key:r.id,label:r.name.toUpperCase(),color:r.color,kind:'weapon',all:weaponList().filter(w=>rarityOf(config,w.id)===r.id&&!noBox(w))}));   // forge-only upgrades (element bows) never show here
  return [...tiers,{key:'tactical',label:'TACTICALS',kind:'tactical',all:tacList()},{key:'lethal',label:'LETHALS',kind:'lethal',all:(config.lethal??[]).filter(t=>data.equipment?.[t.id])}].filter(t=>t.all.length);
}
// The melee slot: every entry in melee.json is a choice; the mod reads profile.loadout.melee at the start of a match
// soon (melee.json): not out yet (a coming battlepass): shown locked; localStorage['kino.dev.soon']='1' lifts it, as for the classes
const meleeSoon=m=>(!!m?.unlock&&!ownsItem(m.unlock))||!!m?.soon&&(()=>{try{return localStorage.getItem('kino.dev.soon')!=='1';}catch{return true;}})();   // unlock: a Melon Pass item (the Grave Bell)
// A melee with a model of its own (the Grave Bell) is a weapon in data.weapons (melee_<key>, mods/melee prepare): levels, attachments
// and camos like a gun, its Gunsmith opened from the melee slot and the picker
const meleeSmith=key=>{const w='melee_'+key;return !!key&&!!weapons[w]?.meleeSlot&&!meleeSoon(meleeCatalog?.melees[key])&&gunsmithHas(w)&&smithOpen(w);};
function openMeleeGunsmith(key){const w='melee_'+key;
  openGunsmith({cat:gunsmith,weapons,profile,id:w,ids:[w],label:()=>'MELEE',onChange:()=>save(),onClose:()=>renderLoadout()});}
function renderMeleePicker(l){
  const grid=$('picker-grid'),list=Object.entries(meleeCatalog?.melees??{});
  $('picker-title').textContent='MELEE';$('picker-hint').textContent=`${list.length} melee weapon${list.length===1?'':'s'} · upgrades on its own at Pack-a-Punch and through melee kills`;$('picker-cats').hidden=true;
  for(const [id,m] of list){
    const el=document.createElement('button'),locked=meleeSoon(m);el.className='opt'+(id===l.melee&&!locked?' selected':'')+(locked?' locked':'');
    const smith=!locked&&meleeSmith(id);
    el.innerHTML=`<div class="thumb"></div><strong>${esc(m.name)}</strong><small>${locked?`<b style="letter-spacing:1px">${m.unlock?'MELON PASS':'COMING SOON'}</b> · `:''}${esc(m.description)}</small>${smith?'<span class="slot-gs">GUNSMITH</span>':''}`;
    if(meleeArt(id))fillThumb(el.querySelector('.thumb'),'melee_'+id);
    if(locked){el.disabled=true;el.style.cssText='border-style:dashed;opacity:.55;cursor:not-allowed';el.title='Coming soon';}
    else el.addEventListener('click',e=>{if(smith&&e.target.closest('.slot-gs')){openMeleeGunsmith(id);return;}profile.loadout.melee=id;save();renderLoadout();});
    grid.append(el);
  }
  // the chosen melee's detail: a weapon melee shows its level, Gunsmith and prestige panel
  const sel=meleeCatalog?.melees[l.melee]&&!meleeSoon(meleeCatalog.melees[l.melee])?l.melee:meleeCatalog?.default,m=meleeCatalog?.melees[sel],mw='melee_'+sel,md=weapons[mw]?.meleeSlot?weapons[mw]:null,det=$('detail');
  if(det&&m){det.innerHTML=`<div class="thumb"></div><span class="eyebrow">MELEE</span><h2>${esc(m.name)}</h2><p>${esc(m.description??'')}</p>`+(md?`<p>Pack-a-Punch: <b>${esc(m.upgradeName??'')}</b> · tiers I to III</p><div class="gunsmith-slot"></div><div data-prestige-host="${mw}">${prestigeSlot(mw)}</div>`:'');
    if(m.worldModel)fillThumb(det.querySelector('.thumb'),mw);
    if(md&&meleeSmith(sel))renderGunsmith(det.querySelector('.gunsmith-slot'),{cat:gunsmith,def:md,id:mw,profile,onOpen:()=>openMeleeGunsmith(sel)});}
}
function renderBoxPicker(u){
  const grid=$('picker-grid'),items=boxItems(config,profile,data),byId=Object.fromEntries(items.map(i=>[i.id,i]));
  const tabs=boxTabs();if(!tabs.some(t=>t.key===boxTab))boxTab=tabs[0]?.key;const tab=tabs.find(t=>t.key===boxTab);
  // the tier minimums: topped-up (forced) items are written to the profile on the first change, so they stay put
  const min=tab?.kind==='weapon'?boxMin(config,items,tab.key):0,onTier=tab?tab.all.filter(w=>byId[w.id]?.on).length:0;
  const keep=()=>{for(const i of items)if(i.forced)setBoxItem(profile,data,i.id,true);};
  const tierName=rarityById[tab?.key]?.name??'',need=tab?.key==='wonder'?`at least ${min} Wonder Weapon${min===1?'':'s'}`:`at least ${min} ${tierName} gun${min===1?'':'s'}`;
  $('picker-title').textContent='MYSTERY BOX';
  $('picker-hint').textContent=`${items.filter(i=>i.on).length} items on · no limit per tier${min?' · this tier needs '+min:''}`;
  const cats=$('picker-cats');cats.innerHTML='';cats.hidden=false;
  for(const t of tabs){const on=t.all.filter(w=>byId[w.id]?.on).length;
    const b=document.createElement('button');b.className='cat'+(t.key===boxTab?' on':'');if(t.color)b.style.setProperty('--r',t.color);
    b.innerHTML=`${t.color?'<i class="dot"></i>':''}${t.label}<small>${on}/${t.all.length}</small>`;
    b.addEventListener('click',()=>{boxTab=t.key;renderLoadout();});cats.append(b);}
  if(!tab)return;
  // switch the whole tab on or off
  const open=tab.all.filter(w=>byId[w.id]),bar=document.createElement('div');bar.className='box-bar';
  bar.innerHTML='<button data-on="1">ALL ON</button><button data-on="">ALL OFF</button>';
  bar.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;const on=!!b.dataset.on;
    keep();let left=onTier,blocked=false;
    for(const w of open){if(byId[w.id].on===on)continue;if(!on&&left<=min){blocked=true;continue;}if(!on)left--;setBoxItem(profile,data,w.id,on);}
    if(blocked)toast(`The box needs ${need}`);
    save();renderLoadout();});
  grid.append(bar);
  for(const w of tab.all){
    const it=byId[w.id],unlocked=!!it,el=document.createElement('button'),r=rarityById[rarityOf(config,w.id)];
    el.className='opt box-opt'+(it?.on?' selected':'')+(unlocked?'':' locked');if(r)el.style.setProperty('--r',r.color);
    const name=tab.kind==='weapon'?weapons[w.id].name:(tab.kind==='tactical'?tacById:lethalById)[w.id].name;
    el.innerHTML=`<div class="thumb"></div><strong>${esc(name)}</strong><div class="badges">${tab.kind==='weapon'&&unlocked?weaponBadges(w.id):`<span class="b rar" style="--r:${r?.color}">${esc((r?.name??'').toUpperCase())}</span>`}</div>${unlocked?`<span class="box-check">${it.on?'IN BOX':'OFF'}</span>`:''}`;
    fillThumb(el.querySelector('.thumb'),w.id);
    if(!unlocked)el.insertAdjacentHTML('beforeend',`<span class="lock">${esc(lockLabel(w))}</span>`);
    el.addEventListener('mouseenter',()=>tab.kind==='weapon'?renderDetail(w.id,true,unlocked,w.level):tab.kind==='tactical'?renderTactical(w.id,unlocked):renderLethal(w.id));
    el.addEventListener('click',()=>{
      if(!unlocked){toast(lockHint(w));return;}
      if(it.on&&onTier<=min){toast(`The box needs ${need}`);return;}
      keep();setBoxItem(profile,data,w.id,!it.on);focus={id:w.id,isWeapon:tab.kind==='weapon'};save();renderLoadout();
    });
    grid.append(el);
  }
  const f=focus?.id&&tab.all.some(w=>w.id===focus.id)?focus.id:null;
  const d=$('detail');
  if(f)tab.kind==='weapon'?renderDetail(f,true,!!byId[f],1):tab.kind==='tactical'?renderTactical(f,!!byId[f]):renderLethal(f);
  else d.innerHTML=`<span class="eyebrow">MYSTERY BOX</span><h2>Your box</h2><p>Pick which weapons, tacticals and lethals the Mystery Box can give you. Every unlocked item can go in, with no limit per tier.</p><p>Each tier needs a minimum: ${[...(config.rarities??[])].reverse().filter(r=>config.box?.minPerTier?.[r.id]).map(r=>`<b class="rar-text" style="--r:${r.color}">${config.box.minPerTier[r.id]} ${esc(r.name)}</b>`).join(' · ')} (or all you have unlocked, if fewer).</p><p>Rarer tiers come up a little less often: ${(config.rarities??[]).map(r=>`<b class="rar-text" style="--r:${r.color}">${esc(r.name)}</b>`).join(' · ')}.</p><p class="muted">Guns you already hold are skipped. If nothing on your list is left, the box rolls from the full pool.</p>`;
}
function renderLethal(id){
  const t=lethalById[id];$('detail').innerHTML=`<div class="thumb"></div><span class="eyebrow">LETHAL</span><h2>${esc(t.name)}</h2><p>${esc(t.description)}</p><p class="muted">${rarityLine(id)}From the Mystery Box</p>`;
  fillThumb($('detail').querySelector('.thumb'),id);
}

// weapon level and camo progress on a weapon card
function weaponBadges(id){
  const d=weapons[id],out=[],r=rarityById[rarityOf(config,id)];
  if(r)out.push(`<span class="b rar" style="--r:${r.color}">${esc(r.name.toUpperCase())}</span>`);
  if(gunsmith&&gunsmithHas(id)){const p=weaponProgress(profile,id),cap=maxLevel(gunsmith,d,id);out.push(`<span class="b lv">LV ${p.level}${p.level>=cap?' MAX':''}</span>`);}
  if(camoCats){const u=camoUnlocked(camoCats,profile,id,weapons),base=camoCats.camos.filter(c=>!c.shop&&!c.reward),n=base.filter(c=>u.has(c.id)).length;if(n)out.push(`<span class="b camo">CAMO ${n}/${base.length}</span>`);}
  const pt=weaponTier(loadPrestige(),id);if(pt)out.push(`<span class="b pr">${pt>=3?'MASTER '+(loadPrestige().weapons[id].mlevel??1):'P'+roman(pt)}</span>`);
  return out.join('');
}
const bar=(label,value,max,shown)=>`<div class="stat"><span>${label}</span><span class="track"><i style="width:${Math.max(3,Math.min(100,100*value/max)).toFixed(0)}%"></i></span><b>${shown}</b></div>`;
// opts.el: where to draw (the Weapons pane has its own); opts.smith: show the Gunsmith whatever the slot
function renderDetail(id,isWeapon,unlocked,level,opts={}){
  const el=opts.el??$('detail');
  if(!id){el.innerHTML=`<h2>None</h2><p class="muted">${isWeapon?'Leave this slot empty.':'No bonus in this slot.'}</p>`;return;}
  if(!isWeapon){const b=bonusById[id];el.innerHTML=`<span class="eyebrow">BONUS</span><h2>${esc(b.name)}</h2><p>${esc(b.description)}</p><p class="muted">Unlocks at level ${b.level}${unlocked?'':' · locked'}</p>`;return;}
  const d=weapons[id],rpm=Math.round(60/Math.max(.02,d.fireTime)),pellets=Math.max(1,d.pellets);
  el.innerHTML=`<div class="thumb"></div><span class="eyebrow">${esc(weaponClass(d).toUpperCase())}</span><h2>${esc(d.name)}</h2>
    ${bar('DAMAGE',Math.log10(Math.max(10,d.damage*pellets)),Math.log10(3000),Math.round(d.damage)+(pellets>1?'×'+pellets:''))}
    ${bar('FIRE RATE',rpm,1000,rpm)}${bar('MAGAZINE',d.clipSize,100,d.clipSize)}${bar('RESERVE',d.maxAmmo,600,d.maxAmmo)}${bar('RELOAD',1/Math.max(.3,d.reloadTime),1/.8,(d.reloadTime??0).toFixed(1)+'s')}
    <p>${d.upgrade?`Pack-a-Punch: <b>${esc(d.upgrade.name)}</b>`:'Cannot be upgraded'} · ${esc(d.fireType??'')}</p>
    <p class="muted">${rarityLine(id)}${unlocked?(noBox(cfgW(id))?'Relic · earned: forge it from a Wrath of the Ancients at a terminal (FORGE.EXE), never in the Mystery Box':isRelic(cfgW(id))?'Relic · earned: it can go in your Mystery Box':'Unlocked'):soonLocked(cfgW(id))?'Coming soon':relicLocked(cfgW(id))?'Relic · '+esc(cfgW(id).relic):passLocked(config.weapons.find(w=>w.id===id))?'A Melon Pass Season 1 reward':packOf(id)?`In the ${esc(PACKS[packOf(id)]??'weapon pack')} (Shop)`:'Unlocks at level '+(weaponLevel[id]??level)}${weapons[id].baseId?' · modded':''}${config.weapons.find(w=>w.id===id)?.kit?' · first kit':''}</p>
    ${gunsmith&&gunsmithHas(id)&&!smithOpen(id)?`<p class="muted gs-locked">Gunsmith opens at level ${gunsmithLevel(config,id)}</p>`:''}<div class="gunsmith-slot"></div>${unlocked?`<div data-prestige-host="${id}">${prestigeSlot(id)}</div>`:''}`;
  fillThumb(el.querySelector('.thumb'),id);
  // Weapon levels and attachments (mods/weapon-levels).
  // Attachments are edited for the weapon in the selected slot only, not whatever is hovered.
  const inSlot=slotState(activeSlot,unlocks(config,unlockLvl(profile),weapons),validLoadout(config,profile,weapons)).value;
  if(gunsmith&&(opts.smith||id===inSlot)&&unlocked&&smithOpen(id)&&gunsmithHas(id))renderGunsmith(el.querySelector('.gunsmith-slot'),{cat:gunsmith,def:d,id,profile,onOpen:()=>openLoadoutGunsmith(id,opts.onClose)});
}

// ---- Weapons pane: every gun in its class, with the Gunsmith, camos and its Mystery Box toggle ----
let wpClass=null,wpFocus=null;
// switch one item in or out of the box, keeping the tier minimums; returns an error message or ''
function toggleBoxItem(id){
  const items=boxItems(config,profile,data),it=items.find(i=>i.id===id);if(!it)return 'Locked';
  if(it.on&&it.kind==='weapon'&&items.filter(i=>i.kind==='weapon'&&i.rarity===it.rarity&&i.on).length<=boxMin(config,items,it.rarity)){
    const n=boxMin(config,items,it.rarity),r=rarityById[it.rarity]?.name??'';return it.rarity==='wonder'?`The box needs at least ${n} Wonder Weapon${n===1?'':'s'}`:`The box needs at least ${n} ${r} gun${n===1?'':'s'}`;}
  for(const i of items)if(i.forced)setBoxItem(profile,data,i.id,true);
  setBoxItem(profile,data,id,!it.on);save();return '';
}
function renderWeapons(){
  const grid=$('wp-grid');if(!grid)return;
  const u=unlocks(config,unlockLvl(profile),weapons),list=weaponList(),box=Object.fromEntries(boxItems(config,profile,data).map(i=>[i.id,i]));
  const present=CLASSES.filter(c=>list.some(w=>classOf(w.id)===c[0]));
  if(!present.some(c=>c[0]===wpClass))wpClass=present[0]?.[0];
  $('wp-hint').textContent=`${u.weapons.length} / ${list.filter(w=>!soonLocked(w)&&!packLocked(w)&&!passLocked(w)).length} unlocked${list.some(relicLocked)?` · ${list.filter(relicLocked).length} relics to earn in maps`:''}${list.some(packLocked)?` · ${list.filter(packLocked).length} more in Shop weapon packs`:''}${list.some(w=>passLocked(w)&&!isRelic(w))?` · ${list.filter(w=>passLocked(w)&&!isRelic(w)).length} in the Melon Pass`:''} · level up to open guns in the Gunsmith`;
  const cats=$('wp-cats');cats.innerHTML='';
  for(const [key,label] of present){const all=list.filter(w=>classOf(w.id)===key),open=all.filter(w=>u.weapons.includes(w.id)).length;
    const b=document.createElement('button');b.className='cat'+(key===wpClass?' on':'');b.innerHTML=`${label}<small>${open}/${all.length}</small>`;
    b.addEventListener('click',()=>{wpClass=key;wpFocus=null;renderWeapons();});cats.append(b);}
  grid.innerHTML='';
  const shown=list.filter(w=>classOf(w.id)===wpClass);
  if(!shown.some(w=>w.id===wpFocus))wpFocus=shown.find(w=>u.weapons.includes(w.id))?.id??shown[0]?.id;
  for(const w of shown){
    const unlocked=u.weapons.includes(w.id),r=rarityById[rarityOf(config,w.id)],el=document.createElement('button');
    el.className='opt wp-opt'+(w.id===wpFocus?' selected':'')+(unlocked?'':' locked');if(r)el.style.setProperty('--r',r.color);
    el.innerHTML=`<div class="thumb"></div><strong>${esc(weapons[w.id].name)}</strong><div class="badges">${unlocked?weaponBadges(w.id):`<span class="b rar" style="--r:${r?.color}">${esc((r?.name??'').toUpperCase())}</span>`}${box[w.id]?.on?'<span class="b inbox">IN BOX</span>':''}</div>`;
    fillThumb(el.querySelector('.thumb'),w.id);
    if(!unlocked)el.insertAdjacentHTML('beforeend',soonLocked(w)?'<span class="lock">COMING SOON</span>':relicLocked(w)?'<span class="lock">RELIC</span>':passLocked(w)?'<span class="lock">MELON PASS</span>':packLocked(w)?`<span class="lock">${esc(w.pack.toUpperCase())} PACK</span>`:`<span class="lock">LV ${w.level}</span>`);
    el.addEventListener('click',()=>{wpFocus=w.id;renderWeapons();});
    grid.append(el);
  }
  renderWeaponCard();
}
function renderWeaponCard(){
  const el=$('wp-detail'),id=wpFocus;if(!id){el.innerHTML='';return;}
  const unlocked=unlocks(config,unlockLvl(profile),weapons).weapons.includes(id),it=boxItems(config,profile,data).find(i=>i.id===id);
  renderDetail(id,true,unlocked,weaponLevel[id],{el,smith:true,onClose:()=>{wpFocus=id;renderWeapons();}});
  const actions=document.createElement('div');actions.className='wp-actions';
  const loadout=validLoadout(config,profile,weapons).primary===id;
  if(unlocked&&isPistol(weapons[id]))actions.insertAdjacentHTML('beforeend',`<button data-act="start" ${loadout?'disabled':''}>${loadout?'STARTING PISTOL':'SET AS STARTING PISTOL'}</button>`);
  if(it)actions.insertAdjacentHTML('beforeend',`<button data-act="box" class="${it.on?'on':''}">${it.on?'IN MYSTERY BOX · REMOVE':'ADD TO MYSTERY BOX'}</button>`);
  actions.addEventListener('click',e=>{const b=e.target.closest('button');if(!b||b.disabled)return;
    if(b.dataset.act==='start'){profile.loadout.primary=id;save();toast(weapons[id].name+' is your starting pistol');}
    if(b.dataset.act==='box'){const err=toggleBoxItem(id);if(err)toast(err);}
    renderLoadout();});
  if(actions.children.length)el.querySelector('h2')?.after(actions);
}

// ---- Operator (character) --------------------------------------------------------------
const stage={active:false,running:false,speed:0,character:null,loading:0,yaw:.5,mode:'body',fpTime:0,view:null,viewToken:0,
  start(){if(this.running)return;this.running=true;this.last=performance.now();requestAnimationFrame(t=>this.frame(t));},
  frame(now){
    if(!this.active){this.running=false;return;}
    const dt=Math.min(.05,(now-this.last)/1000);this.last=now;
    const c=$('char-canvas'),w=c.clientWidth,h=c.clientHeight;
    if(this.renderer.domElement.width!==Math.floor(w*this.renderer.getPixelRatio())||this.renderer.domElement.height!==Math.floor(h*this.renderer.getPixelRatio())){this.renderer.setSize(w,h,false);this.camera.aspect=w/h;this.camera.updateProjectionMatrix();}
    if(!this.dragging)this.yaw+=dt*.25;
    if(this.mode==='fp'){
      this.viewCamera.aspect=w/h;this.viewCamera.updateProjectionMatrix();this.fpTime+=dt;
      if(this.view?.ready){this.view.update(dt,{moving:this.speed>0,sprint:this.speed>230,ads:false,reloading:false,empty:false,time:this.fpTime});this.fp?.sync(this.view);}
      if(this.view?.ready&&this.view.def?.glow)tickGlow(applyGlow(this.view.gun,this.view.def.glow),this.fpTime);
      this.renderer.render(this.viewScene,this.viewCamera);
    }else{
      if(this.character){this.character.root.rotation.y=this.yaw;this.character.update(dt,this.speed);}
      this.renderer.render(this.scene,this.camera);
    }
    requestAnimationFrame(t=>this.frame(t));
  },
};
stage.renderer=new THREE.WebGLRenderer({canvas:$('char-canvas'),antialias:true,alpha:true});setPrimaryRenderer(stage.renderer);
stage.renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));stage.renderer.outputColorSpace=THREE.SRGBColorSpace;stage.renderer.toneMapping=THREE.ACESFilmicToneMapping;stage.renderer.toneMappingExposure=1.3;
stage.scene=new THREE.Scene();stage.camera=new THREE.PerspectiveCamera(30,1,1,4000);stage.camera.position.set(0,52,190);stage.camera.lookAt(0,36,0);
stage.scene.add(new THREE.HemisphereLight(0xd8d2c4,0x2a1d17,1.6));
const key=new THREE.DirectionalLight(0xffe2bd,2.6);key.position.set(60,120,90);stage.scene.add(key);
const rim=new THREE.DirectionalLight(0xc2402f,2.2);rim.position.set(-90,60,-80);stage.scene.add(rim);
const floor=new THREE.Mesh(new THREE.CircleGeometry(60,48),new THREE.MeshBasicMaterial({color:0x000000,transparent:true,opacity:.35}));floor.rotation.x=-Math.PI/2;stage.scene.add(floor);
$('char-canvas').addEventListener('pointerdown',e=>{stage.dragging=true;stage.dragX=e.clientX;e.target.setPointerCapture(e.pointerId);});
$('char-canvas').addEventListener('pointermove',e=>{if(!stage.dragging)return;stage.yaw+=(e.clientX-stage.dragX)*.01;stage.dragX=e.clientX;});
$('char-canvas').addEventListener('pointerup',()=>{stage.dragging=false;});
// First-person preview: the character's arms holding the loadout's primary weapon.
stage.viewScene=new THREE.Scene();stage.viewScene.add(new THREE.AmbientLight(0xe1d9c7,2.8));{const l=new THREE.DirectionalLight(0xffefc8,2);l.position.set(0,4,2);stage.viewScene.add(l);}
stage.viewCamera=new THREE.PerspectiveCamera(60,1,.01,200);
let currentEntry=null;
async function showArms(entry){
  const token=++stage.viewToken;
  await tintArms(entry);
  const data={...baseData,weapons,characters:{...baseData.characters}};const url=armsUrl(entry);if(url)data.characters.viewmodel_usa_pow_arms=url;
  const view=new ViewWeapon(new THREE.Group(),data);
  await view.equip(weapons[validLoadout(config,profile,weapons).primary]??weapons.m1911_zm);
  if(token!==stage.viewToken)return;
  if(stage.view)stage.viewScene.remove(stage.view.pivot);stage.view=view;stage.viewScene.add(view.pivot);
  stage.fp?.dispose();stage.fp=entry.fpArms&&entry.type==='gltf'?new FirstPersonArms(stage.viewScene,await loadCharacterGltf(entry),entry):null;
}
for(const b of document.querySelectorAll('#char-view button'))b.addEventListener('click',()=>{
  stage.mode=b.dataset.view;for(const x of document.querySelectorAll('#char-view button'))x.classList.toggle('active',x===b);
  if(stage.mode==='fp'&&currentEntry)showArms(currentEntry);
});
for(const b of document.querySelectorAll('#char-anim button'))b.addEventListener('click',()=>{stage.speed=+b.dataset.speed;for(const x of document.querySelectorAll('#char-anim button'))x.classList.toggle('active',x===b);});
// Customisation: the operator's variant groups (characters.json `variants`) as chips; picks are
// saved per operator in profile.variants and shown live on the preview.
function renderVariants(entry){
  const box=$('char-variants'),groups=entry.variants??[];box.hidden=!groups.length;box.innerHTML='';if(!groups.length)return;
  const choice=entry.choice??{};
  box.innerHTML='<span class="eyebrow">CUSTOMISE</span>';
  for(const g of groups){
    const current=g.options.find(o=>o.id===choice[g.id])??g.options.find(o=>o.default)??g.options[0];
    const row=document.createElement('div');row.className='variant-row';
    row.innerHTML=`<span class="variant-label">${esc(g.label)}${g.note?`<small>${esc(g.note)}</small>`:''}</span><div class="chips"></div>`;
    for(const o of g.options){
      const b=document.createElement('button');b.textContent=o.label;b.classList.toggle('active',o===current);
      b.addEventListener('click',()=>{
        if(isLocked(entry))entry.choice={...entry.choice,[g.id]:o.id};   // a preview: tried on, not saved
        else{profile.variants={...profile.variants,[entry.id]:{...profile.variants?.[entry.id],[g.id]:o.id}};save();entry.choice=profile.variants[entry.id];}
        renderVariants(entry);
        // Bone poses (a tail, an eye) change the rest pose the rig and spring bones captured: rebuild.
        if(g.options.some(x=>x.bones))showCharacter(entry);else if(stage.character)applyVariants(stage.character.root,entry);
        portraits.delete(entry.id);renderCharacters();if(entry===equippedChar())seatMe();
        if(stage.mode==='fp')showArms(entry);
      });
      row.querySelector('.chips').append(b);
    }
    box.append(row);
  }
}
async function showCharacter(entry){
  if(!isLocked(entry))entry.choice=profile.variants?.[entry.id];renderVariants(entry);
  currentEntry=entry;if(stage.mode==='fp')showArms(entry);
  const token=++stage.loading;$('char-name').textContent=entry.name;$('char-desc').textContent=entry.description??'';
  const lock=$('char-lock');lock.hidden=!isLocked(entry);if(isLocked(entry))lock.textContent=lockOf(entry)[1];
  $('char-credit').innerHTML=entry.credit?'Model: '+creditHtml(entry.credit):'';
  try{
    const c=await createCharacter(entry,baseData);if(token!==stage.loading){c.dispose();return;}
    stage.character?.dispose();stage.character=c;stage.scene.add(c.root);
  }catch(error){console.error(error);$('char-desc').textContent='Could not load this model: '+error.message;}
}
// Operators and skins (Black Ops 7 style): the operators on the left, the selected operator's
// skins in a strip under the stage. A skin is its own characters.json entry with
// "skinOf": "<operator id>" and "skinName"; the operator entry is its default skin. The
// equipped skin is profile.character; profile.skins remembers each operator's last skin.
const portraits=new Map();let portraitQueue=Promise.resolve();
function portrait(entry,img){
  if(!portraits.has(entry.id))portraits.set(entry.id,portraitQueue=portraitQueue.then(()=>{entry.choice??=profile.variants?.[entry.id];return renderPortrait(entry,baseData,192);}).catch(()=>null));
  portraits.get(entry.id).then(url=>{if(url&&img.isConnected)img.src=url;});
}
const operatorOf=c=>characters.find(o=>o.id===c?.skinOf)??c;
const skinsOf=op=>[op,...characters.filter(c=>c.skinOf===op.id)];
// Unowned operators and skins (`locked` by loadCharacterRegistry: a pass reward, a Shop outfit, or coming soon) are
// listed greyed out; a click previews them on the stage (variants too, not saved) but never equips them.
function equippedChar(){return characters.find(c=>c.id===profile.character&&!c.locked)??characters.find(c=>!c.locked)??characters[0];}
const isLocked=c=>!!(c?.locked||operatorOf(c)?.locked);
const LOCK={soon:['COMING SOON','Preview only: coming soon to the Melon Pass.'],pass:['MELON PASS','Preview only: a Melon Pass reward.'],shop:['IN THE SHOP','Preview only: get it in the Shop.']};
const lockOf=c=>LOCK[c.locked??operatorOf(c).locked]??LOCK.shop;
let preview=null;   // the locked operator/skin on the stage, or null for the equipped one
function equip(c){
  if(isLocked(c))return;preview=null;
  const op=operatorOf(c);profile.character=c.id;profile.skins={...profile.skins,[op.id]:c.id};save();renderCharacters();showCharacter(c);seatMe();
  toast(op.name+(c.skinOf||skinsOf(op).length>1?' · '+(c.skinName??'Default'):'')+' equipped');
}
function card(c,label,sub,active,onClick,cls){
  const el=document.createElement('button');el.className=cls+(active?' active':'');
  el.innerHTML=`<span class="thumb" style="--a:${esc(c.accent??'#3a3a36')};--b:${esc(c.color??'#12110f')}"><img alt=""></span><span class="label"><strong>${esc(label)}</strong><small>${sub}</small></span>`;
  el.addEventListener('click',onClick);portrait(c,el.querySelector('img'));return el;
}
function renderCharacters(){
  const list=$('char-list');list.innerHTML='';
  const current=equippedChar(),currentOp=operatorOf(current),shownNow=preview??current,focusOp=operatorOf(shownNow);
  const ops=characters.filter(c=>!c.skinOf&&!c.hidden);   // hidden: armor bodies worn in game, not picked here
  for(const op of [...ops.filter(o=>!o.locked),...ops.filter(o=>o.locked)]){   // owned first
    const skins=skinsOf(op),shown=op===focusOp?shownNow:skins.find(s=>s.id===(op===currentOp?current.id:profile.skins?.[op.id])&&!isLocked(s))??op;
    const sub=op.locked?lockOf(op)[0]:`${op.type==='mannequin'?'PLACEHOLDER':op.type==='t5'?'GAME MODEL':'CUSTOM MODEL'}${skins.length>1?' · '+skins.length+' SKINS':''}`+(preview&&op===currentOp?' · EQUIPPED':'');
    list.append(card(shown,op.name,sub,op===focusOp,()=>{
      if(op.locked){if(preview!==op){preview=op;renderCharacters();showCharacter(op);}return;}
      if(op===currentOp){if(preview){preview=null;renderCharacters();showCharacter(current);}return;}
      equip(shown);
    },'char-card'+(op.locked?' locked':'')));
  }
  if(!characters.length)list.innerHTML='<p class="muted small">No characters registered (mods/characters/characters.json).</p>';
  const row=$('char-skins');row.innerHTML='';
  if(focusOp){
    const skins=skinsOf(focusOp);$('skin-count').textContent=skins.length+(skins.length===1?' skin':' skins');
    for(const s of skins){const locked=isLocked(s);
      row.append(card(s,s.skinName??'Default',s===current?'EQUIPPED':locked?lockOf(s)[0]:s===focusOp?'DEFAULT':s.credit?'BY '+esc(s.credit.author).toUpperCase():'&nbsp;',s===shownNow,()=>{
        if(s===shownNow)return;
        if(locked){preview=s;renderCharacters();showCharacter(s);return;}
        if(s===current){preview=null;renderCharacters();showCharacter(s);return;}
        equip(s);
      },'skin-card'+(locked?' locked':'')));}
  }
  if(current&&!stage.character)showCharacter(current);
}

// Preview a local model file before adding it to characters.json.
$('char-file').addEventListener('change',async e=>{
  const file=e.target.files[0];if(!file)return;
  if(/\.gltf$/i.test(file.name))toast('A .gltf with separate files may not load here. Export as .glb if it fails.');
  const id=file.name.replace(/\.[^.]+$/,'').toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_|_$/g,'')||'my_character';
  const entry={id,name:file.name.replace(/\.[^.]+$/,''),type:'gltf',url:URL.createObjectURL(file),description:'Previewing '+file.name};
  const token=++stage.loading;$('char-name').textContent=entry.name;$('char-desc').textContent='Loading…';
  const report=$('char-report');report.hidden=false;report.innerHTML='Loading…';
  try{
    const c=await createCharacter(entry,baseData);if(token!==stage.loading){c.dispose();return;}
    stage.character?.dispose();stage.character=c;stage.scene.add(c.root);$('char-desc').textContent=entry.description;
    const m=c.matched,have=Object.entries(m).filter(([,v])=>v);
    report.innerHTML=`<b>${esc(file.name)}</b> · ${c.clips.length} animation${c.clips.length===1?'':'s'}${c.clips.length?': '+c.clips.map(esc).join(', '):''}<br>`+
      ['idle','walk','run'].map(k=>m[k]?`${k.toUpperCase()} → ${esc(m[k])}`:`<span class="bad">${k.toUpperCase()} → none (name a clip "${k}")</span>`).join('<br>')+
      `<br>If it faces the wrong way, add <b>"yaw": 180</b> (or 90 / -90).<br>Save it as <b>mods/characters/models/${esc(id)}.glb</b> and add this to <b>characters.json</b>:`+
      `<pre>${esc(JSON.stringify({id,name:entry.name,type:'gltf',model:`models/${id}.glb`,height:72,description:'My character'},null,0))}</pre>`;
    if(c.missing.length)report.innerHTML+=`<p class="bad">Missing textures (${c.missing.length}): ${esc(c.missing.slice(0,3).join(', '))}${c.missing.length>3?'…':''}. Export as .glb with textures embedded (Blender: Format glTF Binary).</p>`;
    if(!have.length&&c.clips.length===0)report.innerHTML+='<p class="bad">No animations: it will slide around in a fixed pose. Add Mixamo idle/walk/run clips in Blender.</p>';
  }catch(error){console.error(error);report.innerHTML=`<span class="bad">Could not load ${esc(file.name)}: ${esc(error.message)}</span>`;$('char-desc').textContent='';}
  e.target.value='';
});

// ---- Credits -------------------------------------------------------------------
// Third-party assets carry a "credit" object ({title, author, authorUrl, source,
// license, licenseUrl}); CC-BY and similar licences require showing it.
const link=(text,url)=>url?`<a href="${esc(url)}" target="_blank" rel="noopener">${esc(text)}</a>`:esc(text);
const creditHtml=c=>`"${link(c.title,c.source)}" by ${link(c.author,c.authorUrl)}, licensed under ${link(c.license,c.licenseUrl)}`;
function renderCredits(){
  const items=[...characters.filter(c=>c.credit).map(c=>({what:'Operator · '+c.name,credit:c.credit})),...mapList.filter(m=>m.credit).map(m=>({what:'Map · '+m.title,credit:m.credit}))];
  $('credit-list').innerHTML=items.map(i=>`<li><strong>${esc(i.what)}</strong><span>This work is based on ${creditHtml(i.credit)}.</span></li>`).join('')+
    '<li><strong>Kino der Toten browser Zombies</strong><span>Original project by '+link('Luckey Faraday','https://github.com/luckeyfaraday/kino-der-toten')+' (code under the MIT licence).</span></li>'+
    '<li><strong>Call of Duty: Black Ops assets</strong><span>Maps, models, sounds and animations remain the property of Activision / Treyarch. Unofficial, non-commercial fan project.</span></li>';
}

// ---- Mods ---------------------------------------------------------------------------
function renderMods(){
  // core systems (mod-loader.js CORE_MODS) are part of the game now: one compact line, then the real mods
  const core=mods.filter(m=>isCoreMod(m.id)&&!m.error);
  $('mod-list').innerHTML=(core.length?`<div class="mod core"><strong>Built in · ${core.length} core systems</strong><p>${core.map(m=>esc(m.manifest.name??m.id)).join(' · ')}</p><code>always loaded (mod-loader.js CORE_MODS)</code></div>`:'')+
    mods.filter(m=>!isCoreMod(m.id)||m.error).map(m=>m.error?`<div class="mod error"><strong>${esc(m.id)}</strong><p>${esc(m.error)}</p></div>`
    :`<div class="mod"><strong>${esc(m.manifest.name??m.id)}</strong><p>${esc(m.manifest.description??'')}</p><code>mods/${esc(m.id)}/ · ${[m.manifest.data&&'data',m.manifest.script&&'script'].filter(Boolean).join(' + ')||'empty'}</code></div>`).join('')
    ||'<p class="muted">No mods enabled.</p>';
}

// ---- Presets (armory-presets.js): three saved set-ups shown when the Armory opens --------------------------
const classCfgP=loadClasses(new URL('mods/classes/',document.baseURI)).catch(()=>null);
let classView=null;
const ART_KEY='kino.presetArt',heroArt=new Map();let heroQueue=Promise.resolve();
// the card picture: the preset's operator shouldering its starting pistol (rendered once, kept in localStorage, not synced)
function presetPortrait(snap){
  const entry=characters.find(c=>c.id===snap.character&&!isLocked(c))??equippedChar();if(!entry)return null;
  const choice=profile.variants?.[entry.id]??null,wid=snap.loadout?.primary||'',key=JSON.stringify(['v5',entry.id,choice,wid]);
  if(!heroArt.has(key)){
    let kept={};try{kept=JSON.parse(localStorage.getItem(ART_KEY))??{};}catch{}
    heroArt.set(key,kept[key]?Promise.resolve(kept[key]):heroQueue=heroQueue.then(async()=>{
      const url=await renderHeroShot({...entry,choice,heroPose:entry.heroPose??operatorOf(entry).heroPose},baseData,weapons[wid]??null);
      try{const k=JSON.parse(localStorage.getItem(ART_KEY))??{},out=Object.fromEntries(Object.entries(k).slice(-7));out[key]=url;localStorage.setItem(ART_KEY,JSON.stringify(out));}catch{}
      return url;}).catch(e=>{console.warn('[presets] portrait',e);heroArt.delete(key);return null;}));
  }
  return heroArt.get(key);
}
async function drawPresets(){
  const cfg=await classCfgP;
  mountPresets($('presets-root'),{portrait:presetPortrait,
    describe:snap=>{
      const cid=snap.cls?.selected,c=cfg?.classes.find(x=>x.id===cid),tree=c?.trees.find(t=>t.id===snap.cls?.loadouts?.[cid]?.action);
      const op=characters.find(x=>x.id===snap.character),gun=weapons[snap.loadout?.primary];
      return {cls:c?{name:c.name,color:c.color}:null,lines:[[op&&operatorOf(op).name,gun?.name].filter(Boolean).join(' · '),
        [tree?.name,Array.isArray(snap.gums)&&snap.gums.length?snap.gums.length+' gums':'Auto gum pack'].filter(Boolean).join(' · ')]};},
    setProfile:(character,loadout)=>{
      const c=characters.find(x=>x.id===character);
      if(c){profile.character=c.id;profile.skins={...profile.skins,[operatorOf(c).id]:c.id};}
      if(loadout)profile.loadout=loadout;save();},
    onSwitch:()=>{
      profile=loadProfile();preview=null;renderProfile();renderLoadout();renderCharacters();
      const cur=equippedChar();if(cur&&stage.character)showCharacter(cur);
      classView?.redraw();drawResearch();drawPresets();toast(`${activePresetName()} is active`);},
    onOpen:()=>showTab('loadout')});   // any pick opens the preset's panes (armory-presets.js pick)
}

// The campfire: your operator seated (seat 0); party members take seats 1-3 (phase 2).
function seatMe(){if(profile)syncMe();const c=equippedChar();if(!camp||!c)return null;c.choice??=profile.variants?.[c.id];return camp.seat(0,c).catch(e=>console.warn('[campfire]',e));}
let campSeated=null;
try{camp=createCampfire($('camp-canvas'),{data:baseData});campSeated=BOOT.track('camp','Lighting the campfire',seatMe());}catch(e){console.warn('[campfire]',e);}
partyUiReady=true;renderProfile();renderMaps();renderHero();renderLoadout();renderCharacters();renderMods();renderCredits();
showTab(['play','armory','shop','pass','career','social','mods','credits','settings',...Object.keys(PANES)].includes(location.hash.slice(1))?location.hash.slice(1):'play');
window.menu={profile:()=>profile,thumb,showTab,stage,camp:()=>camp};

// ---- Classes (mods/classes): skill trees; progress in its own storage key ------------------
try{
  const classCfg=await classCfgP;if(!classCfg)throw new Error('classes.json did not load');
  const style=document.createElement('style');style.textContent=CLASS_CSS;document.head.append(style);
  const view=renderClasses($('classes-root'),classCfg,{getState:()=>loadClassProfile(classCfg),setState:s=>saveClassProfile(s)});
  classView=view;addEventListener('focus',()=>view.redraw());
}catch(error){console.warn('[classes]',error);$('classes-root').textContent='Classes unavailable: '+error.message;}

// Controller navigation of the menu (gamepad-nav.js): D-pad / stick move the focus ring, A selects, B backs out of
// the Gunsmith (Escape) or returns to the tab strip, L1/R1 change tabs, L2/R2 the second strip (Armory panes,
// settings tabs), Start plays the selected map. The corner strip shows the pad's own glyphs.
// B inside a preset's panes goes back to the presets page first.
const padNav=installGamepadNav({glyphs:{identify:identifyPad,glyphUrl:padGlyph},startLabel:'PLAY',
  scope:()=>document.getElementById('gsv')??document.body,initial:()=>document.querySelector('#tabs button.active'),
  onBack:()=>{if(bootUp())return true;if(document.getElementById('gsv'))return false;if(closePicker())return true;if($('tab-credits').classList.contains('active')){showTab('play');$('play-start').focus();return true;}if(!$('armory-back').hidden){showTab('armory');const c=document.querySelector('.pr-card.on');if(c)padNav.focus(c);return true;}const t=document.querySelector('#tabs button.active');if(t)padNav.focus(t);return true;},
  onStart:()=>{if(bootUp())return finishBoot(true);if(!$('map-picker').hidden)return closePicker();if(!$('tab-play').classList.contains('active'))return showTab('play');$('play-start').click();}});

// ---- Boot screen: once everything above is in, PRESS START (skipped when Start was pressed earlier in this tab session) ----
function bootUp(){const b=$('boot');return !!b&&!b.classList.contains('gone');}
function finishBoot(){
  const b=$('boot');if(!b||b.classList.contains('gone'))return;
  b.classList.add('gone');sessionStorage.setItem('kino.started','1');removeEventListener('keydown',bootKey,true);
  setTimeout(()=>b.remove(),700);
  const s=$('tab-play').classList.contains('active')?$('play-start'):document.querySelector('#tabs button.active');s?.focus();
}
function bootKey(e){if(['Shift','Control','Alt','Meta','Tab'].includes(e.key))return;e.preventDefault();e.stopPropagation();finishBoot();}
await Promise.race([campSeated,new Promise(r=>setTimeout(r,6000))]);   // the operator is at the fire before the screen opens (or 6 s, whichever first)
for(const s of document.querySelectorAll('#boot-steps li.on'))BOOT.done(s.dataset.step);
if(sessionStorage.getItem('kino.started'))finishBoot();
else{
  const b=$('boot'),btn=$('boot-start');b.classList.add('ready');btn.hidden=false;btn.focus();
  btn.addEventListener('click',()=>finishBoot());b.addEventListener('pointerdown',e=>{if(e.target!==btn)finishBoot();});
  addEventListener('keydown',bootKey,true);
  const poll=()=>{if(!bootUp())return;for(const p of navigator.getGamepads?.()??[])if(p?.buttons.some(x=>x.pressed))return finishBoot();requestAnimationFrame(poll);};   // any pad button
  requestAnimationFrame(poll);
}
