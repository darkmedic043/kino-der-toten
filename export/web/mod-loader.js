// Local mod support (not part of upstream). See mods/README.md.
//
// mods/mods.json lists enabled mod folders in load order. Each folder has a
// mod.json manifest that may name a data patch (merged into game-data.json
// before the game builds anything) and a script (an ES module whose default
// export receives the ModHost API once the game has loaded). A manifest may list
// "maps" (only these map ids) or "skipMaps" (not these); the engine sets mapId.

// Core systems (2026-10-15): these used to be optional mods and are now part of the game. The engine and the main
// menu always load them, whatever mods.json says, at their usual place in the load order (mods.json keeps listing them
// so the order with the other mods stays exact: lighting first, weapon-levels before progression, hud-bo7 after every
// HUD it restyles). Their folders stay under mods/ because tools, the Rind installer and other mods use those paths.
// The MODS tab lists them as built in. In load order:
import {readOpts,skipMods} from './game-options.js';
export const CORE_MODS=['lighting','fx','map-materials','ammo-counters','player-health','movement','fall-damage','double-tap',
  'perks-plus','weapon-levels','progression','characters','hud','operator-weapons','scoreboard','hud-bo7'];
export const isCoreMod=id=>CORE_MODS.includes(id);
// mods.json's list with any missing core system put back after the core system before it (or first).
export function withCore(enabled){
  const out=[...enabled];
  CORE_MODS.forEach((id,i)=>{if(out.includes(id))return;const prev=CORE_MODS.slice(0,i).reverse().find(c=>out.includes(c));
    out.splice(prev?out.indexOf(prev)+1:0,0,id);console.warn(`[mods] core system ${id} missing from mods.json: loaded anyway`);});
  return out;
}

const isObject=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);

// Objects merge recursively, arrays and scalars replace, null deletes a key.
// An array target patched with {add:[...],remove:[...]} is edited in place.
export function mergePatch(target,patch){
  if(Array.isArray(target)&&isObject(patch)&&('add' in patch||'remove' in patch)){
    const removed=new Set(patch.remove??[]);
    return [...target.filter(v=>!removed.has(v)),...(patch.add??[]).filter(v=>!target.includes(v)||removed.has(v))];
  }
  if(!isObject(target)||!isObject(patch))return structuredClone(patch);
  const out={...target};
  for(const [key,value] of Object.entries(patch)){
    if(value===null)delete out[key];
    else out[key]=key in out?mergePatch(out[key],value):structuredClone(value);
  }
  return out;
}

// A weapon with "extends":"<id>" starts as a copy of that weapon (models,
// animations, sounds, upgrade) and overrides only the fields it lists.
export function resolveWeapons(data){
  const weapons=data.weapons,resolving=new Set();
  const resolve=id=>{
    const w=weapons[id];if(!w?.extends)return w;
    if(resolving.has(id))throw new Error(`weapon ${id}: circular "extends"`);
    resolving.add(id);
    const base=resolve(w.extends);if(!base)throw new Error(`weapon ${id}: unknown base weapon "${w.extends}"`);
    const {extends:_,...own}=w;weapons[id]={...mergePatch(base,own),id,baseId:base.baseId??base.id};
    resolving.delete(id);return weapons[id];
  };
  for(const id of Object.keys(weapons))resolve(id);
  return data;
}

export class ModHost {
  // camera / hideViewmodel let a mod take over rendering (e.g. third person).
  constructor(base='mods/'){this.base=new URL(base,document.baseURI);this.mods=[];this.handlers=new Map();this.errors=[];this.camera=null;this.hideViewmodel=false;this.owners=new WeakMap();this.setupMod=null;this.warmObjects=[];}   // warmObjects: objects a mod shows only later (effect sprites), pushed during setup; the engine compiles their shaders while loading
  on(event,fn){if(this.setupMod&&!this.owners.has(fn))this.owners.set(fn,this.setupMod);if(!this.handlers.has(event))this.handlers.set(event,[]);this.handlers.get(event).push(fn);return()=>this.off(event,fn);}
  off(event,fn){const list=this.handlers.get(event);if(list)list.splice(list.indexOf(fn)>>>0,1);}
  emit(event,...args){
    // per-frame 'update' handlers are timed per mod while the engine is profiling a played frame (perf-diag.js)
    if(event==='update'&&this.profiling&&this.perf){for(const fn of this.handlers.get(event)??[]){const t=performance.now();try{fn(...args);}catch(error){this.report(`${event} handler`,error);}this.perf.mod(this.owners.get(fn)??'?',performance.now()-t);}return;}
    for(const fn of this.handlers.get(event)??[]){try{fn(...args);}catch(error){this.report(`${event} handler`,error);}}
  }
  report(where,error){console.error(`[mods] ${where}:`,error);this.errors.push(`${where}: ${error?.message??error}`);}
  async fetchJson(url){const r=await fetch(url);if(!r.ok)throw new Error(`${url.pathname??url} HTTP ${r.status}`);return r.json();}

