// Account sync (not part of upstream). Progress always lives in localStorage;
// when signed in it is mirrored to the server (/api/profile), newest copy wins.
// Tracked keys are caught at localStorage.setItem, so game code needs no changes.
import { mergeAkimboSaves } from './mods/weapon-levels/akimbo.js';

const TRACKED=/^kino\.(mods\.progression|mods\.classes|mods\.career|mods\.gobblegums|mods\.bank|mods\.armory|mods\.radio|mods\.journal|mods\.terminal|mods\.prestige|mods\.research|mods\.credits|mods\.shop|mods\.pass|mods\.charms|mods\.stickers|mods\.presets|mods\.gungame|mods\.shelterKit|settings|best(\..+)?)$/;
const STAMP='kino.cloud.updatedAt';
// The server's stamp when this copy last came into step with it, and this browser's (or Rind partition's) own id: a
// device may only replace a save it has seen, or wrote itself (.tools/save-guard.mjs).
const BASE='kino.cloud.base',DEVICE='kino.cloud.device';
// whose progress the local copy is (the account's public id): set on every sync. Rind keeps each account in its own
// storage, but a browser can see several accounts sign in one after another.
const OWNER='kino.cloud.owner';
const store=(()=>{try{return localStorage;}catch{return null;}})();
const rawSet=store?Storage.prototype.setItem.bind(store):()=>{};
let account={signedIn:false},pushTimer=0,pulling=false;
const listeners=new Set();
export const onAccountChange=fn=>{listeners.add(fn);return()=>listeners.delete(fn);};
const emit=()=>{for(const fn of listeners)fn(account);};
export const getAccount=()=>account;

function snapshot(){
  const keys={};for(let i=0;i<store.length;i++){const k=store.key(i);if(TRACKED.test(k))keys[k]=store.getItem(k);}
  return {updatedAt:+(store.getItem(STAMP)||0),keys};
}
function device(){
  let id=store.getItem(DEVICE);
  if(!id){id=crypto.randomUUID?.()??String(Math.random()).slice(2);rawSet(DEVICE,id);}
  return id;
}
async function push(){
  if(!account.signedIn)return;
  const base=store.getItem(BASE);
  const doc={...snapshot(),device:device(),...(base!=null&&{base:+base})};
  try{
    const r=await fetch('/api/profile',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(doc),keepalive:true,credentials:'same-origin'});
    if(r.status===409)console.warn('[cloud] another device saved since this page loaded: this copy was filed, not applied (the next load takes the newer one)');
  }catch{}
}
function dirty(){rawSet(STAMP,String(Date.now()));clearTimeout(pushTimer);pushTimer=setTimeout(push,2000);}
if(store){
  const original=Storage.prototype.setItem;
  Storage.prototype.setItem=function(k,v){original.call(this,k,v);if(this===store&&!pulling&&TRACKED.test(k))dirty();};
  addEventListener('pagehide',()=>{if(pushTimer){clearTimeout(pushTimer);push();}});
  migrate();
}
// Saves from before a change of weapon ids are rewritten in place: dual-wield pairs became their single gun's Akimbo
// attachment (2026-10-23), so a pair's levels, camo progress and stats move onto the single gun. This must not stamp the
// copy (rawSet): it runs before the sync, and a stamp of now made an old device's copy the newest, which then replaced
// the account's save (2026-11-01).
function migrate(){
  for(const k of Object.keys(snapshot().keys)){const v=mergeAkimboSaves(k,store.getItem(k));if(v!=null)rawSet(k,v);}
}

