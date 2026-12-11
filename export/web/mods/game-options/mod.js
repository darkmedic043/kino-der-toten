// Game options (main menu revamp phase 3, 2026-12-08): applies the rules the Play screen's GAME OPTIONS panel put in the
// page's ?opts= (game-options.js; every co-op player gets the leader's page, so the host and the guests read the same).
// Sets kino.gameOpts = {...options, xp, record, custom}: the engine, progression, career and credits skip records when
// `record` is false, progression multiplies XP by `xp`, multiplayer reads `revive`. Classic's skipped mods: mod-loader.js.
import { readOpts, rewards, describe, DIFFICULTY } from '../../game-options.js';
import { zombieHealth, roundPopulation } from '../../rules.js';
import { weaponClass } from '../weapon-levels/camo.js';
import { PERKS } from '../terminal-booth/desktop.js';
import { addDropDefs, installDrops, DROP_DEFS } from './drops.js';
import { installGunGame } from './gungame.js';
import { installShelter } from '../shelter/shelter.js';

const O=readOpts(),R=rewards(O),D=DIFFICULTY[O.difficulty]??DIFFICULTY.normal,LABEL=describe(O);
if(O.mode==='gungame')Object.assign(O,{box:0,pap:0,walls:0});   // Gun Game: the ladder hands out every gun (gungame.js)
if(O.mode==='shelter')Object.assign(O,{box:0,pap:0,walls:0});   // Shelter: guns come from the kit and the fixtures the team places (mods/shelter)
const OWN_DROPS=O.drops.filter(id=>DROP_DEFS[id]&&!(id==='bonfire_sale'&&!O.pap));   // this mod's power-ups in the picked set (no Bonfire Sale without Pack-a-Punch)
const isPistol=(data,id)=>{const d=data.weapons?.[id];return !!d&&weaponClass(d)==='Pistol';};

export function prepare(data){
  (globalThis.kino??={}).gameOpts={...O,...R,label:LABEL};
  if(O.points!==500)data.rules={...data.rules,zombie_score_start_1p:O.points};
  if(OWN_DROPS.length)addDropDefs(data,OWN_DROPS);
  if(O.mut.includes('pistols')&&data.boxPool){const p=data.boxPool.filter(id=>data.equipment?.[id]||isPistol(data,id));if(p.length)data.boxPool=p;}
  return data;
}

