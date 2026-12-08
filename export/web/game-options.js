// Game options (menu revamp phase 3, 2026-12-08): the leader's rules for a match, chosen on the Play screen's GAME OPTIONS
// panel and carried to the game page in the URL as ?opts=<code> (every co-op player gets the leader's page, so the same
// code). The game applies them in mods/game-options; mod-loader.js reads `skipMods` (Classic) before any mod loads.
//   OPTIONS: the panel's rows. readOpts(search) / encodeOpts(o) / decodeOpts(code); rewards(o) -> {xp, record, custom, notes}.
export const OPTIONS=[
  {id:'difficulty',name:'Difficulty',def:'normal',choices:[
    ['casual','Casual','Zombies have 0.7x health and hit for 0.7x'],['normal','Normal','The standard game'],
    ['hardened','Hardened','Zombies have 1.3x health and hit for 1.3x · +10% XP'],['realistic','Realistic','1.6x health and damage, no hit markers · +25% XP']]},
  {id:'round',name:'Starting round',def:1,choices:[1,5,10,15,20,25].map(n=>[n,'Round '+n,n>1?'No best-round record on this map':''])},
  {id:'points',name:'Starting points',def:500,choices:[500,1500,5000,10000].map(n=>[n,n.toLocaleString('en-US'),n>1500?'Half XP':''])},
  {id:'perks',name:'Perk limit',def:0,choices:[[4,'4 perks',''],[6,'6 perks',''],[0,'Unlimited','']]},
  {id:'powerups',name:'Power-ups',def:1,choices:[[1,'On',''],[0,'Off','Zombies drop nothing']]},
  {id:'box',name:'Mystery Box',def:1,choices:[[1,'On',''],[0,'Off','The box can\'t be used']]},
  {id:'revive',name:'Revive time',def:3,choices:[[4,'4 s',''],[3,'3 s',''],[2,'2 s','']]},
];
export const MUTATORS=[
  ['headshots','Headshots Only','Only hits to the head hurt zombies'],
  ['sprinters','Sprinters','Every zombie runs from round 1'],
  ['lowgrav','Low Gravity','You jump higher and fall slower'],
  ['pistols','Pistols Only','Wall buys and the box give pistols only'],
  ['classic','Classic','No classes, gobblegums or Bloodstreaks'],
];
export const DIFFICULTY={casual:{hp:.7,dmg:.7,xp:1},normal:{hp:1,dmg:1,xp:1},hardened:{hp:1.3,dmg:1.3,xp:1.1},realistic:{hp:1.6,dmg:1.6,xp:1.25,noHitmarkers:true}};
export const CLASSIC_SKIP=['classes','gobblegums','bloodstreaks'];
export const defaults=()=>({...Object.fromEntries(OPTIONS.map(o=>[o.id,o.def])),mut:[]});
// any value not offered goes back to its default (the code comes from a URL anyone can edit)
export function clean(o){
  const d=defaults(),out={};if(!o||typeof o!=='object')return d;
  for(const opt of OPTIONS)out[opt.id]=opt.choices.some(([v])=>v===o[opt.id])?o[opt.id]:d[opt.id];
  out.mut=Array.isArray(o.mut)?MUTATORS.map(([id])=>id).filter(id=>o.mut.includes(id)):[];
  return out;
}
export const isDefault=o=>{const d=defaults();o=clean(o);return OPTIONS.every(x=>o[x.id]===d[x.id])&&!o.mut.length;};
// compact and readable: d=hardened.r=10.p=5000.m=headshots+sprinters (defaults left out)
const SHORT={difficulty:'d',round:'r',points:'p',perks:'k',powerups:'u',box:'b',revive:'v'};
export function encodeOpts(o){
  o=clean(o);const d=defaults();
  const parts=OPTIONS.filter(x=>o[x.id]!==d[x.id]).map(x=>SHORT[x.id]+'='+o[x.id]);if(o.mut.length)parts.push('m='+o.mut.join('+'));
  return parts.join('.');
}
export function decodeOpts(code){
  const o={},long=Object.fromEntries(Object.entries(SHORT).map(([k,v])=>[v,k]));
  for(const part of String(code||'').split('.')){const [k,v]=part.split('=');if(k==='m'){o.mut=String(v||'').split(/[+ ]/);continue;}
    const id=long[k];if(!id)continue;o[id]=id==='difficulty'?v:Number(v);}
  return clean(o);
}
export const readOpts=(search=globalThis.location?.search??'')=>decodeOpts(new URLSearchParams(search).get('opts'));
export const skipMods=o=>o.mut.includes('classic')?CLASSIC_SKIP:[];
// XP multiplier and whether the match can set records. Starting above round 1 or any mutator: no best-round record.
export function rewards(o){
  o=clean(o);const diff=DIFFICULTY[o.difficulty]??DIFFICULTY.normal,notes=[];
  let xp=diff.xp;if(diff.xp>1)notes.push(`+${Math.round((diff.xp-1)*100)}% XP`);
  if(o.points>1500){xp*=.5;notes.push('half XP (starting points)');}
  const record=o.round===1&&!o.mut.length;if(!record)notes.push('no records');
  return {xp,record,custom:!isDefault(o),notes};
}
// one line for the Play screen and the pause menu: "Hardened · Round 10 · Headshots Only"
export function describe(o){
  o=clean(o);const d=defaults(),bits=[];
  for(const x of OPTIONS){if(o[x.id]===d[x.id])continue;const c=x.choices.find(([v])=>v===o[x.id]);
    bits.push(x.id==='difficulty'?c[1]:x.id==='round'?c[1]:x.id==='points'?c[1]+' points':x.id==='perks'?c[1]:x.id==='revive'?'Revive '+c[1]:x.name+' off');}
  for(const id of o.mut)bits.push(MUTATORS.find(m=>m[0]===id)[1]);
  return bits.join(' · ')||'Standard rules';
}
