// Game options (main menu revamp phase 3, 2026-12-08): applies the rules the Play screen's GAME OPTIONS panel put in the
// page's ?opts= (game-options.js; every co-op player gets the leader's page, so the host and the guests read the same).
// Sets kino.gameOpts = {...options, xp, record, custom}: the engine, progression, career and credits skip records when
// `record` is false, progression multiplies XP by `xp`, multiplayer reads `revive`. Classic's skipped mods: mod-loader.js.
import { readOpts, rewards, describe, DIFFICULTY } from '../../game-options.js';
import { zombieHealth, roundPopulation } from '../../rules.js';
import { weaponClass } from '../weapon-levels/camo.js';

const O=readOpts(),R=rewards(O),D=DIFFICULTY[O.difficulty]??DIFFICULTY.normal;
const isPistol=(data,id)=>{const d=data.weapons?.[id];return !!d&&weaponClass(d)==='Pistol';};

export function prepare(data){
  (globalThis.kino??={}).gameOpts={...O,...R,label:describe(O)};
  if(O.points!==500)data.rules={...data.rules,zombie_score_start_1p:O.points};
  if(O.mut.includes('pistols')&&data.boxPool){const p=data.boxPool.filter(id=>data.equipment?.[id]||isPistol(data,id));if(p.length)data.boxPool=p;}
  return data;
}

export default function setup(api){
  const {host,session,enemies,shop,player,data,toast}=api,K=window.kino;
  K.gameOpts={...O,...R,label:describe(O)};   // engine.js replaced window.kino after prepare
  if(!R.custom)return;
  const has=m=>O.mut.includes(m);

  // starting round: the round, its zombie count and the first dog round after it
  function startRound(){
    if(O.round<=1)return;
    session.round=O.round;session.total=roundPopulation(O.round,data.rules);
    if(session.nextDogRound<=O.round)session.nextDogRound=O.round+2+Math.floor(session.random()*3);
  }
  // power-ups off: the director is made anew on every reset
  const noDrops=()=>{if(!O.powerups&&session.drops)session.drops.tryDrop=()=>null;};
  startRound();noDrops();
  host.on('reset',()=>{startRound();noDrops();});

  // difficulty: zombies take less of each hit (= more health) and hit harder; Headshots Only
  host.on('beforeEnemyDamage',e=>{
    if(e.enemy?.kind==='zombie'||e.enemy?.kind==='nova'||e.enemy?.kind==='dog'){
      if(has('headshots')&&!e.head&&e.enemy.kind!=='dog'&&e.cause!=='thunder'){e.amount=0;return;}   // dogs have no head worth aiming at
      if(D.hp!==1)e.amount/=D.hp;
    }
  });
  if(D.dmg!==1)host.on('beforeDamage',e=>{if(e.amount>0)e.amount*=D.dmg;});
  if(D.noHitmarkers){K.gameOpts.noHitmarkers=true;const st=document.createElement('style');st.textContent='#hitmarker{visibility:hidden!important}';document.head.append(st);}   // Realistic: the mark and its sound (mods/hud)

  // Sprinters: every zombie spawns with a late-round speed (and sprint clip), keeping its own round's health
  if(has('sprinters')&&enemies?.spawn){
    const spawn=enemies.spawn.bind(enemies);
    enemies.spawn=(...a)=>{const r=session.round;if(r<17)session.round=17;let z;try{z=spawn(...a);}finally{session.round=r;}
      if(z&&(z.kind==='zombie'||z.kind==='nova')&&r<17){z.health=zombieHealth(r,data.rules);if(z.kind==='nova')z.health=Math.trunc(z.health*.75);z.maxHealth=z.health;}
      return z;};
  }
  // Low Gravity
  if(has('lowgrav')&&player){player.gravity*=.4;player.jumpSpeed*=1.35;}

  // perk limit (every way of drinking one: machines, the Wunderfizz, free perks)
  if(O.perks){
    const drink=session.drink.bind(session),full=id=>!session.perks.has(id)&&session.perks.size>=O.perks;
    session.drink=(id,...a)=>{if(full(id)){toast(`Perk limit reached (${O.perks})`);return false;}return drink(id,...a);};
    const prompt=shop.perkPrompt.bind(shop);shop.perkPrompt=id=>full(id)?`Perk limit reached · ${O.perks}`:prompt(id);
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
  // CUSTOM GAME on the pause menu and the results
  const tag=document.createElement('div');tag.id='custom-game';tag.textContent='CUSTOM GAME · '+describe(O);
  tag.style.cssText='font-size:9px;letter-spacing:3px;color:#f3a33a;margin:10px 0 -4px';
  document.getElementById('menu-status')?.before(tag);
  host.on('gameOver',()=>queueMicrotask(()=>{const r=document.getElementById('results');if(r&&!/CUSTOM GAME/.test(r.textContent))r.textContent+=' · custom game'+(R.notes.length?' ('+R.notes.join(', ')+')':'');}));
}
