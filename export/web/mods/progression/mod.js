// Progression & loadouts: XP from kills and rounds, levels, unlockable
// starting weapons and passive bonuses. Tuning lives in progression.json; the
// profile (shared with the main menu) is in ../../profile.js.
import { makeWeapon } from '../../rules.js';
import { loadProfile, saveProfile, levelNeed, unlocks as unlocksFor, validLoadout, boxFilter, cloudReady, unlockLvl } from '../../profile.js';
import { hasPrestigeMaster, awardMasterRewards, milestoneText, masterLook } from '../prestige/prestige.js';
import { grantCredits } from '../credits/credits.js';
import { loadModel } from '../../animation.js';

export default async function setup(api){
  const {data,session,host,mod}=api;
  await cloudReady;
  const config=await fetch(new URL('progression.json',mod.url)).then(r=>r.json());
  const css=document.createElement('link');css.rel='stylesheet';css.href=new URL('progression.css',mod.url).href;document.head.append(css);

  const bonuses=Object.fromEntries(config.bonuses.map(b=>[b.id,b]));
  const xpToNext=level=>levelNeed(config,level);   // Prestige Master: flat per level, Infinity at its cap (1,000)
  const atCap=()=>xpToNext(profile.level)===Infinity;
  const xpText=()=>atCap()?'MAX LEVEL':`${profile.xp} / ${xpToNext(profile.level)} XP`,xpPct=()=>atCap()?100:100*profile.xp/xpToNext(profile.level);
  const unlocked=level=>unlocksFor(config,Math.max(level,unlockLvl(profile)),data.weapons);   // after a player prestige, re-reaching a level announces nothing new

  // The menu may have changed the profile in another tab; re-read on focus.
  let profile=loadProfile();
  let menuReady=false;   // focus can fire during setup's await (alt-tab while loading): renderMenu needs the panel below
  addEventListener('focus',()=>{if(menuReady&&!api.getState().started){profile=loadProfile();renderMenu();renderHud();}});
  let saveTimer=0;
  // Weapon XP and attachments belong to the weapon-levels mod, which saves them
  // itself; take the stored ones so this (older) copy never overwrites them.
  const write=()=>{const fresh=loadProfile();profile.weaponXp=fresh.weaponXp;profile.attachments=fresh.attachments;profile.camo=fresh.camo;profile.rewards={...profile.rewards,...fresh.rewards};saveProfile(profile);};
  function save(now=false){clearTimeout(saveTimer);if(now)write();else saveTimer=setTimeout(write,1500);}
  addEventListener('pagehide',()=>save(true));

  // ---- Applying the loadout to each new game -------------------------------
  let active={primary:'m1911_zm',bonuses:new Set()};
  function applyLoadout(){
    const l=validLoadout(config,profile,data.weapons);active={...l,bonuses:new Set(l.bonuses)};
    const full=active.bonuses.has('bandolier');
    session.inventory=[makeWeapon(data.weapons[active.primary],full)];   // one starting slot, a pistol
    session.slot=0;
    if(active.bonuses.has('deep_pockets'))session.points+=bonuses.deep_pockets.value;
    // no loadout tactical any more (2026-10-28, user): tacticals come only from the Mystery Box
  }
  host.on('reset',applyLoadout);
  host.on('warmWeapons',ids=>{for(const id of [active.primary,active.secondary])if(id&&data.weapons[id])ids.add(id);});   // the engine's weapon warm-up compiles the loadout guns
  applyLoadout();await api.equipView();

  // ---- The Mystery Box list (edited in the main menu's Loadout pane) -----------------
  // mystery-box.js reads window.kino.boxList on every roll: what this player switched on,
  // weighted by rarity. Lethals aren't guns: the box hands them out through giveWeapon.
  // a tactical you hold never rolls again (2026-10-20, user: "box spins can't give duplicate tacticals"): Monkey Bombs while
  // owned (mystery-box.js checks that for its own pool; the loadout list's extras come through here), the moon-equipment
  // mod's Gersch Device and QED while they are the slot's (kino.tactical.id, with some left: an empty slot keeps its item at 0, and the box may refill it; a different one may still roll: it replaces)
  const owned=id=>id==='frag_grenade_zm'?session.grenades>=4:id==='claymore_zm'?!!session.claymoresOwned:id==='tripmine_zm'?!!session.tripsOwned:id==='zombie_cymbal_monkey'?!!session.monkeysOwned:data.equipment?.[id]?.tactical?window.kino.tactical?.id===id&&window.kino.tactical.count>0:false;
  Object.defineProperty(window.kino,'boxList',{configurable:true,get:()=>({...boxFilter(config,profile,data),owned})});
  const giveWeapon=session.giveWeapon.bind(session);
  session.giveWeapon=(id,...rest)=>{
    // one lethal slot: frags and Claymores replace each other (kino-session.js giveFrags/giveClaymores)
    if(id==='frag_grenade_zm'){if(session.giveFrags)session.giveFrags(4);else session.grenades=4;return true;}
    if(id==='claymore_zm'){if(session.giveClaymores)session.giveClaymores();else{session.claymoresOwned=true;session.claymores=2;}return true;}
    // Season 1's BO3 Trip Mines (lethal) and Smoke Grenades (tactical slot, mods/bo3-equipment), once owned from the Melon Pass
    if(id==='tripmine_zm'&&session.giveTrips){session.giveTrips();return true;}
    if(id==='smoke_zm'&&window.kino.tactical?.give?.('smoke_zm'))return true;
    return giveWeapon(id,...rest);
  };
  if(api.mysteryBox?.models)for(const id of ['frag_grenade_zm','claymore_zm','tripmine_zm','smoke_zm'])if(data.equipment?.[id]?.worldModel&&!api.mysteryBox.models[id])
    loadModel(data.equipment[id].worldModel).then(m=>{api.mysteryBox.models[id]=m;}).catch(e=>console.warn('[progression] box model',id,e));

  host.on('beforeDamage',e=>{if(active.bonuses.has('iron_skin'))e.amount*=1-bonuses.iron_skin.value;});
  host.on('beforePoints',e=>{if(active.bonuses.has('scavenger')&&e.amount>0)e.amount=Math.round(e.amount*(1+bonuses.scavenger.value));});
  host.on('beforeEnemyDamage',e=>{if(active.bonuses.has('hollow_points')&&e.cause==='bullet')e.amount*=1+bonuses.hollow_points.value;});

  // ---- XP and levels --------------------------------------------------------
  let gameXp=0;
  // A game where the cheat console was used earns nothing and records no stats.
  const cheating=()=>!!window.kino.cheats?.used;
  function grant(amount){
    if(amount<=0||cheating())return;
    amount=Math.round(amount*(window.kino.xpMul?.('playerXp')??1)*(window.kino.gameOpts?.xp??1));   // game options: difficulty bonus, half XP with high starting points   // a double player XP token (pass/xp-tokens.js)
    profile.xp+=amount;gameXp+=amount;
    const before=unlocked(profile.level);
    let levelled=false;
    while(profile.xp>=xpToNext(profile.level)){profile.xp-=xpToNext(profile.level);profile.level++;levelled=true;}
    if(atCap())profile.xp=0;   // Prestige Master level 1,000: nothing further
    if(levelled&&hasPrestigeMaster()){   // Master levels: the BO7 announcement, and any milestone reached pays out
      const got=awardMasterRewards(profile.level,grantCredits);
      api.announce('Level '+profile.level,'PRESTIGE MASTER',4);
      for(const m of got)api.toast(`Master level ${m.level} · ${milestoneText(m)}`,6);
      save();renderHud();renderMenu();return;
    }
    if(levelled){
      const now=unlocked(profile.level);
      const news=[...now.weapons.filter(id=>!before.weapons.includes(id)).map(id=>data.weapons[id].name),
        ...now.bonuses.filter(id=>!before.bonuses.includes(id)).map(id=>bonuses[id].name),
        ...(now.bonusSlots>before.bonusSlots?['Second bonus slot']:[])];
      api.announce('Level '+profile.level,'RANK UP',4);
      if(news.length)api.toast('Unlocked: '+news.join(', '),5);
      renderMenu();
    }
    save();renderHud();
  }
  host.on('kill',({kind,head,melee,remote})=>{
    if(remote||cheating())return;   // a co-op teammate's kill, applied on the host; or a cheat game
    const xp=config.xp;
    grant(kind==='dog'?xp.hellhound:xp.kill+(head?xp.headshot:0)+(melee?xp.melee:0));
    profile.kills++;
  });
  host.on('roundEnd',({round})=>{if(cheating())return;grant(round*config.xp.roundSurvivedPerRound);if(window.kino.gameOpts?.record!==false)profile.bestRound=Math.max(profile.bestRound,round);});
  host.on('start',()=>{profile=loadProfile();gameXp=0;profile.games++;save();});
  // The game writes its results line right after this event, so append afterwards.
  host.on('gameOver',()=>{save(true);renderMenu();queueMicrotask(()=>{const r=document.getElementById('results');if(r)r.textContent+=cheating()?' · cheats on, no XP or stats':` · +${gameXp} XP`;});});

  // ---- HUD --------------------------------------------------------------------
  const hud=document.createElement('div');hud.id='progression-hud';
  hud.innerHTML='<span class="lvl"></span><div class="bar"><i></i></div>';
  document.body.append(hud);
  function renderHud(){
    hud.querySelector('.lvl').textContent='LV '+profile.level;
    hud.querySelector('i').style.width=xpPct().toFixed(1)+'%';
    {const m=hasPrestigeMaster()?masterLook(profile.level).color:'';hud.querySelector('.lvl').style.color=m;hud.style.setProperty('--lv',m||'');}
  }
  renderHud();

  // ---- Pause/start menu summary ----------------------------------------------
  // Loadouts are edited in the main menu (/); this card shows the active one.
  const panel=document.createElement('div');panel.id='loadout-panel';
  document.querySelector('#menu .menu-controls')?.before(panel);
  function renderMenu(){
    const l=validLoadout(config,profile,data.weapons);
    const names=data.weapons[l.primary].name;
    const perks=l.bonuses.map(id=>bonuses[id].name).join(', ')||'No bonus';
    panel.innerHTML=`
      <div class="head"><span class="eyebrow">LOADOUT</span><strong>LEVEL ${profile.level}</strong><span class="xp">${xpText()}</span></div>
      <div class="bar"><i style="width:${xpPct().toFixed(1)}%"></i></div>
      <p class="line"><b>${names}</b> · ${perks}</p>
      <a class="edit" href="./">Main menu · change loadout</a>`;
  }
  panel.addEventListener('click',e=>e.stopPropagation());
  renderMenu();menuReady=true;

  window.kino.progression={get profile(){return profile;},grant,save,reset:()=>{localStorage.removeItem('kino.mods.progression');location.reload();}};
}
