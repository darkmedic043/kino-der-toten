// Gun Game (2026-12-09, docs/fork/gameplay.md "Gun Game"): the Play screen's second mode. The match plays the ladder the
// menu put in ?opts= (L=, ladderOf in game-options.js): you hold one gun, the points you EARN on it (kills and hits, after
// Double Points and the Points earned option; spending them on perks and doors doesn't set you back) move you to the next
// gun once they reach that gun's points (ggPoints in game-options.js: by class, more when packed), and earning them on the last gun wins. No Mystery Box, wall gun buys or
// Pack-a-Punch (mod.js turns them off): the ladder hands out the guns, packed ones already upgraded. Co-op is a race: each
// player climbs their own ladder, everyone sees who leads, and the first to finish ends the match for the whole room.
// Best times per map and ladder: kino.mods.gungame best (cloud-synced, cloud.js).
import { ladderOf, GG_PACKS, GG_KEY, ggPoints } from '../../game-options.js';
import { weaponClass } from '../weapon-levels/camo.js';
import { makeWeapon } from '../../rules.js';

const read=()=>{try{const v=JSON.parse(localStorage.getItem(GG_KEY));return v&&typeof v==='object'?v:{};}catch{return {};}};
const clock=s=>{s=Math.max(0,Math.round(s));return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export function installGunGame(api,O){
  const {host,session,data,toast,audio}=api,K=window.kino;
  const ladder=ladderOf(O).filter(g=>data.weapons[g.id]&&!data.equipment?.[g.id]&&(!g.packed||data.weapons[g.id].upgrade));   // a gun this page doesn't have, or a packed entry with no upgrade, is skipped
  if(!ladder.length){toast('Gun Game: none of this pack\'s guns are on this page',6);return null;}
  for(const g of ladder){const d=data.weapons[g.id];g.need=ggPoints(d,weaponClass(d),g.packed);}   // each gun's own points (game-options.js ggPoints)
  const N=ladder.length,mapId=api.map?.id??new URLSearchParams(location.search).get('map')??'kino';
  const net=()=>K.coop?.id?K.coop:null;
  const gg={ladder,i:0,base:0,t0:0,done:false,rivals:new Map(),get gun(){return ladder[this.i];}};
  K.gunGame=gg;
  const nameOf=g=>{const d=data.weapons[g.id];return g.packed?(d.upgrade?.name??(d.ownPackName?d.name:d.name+' • Pack-a-Punch')):d.name;};
  const earned=()=>session.totalScore-gg.base;

  // the gun: the ladder's, full ammo (a packed one with its upgraded clip), plus any equipment already carried
  function arm(view=true){
    const g=gg.gun,w=makeWeapon(data.weapons[g.id],true);
    session.inventory=[w,...session.inventory.filter(x=>data.equipment?.[x.id])];session.slot=0;
    if(g.packed){w.upgraded=true;w.mag=session.def.clipSize;w.reserve=session.def.maxAmmo;}
    session.cancelReload?.();if(view)api.equipView?.();
    prefetched=false;paint();
  }
  // other ways of getting a gun (gobblegums, loot, cheats...) give nothing in Gun Game; equipment still comes
  const give=session.giveWeapon.bind(session);
  session.giveWeapon=(id,...a)=>{if(data.equipment?.[id]||id===gg.gun?.id||gg.done)return give(id,...a);toast('Gun Game · your guns come from the ladder');};

  const busy=()=>session.drinking||session.phase==='reviving'||session.phase==='gameover'||api.perkDrink?.current||K.operator?.handle?.view||K.rocketShield?.view||K.knuckles?.active;
  let prefetched=false,wasDown=false;
  function advance(){
    if(gg.i>=N-1){win();return;}
    gg.base+=gg.gun.need;gg.i++;arm();send('all',{a:'lvl',i:gg.i,n:N});
    audio?.play?.('buy');
    const left=N-gg.i;api.announce?.(`GUN ${gg.i+1} / ${N}`,nameOf(gg.gun).toUpperCase()+(left===1?' · LAST GUN':''),2.2);
  }
  host.on('update',()=>{
    if(gg.done||!api.getState?.().started)return;
    const down=session.phase==='reviving';
    if(down&&!wasDown){if(gg.i>0){gg.i--;toast(`Gun Game · back to gun ${gg.i+1}: ${nameOf(gg.gun)}`,4);}gg.base=session.totalScore;pendingArm=true;send('all',{a:'lvl',i:gg.i,n:N});}
    wasDown=down;
    if(pendingArm&&!busy()){pendingArm=false;arm();}
    if(!prefetched&&gg.i<N-1&&earned()>=gg.gun.need/2){prefetched=true;K.prefetchWeapon?.(ladder[gg.i+1].id);}   // a BO7 rip loads its viewmodel ahead (bo7-rips prefetch)
    if(earned()>=gg.gun.need&&!busy())advance();
    if(++paintTick%10===0)paint();
  });
  let pendingArm=false,paintTick=0;

  // ---- HUD: GUN n / N, the gun, points toward the next, who leads in co-op ------------------------------------------
  const hud=document.createElement('div');hud.id='gungame-hud';
  hud.style.cssText='position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:20;pointer-events:none;min-width:230px;padding:6px 12px 7px;background:rgba(8,10,12,.62);border:1px solid rgba(243,163,58,.45);font:600 11px/1.3 inherit;letter-spacing:2px;color:#e9e4da;text-align:center;text-transform:uppercase';
  document.body.append(hud);
  function paint(){
    const g=gg.gun,next=ladder[gg.i+1],per=g.need,p=Math.min(1,Math.max(0,earned()/per));
    let lead='';if(gg.rivals.size){const best=[...gg.rivals.entries()].sort((a,b)=>b[1].i-a[1].i)[0];
      lead=best[1].i>gg.i?`${esc(best[1].name)} leads · ${best[1].i+1}/${N}`:best[1].i===gg.i?`tied with ${esc(best[1].name)}`:'you lead';}
    hud.innerHTML=`<div style="color:#f3a33a;font-size:9px;letter-spacing:3px">GUN GAME · ${gg.i+1} / ${N}</div>`
      +`<div style="font-size:13px;letter-spacing:1px;margin:2px 0 4px">${esc(nameOf(g))}</div>`
      +`<div style="height:4px;background:rgba(255,255,255,.12)"><div style="height:100%;width:${(p*100).toFixed(1)}%;background:${g.packed?'#b46bff':'#f3a33a'}"></div></div>`
      +`<div style="font-size:9px;margin-top:3px;color:#a9a296">${Math.min(per,Math.floor(earned())).toLocaleString('en-US')} / ${per.toLocaleString('en-US')} · ${next?'next: '+esc(nameOf(next)):'last gun: finish it to win'}${lead?' · '+lead:''}</div>`;
  }
  host.on('warmHud',on=>{if(on)paint();});

  // ---- co-op: progress and the win -------------------------------------------------------------------------------
  const send=(to,m)=>net()?.send(to,{...m,t:'gungame'});
  let subscribed=false;
  function subscribe(){
    const n=K.coop;if(!n||subscribed)return;subscribed=true;
    n.on('gungame',(m,from)=>{
      const name=n.players?.get?.(from)?.name??'A teammate';
      if(m.a==='lvl'){gg.rivals.set(from,{i:m.i|0,name});paint();}
      else if(m.a==='win'&&!gg.done)finish(false,name,m.secs);
      else if(m.a==='hello')send(from,{a:'lvl',i:gg.i,n:N});
    });
    n.on('left',id=>{gg.rivals.delete(id);paint();});
  }
  // Going down costs a gun, always (user rule): a lethal hit downs you for DOWN_SECS, you crawl, then get up by
  // yourself (rules.js counts reviveLeft down and gives 5 s of cover). No game over, no co-op revive or bleed-out:
  // teammates are rivals. Installed at 'ready' so it wraps the co-op mod's downs; the Reaper perks' saves wrap it at 'start'.
  const DOWN_SECS=4;let wrapped=false;
  function wrapDamage(){
    if(wrapped)return;wrapped=true;const inner=session.damage;
    session.damage=n=>{
      if(gg.done||!(n>=session.health)||['reviving','gameover'].includes(session.phase)||session.effects.invulnerable>session.time)return inner.call(session,n);
      session.drinking=null;session.drinkLeft=0;session.cancelReload?.();session.health=0;session.phase='reviving';session.reviveLeft=DOWN_SECS;
      queueMicrotask(()=>api.announce?.('Down',gg.i>0?'BACK ONE GUN':'ON YOUR FEET IN '+DOWN_SECS+' S',2.5));   // after the engine's own QUICK REVIVE line
      return true;
    };
  }
  host.on('ready',()=>{wrapDamage();subscribe();send('all',{a:'hello'});send('all',{a:'lvl',i:gg.i,n:N});});
  host.on('start',()=>{subscribe();gg.t0=session.time;});

  function win(){const secs=session.time-gg.t0;send('all',{a:'win',secs});finish(true,null,secs);}
  function finish(won,who,secs){
    gg.done=true;const cheat=!!K.cheats?.used;
    let best=null;
    if(won&&!cheat){   // best time for this map and this exact ladder
      const st=read(),key=[mapId,O.pack,O.ggOrder,'pts2',ladder.map(g=>g.id+(g.packed?'!':'')).join('+')].join('|');
      st.best??={};best=st.best[key];if(!(best<=secs)){st.best[key]=Math.round(secs);try{localStorage.setItem(GG_KEY,JSON.stringify(st));}catch{}}
    }
    session.phase='gameover';session.lastEvent=won?'Gun Game won':`${who} won Gun Game`;
    api.setActive?.(false);document.exitPointerLock?.();
    const $=id=>document.getElementById(id),pack=GG_PACKS.find(p=>p[0]===O.pack)?.[1]??'Custom pack';
    if($('start'))$('start').innerHTML='PLAY AGAIN <span>→</span>';if($('restart'))$('restart').hidden=true;
    if($('menu-status'))$('menu-status').textContent=won?`Gun Game won · ${pack} · ${N} guns in ${clock(secs)}`:`${who} won Gun Game · you reached gun ${gg.i+1} of ${N}`;
    if($('results')){$('results').hidden=false;$('results').textContent=`${session.kills} kills · ${session.headshots} headshots · round ${session.round}`
      +(won?(cheat?' · no best time (cheats were used)':best!=null&&best<secs?` · best ${clock(best)}`:' · new best time'):'');}
    host.emit('gunGameEnd',{won,secs,ladder:N});
    host.emit('gameOver',{round:session.round,kills:session.kills});
    if(won)api.announce?.('GUN GAME WON',`${N} GUNS · ${clock(secs)}`,6);
    else api.announce?.('GUN GAME OVER',`${String(who).toUpperCase()} FINISHED FIRST`,6);
    paint();
  }

  // the engine's weapon warm-up builds the ladder's guns at load (a BO7 rip only when it is the first: bo7-rips
  // warms one of its guns for all and loads the others as they come, prefetched at half a gun)
  host.on('warmWeapons',ids=>{for(const g of ladder)if(!data.weapons[g.id].lazyLoad||g===ladder[0])ids.add(g.id);});
  // a new game starts at the bottom (progression's loadout on reset comes first; the guns are swapped here)
  host.on('reset',()=>{gg.i=0;gg.done=false;gg.base=session.totalScore;gg.t0=session.time;pendingArm=false;wasDown=false;arm(false);});
  gg.base=session.totalScore;arm(false);
  return gg;
}
