// Game options (menu revamp phase 3, 2026-12-08): the leader's rules for a match, chosen on the Play screen's GAME OPTIONS
// panel and carried to the game page in the URL as ?opts=<code> (every co-op player gets the leader's page, so the same
// code). The game applies them in mods/game-options; mod-loader.js reads `skipMods` (Classic) before any mod loads.
//   OPTIONS: the panel's rows (more added 2026-12-08: round break, zombie count, dog rounds, points earned, Pack-a-Punch, wall buys). readOpts(search) / encodeOpts(o) / decodeOpts(code); rewards(o) -> {xp, record, custom, notes}.
// group = the panel's heading; fmt(label) = its words in describe(); easy = this value leaves the best-round record off
export const OPTIONS=[
  {id:'difficulty',group:'Match',name:'Difficulty',def:'normal',fmt:c=>c,choices:[
    ['casual','Casual','Zombies have 0.7x health and hit for 0.7x'],['normal','Normal','The standard game'],
    ['hardened','Hardened','Zombies have 1.3x health and hit for 1.3x · +10% XP'],['realistic','Realistic','1.6x health and damage, no hit markers · +25% XP']]},
  {id:'round',hide:'shelter',group:'Match',name:'Starting round',def:1,fmt:c=>c,choices:[1,5,10,15,20,25].map(n=>[n,'Round '+n,n>1?'No best-round record on this map':''])},
  {id:'points',hide:'shelter',group:'Match',name:'Starting points',def:500,fmt:c=>c+' points',choices:[500,1500,5000,10000].map(n=>[n,n.toLocaleString('en-US'),n>1500?'Half XP':''])},
  {id:'brk',hide:'shelter',group:'Match',name:'Round break',def:10,fmt:c=>c+' breaks',choices:[[4,'Short','4 s between rounds'],[10,'Normal','10 s between rounds'],[25,'Long','25 s between rounds']]},
  {id:'zc',group:'Zombies',name:'Zombie count',def:100,fmt:c=>c+' zombies',choices:[[50,'0.5x','Half the zombies each round · no records',1],[100,'1x',''],[150,'1.5x','Half as many again each round'],[200,'2x','Twice the zombies each round']]},
  {id:'dogs',hide:'shelter',group:'Zombies',name:'Dog rounds',def:1,fmt:()=>'No dog rounds',choices:[[1,'On',''],[0,'Off','No Hellhound rounds · no records',1]]},
  {id:'earn',hide:'shelter',group:'Player',name:'Points earned',def:100,fmt:c=>c+' points earned',choices:[[50,'0.5x','Every kill and hit pays half'],[100,'1x',''],[200,'2x','Every kill and hit pays double · half XP, no records',1]]},
  {id:'perks',group:'Player',name:'Perk limit',def:0,fmt:c=>c,choices:[[2,'2 perks','2 perks · each costs its own price, no price ladder'],[4,'4 perks','4 perks · each costs its own price, no price ladder'],[6,'6 perks','6 perks · each costs its own price, no price ladder'],[0,'Unlimited','']]},
  {id:'revive',group:'Player',name:'Revive time',def:3,fmt:c=>'Revive '+c,choices:[[4,'4 s',''],[3,'3 s',''],[2,'2 s','']]},
  {id:'box',hide:['gungame','shelter'],group:'Map',name:'Mystery Box',def:1,fmt:()=>'Mystery Box off',choices:[[1,'On',''],[0,'Off','The box can\'t be used']]},
  {id:'pap',hide:['gungame','shelter'],group:'Map',name:'Pack-a-Punch',def:1,fmt:()=>'Pack-a-Punch off',choices:[[1,'On',''],[0,'Off','No weapon upgrades']]},
  {id:'walls',hide:['gungame','shelter'],group:'Map',name:'Wall buys',def:1,fmt:()=>'Wall buys off',choices:[[1,'On',''],[0,'Off','Guns come from the box only (ammo still sells)']]},
  {id:'rate',group:'Power-ups',name:'Drop rate',def:100,fmt:c=>c+' drop rate',choices:[[50,'0.5x','Half as many drops, at most 2 a round'],[100,'1x',''],[200,'2x','Twice the drops, up to 8 a round · no records',1]]},
  {id:'dur',group:'Power-ups',name:'Duration',def:100,fmt:c=>c+' power-up time',choices:[[50,'0.5x','Timed power-ups last half as long'],[100,'1x',''],[200,'2x','Timed power-ups last twice as long · no records',1]]},
  // Gun Game (2026-12-09): rows with `only` show and count only in that mode (mods/game-options/gungame.js)
  {id:'ggOrder',only:'gungame',group:'Gun Game',name:'Order',def:'fixed',fmt:c=>c,choices:[['fixed','Pack order','Each gun once, in the pack\'s order'],['pair','Gun, then packed','Each gun, then its Pack-a-Punched version'],['half','All, then all packed','The whole ladder, then all of it again Pack-a-Punched']]},
  // Shelter (2026-12-10): day/night base defence (mods/shelter, docs/fork/shelter.md)
  {id:'shNights',only:'shelter',group:'Shelter',name:'Nights',def:10,fmt:c=>c==='Endless'?'endless nights':c+' nights',choices:[[10,'10','Survive 10 nights to win'],[15,'15',''],[20,'20',''],[0,'Endless','No last night: hold out as long as you can']]},
  {id:'shDay',only:'shelter',group:'Shelter',name:'Day length',def:100,fmt:c=>c+' days',choices:[[70,'Short','Days are 0.7x as long'],[100,'Normal','Day 1 is 4:00, then 3:30, 3:00 from day 6'],[140,'Long','Days are 1.4x as long']]},
  {id:'ggLen',only:'gungame',group:'Gun Game',name:'Guns',def:15,fmt:c=>c==='All'?'every gun':c+' guns',choices:[[10,'10','A preset pack picks 10 guns, spread over its classes'],[15,'15',''],[20,'20',''],[0,'All','Every gun of a preset pack (custom packs always use all of theirs)']]},
];
// Modes (2026-12-09): the Play screen's switch. A mode other than survival sets no best-round records.
export const MODES=[['survival','Survival','Survive the night, round after round'],['shelter','Shelter','Scavenge and build by day, hold the Core by night'],['gungame','Gun Game','Climb a ladder of guns: earn points on each to move to the next; the last gun wins']];
// The Play screen's mode menu (2026-12-12, home.js openModes): what each mode is about, in a few lines for a new player.
export const MODE_INFO={
  survival:{tag:'The classic: hold out round after round',basics:['Zombies come in rounds, each bigger and faster than the last.','Kills, hits and boarding up windows earn points: spend them on doors, wall guns, perks and the Mystery Box.','Pack-a-Punch your guns, grab power-ups, and chase the map\'s Easter egg if it has one.','Go down and a teammate can revive you. When everyone is down, the game is over.'],
    goal:'Survive as long as you can. Your best round on each map is saved.',notes:['Solo or co-op, up to 4 players','Game Options: rules, mutators and power-ups']},
  shelter:{tag:'Build a base by day, hold the Core by night',basics:['Day: head out and gather Scrap, Parts and Fuel from piles around the map, then carry it home to the Core.','Press B to build: walls, barricades, gates, turrets, weapon mounts and perk machines on a grid around the Core.','Night: the horde comes for the Core, with special zombies, surges and a boss. Zombies tear at anything in their way.','Hold F to put barricade boards back, repair walls with Scrap, and raise the Core\'s tier at the terminal to unlock more.'],
    goal:'Keep the Core standing for the nights you chose. If it breaks, the shelter falls.',notes:['Solo or co-op, up to 4 players; the team shares one stockpile','Pick up to 6 of your guns for the Weapon Mounts to sell (Game Options)']},
  gungame:{tag:'A race up a ladder of guns',basics:['You hold one gun at a time. Points you earn with it (kills and hits) fill its bar.','Fill the bar and you move up to the next gun on the ladder; Pack-a-Punched rungs come already upgraded.','No Mystery Box, wall buys or Pack-a-Punch: the ladder hands out every gun.','Spend points on doors and perks freely: spending never sets you back.'],
    goal:'Earn the points on the last gun to win. Your best time per map and ladder is saved.',notes:['In co-op it is a race: everyone climbs their own ladder, the first to finish wins','Pick a pack (by game or your own), its length and order in Game Options']},
};
// Gun Game packs: presets by game (the guns home.js finds for that game in games.json, sorted pistols first, wonder weapons
// last) and three custom packs (kino.mods.gungame packs[i]). The match gets the ladder itself in `ladder` (L=), so the
// game page never needs the pack logic: ids in order, '!' after an id = that entry Pack-a-Punched.
export const GG_PACKS=[['bo1','Black Ops'],['bo7','Black Ops 7'],['aw','Advanced Warfare'],['codol','CoD Online'],['mix','Mixed']];
export const GG_CUSTOM=['c1','c2','c3'],GG_KEY='kino.mods.gungame';
const LADDER_ID=/^[a-z0-9_]{2,48}!?$/,LADDER_MAX=60;
// Shelter kit (2026-12-12): up to 6 of your own guns, the ones your shelter's Weapon Mounts can sell (the team's kits
// together in co-op); the first pistol in it is the gun you start with. Per player, not a match option (mods/shelter/fixtures.js).
export const SH_KIT_KEY='kino.mods.shelterKit',SH_KIT_MAX=6;
export function readKit(){try{const v=JSON.parse(localStorage.getItem(SH_KIT_KEY));return (Array.isArray(v?.list)?v.list:[]).filter(id=>typeof id==='string'&&/^[a-z0-9_]{2,48}$/.test(id)).slice(0,SH_KIT_MAX);}catch{return [];}}
export function saveKit(list){try{localStorage.setItem(SH_KIT_KEY,JSON.stringify({list:[...new Set(list)].slice(0,SH_KIT_MAX)}));}catch{}}
// Gun Game points per gun (2026-12-13, user: "the points needed for the gun should be pre determined per gun"): set by the
// gun's class (weaponClass in camo.js), x1.5 Pack-a-Punched (it kills faster), or the def's own ggPoints. Menu and game share it.
export const GG_POINTS={'Pistol':500,'Submachine gun':700,'Shotgun':800,'Rifle':900,'Sniper rifle':900,'Light machine gun':1000,'Launcher':1200,'Special':1200,'Death Machine':1200,'Wonder weapon':1500};
export function ggPoints(def,cls,packed){const b=def?.ggPoints??GG_POINTS[cls]??1000;return packed?Math.round(b*1.5/50)*50:b;}
// the ladder a match plays: [{id, packed}] (Order: pair = each gun then packed, half = everything then the packed copies)
export function ladderOf(o){
  const base=(o.ladder??[]).map(s=>({id:s.replace(/!$/,''),packed:s.endsWith('!')}));
  if(o.ggOrder==='pair')return base.flatMap(g=>g.packed?[g]:[g,{id:g.id,packed:true}]);
  if(o.ggOrder==='half')return [...base,...base.filter(g=>!g.packed).map(g=>({id:g.id,packed:true}))];
  return base;
}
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
// Power-ups zombies can drop (the picker under Power-ups, 2026-12-08): [id, name, tip, code, kind]. kind 1 = in the normal
// drop deck (rules.js PowerupDirector.types); 0 = EXTRA, only drops when switched on, and then the match sets no records;
// -1 = BAD (red, hurts whoever grabs it; records stay on). The extras and bad ones are mods/game-options/drops.js (the Free
// Perk is the gobblegums'). Icons: icons/powerups/<id>.webp (.tools/build-powerup-icons.py, .tools/build-powerup-icons-own.mjs).
export const POWERUPS=[
  ['nuke','Nuke','Kills every zombie on the map · 400 points','n',1],
  ['insta_kill','Insta-Kill','30 s of one-hit kills','i',1],
  ['double_points','Double Points','30 s of double points','x',1],
  ['full_ammo','Max Ammo','Refills every gun and grenades','a',1],
  ['carpenter','Carpenter','Rebuilds every window · 200 points','c',1],
  ['fire_sale','Fire Sale','30 s of a 10-point Mystery Box at every spot','f',1],
  ['free_perk','Free Perk','A random perk you don\'t have (normally only from gobblegums) · no records','p',0],
  ['bonus_points','Bonus Points','250 to 750 points for whoever grabs it · no records','b',0],
  ['zombie_blood','Zombie Blood','20 s where zombies lose you and wander off, and nothing hurts you · no records','z',0],
  ['bonfire_sale','Bonfire Sale','30 s of Pack-a-Punch for 1000 · no records','o',0],
  ['lose_points','Lose Points','Red · takes 10% of your points (at least 100)','l',-1],
  ['empty_clip','Empty Clip','Red · empties every magazine you carry','e',-1],
  ['lose_perk','Lose Perk','Red · takes a random perk you hold','k',-1],
];
export const STD_DROPS=POWERUPS.filter(p=>p[4]===1).map(p=>p[0]);
export const GOOD_DROPS=POWERUPS.filter(p=>p[4]>=0).map(p=>p[0]);
export const powerupIcon=id=>`icons/powerups/${id}.webp`;
const sameSet=(a,b)=>a.length===b.length&&a.every(x=>b.includes(x));
export const EXCLUSIVE=[['sprinters','walkers']];   // picking one drops the other
export const DIFFICULTY={casual:{hp:.7,dmg:.7,xp:1},normal:{hp:1,dmg:1,xp:1},hardened:{hp:1.3,dmg:1.3,xp:1.1},realistic:{hp:1.6,dmg:1.6,xp:1.25,noHitmarkers:true}};
export const CLASSIC_SKIP=['classes','gobblegums','bloodstreaks'];
export const defaults=()=>({...Object.fromEntries(OPTIONS.map(o=>[o.id,o.def])),mut:[],drops:STD_DROPS.slice(),mode:'survival',pack:'bo1',ladder:[]});
export const shown=(x,o)=>(!x.only||x.only===o.mode)&&![].concat(x.hide).includes(o.mode);   // a row of another mode (or one a mode sets itself: Gun Game has no box, wall buys or Pack-a-Punch): ignored
// any value not offered goes back to its default (the code comes from a URL anyone can edit)
export function clean(o){
  const d=defaults(),out={};if(!o||typeof o!=='object')return d;
  for(const opt of OPTIONS)out[opt.id]=opt.choices.some(([v])=>v===o[opt.id])?o[opt.id]:d[opt.id];
  out.mut=Array.isArray(o.mut)?MUTATORS.map(([id])=>id).filter(id=>o.mut.includes(id)):[];
  for(const [a,b] of EXCLUSIVE)if(out.mut.includes(a)&&out.mut.includes(b))out.mut=out.mut.filter(x=>x!==b);
  out.drops=Array.isArray(o.drops)?POWERUPS.map(p=>p[0]).filter(id=>o.drops.includes(id)):d.drops;
  out.mode=MODES.some(m=>m[0]===o.mode)?o.mode:'survival';
  out.pack=[...GG_PACKS.map(p=>p[0]),...GG_CUSTOM].includes(o.pack)?o.pack:'bo1';
  out.ladder=Array.isArray(o.ladder)?o.ladder.filter(s=>typeof s==='string'&&LADDER_ID.test(s)).slice(0,LADDER_MAX):[];
  return out;
}
export const isDefault=o=>{const d=defaults();o=clean(o);return o.mode==='survival'&&OPTIONS.every(x=>!shown(x,o)||o[x.id]===d[x.id])&&!o.mut.length&&sameSet(o.drops,d.drops);};
// compact and readable: d=hardened.r=10.p=5000.m=headshots+sprinters (defaults left out)
const SHORT={difficulty:'d',round:'r',points:'p',perks:'k',box:'b',revive:'v',brk:'t',zc:'z',dogs:'g',earn:'e',pap:'a',walls:'w',rate:'q',dur:'y',ggOrder:'O',ggLen:'N',shNights:'H',shDay:'S'};   // Gun Game's are capitals (M mode, G pack, L ladder)
export function encodeOpts(o){
  o=clean(o);const d=defaults();
  const parts=OPTIONS.filter(x=>shown(x,o)&&o[x.id]!==d[x.id]).map(x=>SHORT[x.id]+'='+o[x.id]);if(o.mut.length)parts.push('m='+o.mut.join('+'));
  if(o.mode==='shelter')parts.unshift('M=s');
  if(o.mode==='gungame'){parts.unshift('M=g');parts.push('G='+o.pack);if(o.ladder.length)parts.push('L='+o.ladder.join('+'));}
  if(!sameSet(o.drops,d.drops))parts.push('u='+(o.drops.map(id=>POWERUPS.find(p=>p[0]===id)[3]).join('')||'0'));   // u=nixa, u=0 = none
  return parts.join('.');
}
export function decodeOpts(code){
  const o={},long=Object.fromEntries(Object.entries(SHORT).map(([k,v])=>[v,k]));
  for(const part of String(code||'').split('.')){const [k,v]=part.split('=');if(k==='m'){o.mut=String(v||'').split(/[+ ]/);continue;}
    if(k==='M'){o.mode=v==='g'?'gungame':v==='s'?'shelter':'survival';continue;}if(k==='G'){o.pack=v;continue;}if(k==='L'){o.ladder=String(v||'').split(/[+ ]/).filter(Boolean);continue;}
    if(k==='u'){o.drops=v==='1'?STD_DROPS.slice():POWERUPS.filter(p=>String(v||'').includes(p[3])).map(p=>p[0]);continue;}   // u=0/u=1: the old Off/On switch
    const id=long[k];if(!id)continue;o[id]=typeof OPTIONS.find(x=>x.id===id).def==='string'?v:Number(v);}
  return clean(o);
}
export const readOpts=(search=globalThis.location?.search??'')=>decodeOpts(new URLSearchParams(search).get('opts'));
export const skipMods=o=>o.mut.includes('classic')?CLASSIC_SKIP:[];
// XP multiplier and whether the match can set records. Starting above round 1 or any mutator: no best-round record.
export function rewards(o){
  o=clean(o);const diff=DIFFICULTY[o.difficulty]??DIFFICULTY.normal,notes=[];
  let xp=diff.xp;if(diff.xp>1)notes.push(`+${Math.round((diff.xp-1)*100)}% XP`);
  if(o.points>1500||o.earn>100){xp*=.5;notes.push(o.earn>100?'half XP (points earned)':'half XP (starting points)');}
  const easy=OPTIONS.some(x=>shown(x,o)&&x.choices.find(([v])=>v===o[x.id])?.[3])||o.drops.some(id=>POWERUPS.find(p=>p[0]===id)[4]===0);   // bad ones don't make it easier
  const record=o.mode==='survival'&&o.round===1&&!o.mut.length&&!easy;if(!record)notes.push(o.mode==='gungame'?'Gun Game keeps its own best times':o.mode==='shelter'?'Shelter keeps its own records':'no records');
  return {xp,record,custom:!isDefault(o),notes};
}
// one line for the Play screen and the pause menu: "Hardened · Round 10 · Headshots Only"
export function describe(o){
  o=clean(o);const d=defaults(),bits=[];
  if(o.mode==='shelter')bits.push('Shelter');
  if(o.mode==='gungame'){const p=GG_PACKS.find(p=>p[0]===o.pack);bits.push('Gun Game · '+(p?p[1]:'Custom pack')+' · '+ladderOf(o).length+' guns');}
  for(const x of OPTIONS){if(!shown(x,o)||o[x.id]===d[x.id]||x.id==='ggLen')continue;const c=x.choices.find(([v])=>v===o[x.id]);
    bits.push(x.fmt(c[1]));}
  if(!sameSet(o.drops,d.drops)){const off=STD_DROPS.filter(id=>!o.drops.includes(id)),add=o.drops.filter(id=>!STD_DROPS.includes(id)),nm=id=>POWERUPS.find(p=>p[0]===id)[1];
    bits.push(!o.drops.length?'Power-ups off':off.length===STD_DROPS.length?'Power-ups: '+add.map(nm).join(', ')+' only':[off.length?'No '+off.map(nm).join(', '):'',add.length?'+'+add.map(nm).join(', '):''].filter(Boolean).join(' · '));}
  for(const id of o.mut)bits.push(MUTATORS.find(m=>m[0]===id)[1]);
  return bits.join(' · ')||'Standard rules';
}