// Newest wins: server copy replaces local keys, or local progress is uploaded.
async function sync(){
  const r=await fetch('/api/profile',{credentials:'same-origin'});if(!r.ok)return;
  const remote=await r.json();
  // Progress left here by another account is never uploaded to this one (newest-wins would hand it over): it is dropped
  // and this account's own copy comes down.
  const owner=store.getItem(OWNER);
  if(owner&&account.id&&owner!==account.id){
    pulling=true;try{for(const k of Object.keys(snapshot().keys))store.removeItem(k);store.removeItem(STAMP);store.removeItem(BASE);}finally{pulling=false;}
  }
  if(account.id)rawSet(OWNER,account.id);
  const local=snapshot();
  const base=store.getItem(BASE);
  // Another device saved since this one last saw the server: its copy wins whatever the clocks say. Anything this device
  // changed meanwhile goes up first, and the server files it instead of applying it.
  const moved=!!remote.keys&&base!=null&&remote.device!==device()&&remote.updatedAt!==+base;
  if(moved&&local.updatedAt>+base)await push();
  if(remote.keys&&(moved||(remote.updatedAt??0)>local.updatedAt)){
    pulling=true;
    try{for(const [k,v] of Object.entries(remote.keys))rawSet(k,v);mergeRewards(local.keys);rawSet(STAMP,String(remote.updatedAt));rawSet(BASE,String(remote.updatedAt));}finally{pulling=false;}
    migrate();
    dispatchEvent(new Event('kino-cloud-pulled'));
  }else if(local.updatedAt>(remote.updatedAt??-1)||!remote.keys){
    if(remote.keys){pulling=true;try{mergeRewards(remote.keys);}finally{pulling=false;}}
    await push();
    rawSet(BASE,String(local.updatedAt));
  }else{pulling=true;try{mergeRewards(remote.keys);}finally{pulling=false;}rawSet(BASE,String(remote.updatedAt));}
}

// Map rewards (profile.rewards) only get added, whichever copy wins: take the other copy's into the stored profile.
function mergeRewards(keys){
  const K='kino.mods.progression';
  try{
    const other=JSON.parse(keys?.[K]??'{}').rewards;if(!other)return;
    const p=JSON.parse(store.getItem(K)??'null');if(!p||Object.keys(other).every(k=>p.rewards?.[k]))return;
    p.rewards={...other,...p.rewards};rawSet(K,JSON.stringify(p));
  }catch{}
}
async function start(){
  try{
    const me=await fetch('/api/me',{credentials:'same-origin'});if(!me.ok)return;
    account=await me.json();if(account.signedIn)await sync();
  }catch{}finally{emit();}
}
// Pages await this before reading the profile.
export const cloudReady=store?Promise.race([start(),new Promise(r=>setTimeout(r,4000))]):Promise.resolve();

// ---- Discord sign-in -----------------------------------------------------------
export async function signInConfig(){try{return await fetch('/api/config').then(r=>r.json());}catch{return {};}}
// Renders a "Sign in with Discord" button into `el` (a full-page redirect).
export async function renderSignInButton(el){
  const cfg=await signInConfig();
  if(cfg.signIn!=='discord'){el.textContent='Sign-in is not set up on this server yet.';return false;}
  // Sessions belong to the public https site; elsewhere, point players there.
  if(cfg.publicUrl&&new URL(cfg.publicUrl).origin!==location.origin){el.innerHTML=`<a class="signin-link" href="${cfg.publicUrl}/">Sign in on ${new URL(cfg.publicUrl).host}</a> to save progress online.`;return false;}
  el.innerHTML='<a class="discord-btn" href="/api/auth/discord"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M20.3 4.4A19.8 19.8 0 0 0 15.4 3l-.6 1.3a18.3 18.3 0 0 0-5.6 0L8.6 3a19.7 19.7 0 0 0-4.9 1.5C.6 9.1-.3 13.6.1 18.1A19.9 19.9 0 0 0 6.1 21l1.3-2.1a12.9 12.9 0 0 1-2-1l.5-.4a14.2 14.2 0 0 0 12.2 0l.5.4c-.6.4-1.3.7-2 1l1.3 2.1a19.8 19.8 0 0 0 6-3c.5-5.2-.8-9.7-3.6-13.6ZM8.5 15.4c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Zm7 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Z"/></svg>SIGN IN WITH DISCORD</a>';
  return true;
}
// Own profile picture in place of the Discord one (any image, cropped and re-encoded by the page as a small WebP/PNG
// data URL); shown on the site, to friends, the party, in co-op and in Rind. resetPicture goes back to Discord's.
async function pictureCall(method,body){
  const r=await fetch('/api/me/picture',{method,credentials:'same-origin',headers:body?{'content-type':'application/json'}:{},body:body?JSON.stringify(body):undefined});
  const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error||'upload failed');
  account={...account,picture:j.picture,customPicture:j.customPicture};emit();return j;
}
export const setPicture=image=>pictureCall('POST',{image});
export const resetPicture=()=>pictureCall('DELETE');
export async function signOut(){
  try{await fetch('/api/auth/logout',{method:'POST',credentials:'same-origin'});}catch{}
  account={signedIn:false};emit();
}