export default async function setup(api){
  const {host,session,enemies,shop,player,data,toast}=api,K=window.kino;
  K.gameOpts={...O,...R,label:LABEL};   // engine.js replaced window.kino after prepare
  if(!R.custom)return;
  const has=m=>O.mut.includes(m);

  // starting round: the round, its zombie count and the first dog round after it
  function startRound(){
    if(O.round<=1)return;
    session.round=O.round;session.total=roundPopulation(O.round,data.rules);
    if(session.nextDogRound<=O.round)session.nextDogRound=O.round+2+Math.floor(session.random()*3);
  }
  // zombie count, dog rounds off (the round's total is set by reset and nextRound)
  const zc=O.zc/100,scale=()=>{if(zc!==1&&!session.dogRound)session.total=Math.max(1,Math.round(session.total*zc));};
  const noDogs=()=>{if(!O.dogs)session.nextDogRound=Infinity;};
  if(zc!==1||O.brk!==10||!O.dogs){
    const next=session.nextRound.bind(session);
    session.nextRound=(...a)=>{const r=next(...a);scale();if(O.brk!==10&&session.phase==='preparing')session.countdown=O.brk;return r;};
  }
  // power-ups: the picker's set becomes the drop deck (rules.js PowerupDirector.types); a type no loaded mod defines (Free
  // Perk without gobblegums, as in Classic) is left out. The director is made anew on every reset.
  const drops=O.drops.filter(id=>data.powerups?.[id]);
  const noDrops=()=>{const d=session.drops;if(!d)return;if(!drops.length)d.tryDrop=()=>null;else d.types=drops;
    if(O.rate!==100){d.rate=O.rate/100;d.increment/=d.rate;d.nextScore=session.totalScore+d.increment;}};   // drop rate: the 3% chance, the round's cap and the points between guaranteed drops
  const begin=()=>{noDogs();startRound();scale();noDrops();};
  begin();host.on('reset',begin);

  // difficulty: zombies take less of each hit (= more health) and hit harder; Headshots Only
  host.on('beforeEnemyDamage',e=>{
    if(e.enemy?.kind==='zombie'||e.enemy?.kind==='nova'||e.enemy?.kind==='dog'){
      if(has('headshots')&&!e.head&&e.enemy.kind!=='dog'&&e.cause!=='thunder'){e.amount=0;return;}   // dogs have no head worth aiming at
      if(has('oneshot')){e.amount=Math.max(e.amount,e.enemy.health??0,1);return;}   // One Shot
      if(D.hp!==1)e.amount/=D.hp;
    }
  });
  if(D.dmg!==1)host.on('beforeDamage',e=>{if(e.amount>0)e.amount*=D.dmg;});
  if(D.noHitmarkers){K.gameOpts.noHitmarkers=true;const st=document.createElement('style');st.textContent='#hitmarker{visibility:hidden!important}';document.head.append(st);}   // Realistic: the mark and its sound (mods/hud)

  // Sprinters / Walkers: every zombie spawns with a late (or round 1) speed and sprint clip, keeping its own round's health
  const speedRound=has('sprinters')?17:has('walkers')?1:0;
  if(speedRound&&enemies?.spawn){
    const spawn=enemies.spawn.bind(enemies),swap=r=>speedRound===17?r<17:r>1;
    enemies.spawn=(...a)=>{const r=session.round;if(!swap(r))return spawn(...a);session.round=speedRound;let z;try{z=spawn(...a);}finally{session.round=r;}
      if(z&&(z.kind==='zombie'||z.kind==='nova')){z.health=zombieHealth(r,data.rules);if(z.kind==='nova')z.health=Math.trunc(z.health*.75);z.maxHealth=z.health;}
      return z;};
  }
  // points earned
  if(O.earn!==100){const add=session.addPoints.bind(session);session.addPoints=n=>add(n>0?Math.round(n*O.earn/100):n);}
  // Bottomless Clip: every shot puts its round back (both guns of a dual pair)
  if(has('bottomless')){
    const fire=session.fire;
    session.fire=function(...a){const left=this.hand==='left'&&this.def?.dualWield,r=fire.apply(this,a);if(r){this.weapon.mag++;if(left)this.weapon.magL++;}return r;};
  }
  // No Regen: health that rose inside the session's update without a perk drunk or a revive goes back
  if(has('noregen')){
    const update=session.update;
    session.update=function(...a){const h=this.health,ph=this.phase,dr=this.drinking,r=update.apply(this,a);
      if(this.health>h&&h>0&&ph!=='reviving'&&!(dr&&!this.drinking))this.health=h;return r;};
  }
  // Vampire: a kill heals 15
  if(has('vampire')){
    const hit=session.scoreHit;
    session.scoreHit=function(killed,...a){const r=hit.call(this,killed,...a);if(killed&&this.health>0)this.health=Math.min(this.maxHealth,this.health+15);return r;};
  }
  // Low Gravity
  if(has('lowgrav')&&player){player.gravity*=.4;player.jumpSpeed*=1.35;}

  // perk limit (every way of drinking one: machines, the Wunderfizz, free perks)
  if(O.perks){
    const drink=session.drink.bind(session),full=id=>!session.perks.has(id)&&session.perks.size>=O.perks;
    session.drink=(id,...a)=>{if(full(id)){toast(`Perk limit reached (${O.perks})`);return false;}return drink(id,...a);};
    const prompt=shop.perkPrompt.bind(shop);shop.perkPrompt=id=>full(id)?`Perk limit reached · ${O.perks}`:prompt(id);
    // no price ladder: every perk costs its own classic price (session.priceOfPerk sets perkFor; a price asked without a
    // perk, the Wunderfizz's, is the flat 2500). Research's Kick Back wraps this getter (that mod loads later).
    const own=id=>PERKS.find(p=>p.id===id)?.price??api.perkInfo?.[id]?.price??2500;
    Object.defineProperty(session,'perkPrice',{configurable:true,get(){return this.perkFor?own(this.perkFor):2500;}});
  }
  // Mystery Box off
  if(!O.box){
    const use=shop.useBox.bind(shop);shop.useBox=e=>{if(api.mysteryBox?.at(e))return use(e);toast('The Mystery Box is off');return false;};
    const prompt=shop.boxPrompt.bind(shop);shop.boxPrompt=e=>api.mysteryBox?.at(e)?prompt(e):'Mystery Box · OFF';
  }
  // Pistols Only: wall buys of other guns refuse, the box rolls pistols (and equipment)
  if(has('pistols')){
    const buy=shop.buyWall.bind(shop),prompt=shop.wallPrompt.bind(shop);
    shop.buyWall=id=>{if(!isPistol(data,id)){toast('Pistols Only');return false;}return buy(id);};
    shop.wallPrompt=id=>isPistol(data,id)?prompt(id):'Pistols Only';
    const desc=Object.getOwnPropertyDescriptor(K,'boxList'),get=desc?.get??(()=>desc?.value);
    Object.defineProperty(K,'boxList',{configurable:true,get:()=>{const l=get();const ok=k=>!!data.equipment?.[k]||isPistol(data,k);
      return l?{...l,allowed:k=>ok(k)&&l.allowed(k)}:{allowed:ok,extra:[]};}});
  }
  // Wall buys off: guns you don't own refuse, ammo still sells (after Pistols Only, so both apply)
  if(!O.walls){
    const owned=id=>session.inventory.some(w=>w.id===data.weapons[id]?.id&&!w.lost);
    const buy=shop.buyWall.bind(shop),prompt=shop.wallPrompt.bind(shop);
    shop.buyWall=id=>{if(!owned(id)){toast('Wall buys are off');return false;}return buy(id);};
    shop.wallPrompt=id=>owned(id)?prompt(id):'Wall buys · OFF';
  }
  // Pack-a-Punch off: no upgrade starts on any map (Moon calls the session directly)
  if(!O.pap){
    session.beginPack=()=>{toast('Pack-a-Punch is off');return false;};
    const prompt=shop.packPrompt.bind(shop);shop.packPrompt=(...a)=>session.pack?prompt(...a):'Pack-a-Punch · OFF';
  }
  // power-up duration: the timed ones the session starts (Double Points, Insta-Kill, Fire Sale; Moon's own too)
  if(O.dur!==100){
    const pu=session.powerup.bind(session);
    session.powerup=(type,...a)=>{const was=session.effects[type],r=pu(type,...a),t=session.effects[type];
      if(t!==was&&t>session.time)session.effects[type]=session.time+(t-session.time)*O.dur/100;return r;};
  }
  // the extra and bad power-ups (drops.js; after Pack-a-Punch off so Bonfire Sale wraps the real beginPack)
  if(OWN_DROPS.length)installDrops(api,OWN_DROPS,O.dur/100);
  // Gun Game (after the wall buy and box wraps: its own giveWeapon wrap lets the ladder's guns through)
  if(O.mode==='gungame'&&installGunGame(api,O))await api.equipView?.();
  if(O.mode==='shelter')installShelter(api,O);   // Shelter: days and nights, the Core (mods/shelter/shelter.js)
  // CUSTOM GAME on the pause menu and the results
  const tag=document.createElement('div');tag.id='custom-game';tag.textContent=(O.mode==='gungame'?'GUN GAME · ':O.mode==='shelter'?'SHELTER · ':'CUSTOM GAME · ')+LABEL;
  tag.style.cssText='font-size:9px;letter-spacing:3px;color:#f3a33a;margin:10px 0 -4px';
  document.getElementById('menu-status')?.before(tag);
  host.on('gameOver',()=>queueMicrotask(()=>{const r=document.getElementById('results');if(r&&!/CUSTOM GAME/.test(r.textContent))r.textContent+=' · custom game'+(R.notes.length?' ('+R.notes.join(', ')+')':'');}));
}