  // Reads the manifests and returns game data with every data patch applied.
  async load(data){
    let list;
    try{list=(await this.fetchJson(new URL('mods.json',this.base))).enabled??[];}
    catch(error){this.report('mods.json',error);list=[];}
    list=withCore(list);
    {const skip=skipMods(readOpts());if(skip.length)list=list.filter(id=>!skip.includes(id));}   // game options: Classic leaves out classes, gobblegums and Bloodstreaks
    for(const id of list){
      const url=new URL(id+'/',this.base);
      try{
        const manifest=await this.fetchJson(new URL('mod.json',url));
        if(this.mapId&&(manifest.maps&&!manifest.maps.includes(this.mapId)||manifest.skipMaps?.includes(this.mapId)))continue;   // not for this map
        const mod={id,url,manifest,name:manifest.name??id,core:isCoreMod(id)};
        for(const file of [manifest.data??[]].flat())data=mergePatch(data,await this.fetchJson(new URL(file,url)));
        // A script may export prepare(data) to adjust data before the game builds anything.
        if(manifest.script){mod.module=await import(new URL(manifest.script,url).href);if(mod.module.prepare)data=(await mod.module.prepare(data,mod))??data;}
        this.mods.push(mod);
      }catch(error){this.report(`mod ${id}`,error);}
    }
    try{resolveWeapons(data);}catch(error){this.report('weapons',error);}
    if(data.boxPool)data.boxPool=data.boxPool.filter(id=>data.weapons[id]||data.equipment?.[id]);
    return data;
  }

  // Wraps game objects so mods can observe them, then runs each mod script.
  async start(api){
    this.api=api;const {session,enemies}=api,host=this;
    let lastHit=null;
    wrap(session,'scoreHit',(original,killed,head,melee,tempo)=>{if(killed)lastHit={head:!!head,melee:!!melee};return original(killed,head,melee,tempo);});
    wrap(enemies,'onKill',(original,z,...rest)=>{const result=original(z,...rest);if(z){host.emit('kill',{enemy:z,kind:z.kind,head:lastHit?.head??false,melee:lastHit?.melee??false,remote:!!host.remoteDamage});lastHit=null;}return result;});
    wrap(session,'nextRound',(original)=>{const finished=session.round;const result=original();host.emit('roundEnd',{round:finished});return result;});
    wrap(session,'reset',(original)=>{const result=original();host.emit('reset');return result;});
    wrap(session,'damage',(original,n)=>{
      const event={amount:n};host.emit('beforeDamage',event);
      const before=session.phase,result=original(event.amount);
      if(session.phase==='gameover'&&before!=='gameover')host.emit('gameOver',{round:session.round,kills:session.kills});
      return result;
    });
    wrap(session,'addPoints',(original,n)=>{const event={amount:n};host.emit('beforePoints',event);return original(event.amount);});
    wrap(enemies,'hurt',(original,z,damage,head,melee,cause,score)=>{
      const event={enemy:z,amount:damage,head,melee,cause:cause??(melee?'melee':'bullet')};host.emit('beforeEnemyDamage',event);
      return original(z,event.amount,head,melee,cause,score);
    });
    for(const mod of this.mods){
      if(!mod.manifest.script)continue;
      try{
        const module=mod.module??await import(new URL(mod.manifest.script,mod.url).href);
        this.setupMod=mod.id;   // handlers registered while it sets up are its own (perf-diag per-mod timing)
        const on=(event,fn)=>{if(!this.owners.has(fn))this.owners.set(fn,mod.id);return this.on(event,fn);};
        const t0=performance.now();await module.default?.({...api,mod,host,on,emit:this.emit.bind(this)});
        mod.setupMs=Math.round(performance.now()-t0);if(mod.setupMs>=250)(this.slowSetups??=[]).push(mod.id+':'+mod.setupMs);   // loading-screen time per mod (engine.js logs it)
      }catch(error){this.report(`mod ${mod.id} script`,error);}
      this.setupMod=null;
    }
    if(this.slowSetups)console.info('[mods] slow setups (ms):',this.slowSetups.join(' '));
    this.emit('ready');
  }
}

function wrap(object,name,fn){
  const original=object[name]?.bind(object);if(!original)return;
  object[name]=(...args)=>fn(original,...args);
}
