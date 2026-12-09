// Game options (menu revamp phase 3, 2026-12-08): the leader's rules for a match, chosen on the Play screen's GAME OPTIONS
// panel and carried to the game page in the URL as ?opts=<code> (every co-op player gets the leader's page, so the same
// code). The game applies them in mods/game-options; mod-loader.js reads `skipMods` (Classic) before any mod loads.
//   OPTIONS: the panel's rows (more added 2026-12-08: round break, zombie count, dog rounds, points earned, Pack-a-Punch, wall buys). readOpts(search) / encodeOpts(o) / decodeOpts(code); rewards(o) -> {xp, record, custom, notes}.
// group = the panel's heading; fmt(label) = its words in describe(); easy = this value leaves the best-round record off
export const OPTIONS=[
  {id:'difficulty',group:'Match',name:'Difficulty',def:'normal',fmt:c=>c,choices:[
    ['casual','Casual','Zombies have 0.7x health and hit for 0.7x'],['normal','Normal','The standard game'],
    ['hardened','Hardened','Zombies have 1.3x health and hit for 1.3x · +10% XP'],['realistic','Realistic','1.6x health and damage, no hit markers · +25% XP']]},
  {id:'round',group:'Match',name:'Starting round',def:1,fmt:c=>c,choices:[1,5,10,15,20,25].map(n=>[n,'Round '+n,n>1?'No best-round record on this map':''])},
  {id:'points',group:'Match',name:'Starting points',def:500,fmt:c=>c+' points',choices:[500,1500,5000,10000].map(n=>[n,n.toLocaleString('en-US'),n>1500?'Half XP':''])},
  {id:'brk',group:'Match',name:'Round break',def:10,fmt:c=>c+' breaks',choices:[[4,'Short','4 s between rounds'],[10,'Normal','10 s between rounds'],[25,'Long','25 s between rounds']]},
  {id:'zc',group:'Zombies',name:'Zombie count',def:100,fmt:c=>c+' zombies',choices:[[50,'0.5x','Half the zombies each round · no records',1],[100,'1x',''],[150,'1.5x','Half as many again each round'],[200,'2x','Twice the zombies each round']]},
  {id:'dogs',group:'Zombies',name:'Dog rounds',def:1,fmt:()=>'No dog rounds',choices:[[1,'On',''],[0,'Off','No Hellhound rounds · no records',1]]},
  {id:'powerups',group:'Zombies',name:'Power-ups',def:1,fmt:()=>'Power-ups off',choices:[[1,'On',''],[0,'Off','Zombies drop nothing']]},
  {id:'earn',group:'Player',name:'Points earned',def:100,fmt:c=>c+' points earned',choices:[[50,'0.5x','Every kill and hit pays half'],[100,'1x',''],[200,'2x','Every kill and hit pays double · half XP, no records',1]]},
  {id:'perks',group:'Player',name:'Perk limit',def:0,fmt:c=>c,choices:[[2,'2 perks',''],[4,'4 perks',''],[6,'6 perks',''],[0,'Unlimited','']]},
  {id:'revive',group:'Player',name:'Revive time',def:3,fmt:c=>'Revive '+c,choices:[[4,'4 s',''],[3,'3 s',''],[2,'2 s','']]},
  {id:'box',group:'Map',name:'Mystery Box',def:1,fmt:()=>'Mystery Box off',choices:[[1,'On',''],[0,'Off','The box can\'t be used']]},
  {id:'pap',group:'Map',name:'Pack-a-Punch',def:1,fmt:()=>'Pack-a-Punch off',choices:[[1,'On',''],[0,'Off','No weapon upgrades']]},
  {id:'walls',group:'Map',name:'Wall buys',def:1,fmt:()=>'Wall buys off',choices:[[1,'On',''],[0,'Off','Guns come from the box only (ammo still sells)']]},
];
export const MUTATORS=[
  ['headshots','Headshots Only','Only hits to the head hurt zombies'],
  ['sprinters','Sprinters','Every zombie runs from round 1'],
  ['walkers','Walkers','No zombie ever runs, at any round'],
  ['oneshot','One Shot','Any hit kills a zombie (like a permanent Insta-Kill)'],
  ['bottomless','Bottomless Clip','Guns never need reloading'],
  ['noregen','No Regen','Health only comes back from perks and revives'],
  ['vampire','Vampire','Every kill heals you a little'],
  ['lowgrav','Low Gravity','You jump higher and fall slower'],
  ['pistols','Pistols Only','Wall buys and the box give pistols only'],
  ['classic','Classic','No classes, gobblegums or Bloodstreaks'],
];
export const EXCLUSIVE=[['sprinters','walkers']];   // picking one drops the other
export const DIFFICULTY={casual:{hp:.7,dmg:.7,xp:1},normal:{hp:1,dmg:1,xp:1},hardened:{hp:1.3,dmg:1.3,xp:1.1},realistic:{hp:1.6,dmg:1.6,xp:1.25,noHitmarkers:true}};
export const CLASSIC_SKIP=['classes','gobblegums','bloodstreaks'];
export const defaults=()=>({...Object.fromEntries(OPTIONS.map(o=>[o.id,o.def])),mut:[]});
// any value not offered goes back to its default (the code comes from a URL anyone can edit)
export function clean(o){
  const d=defaults(),out={};if(!o||typeof o!=='object')return d;
  for(const opt of OPTIONS)out[opt.id]=opt.choices.some(([v])=>v===o[opt.id])?o[opt.id]:d[opt.id];
  out.mut=Array.isArray(o.mut)?MUTATORS.map(([id])=>id).filter(id=>o.mut.includes(id)):[];
  for(const [a,b] of EXCLUSIVE)if(out.mut.includes(a)&&out.mut.includes(b))out.mut=out.mut.filter(x=>x!==b);
  return out;
}
export const isDefault=o=>{const d=defaults();o=clean(o);return OPTIONS.every(x=>o[x.id]===d[x.id])&&!o.mut.length;};
// compact and readable: d=hardened.r=10.p=5000.m=headshots+sprinters (defaults left out)
const SHORT={difficulty:'d',round:'r',points:'p',perks:'k',powerups:'u',box:'b',revive:'v',brk:'t',zc:'z',dogs:'g',earn:'e',pap:'a',walls:'w'};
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
  if(o.points>1500||o.earn>100){xp*=.5;notes.push(o.earn>100?'half XP (points earned)':'half XP (starting points)');}
  const easy=OPTIONS.some(x=>x.choices.find(([v])=>v===o[x.id])?.[3]);
  const record=o.round===1&&!o.mut.length&&!easy;if(!record)notes.push('no records');
  return {xp,record,custom:!isDefault(o),notes};
}
// one line for the Play screen and the pause menu: "Hardened · Round 10 · Headshots Only"
export function describe(o){
  o=clean(o);const d=defaults(),bits=[];
  for(const x of OPTIONS){if(o[x.id]===d[x.id])continue;const c=x.choices.find(([v])=>v===o[x.id]);
    bits.push(x.fmt(c[1]));}
  for(const id of o.mut)bits.push(MUTATORS.find(m=>m[0]===id)[1]);
  return bits.join(' · ')||'Standard rules';
}
