// Shelter step 4, building (2026-12-11, docs/fork/shelter.md). B toggles build mode: a ghost of the chosen piece
// follows your aim, snapped to a 32-unit grid anchored at the Core (so every base lines up and walls meet at their
// ends), green where it can go and red (with the reason) where it can't. Click places it for Scrap from the team pool,
// R or the mouse wheel turns it 90 degrees, Q changes the tab (structures, shop, defences), 1-9 picks the piece in it,
// F on a piece of yours recycles it (day only, half back). Out of build mode, F on a damaged piece repairs it, and on an Ammo Crate refills the gun in hand.
// Pieces block players and bullets (world.dynamic colliders) but not the zombies' routes: a zombie walking into one
// stops and tears at it until it breaks, then walks on (enemies.js `z.ai`). The tier (step 5) sets the radius and limit.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CollisionWorld } from '../../collision-world.js';
import { binds } from '../../settings.js';
import { boxGeo, fmtMats } from './gather.js';

export const GRID=32;
export const PIECES={
  wall:{label:'Scrap wall',w:128,h:128,d:12,cost:{scrap:6},hp:1400,block:true},
  half:{label:'Scrap half wall',w:64,h:128,d:12,cost:{scrap:3},hp:800,block:true},
  barricade:{label:'Barricade',w:64,h:44,d:16,cost:{scrap:4},hp:1100,block:true},   // waist high: players hop it, zombies tear through
  floor:{label:'Floor',w:128,h:8,d:128,cost:{scrap:5},hp:900,block:false},   // zombies walk over it
  ammo:{label:'Ammo Crate',w:48,h:36,d:32,cost:{scrap:8},hp:600,block:true,ammo:2},   // F: refill the gun in hand for 2 Scrap
  // fixtures (fixtures.js): their own limit per kind and tier (FIX_LIMIT); a wrecked one goes offline until repaired, never lost
  mount:{label:'Weapon Mount',w:64,h:72,d:14,cost:{scrap:10},hp:900,block:true,fix:true,pick:true,hang:true},   // sells a gun from the team's kit; hang: snaps flat against a wall in reach (wallNear)
  perk:{label:'Perk Machine',w:44,h:100,d:36,cost:{parts:15,fuel:2},hp:1600,block:true,fix:true,pick:true},   // one perk, chosen when placed
  box:{label:'Mystery Box',w:76,h:40,d:36,cost:{scrap:20,parts:10},hp:1600,block:true,fix:true},
  pap:{label:'Pack-a-Punch',w:72,h:92,d:48,cost:{scrap:40,parts:30,fuel:5},hp:2500,block:true,fix:true},
  mixer:{label:'Perk Mixer',w:84,h:96,d:38,cost:{scrap:20,parts:25,fuel:3},hp:1800,block:true,fix:true},   // offers each player 3 perks they lack; look at a bottle to choose (fixtures.js)
  // defences (defences.js): tier-gated structures, and turrets and generators as fixtures; power: runs only near a running generator
  gate:{label:'Gate',w:128,h:128,d:14,cost:{scrap:10},hp:1400,block:true,tier:2,gate:true},   // the use key swings it open (no collider) and shut
  spikes:{label:'Spike strip',w:128,h:10,d:32,cost:{scrap:6,parts:2},hp:700,block:false,tier:2,tab:2},   // zombies cross it slowed and bleeding; it wears down
  fence:{label:'Electric fence',w:128,h:112,d:10,cost:{scrap:12,parts:6},hp:1600,block:true,tier:3,power:true,tab:2},   // shocks a zombie tearing at it
  turret:{label:'Light turret',w:40,h:56,d:40,cost:{scrap:14,parts:6},hp:1200,block:true,fix:true,tab:2},
  twin:{label:'Twin turret',w:48,h:62,d:48,cost:{scrap:22,parts:14,fuel:2},hp:1800,block:true,fix:true,power:true,tab:2},
  heavy:{label:'Heavy turret',w:64,h:74,d:64,cost:{scrap:35,parts:28,fuel:4},hp:2600,block:true,fix:true,power:true,tab:2},
  flood:{label:'Floodlight',w:40,h:150,d:40,cost:{scrap:16,parts:10,fuel:1},hp:1000,block:true,fix:true,power:true,tab:2},   // lights a cone at night; zombies in it take more damage (defences.js)
  gen:{label:'Generator',w:72,h:56,d:44,cost:{scrap:25,parts:15,fuel:2},hp:2000,block:true,fix:true,tab:2},   // burns 1 Fuel from the stores each dusk
  // the lived-in town (2026-12-13, extras.js): more to climb, burn, ring and run
  sandbags:{label:'Sandbags',w:128,h:44,d:28,cost:{scrap:8},hp:1800,block:true},   // chest high and tough: hop it, shoot over it
  stairs:{label:'Scrap stairs',w:64,h:128,d:128,cost:{scrap:6},hp:900,block:true,shape:'stairs'},   // eight steps up to a wall's top (and a roof: a Floor on walls); they climb toward the back (-z)
  tower:{label:'Watchtower',w:96,h:190,d:96,cost:{scrap:30,parts:8},hp:2200,block:true,fix:true,shape:'tower'},   // a platform on four legs with a real ladder (+z): high ground, +25% damage from up there
  barrel:{label:'Fire barrel',w:28,h:40,d:28,cost:{scrap:4,fuel:1},hp:700,block:true,fix:true,tab:2},   // burns at night: zombies within 70 take fire damage
  bell:{label:'Alarm bell',w:40,h:120,d:40,cost:{scrap:12,parts:4},hp:1500,block:true,fix:true,tab:2},   // ring it at night: zombies near it go for the bell for 12 s (60 s rest)
  press:{label:'Scrap press',w:64,h:64,d:44,cost:{scrap:18,parts:4},hp:1500,block:true,fix:true,tab:3},   // each dawn: 10 Scrap from the stores into 4 Parts; by day, crank it by hand (5 into 2, once a minute)
  still:{label:'Fuel still',w:56,h:88,d:44,cost:{scrap:20,parts:10},hp:1500,block:true,fix:true,tab:3},   // each dawn: 1 Fuel; a running Generator nearby makes it 2
};
for(const k of ['mount','perk','box','pap','mixer'])PIECES[k].tab=1;
export const TABS=['Structures','Shop','Defences','Workshop'];
export const TURRET_Y={turret:38,twin:44,heavy:52};   // the turning head's pivot height (defences.js)
export const FIX_LIMIT={mount:[0,2,4,6,8],perk:[0,0,2,4,6],box:[0,0,1,1,1],pap:[0,0,0,0,1],mixer:[0,0,0,1,1],flood:[0,0,0,2,4],turret:[0,0,2,3,4],twin:[0,0,0,2,3],heavy:[0,0,0,0,2],gen:[0,0,0,1,2],tower:[0,0,1,2,3],barrel:[0,2,4,6,8],bell:[0,0,1,2,2],press:[0,0,1,1,2],still:[0,0,0,1,2]};   // per Core tier (index = tier)
export const TIERS=[null,   // the Core's level: projects at the terminal (tiers.js) raise it
  {name:'Camp',radius:600,limit:40,core:2500,unlocks:['2 Weapon Mounts (Common, Uncommon guns)','Sandbags, Scrap stairs, roofs (a Floor on walls), 2 Fire barrels']},
  {name:'Outpost',cost:{scrap:60,parts:10},radius:900,limit:70,core:3500,unlocks:['Sheet metal: upgrade walls and barricades with Parts (1.8x health)','4 Weapon Mounts (+ Rare), 2 Perk Machines, the Mystery Box','Gates, Spike strips, 2 Light turrets','The MEDIC kit (SHELTER app)','A Watchtower, the Alarm bell, a Scrap press, 4 Fire barrels']},
  {name:'Stronghold',cost:{scrap:120,parts:30,fuel:5},radius:1200,limit:100,core:5000,unlocks:['Ammo Crates also refill grenades','Repairs restore 40% instead of 25%','6 Weapon Mounts (+ Epic), 4 Perk Machines, the Perk Mixer','A Generator (1 Fuel a night) powering Electric fences and 2 Twin turrets','The RADIO supply drop (SHELTER app)','2 Floodlights (powered): zombies in their light take 20% more damage','Stack walls two high (Climbers can\'t get over)','2 Watchtowers, a Fuel still, a second Alarm bell, 6 Fire barrels']},
  {name:'Fortress',cost:{scrap:200,parts:60,fuel:15},radius:1500,limit:140,core:7000,unlocks:['Concrete: upgrade sheet metal with Scrap and Parts (3x health)','8 Weapon Mounts (+ Legendary), 6 Perk Machines, Pack-a-Punch','2 Heavy turrets, a second Generator, 4 Light and 3 Twin turrets','4 Floodlights','Stack walls three high','3 Watchtowers, a second Scrap press and Fuel still, 8 Fire barrels']},
];
export const SHAPES={   // pieces that collide as several boxes, not their whole box: [w,h,d,x,y,z] in the piece's own frame (extras.js)
  stairs:Array.from({length:8},(_,i)=>[64,16*(i+1),16,0,8*(i+1),64-16*i-8]),
  tower:[...[-1,1].flatMap(sx=>[-1,1].map(sz=>[8,154,8,sx*42,77,sz*42])),[96,6,96,0,151,0],[96,36,4,0,172,-46],[4,36,96,-46,172,0],[4,36,96,46,172,0],[30,36,4,-33,172,46],[30,36,4,33,172,46]],
};
export const GRADES=[{name:'Scrap',hp:1},{name:'Sheet metal',hp:1.8,tier:2},{name:'Concrete',hp:3,tier:4}];   // upgrade in place (the use key on a whole piece)
const GRADED={wall:'wall',half:'half wall',barricade:'barricade'};
export const pieceLabel=p=>p.grade?`${GRADES[p.grade].name} ${GRADED[p.kind]}`:PIECES[p.kind].label;
export function gradeCost(p){const n=PIECES[p.kind].cost.scrap,g=(p.grade|0)+1;return g===1?{parts:Math.ceil(n/2)}:{scrap:n,parts:n};}
const ORDER=Object.keys(PIECES),KEYS=ORDER.flatMap(k=>GRADED[k]?[k,k+1,k+2]:[k]),MAX=96,REACH=440,CLEAR=130,ZR=15,BASH=1.15,REPAIR=.25;
const DOWN=new THREE.Vector3(0,-1,0);
const STACK=new Set(['wall','half']),STACK_LV=[0,0,0,1,2];   // walls stack on walls: levels above the ground allowed per Core tier (Stronghold two high, Fortress three)

export const BOARDS=6;   // a barricade's boards, as on a zombies window: each is a sixth of its health; zombies pull them one at a time, players hold F to nail them back
const BOARD_POSE=[[8,-2.5,.04,60],[17,2.5,-.05,60],[26,-2.5,.03,60],[35,2.5,-.04,60],[22,-6.6,.55,66],[22,6.6,-.55,66]],BOARD_TONE=[1,.86,1.08,.9,.82,.96];   // [y, z, tilt, length]; torn from the end of the list
function boardGeo(g){return g===2?boxGeo(1,10,6,0,0,0,0x9c9a93):g===1?boxGeo(1,9,2.6,0,0,0,0x7b858c):boxGeo(1,9,2.2,0,0,0,0xffffff);}   // grade 0: a scrap strip, coloured per board (SCRAP_BOARD)   // one board, 1 long (scaled per pose): wood plank, steel strip, concrete slab
function rng(seed){let s=seed;return()=>(s=(s*16807)%2147483647)/2147483647;}
const SCRAP_BOARD=[0x6f7477,0x5e4128,0x6a3b33,0x5e3a24,0x3d4b58,0x7a6640,0x5f6467,0x6b4a2c,0x4a5540],SCRAP_PAINT=[0x6a3b33,0x3d4b58,0x4a5540,0x8a8676,0x7a6640,0x55524c,0x4f4656],SCRAP_RUST=[0x5e3a24,0x4f3220,0x6a4128],SCRAP_TIN=[0x6f7477,0x5f6467,0x7d8285,0x686a66];   // faded, grimy: mostly galvanised tin
function scrapWall(parts,w,h,d,r,bare){   // salvaged sheets on a pipe frame: corrugated tin, painted panels, a car door, a road sign, pallet slats; ragged top, rust, bolts
  if(!bare){for(const sd of [-1,1])parts.push(boxGeo(7,h+3,7,sd*(w/2-3.5),(h+3)/2,0,0x4a4f53),boxGeo(8.4,3,8.4,sd*(w/2-3.5),h*.4,0,SCRAP_RUST[1]));   // pipe posts
    for(const y of [h*.2,h*.78])parts.push(boxGeo(w-6,4,3,0,y,-d*.32,0x3a3d40));   // angle-iron rails behind
    parts.push(boxGeo(Math.hypot(w*.9,h*.6),3,3,0,h*.45,-d*.36,0x4a4f53,0,Math.atan2(h*.6,w*.9)*(r()<.5?1:-1)));}   // a pipe brace
  let x=-w/2+(bare?0:4);const x1=w/2-(bare?0:4);
  while(x<x1-3){const pw=Math.min(x1-x,16+r()*30),cx=x+pw/2,t=r(),top=h*(.88+r()*.1),z=(r()-.5)*d*.25,tilt=(r()-.5)*.05;
    if(t<.5){const c=new THREE.Color(r()<.8?SCRAP_TIN[(r()*4)|0]:SCRAP_PAINT[(r()*SCRAP_PAINT.length)|0]),dk=c.clone().multiplyScalar(.72).getHex(),n=Math.max(3,Math.round(pw/3.2));   // corrugated tin: ribs in two shades
      for(let i=0;i<n;i++)parts.push(boxGeo(pw/n+.2,top-4,1.2,x+pw/n*(i+.5),(top-4)/2+3,z+(i%2?.7:-.7),i%2?c.getHex():dk,0,tilt));
      if(r()<.6){const rh=8+r()*22;parts.push(boxGeo(pw*.7,rh,1.6,cx+(r()-.5)*pw*.2,4+r()*(top-rh-8)+rh/2,z+1.2,SCRAP_RUST[(r()*3)|0],0,tilt));}}
    else if(t<.68){const c=SCRAP_PAINT[(r()*SCRAP_PAINT.length)|0],sp=r()<.5;   // painted sheet, sometimes two stacked
      const hh=sp?top*(.4+r()*.2):top-4;parts.push(boxGeo(pw,hh,1.6,cx,3+hh/2,z,c,0,tilt));
      if(sp)parts.push(boxGeo(pw*(.85+r()*.2),top-hh-6,1.6,cx+(r()-.5)*4,hh+5+(top-hh-6)/2,z+1.4,SCRAP_PAINT[(r()*SCRAP_PAINT.length)|0],0,-tilt));
      parts.push(boxGeo(pw*.4,6+r()*10,1.8,cx+(r()-.5)*pw*.4,8+r()*(top-24),z+.3,SCRAP_RUST[(r()*3)|0]));}
    else if(t<.78&&pw>24){const c=SCRAP_PAINT[(r()*SCRAP_PAINT.length)|0];   // a car door: panel, dark window, handle, mirror stub
      parts.push(boxGeo(pw,top*.62,3,cx,3+top*.31,z,c),boxGeo(pw*.78,top*.28,2.2,cx-pw*.06,top*.62+3+top*.14,z,0x1c2226),boxGeo(pw*.9,2,3.4,cx,top*.62+3,z,0x2a2a2a));
      parts.push(boxGeo(7,2,2,cx+pw*.25,top*.45,z+2.2,0x9aa0a3),boxGeo(pw,top-top*.9,2,cx,top-((top-top*.9)/2),z,c));}
    else if(t<.86){const sign=[[0x8f7a2e,0x1a1a1a],[0x8a8676,0x5e2420],[0x34485e,0x9a978a],[0x2f4a36,0x9a978a]][(r()*4)|0];   // a road sign bolted on, plywood behind it
      parts.push(boxGeo(pw,top-4,1.4,cx,(top-4)/2+3,z-1,0x8c6a44,0,tilt));
      const sz=Math.min(pw*.9,30),sy=top*(.35+r()*.35);parts.push(boxGeo(sz,sz*.7,1,cx,sy,z+.7,sign[0],0,tilt+(r()-.5)*.3),boxGeo(sz*.8,sz*.12,1.2,cx,sy,z+1,sign[1],0,tilt+(r()-.5)*.3));}
    else{const n=Math.max(2,Math.round(pw/9));   // pallet slats, mismatched
      for(let i=0;i<n;i++){const sh=top-4-r()*10;parts.push(boxGeo(pw/n-1.4,sh,2,x+pw/n*(i+.5),3+sh/2,z,[0x7a5634,0x6b4a2c,0x84603a,0x8c7a5a][(r()*4)|0],0,(r()-.5)*.04));}
      parts.push(boxGeo(pw,6,2.4,cx,top*.3,z+1.6,0x5e4128),boxGeo(pw,6,2.4,cx,top*.75,z+1.6,0x5e4128));}
    for(const yy of [8,top-6])for(const xx of [x+2.5,x+pw-2.5])parts.push(boxGeo(1.8,1.8,1.6,xx,yy,z+1.4,0x2a2a2a));   // bolts at the corners
    parts.push(boxGeo(pw,6+r()*8,2.2,cx,6,z+.4,0x2e2a26));   // mud splashed up the foot
    x+=pw-2;}   // panels overlap a little
  if(!bare)for(let i=0;i<Math.round(w/24);i++)parts.push(boxGeo(1.4,10+r()*10,1.4,-w/2+10+r()*(w-20),h+3,(r()-.5)*4,0x4f3220,0,(r()-.5)*.5));   // rebar ends sticking up
}
function model(kind,grade=0){   // original plank-and-post pieces, vertex coloured, base at y=0, length along x; grade 1 sheet metal, 2 concrete
  const P=PIECES[kind],r=rng(kind.length*7919+11+grade*31),parts=[],{w,h,d}=P,wood=[0x7a5634,0x6b4a2c,0x84603a,0x5e4128,0x73512f];
  const steel=[0x7b858c,0x6a737a,0x87908f,0x5d666c],rust=[0x7a4a2c,0x6b3f26],conc=[0x9c9a93,0x8f8d86,0xa6a39b,0x87857e];
  if(grade===1&&(kind==='wall'||kind==='half')){
    const n=Math.round(w/8),pw=w/n;
    for(let i=0;i<n;i++){const x=-w/2+pw*(i+.5),off=i%2?.9:-.9;parts.push(boxGeo(pw+.3,h-6,d*.3,x,(h-6)/2+3,off,steel[(i+(r()*2|0))%4]));   // corrugated sheet: strips stepped in and out
      if(r()<.22){const rh=10+r()*24;parts.push(boxGeo(pw+.4,rh,d*.3+.3,x,6+r()*(h-rh-12)+rh/2,off,rust[i%2]));}}
    for(const y of [h*.18,h*.82])for(const sd of [-1,1])parts.push(boxGeo(w-4,6,2.4,0,y,sd*(d*.15+1.4),0x3d4246));   // rails
    for(const sd of [-1,1])parts.push(boxGeo(7,h+4,d,sd*(w/2-3.5),(h+4)/2,0,0x34383b));   // posts
  }else if(grade===2&&(kind==='wall'||kind==='half')){
    const rows=4,bh=(h-6)/rows;
    for(let j=0;j<rows;j++){const n=Math.max(1,Math.round(w/64)),bw=w/n,shift=j%2&&n>1?bw/2:0;
      for(let i=0;i<=n;i++){let x0=-w/2+i*bw-shift,x1=x0+bw;x0=Math.max(x0,-w/2);x1=Math.min(x1,w/2);if(x1-x0<4)continue;
        parts.push(boxGeo(x1-x0-1.2,bh-1.2,d,(x0+x1)/2,j*bh+bh/2,0,conc[(i+j+(r()*2|0))%4]));}}   // block courses, offset joints
    parts.push(boxGeo(w,6,d+3,0,h-3,0,0x7d7b75),boxGeo(w-2,1.2,d+.4,0,1.2,0,0x5c5a55));   // cap and footing line
  }else if(kind==='barricade'){   // the frame only: two posts and a sill; its boards are their own instances (BOARDS), torn off and put back one by one
    const post=[0x555a5e,0x34383b,conc[1]][grade],pw=[8,7,11][grade];   // scrap: steel pipe posts with rust collars
    if(grade===0)for(const sd of [-1,1])parts.push(boxGeo(pw+1.4,5,pw+1.4,sd*(w/2-pw/2-1),h*.7,0,0x6b3f26),boxGeo(pw+2,3,pw+2,sd*(w/2-pw/2-1),2,0,0x2a2a2a));
    for(const s of [-1,1])parts.push(boxGeo(pw,h+4,pw+(grade===2?3:0),s*(w/2-pw/2-1),(h+4)/2,0,post));
    parts.push(boxGeo(w,3,d-4,0,1.5,0,[0x3a3d40,0x2c3033,0x7d7b75][grade]));
  }else if(kind==='wall'||kind==='half'){scrapWall(parts,w,h,d,r);   // scrap: a patchwork of salvaged sheets on a pipe frame
  }else if(kind==='floor'){   // scrap decking: tread plate, a pallet, sheets of mixed paint laid over angle-iron joists
    for(const s of [-1,0,1])parts.push(boxGeo(w-2,h-3,4,0,(h-3)/2,s*(d/2-6),0x3a3d40));
    let z=-d/2;while(z<d/2-4){const pd=Math.min(d/2-z,18+r()*26),t=r(),c=t<.4?0x6f7477:t<.6?0x5e4128:SCRAP_PAINT[(r()*SCRAP_PAINT.length)|0];
      parts.push(boxGeo(w-r()*6,2.2,pd-1.2,(r()-.5)*3,h-1.1+(r()-.5)*.6,z+pd/2,c,(r()-.5)*.03));
      if(t<.4)for(let i=0;i<6;i++)parts.push(boxGeo(5,.5,1.4,-w/2+10+i*(w-20)/5,h+.2,z+pd/2+(i%2?3:-3),0x7d8285,i%2?.6:-.6));   // tread plate bumps
      else if(r()<.5)parts.push(boxGeo(8,.6,8,(r()-.5)*(w-20),h+.1,z+pd/2,SCRAP_RUST[(r()*3)|0]));   // a rust patch
      z+=pd;}
    for(const x of [-w/2+4,w/2-4])for(const zz of [-d/2+4,d/2-4])parts.push(boxGeo(2.2,1,2.2,x,h+.3,zz,0x2a2a2a));   // bolts
  }else if(kind==='mount'){   // a gun board on two legs: pegboard face, two hooks, a price plate
    for(const sd of [-1,1])parts.push(boxGeo(6,h,8,sd*(w/2-3),h/2,0,0x34383b));
    parts.push(boxGeo(w-10,42,3,0,h-26,0,0x5a4026),boxGeo(w-4,4,5,0,h-3,0,0x46301d),boxGeo(w-4,4,5,0,h-49,0,0x46301d));
    for(const sd of [-1,1])parts.push(boxGeo(3,7,6,sd*16,h-28,3.5,0x2a2a2a));
    parts.push(boxGeo(22,8,1.2,0,h-56,1.6,0xd6b23a),boxGeo(w-14,3,10,0,6,0,0x34383b));
  }else if(kind==='perk'){   // a vending machine; light grey parts take the perk's colour from the instance tint
    parts.push(boxGeo(w,h-6,d,0,(h-6)/2+6,0,0xd8d8d8),boxGeo(w+2,6,d+2,0,3,0,0x2a2a2a),boxGeo(w-8,40,1.5,0,h-34,d/2+.6,0xf2f2f2));
    parts.push(boxGeo(w-12,10,1.5,0,h-66,d/2+.6,0x1c1c1c),boxGeo(16,8,3,w/2-14,30,d/2+1,0x2a2a2a),boxGeo(w+1,6,d+1,0,h-4,0,0xbdbdbd));
    for(let i=0;i<4;i++)parts.push(boxGeo(5,9,5,-12+i*8,h-34,d/2+3,0xe0e0e0));   // bottles behind the glass
  }else if(kind==='mixer'){   // a wide dark cabinet: three bottle bays (their bottles are fixtures.js meshes), a shaker drum on top
    parts.push(boxGeo(w,h-30,d,0,(h-30)/2+4,0,0x2b2f36),boxGeo(w+2,4,d+2,0,2,0,0x1a1a1a),boxGeo(w+2,4,d+2,0,h-26,0,0x8a8f96));
    for(const x of [-26,0,26])parts.push(boxGeo(22,40,2,x,h-58,d/2+.4,0x15171a),boxGeo(24,3,4,x,h-80,d/2+1.5,0x8a8f96),boxGeo(10,6,2,x,h-33,d/2+1.2,0xd6b23a));
    parts.push(boxGeo(30,22,30,0,h-13,0,0x6b7079),boxGeo(34,3,34,0,h-2,0,0x8a8f96),boxGeo(w-10,6,1.5,0,9,d/2+.6,0xc8a0e0));
  }else if(kind==='box'){   // a long crate with iron bands and question marks
    parts.push(boxGeo(w,h-6,d,0,(h-6)/2,0,0x6b4a2c),boxGeo(w+2,6,d+2,0,h-3,0,0x5e4128));
    for(const x of [-w/2+6,0,w/2-6])parts.push(boxGeo(4,h+.4,d+.6,x,h/2,0,0x2f2f2f));
    for(const sd of [-1,1]){parts.push(boxGeo(5,14,1,sd*18,h/2+2,d/2+.4,0xe8e4d0),boxGeo(5,4,1,sd*18,h/2-10,d/2+.4,0xe8e4d0));}
  }else if(kind==='pap'){   // a squat machine with a feed slot, rollers and a drum
    parts.push(boxGeo(w,h*.55,d,0,h*.275,0,0x3b3550),boxGeo(w-10,h*.32,d-10,0,h*.55+h*.16,0,0x4a4366),boxGeo(w-20,8,6,0,h*.55-6,d/2+2,0x111111));
    for(const x of [-18,0,18])parts.push(boxGeo(10,10,d-6,x,h*.87+5,0,0x6b6480));
    parts.push(boxGeo(w+2,5,d+2,0,2.5,0,0x222222),boxGeo(w-6,4,1.2,0,h*.4,d/2+.6,0xc9a227),boxGeo(10,22,1.2,-w/2+10,h*.25,d/2+.6,0x8a2be2));
  }else if(kind==='gate'){   // a scrap gate: pipe frame, patchwork sheets, chain-link top, a handle; it swings on its left post
    for(const sd of [-1,1])parts.push(boxGeo(8,h+4,8,sd*(w/2-4),(h+4)/2,0,0x4a4f53));
    for(const y of [6,h*.62,h-4])parts.push(boxGeo(w-16,4,4,0,y,0,0x3a3d40));
    const sub=[];scrapWall(sub,w-18,h*.6,d*.6,r,true);for(const g of sub){g.translate(0,3,0);parts.push(g);}
    for(let i=0;i<10;i++)parts.push(boxGeo(1,h*.36,1,-w/2+12+i*(w-24)/9,h*.81,0,0x8d9498,0,i%2?.5:-.5));   // chain-link, crossed
    parts.push(boxGeo(Math.hypot(w-24,h*.55),4,4,0,h*.33,-d*.3,0x4a4f53,0,Math.atan2(h*.55,w-24)),boxGeo(4,8,4,w/2-20,h*.5,d*.4,0x2a2a2a));
  }else if(kind==='spikes'){   // a board with yellow edges and three rows of steel spikes
    parts.push(boxGeo(w,3,d,0,1.5,0,0x3a3631),boxGeo(w,1.4,4,0,3.4,-d/2+2,0xd6b23a),boxGeo(w,1.4,4,0,3.4,d/2-2,0xd6b23a));
    for(let i=0;i<14;i++)for(const z of [-8,0,8])parts.push(boxGeo(1.8,10,1.8,-w/2+5+i*(w-10)/13+(z?2:0),7,z,0x9aa2a6,0,(r()-.5)*.5));
  }else if(kind==='fence'){   // three posts on footings, five wires on yellow insulators, a warning plate
    for(const sd of [-1,0,1])parts.push(boxGeo(6,h,6,sd*(w/2-6),h/2,0,0x4a4f52),boxGeo(12,8,12,sd*(w/2-6),4,0,0x8f8d86));
    for(let j=0;j<5;j++){const y=14+j*(h-22)/4;parts.push(boxGeo(w-4,1.2,1.2,0,y,4,0x8c9296));for(const sd of [-1,0,1])parts.push(boxGeo(3,4,3,sd*(w/2-6),y,3,0xd6b23a));}
    parts.push(boxGeo(26,18,1,-w/4,h*.5,5,0xd6b23a),boxGeo(4,12,1.1,-w/4,h*.5,5.3,0x111111,0,.4));
  }else if(TURRET_Y[kind]){   // a tripod with a hub and an ammo can; the turning head is defences.js's own instanced mesh
    const s=kind==='heavy'?1.4:kind==='twin'?1.15:1,top=TURRET_Y[kind]-4;
    for(let i=0;i<3;i++){const a=i*Math.PI*2/3+.5;parts.push(boxGeo(4*s,top+6,4*s,Math.cos(a)*w*.24,top/2,-Math.sin(a)*w*.24,0x34383b,a,.32),boxGeo(9*s,2,9*s,Math.cos(a)*w*.38,1,-Math.sin(a)*w*.38,0x2a2a2a));}
    parts.push(boxGeo(14*s,8,14*s,0,top,0,0x2b2f31),boxGeo(10*s,10*s,7*s,0,top-16,0,0x3d4a2c));
    if(kind==='heavy')for(let i=0;i<6;i++){const a=i*Math.PI/3;parts.push(boxGeo(22,10,12,Math.cos(a)*(w/2-8),5,-Math.sin(a)*(w/2-8),0x8a7a58,a+Math.PI/2));}   // sandbags
  }else if(kind==='flood'){   // a work-light tower: tripod feet, a pole, a cross bar with two lamp heads facing +z
    for(const a of [0,2.094,4.189])parts.push(boxGeo(30,4,5,Math.sin(a)*12,3,Math.cos(a)*12,0x34383b,a+Math.PI/2));
    parts.push(boxGeo(8,10,8,0,6,0,0x2a2a2a),boxGeo(5,h-20,5,0,(h-20)/2+8,0,0x8a8f96),boxGeo(36,4,5,0,h-14,0,0x5d666c));
    for(const x of [-11,11])parts.push(boxGeo(16,14,10,x,h-8,2,0xd6b23a),boxGeo(13,11,1.2,x,h-8,7.6,0xfff2c8));
    parts.push(boxGeo(10,14,6,0,40,4,0x2f2f2f));
  }else if(kind==='gen'){   // a skid-mounted generator: engine, fuel tank, exhaust, a panel with two lamps
    parts.push(boxGeo(w,5,d,0,2.5,0,0x2a2a2a),boxGeo(w*.55,30,d*.7,-w*.18,20,0,0xb8862a),boxGeo(w*.38,24,d*.6,w*.28,17,0,0x6b7a3a));
    parts.push(boxGeo(w*.5,14,d*.8,-w*.18,42,0,0xc79430),boxGeo(5,22,5,w*.3,40,-d*.2,0x2f2f2f),boxGeo(7,4,7,w*.3,52,-d*.2,0x1f1f1f));
    parts.push(boxGeo(14,10,1.2,w*.28,22,d*.3+.6,0x1c1c1c),boxGeo(3,3,1.6,w*.24,24,d*.3+1,0x7cff4a),boxGeo(3,3,1.6,w*.32,24,d*.3+1,0xff4a3a));
    for(const sd of [-1,1])parts.push(boxGeo(w+4,4,4,0,2,sd*(d/2-2),0x3a3a3a));
  }else if(kind==='sandbags'){   // four courses of bags, staggered, two deep; a tin sheet leaned on the back
    const sb=[0x8a7a58,0x7d6e4e,0x938560,0x6f6446,0x857655];
    for(let l=0;l<4;l++){const n=l===3?4:5,bw=(w-(l%2?16:6))/n;for(let i=0;i<n;i++)for(const zz of l===3?[0]:[-7,7]){const x=-w/2+(l%2?8:3)+bw*(i+.5);parts.push(boxGeo(bw-1.5,11.5,l===3?14:13,x+(r()-.5)*2,5.5+l*11,zz+(r()-.5)*1.5,sb[(r()*sb.length)|0],(r()-.5)*.12,(r()-.5)*.05));}}
    parts.push(boxGeo(40,34,1.4,w*.25,18,-15,SCRAP_TIN[1],(r()-.5)*.2,.08),boxGeo(30,3,1.6,-w*.3,40,-12,SCRAP_RUST[0],0,.1));
  }else if(kind==='stairs'){   // eight steps of stacked crates and pallets, tread plate with yellow nosing, a pipe rail; they rise toward -z
    const fill=[0x5e4128,0x6f7477,0x4a5540,0x6b4a2c,0x5f6467,0x6a3b33,0x7a6640,0x3d4b58];
    for(let i=0;i<8;i++){const top=16*(i+1),zc=d/2-16*i-8;
      parts.push(boxGeo(w-6,top-3,15,0,(top-3)/2,zc,fill[i]),boxGeo(w-2,3,16,0,top-1.5,zc,0x6f7477),boxGeo(w-2,1.6,2.6,0,top-.6,zc+7,0xc9a23a));
      if(i%2)parts.push(boxGeo(w-4,2,1.2,0,top*.5,zc+7.8,0x2e2a26));}   // a crate seam
    for(const sd of [-1,1])parts.push(boxGeo(Math.hypot(128,128),3,3,sd*(w/2-2),16+36+64,0,0x4a4f53,Math.PI/2,Math.PI/4));   // the rails, 36 above the step line
    for(const [zz,yy] of [[d/2-4,16],[-d/2+4,128]])for(const sd of [-1,1])parts.push(boxGeo(3.4,40,3.4,sd*(w/2-2),yy+20,zz,0x4a4f53));
  }else if(kind==='tower'){   // four pipe legs braced with angle iron, a tread-plate deck at 154 with a tin skirt and rails, a ladder on +z (the gap in the rail)
    const deck=154;
    for(const sx of [-1,1])for(const sz of [-1,1])parts.push(boxGeo(7,deck,7,sx*42,deck/2,sz*42,0x4a4f53),boxGeo(12,6,12,sx*42,3,sz*42,0x3a3d40));
    for(const y of [40,100])for(const sd of [-1,1]){parts.push(boxGeo(Math.hypot(84,60),3,3,0,y,sd*42,0x3a3d40,0,sd*Math.atan2(60,84)),boxGeo(Math.hypot(84,60),3,3,sd*42,y,0,0x3a3d40,Math.PI/2,-sd*Math.atan2(60,84)));}
    parts.push(boxGeo(w,6,d,0,deck-3,0,0x6f7477),boxGeo(w-8,4,6,0,deck-8,-20,0x3a3d40),boxGeo(w-8,4,6,0,deck-8,20,0x3a3d40));
    for(const sx of [-1,1])for(const sz of [-1,1])parts.push(boxGeo(4,38,4,sx*46,deck+19,sz*46,0x4a4f53));
    const skirt=(len,x,z,ry,c)=>parts.push(boxGeo(len,22,2,x,deck+11,z,c,ry),boxGeo(len,3,3,x,deck+36,z,0x4a4f53,ry));
    skirt(w,0,-46,0,SCRAP_TIN[0]);skirt(d,-46,0,Math.PI/2,SCRAP_PAINT[1]);skirt(d,46,0,Math.PI/2,SCRAP_TIN[2]);skirt(30,-33,46,0,SCRAP_PAINT[0]);skirt(30,33,46,0,SCRAP_TIN[3]);
    for(const sd of [-1,1])parts.push(boxGeo(3,h,3,sd*13,h/2,51,0x5f6467));   // the ladder
    for(let y=12;y<deck+30;y+=14)parts.push(boxGeo(26,2.4,2.4,0,y,51,0x6f7477));
    parts.push(boxGeo(26,12,1.2,0,deck+16,47.2,0xc9a23a),boxGeo(18,3,1.4,0,deck+16,47.6,0x2a2a2a));   // a yellow plate at the hatch
  }else if(kind==='barrel'){   // a rusty oil drum with punched air holes and a grate on top; the fire is extras.js's own instanced mesh
    for(const ry of [0,Math.PI/4])parts.push(boxGeo(23,36,23,0,18,0,ry?0x5e3a24:0x4f3220,ry));
    for(const y of [10,26])for(const ry of [0,Math.PI/4])parts.push(boxGeo(24.6,2.2,24.6,0,y,0,0x3a2418,ry));
    for(let i=0;i<6;i++){const a=i*Math.PI/3;parts.push(boxGeo(4,4,1.5,Math.sin(a)*11.6,6,Math.cos(a)*11.6,0x140e0a,a));}
    parts.push(boxGeo(24,1.5,1.5,0,37,-6,0x2a2a2a),boxGeo(24,1.5,1.5,0,37,6,0x2a2a2a),boxGeo(20,3,20,0,34,0,0x241812));
  }else if(kind==='bell'){   // a bronze bell in a pipe frame, a rope to pull, a yellow ALARM plate
    for(const sd of [-1,1])parts.push(boxGeo(6,h,6,sd*16,h/2,0,0x4a4f53),boxGeo(14,6,20,sd*16,3,0,0x3a3d40));
    parts.push(boxGeo(42,6,8,0,h-3,0,0x3a3d40),boxGeo(4,6,4,0,h-9,0,0x2a2a2a));
    for(const [s2,y] of [[10,106],[15,99],[20,91],[24,84],[27,79]])parts.push(boxGeo(s2,8,s2,0,y,0,0x8a6a2c),boxGeo(s2*.8,8,s2*.8,0,y,0,0x9c7a36,Math.PI/4));
    parts.push(boxGeo(3,12,3,0,72,0,0x3a2a14),boxGeo(1.6,40,1.6,0,52,0,0x9a8a6a),boxGeo(5,6,5,0,32,0,0x6a5a3a));
    parts.push(boxGeo(26,12,1,0,48,4,0xc9a23a),boxGeo(20,3,1.2,0,48,4.4,0x2a2a2a));
  }else if(kind==='press'){   // a hand screw press: a steel frame, a big wheel on top, a crushed block of scrap under the plate, a crate of parts beside it
    parts.push(boxGeo(w,8,d,0,4,0,0x3a3d40));for(const sd of [-1,1])parts.push(boxGeo(8,62,10,sd*26,35,0,0x4a4f53));
    parts.push(boxGeo(w,10,14,0,61,0,0x3a3d40),boxGeo(6,26,6,0,46,0,0x8a8f96),boxGeo(40,6,30,0,32,0,0x5f6467));
    for(const ry of [0,Math.PI/2])parts.push(boxGeo(34,3,3,0,68,0,0x6a3b33,ry));parts.push(boxGeo(6,6,6,0,68,0,0x2a2a2a));
    for(let i=0;i<5;i++)parts.push(boxGeo(30-i*2,3.2,24-i,(r()-.5)*3,9.6+i*3.2,(r()-.5)*2,[...SCRAP_PAINT,...SCRAP_TIN][(r()*11)|0],(r()-.5)*.3));
    parts.push(boxGeo(16,12,14,-w/2+2,6,d/2-4,0x4a5540),boxGeo(12,3,10,-w/2+2,13,d/2-4,0x8a8f96));
  }else if(kind==='still'){   // a copper boiler on a firebox, a column and a gooseneck into a cooling barrel, a red jerrycan
    parts.push(boxGeo(34,14,34,-10,7,0,0x2a2a2a),boxGeo(10,8,1.4,-10,7,17.2,0x120c08));
    for(const ry of [0,Math.PI/4])parts.push(boxGeo(26,30,26,-10,29,0,0xa0623a,ry));
    parts.push(boxGeo(16,6,16,-10,47,0,0x8a5230),boxGeo(5,36,5,-10,66,0,0xa0623a),boxGeo(30,4.5,4.5,3,84,0,0xa0623a),boxGeo(4.5,30,4.5,17,70,0,0xa0623a));
    for(const ry of [0,Math.PI/4])parts.push(boxGeo(18,38,18,17,19,0,0x4a5540,ry));
    for(const y of [8,30])parts.push(boxGeo(19.4,2,19.4,17,y,0,0x2a2a2a));
    parts.push(boxGeo(10,16,6,4,8,d/2-4,0x8a2a20),boxGeo(3,3,2,6,17,d/2-4,0x2a2a2a));
  }else{   // ammo crate: an olive box with a yellow band and two cans on the lid
    parts.push(boxGeo(44,24,28,0,12,0,0x3d4a2c),boxGeo(46,4,30,0,26,0,0x2e3822),boxGeo(10,8,28.6,0,15,0,0xd6b23a));
    parts.push(boxGeo(13,9,9,-10,32.5,0,0x4b5320),boxGeo(13,9,9,10,32.5,0,0x4b5320),boxGeo(5,2,2,-10,38,0,0x2a2a2a),boxGeo(5,2,2,10,38,0,0x2a2a2a));
  }
  const g=mergeGeometries(parts);for(const p of parts)p.dispose();return g;
}

export function installBuilding(api,S,ctx){
  const {host,session,enemies,world,scene,toast,audio,player,camera}=api,K=window.kino;
  const {corePos,paint}=ctx;
  S.tier??=1;S.pieces=[];
  const tier=()=>TIERS[Math.min(S.tier,TIERS.length-1)];
  const root=new THREE.Group();root.name='SHELTER_build';root.userData.noMerge=true;root.userData.noVisCull=true;scene.add(root);
  const mat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.86,metalness:.02});
  const geos={},meshes={},free={},m4=new THREE.Matrix4(),q=new THREE.Quaternion(),one=new THREE.Vector3(1,1,1),zero=new THREE.Matrix4().makeScale(0,0,0),white=new THREE.Color(1,1,1);
  for(const k of KEYS){
    geos[k]=model(k.replace(/\d/,''),+(k.match(/\d/)?.[0]??0));const im=new THREE.InstancedMesh(geos[k],mat,/\d/.test(k)?MAX/2:PIECES[k]?.fix?8:MAX);im.frustumCulled=false;im.castShadow=im.receiveShadow=true;im.userData.noMerge=true;
    for(let i=0;i<im.count;i++){im.setMatrixAt(i,zero);im.setColorAt(i,white);}   // instanceColor exists from load: no recompile on the first damage tint
    meshes[k]=im;free[k]=[...Array(im.count).keys()].reverse();root.add(im);
  }
  const boardMesh=[0,1,2].map(g=>{const im=new THREE.InstancedMesh(boardGeo(g),mat,meshes['barricade'+(g||'')].count*BOARDS),c=new THREE.Color();   // board i of barricade slot n: instance n*BOARDS+i
    im.frustumCulled=false;im.castShadow=im.receiveShadow=true;im.userData.noMerge=true;for(let i=0;i<im.count;i++){im.setMatrixAt(i,zero);im.setColorAt(i,g?c.setScalar(BOARD_TONE[i%BOARDS]):c.setHex(SCRAP_BOARD[(i*7+((i/BOARDS)|0)*3)%SCRAP_BOARD.length]));}root.add(im);return im;});
  // the ghost (one mesh, geometry swapped per piece; colour by validity) and the build radius ring: made now, hidden
  const ghostMat=new THREE.MeshBasicMaterial({color:0x7cff4a,transparent:true,opacity:.38,depthWrite:false});
  const ghost=new THREE.Mesh(geos.wall,ghostMat);ghost.visible=false;ghost.renderOrder=5;root.add(ghost);
  const ringMat=new THREE.MeshBasicMaterial({color:0x7cff4a,transparent:true,opacity:.3,depthWrite:false,side:THREE.DoubleSide});
  const ringMesh=new THREE.Mesh(new THREE.RingGeometry(1-4/600,1+4/600,128),ringMat);ringMesh.rotation.x=-Math.PI/2;ringMesh.position.set(corePos.x,ctx.ground+3,corePos.z);ringMesh.visible=false;root.add(ringMesh);

  // ---- geometry helpers ------------------------------------------------------------------------------------------
  const size=(kind,rot)=>{const P=PIECES[kind];return rot%2?{x:P.d,z:P.w}:{x:P.w,z:P.d};};
  const boxOf=(kind,x,y,z,rot)=>{const s=size(kind,rot);return new THREE.Box3(new THREE.Vector3(x-s.x/2,y,z-s.z/2),new THREE.Vector3(x+s.x/2,y+PIECES[kind].h,z+s.z/2));};
  const levelRay=(o,dir,far)=>world.collision?.rayIntersect(new THREE.Ray(o,dir),0,far)||null;
  const inFoot=(p,x,z)=>x>=p.box.min.x&&x<=p.box.max.x&&z>=p.box.min.z&&z<=p.box.max.z;
  function heightAt(x,z,from,kind){   // the map's ground or the top of one of our floors (or, for a wall, of a wall to stack on), under (x, z), from a height down
    const h=levelRay(new THREE.Vector3(x,from,z),DOWN,from-ctx.ground+400);let y=h?h.point.y:null;const st=STACK.has(kind);
    for(const p of S.pieces)if((p.kind==='floor'||(st||kind==='floor')&&STACK.has(p.kind))&&x>=p.box.min.x&&x<=p.box.max.x&&z>=p.box.min.z&&z<=p.box.max.z&&p.box.max.y<=from&&(y==null||p.box.max.y>y))y=p.box.max.y;
    return y;
  }
  const supportOf=(kind,x,y,z)=>STACK.has(kind)?S.pieces.find(p=>STACK.has(p.kind)&&Math.abs(p.box.max.y-y)<.5&&inFoot(p,x,z))??null:null;   // the wall a stacked wall stands on
  const restsOn=(q,p)=>Math.abs(q.box.min.y-p.box.max.y)<.5&&q.box.min.x<p.box.max.x-1&&q.box.max.x>p.box.min.x+1&&q.box.min.z<p.box.max.z-1&&q.box.max.z>p.box.min.z+1;
  const above=p=>STACK.has(p.kind)?S.pieces.filter(q=>q!==p&&(STACK.has(q.kind)||q.kind==='floor'&&q.box.min.y>p.box.min.y+40)&&restsOn(q,p)):[];   // what stands on a wall: walls, and roofs (a Floor laid on walls)
  function held(q,gone){   // both ends of a stacked wall still on a wall (gone: the piece taken away); a roof: two opposite corners still on walls
    if(q.kind==='floor'){const e=(q.box.max.x-q.box.min.x)/2-3,y=q.box.min.y,on=(dx,dz)=>S.pieces.some(p=>p!==gone&&STACK.has(p.kind)&&Math.abs(p.box.max.y-y)<.5&&inFoot(p,q.x+dx*e,q.z+dz*e));
      return on(-1,-1)&&on(1,1)||on(1,-1)&&on(-1,1);}
    const s=size(q.kind,q.rot),ax=s.x>=s.z,e=(ax?s.x:s.z)/2-3,y=q.box.min.y;
    return [-1,1].every(k=>{const x=q.x+(ax?k*e:0),z=q.z+(ax?0:k*e);return S.pieces.some(p=>p!==gone&&p!==q&&STACK.has(p.kind)&&Math.abs(p.box.max.y-y)<.5&&inFoot(p,x,z));});
  }
  const snap=v=>Math.round(v/GRID)*GRID;
  const feet=()=>player.getFeetPosition?.()??camera.position;
  const afford=c=>Object.entries(c).every(([k,n])=>(S.mats[k]|0)>=n);
  const pay=c=>{for(const [k,n] of Object.entries(c))S.mats[k]-=n;};
  const costOf=k=>{const m=S.roles?.costMul?.()??1,c={};for(const [x,n] of Object.entries(PIECES[k].cost))c[x]=m<1?Math.max(1,Math.round(n*m)):n;return c;};   // the Engineer builds 10% cheaper (roles.js)

  // ---- what the aim points at: a spot for the ghost, or one of our pieces ----------------------------------------
  function aim(){
    const o=camera.getWorldPosition(new THREE.Vector3()),dir=camera.getWorldDirection(new THREE.Vector3()),ray=new THREE.Ray(o,dir);
    const lh=levelRay(o,dir,REACH);let best=lh?lh.distance:Infinity,piece=null,hit=null;const at=new THREE.Vector3();
    for(const p of S.pieces)if(ray.intersectBox(p.box,at)){const t=at.distanceTo(o);if(t<best&&t<REACH){best=t;piece=p;hit=at.clone();}}
    const point=Number.isFinite(best)?o.clone().addScaledVector(dir,best):o.clone().addScaledVector(dir.clone().setY(Math.min(dir.y,-.15)).normalize(),REACH*.6);
    return {piece,point,o,dir,top:!!(piece&&hit.y>=piece.box.max.y-40)};   // aiming at the top 40 of a wall stacks on it: from the ground its top face is out of sight
  }
  const structures=()=>S.pieces.reduce((n,p)=>n+!PIECES[p.kind].fix,0);S.structures=structures;   // fixtures have their own limits
  function fixWhy(kind,moving){   // a fixture's tier gate, limit and choice: '' when it may be placed (moving one already placed: always)
    if(moving)return '';const P=PIECES[kind],lim=FIX_LIMIT[kind][Math.min(S.tier,4)]|0;
    if(!lim)return `Unlocks at ${TIERS[FIX_LIMIT[kind].findIndex(n=>n>0)]?.name}`;
    if(S.pieces.filter(p=>p.kind===kind).length>=lim)return `${P.label} limit reached (${lim} at ${tier().name})`;
    if(P.pick&&!S.fx?.choice(kind))return S.fx?.none?.(kind)??'Nothing to offer';
    return '';
  }
  const FRONT=[[0,1],[1,0],[0,-1],[-1,0]];   // a piece's face (+z in its model) for rot 0-3
  function wallNear(x,y,z,P){   // the nearest wall face within 48 of (x, z), the map's or one of our walls, hit at two heights: -> {rot, x, z} with the piece's back flush to it
    let best=null;
    for(const [dx,dz] of FRONT){const dir=new THREE.Vector3(dx,0,dz),ts=[];
      for(const hy of [26,60]){const o=new THREE.Vector3(x,y+hy,z),ray=new THREE.Ray(o,dir);let t=levelRay(o,dir,48+P.d)?.distance??Infinity;const at=new THREE.Vector3();
        for(const q of S.pieces)if(!PIECES[q.kind].fix&&PIECES[q.kind].h>=100&&ray.intersectBox(q.box,at))t=Math.min(t,at.distanceTo(o));ts.push(t);}
      const t=Math.max(...ts);if(!Number.isFinite(t)||Math.abs(ts[0]-ts[1])>10||best&&t>=best.t)continue;   // both heights: a wall, not a rail or a crate
      best={t,rot:FRONT.findIndex(f=>f[0]===-dx&&f[1]===-dz),x:x+dx*(t-P.d/2-1),z:z+dz*(t-P.d/2-1)};}
    return best;
  }
  let loose=false;const LOOSE_CATCH=10;   // hold Alt in build mode: free placement
  function looseAt(kind,rot,px,pz,mv){   // -> {x,z}: the aimed spot; near a piece it butts onto one of its sides and lines up with it (edge or centre), within LOOSE_CATCH
    const s=size(kind,rot),C=LOOSE_CATCH,near=(v,cs)=>{let b=v,d=C;for(const c of cs){const e=Math.abs(c-v);if(e<d){d=e;b=c;}}return b;};
    let best=null,bd=Infinity,ax=px,az=pz,dax=C,daz=C;
    for(const q of S.pieces){if(q===mv)continue;const b=q.box,lx=[b.min.x+s.x/2,b.max.x-s.x/2,q.x],lz=[b.min.z+s.z/2,b.max.z-s.z/2,q.z];
      if(b.min.x-s.x/2-C>px||b.max.x+s.x/2+C<px||b.min.z-s.z/2-C>pz||b.max.z+s.z/2+C<pz)continue;
      for(const cx of [b.min.x-s.x/2,b.max.x+s.x/2]){const d=Math.abs(cx-px);if(d>=C||pz<b.min.z-s.z/2||pz>b.max.z+s.z/2)continue;const cz=near(pz,lz),sc=d+Math.abs(cz-pz);if(sc<bd){bd=sc;best={x:cx,z:cz};}}   // against an x side
      for(const cz of [b.min.z-s.z/2,b.max.z+s.z/2]){const d=Math.abs(cz-pz);if(d>=C||px<b.min.x-s.x/2||px>b.max.x+s.x/2)continue;const cx=near(px,lx),sc=d+Math.abs(cx-px);if(sc<bd){bd=sc;best={x:cx,z:cz};}}   // against a z side
      for(const c of lx){const d=Math.abs(c-px);if(d<dax){dax=d;ax=c;}}for(const c of lz){const d=Math.abs(c-pz);if(d<daz){daz=d;az=c;}}}   // else: in line with a piece's edge or centre
    return best??{x:dax<C?ax:Math.round(px),z:daz<C?az:Math.round(pz)};
  }
  const JOIN=new Set(['wall','half','barricade','gate','fence']);
  function joint(kind,rot,box,p){   // two thin pieces crossing square at a corner, a T or a cross: they may share the post where they meet
    if(!JOIN.has(kind)||!JOIN.has(p.kind)||rot%2===p.rot%2)return false;
    const t=Math.max(PIECES[kind].d,PIECES[p.kind].d)+1,ox=Math.min(box.max.x,p.box.max.x)-Math.max(box.min.x,p.box.min.x),oz=Math.min(box.max.z,p.box.max.z)-Math.max(box.min.z,p.box.min.z);
    return ox<=t&&oz<=t;
  }
  function check(kind,rot,point,o,mv){   // -> {ok, why, x, y, z, rot, box}; a hanging piece (mount) may turn to its wall; mv: the piece being moved (no cost, limit or overlap with itself)
    const P=PIECES[kind],T=tier(),out={ok:false,why:'',x:0,y:0,z:0,box:null};
    if(S.place?.carrying){out.why='Set the Core down first';return out;}
    if(P.fix&&(out.why=fixWhy(kind,!!mv)))return out;
    if(!P.fix&&P.tier>S.tier){out.why=`Unlocks at ${TIERS[P.tier].name}`;return out;}
    // a point on a wall face: pull it back toward the player so the piece lands in front of the wall, not inside it
    const onTop=kind==='floor'&&S.pieces.some(p=>STACK.has(p.kind)&&Math.abs(p.box.max.y-point.y)<3&&inFoot(p,point.x,point.z));   // aimed at a wall top: a roof goes where aimed
    const back=point.clone().sub(o).setY(0);if(!onTop&&back.lengthSq()>1)point=point.clone().addScaledVector(back.normalize(),-Math.min(P.d,P.w)/2);
    if(loose){const f=looseAt(kind,rot,point.x,point.z,mv);out.x=f.x;out.z=f.z;out.loose=true;}   // Alt held: off the grid, caught by nearby pieces' edges
    else{out.x=corePos.x+snap(point.x-corePos.x);out.z=corePos.z+snap(point.z-corePos.z);}
    if(onTop&&!loose){const h=PIECES.floor.w/2,away=point.clone().sub(o).setY(0),top=(x,z)=>S.pieces.some(p=>STACK.has(p.kind)&&Math.abs(p.box.max.y-point.y)<3&&inFoot(p,x,z)),fits=(x,z)=>[[-1,-1],[1,-1],[-1,1],[1,1]].every(([dx,dz])=>top(x+dx*(h-3),z+dz*(h-3)));
      const c=[[0,0],[h,0],[-h,0],[0,h],[0,-h]].map(([dx,dz])=>({x:out.x+dx,z:out.z+dz,k:dx*away.x+dz*away.z})).sort((a,b)=>b.k-a.k).find(c=>fits(c.x,c.z));if(c){out.x=c.x;out.z=c.z;}}   // a roof: slide onto the room behind the wall aimed at
    let y=heightAt(out.x,out.z,point.y+70,kind);if(y==null){out.why='No ground here';return out;}
    if(kind==='floor'){const s0=size(kind,rot),cs=[[-1,-1],[1,-1],[-1,1],[1,1]].map(([dx,dz])=>heightAt(out.x+dx*(s0.x/2-3),out.z+dz*(s0.z/2-3),point.y+70,kind)??-Infinity),top=Math.min(...cs);if(top>y+40){y=top;out.roof=true;}}   // a roof: every corner on a wall top
    const sup=supportOf(kind,out.x,y,out.z);out.lv=sup?(sup.lv|0)+1:0;
    if(sup){if(rot%2!==sup.rot%2)rot=sup.rot;const n=STACK_LV[Math.min(S.tier,4)]|0;   // a stacked wall follows the wall under it
      if(out.lv>n){out.y=y;out.rot=rot;out.box=boxOf(kind,out.x,y,out.z,rot);out.why=n?`Walls stack ${n+1} high at ${tier().name}`:'Stacking walls unlocks at Stronghold';return out;}}
    out.y=y;if(P.hang){const w=wallNear(out.x,y,out.z,P);if(w){rot=w.rot;out.x=w.x;out.z=w.z;out.wall=true;}}
    out.rot=rot;const box=out.box=boxOf(kind,out.x,y,out.z,rot),s=size(kind,rot);
    if(Math.hypot(out.x-corePos.x,out.z-corePos.z)>T.radius){out.why=`Outside the build radius (${T.name})`;return out;}
    const cx=Math.max(box.min.x,Math.min(corePos.x,box.max.x)),cz=Math.max(box.min.z,Math.min(corePos.z,box.max.z));
    if(Math.hypot(cx-corePos.x,cz-corePos.z)<CLEAR){out.why='Too close to the Core';return out;}
    for(const [dx,dz] of [[-1,-1],[1,-1],[-1,1],[1,1]]){const hy=heightAt(out.x+dx*(s.x/2-3),out.z+dz*(s.z/2-3),y+40,kind);if(hy==null||Math.abs(hy-y)>(sup?.5:14)){out.why=sup?'Needs a wall under both ends':out.roof===false||kind==='floor'&&point.y>y+60?'A roof needs walls under all four corners':'Ground too uneven';return out;}}
    const ax=s.x>=s.z,len=(ax?s.x:s.z)-4,dirV=ax?new THREE.Vector3(1,0,0):new THREE.Vector3(0,0,1),mine=S.pieces.filter(p=>p.dyn.enabled);
    for(const p of mine)p.dyn.enabled=false;   // the map only: our own pieces are the overlap test's (joints allowed)
    try{for(const hy of P.h>40?[18,Math.min(P.h-8,90)]:[Math.max(3,P.h-3)])for(const off of [-1,0,1]){
      const side=(ax?s.z:s.x)/2-2,start=new THREE.Vector3(out.x,y+hy,out.z).addScaledVector(dirV,-len/2);if(ax)start.z+=off*side;else start.x+=off*side;
      if(levelRay(start,dirV,len)){out.why='Something is in the way';return out;}}}
    finally{for(const p of mine)p.dyn.enabled=true;}
    const shrunk=box.clone().expandByScalar(-1);
    for(const p of S.pieces)if(p!==mv&&p.box.intersectsBox(shrunk)&&!joint(kind,rot,box,p)){out.why='Overlaps another piece';return out;}
    for(const e of world.dynamic??[])if(e!==mv?.dyn&&e.enabled!==false&&e.box&&!/^shelter (?!pile)/.test(e.name??'')&&e.box.intersectsBox(shrunk)){out.why='Something is in the way';return out;}   // piles, the terminal, doors: anything else that collides
    const f=feet();if(f.x>box.min.x-16&&f.x<box.max.x+16&&f.z>box.min.z-16&&f.z<box.max.z+16&&f.y<box.max.y&&f.y+70>box.min.y){out.why='You are standing there';return out;}
    for(const z of enemies.list){const p=z.root.position;if(p.x>box.min.x-ZR&&p.x<box.max.x+ZR&&p.z>box.min.z-ZR&&p.z<box.max.z+ZR&&p.y<box.max.y&&p.y+70>box.min.y){out.why='A zombie is in the way';return out;}}
    if(!P.fix&&structures()>=T.limit){out.why=`Build limit reached (${T.limit} at ${T.name})`;return out;}
    if(!mv&&!afford(costOf(kind))){out.why=`Needs ${fmtMats(costOf(kind))}`;return out;}
    out.ok=true;return out;
  }

  // ---- pieces ------------------------------------------------------------------------------------------------------
  const mk=p=>p.kind+(p.grade||'');
  function setMatrix(p){const a0=p.rot*Math.PI/2,a=a0+(p.open?Math.PI/2:0),W=PIECES[p.kind].w/2,pos=new THREE.Vector3(p.x,p.y,p.z);
    if(p.open){pos.x+=W*(Math.cos(a)-Math.cos(a0));pos.z+=W*(Math.sin(a0)-Math.sin(a));}   // an open gate turns about its left post
    q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP,a);meshes[mk(p)].setMatrixAt(p.i,m4.compose(pos,q,one));meshes[mk(p)].instanceMatrix.needsUpdate=true;
    if(p.kind==='barricade'&&p.nb!=null)for(let j=0;j<p.nb;j++)boardSet(p,j);}
  function tint(p,c){meshes[mk(p)].setColorAt(p.i,c);meshes[mk(p)].instanceColor.needsUpdate=true;}
  function unslot(p){if(p.kind==='barricade'){for(let j=0;j<BOARDS;j++)boardHide(p,j);p.nb=null;}meshes[mk(p)].setMatrixAt(p.i,zero);meshes[mk(p)].instanceMatrix.needsUpdate=true;tint(p,white);free[mk(p)].push(p.i);}
  function regrade(p,g){   // sheet metal or concrete in place: the same box, more health, another model
    const i=free[p.kind+(g||'')].pop();if(i==null)return false;const k=p.hp/p.max;unslot(p);
    p.grade=g;p.i=i;p.max=Math.round(PIECES[p.kind].hp*GRADES[g].hp);p.hp=Math.max(p.hp,p.max*k);setMatrix(p);shade(p);return true;}
  const dmgCol=new THREE.Color(),hurt=new THREE.Color(.42,.3,.26),hot=new THREE.Color(1.6,.9,.5);
  const offCol=new THREE.Color(.22,.22,.24),shade=p=>{if(p.kind==='barricade')boards(p);if(p.off){tint(p,offCol);return;}const k=p.hp/p.max;tint(p,dmgCol.copy(hurt).lerp(p.col??white,Math.min(1,.25+.75*k)));};   // p.col: a perk machine's colour
  // ---- barricade boards ------------------------------------------------------------------------------------------------
  const bm=new THREE.Matrix4(),pm=new THREE.Matrix4(),bq=new THREE.Quaternion(),bp=new THREE.Vector3(),bs=new THREE.Vector3(),be=new THREE.Euler(),anims=[];
  function boardSet(p,j,k=0,side=1){   // board j of a barricade in place; k 0..1: that far off it toward side (local z), tipping onto the ground
    const im=boardMesh[p.grade|0],[y,z,rz,len]=BOARD_POSE[j];
    q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP,p.rot*Math.PI/2);pm.compose(bp.set(p.x,p.y,p.z),q,one);
    bp.set(0,y+(3-y)*k*k+14*k*(1-k),z+side*30*k);bq.setFromEuler(be.set(side*k*1.45,0,rz*(1-k)));bm.compose(bp,bq,bs.set(len,1,1));
    im.setMatrixAt(p.i*BOARDS+j,pm.multiply(bm));im.instanceMatrix.needsUpdate=true;}
  function boardHide(p,j){const im=boardMesh[p.grade|0];im.setMatrixAt(p.i*BOARDS+j,zero);im.instanceMatrix.needsUpdate=true;}
  const boardsOf=p=>p.hp<=0?0:Math.min(BOARDS,Math.ceil(p.hp/(p.max/BOARDS)-1e-6));
  const sideOf=(p,v)=>{if(!v)return 1;const a=p.rot*Math.PI/2;return Math.sign((v.x-p.x)*Math.sin(a)+(v.z-p.z)*Math.cos(a))||1;};   // which face of the barricade v is on
  function animBoard(p,j,out,side){for(let a=anims.length;a--;)if(anims[a].p===p&&anims[a].j===j)anims.splice(a,1);anims.push({p,j,out,side,t:0,len:out?.6:.28,i:p.i,g:p.grade|0});}
  function boards(p,side=1){   // the boards follow the health: a torn one falls toward side, a new one flies in from it; none left: open, zombies walk through
    const n=boardsOf(p),was=p.nb;p.nb=n;p.dyn.enabled=n>0&&!p.off;
    if(was==null){for(let j=0;j<BOARDS;j++)j<n?boardSet(p,j):boardHide(p,j);return;}
    for(let j=n;j<was;j++)animBoard(p,j,true,side);
    for(let j=was;j<n;j++)animBoard(p,j,false,side);
  }
  function stepBoards(dt){
    for(let a=anims.length;a--;){const A=anims[a],p=A.p;A.t+=dt;const k=Math.min(1,A.t/A.len);
      if(p.i!==A.i||(p.grade|0)!==A.g||!S.pieces.includes(p)){anims.splice(a,1);continue;}   // regraded or gone: its boards were redrawn
      if(A.out){if(k<1)boardSet(p,A.j,k,A.side);else{if(A.j>=p.nb)boardHide(p,A.j);anims.splice(a,1);}}
      else{const e=1-k;boardSet(p,A.j,e*e,A.side);if(k>=1)anims.splice(a,1);}}
  }
  function colGeo(kind,x,y,z,rot,box){   // the collider: the piece's box, or its SHAPES boxes turned and placed
    const sh=SHAPES[PIECES[kind].shape];
    if(!sh){const sz=box.getSize(new THREE.Vector3()),g=new THREE.BoxGeometry(sz.x,sz.y,sz.z);g.translate(...box.getCenter(new THREE.Vector3()).toArray());return g;}
    const gs=sh.map(([w,h,d,bx,by,bz])=>{const g=new THREE.BoxGeometry(w,h,d);g.translate(bx,by,bz);g.rotateY(rot*Math.PI/2);g.translate(x,y,z);g.deleteAttribute('uv');return g;}),m=mergeGeometries(gs);for(const g of gs)g.dispose();return m;}
  function add(kind,x,y,z,rot,sel){
    const P=PIECES[kind],i=free[kind].pop();if(i==null)return null;
    const box=boxOf(kind,x,y,z,rot);
    const dyn={name:'shelter '+kind,collider:new CollisionWorld(colGeo(kind,x,y,z,rot,box)),box,enabled:true,window:true,shoot:true};   // window: the navmesh stays whole (zombies tear at it instead); shoot: bullets stop on it
    world.dynamic.push(dyn);
    const p={kind,x,y,z,rot,i,grade:0,hp:P.hp,max:P.hp,box,dyn,id:++uid};p.lv=((supportOf(kind,x,y,z)?.lv)??-1)+1;S.pieces.push(p);
    if(P.fix){p.sel=sel??(P.pick?S.fx?.choice(kind):null)??null;S.fx?.placed?.(p);}
    setMatrix(p);shade(p);return p;
  }
  function move(p,x,y,z,rot){   // a piece to a new spot: its box, collider and instance (fixtures: the gun on a mount, the turret head follow p)
    Object.assign(p,{x,y,z,rot});p.box=boxOf(p.kind,x,y,z,rot);if(p.open){p.open=false;}
    p.dyn.collider=new CollisionWorld(colGeo(p.kind,x,y,z,rot,p.box));p.dyn.box=p.box;p.dyn.enabled=!p.off;setMatrix(p);shade(p);if(PIECES[p.kind].fix)S.fx?.moved?.(p);return p;}
  let uid=0,brokeToast=-99,boardAt=-9;
  function remove(p,why){
    const k=S.pieces.indexOf(p);if(k<0)return;S.pieces.splice(k,1);p.hp=0;
    const j=world.dynamic.indexOf(p.dyn);if(j>=0)world.dynamic.splice(j,1);
    unslot(p);if(PIECES[p.kind].fix)S.fx?.removed?.(p);
    if(why==='broken'){audio?.play?.('board',.9);if(session.time-brokeToast>4){brokeToast=session.time;toast(`A ${pieceLabel(p).toLowerCase()} went down`,2);}host.emit('shelterBreak',{kind:p.kind});}
    if(why==='broken'&&!S.client){const fall=above(p).filter(q=>!held(q,p));if(fall.length){for(const q of fall)remove(q,'broken');toast('A stacked wall came down with it',2);}}   // co-op guests see it in the host's snapshot
    if(target===p)target=null;paintBar();
  }
  function damage(p,n,from){if(p.hp<=0||S.client)return;   // co-op: the host's copy takes the damage; a guest sees it in the snapshot (coop.js)
    if(p.kind==='barricade'){p.hp=Math.max(0,p.hp-n);boards(p,sideOf(p,from));shade(p);   // a barricade is never lost: at no boards it stands open until rebuilt
      if(!p.nb){if(session.time-brokeToast>4){brokeToast=session.time;toast('A barricade is open · hold F by it to rebuild',2.2);}host.emit('shelterBreak',{kind:p.kind,open:true});paintBar();}return;}
    p.hp-=n;
    if(p.hp>0){shade(p);return;}
    if(!PIECES[p.kind].fix){remove(p,'broken');return;}
    p.hp=0;p.off=true;p.dyn.enabled=false;shade(p);audio?.play?.('board',.9);toast(`The ${PIECES[p.kind].label} is offline · repair it with Scrap`,2.4);host.emit('shelterBreak',{kind:p.kind,fixture:true});paintBar();   // fixtures go offline, never lost
  }

  // ---- build mode: input, ghost, bar --------------------------------------------------------------------------------
  let on=false,kind='wall',rot=0,last=null,target=null,warmBar=false,carry=null,holdF=null;   // carry: a fixture picked up by holding F; holdF: {p, t} while F is down on one
  const HOLD_MS=450;
  const bar=document.createElement('div');bar.id='shelter-build';bar.hidden=true;
  bar.style.cssText='position:fixed;bottom:118px;left:50%;transform:translateX(-50%);z-index:20;pointer-events:none;padding:6px 12px 7px;background:rgba(8,10,12,.66);border:1px solid rgba(124,255,74,.4);font:600 10px/1.35 inherit;letter-spacing:1px;color:#e9e4da;text-align:center;text-transform:uppercase';
  document.body.append(bar);
  const key=(a,d)=>binds()[a]??d,kname=c=>String(c).replace(/^Key|^Digit/,'');
  const tabList=t=>ORDER.filter(k=>(PIECES[k].tab|0)===t),need=k=>PIECES[k].fix?FIX_LIMIT[k].findIndex(n=>n>0):PIECES[k].tier|0,locked=k=>need(k)>S.tier;
  function paintBar(){
    if(!on&&!warmBar){bar.hidden=true;return;}bar.hidden=false;
    const T=tier(),cell=(k,i)=>`<span style="padding:1px 6px;${k===kind?'background:rgba(124,255,74,.25);color:#fff':'color:#a9a296'}${locked(k)?';opacity:.45':''}">${i+1} ${PIECES[k].label} <span style="color:#d8c49a">${locked(k)?TIERS[need(k)]?.name:fmtMats(costOf(k))}</span></span>`;
    const tab=PIECES[kind].tab|0,row=tabList(tab).map(cell).join('');
    const tabs=TABS.map((t,i)=>`<span style="padding:0 6px;color:${i===tab?'#7cff4a':'#6f6a60'}">${t}</span>`).join('')+`<span style="color:#6f6a60"> · ${kname(key('swap','KeyQ'))} next tab</span>`;
    const pick=PIECES[kind].pick&&!target?`<span style="color:#d8c49a">${kname(key('grenade','KeyG'))}: ${S.fx?.choiceLabel?.(kind)??'-'} · </span>`:'';
    const state=target?`<span style="color:#f3c03a">${pieceLabel(target)} ${Math.ceil(target.hp)}/${target.max} · ${kname(key('use','KeyF'))} recycle${session.phase==='fighting'?' (day only)':` (+${fmtMats(refund(target))||'nothing'})${PIECES[target.kind].fix?` · hold ${kname(key('use','KeyF'))} move`:''}`}</span>`
      :(carry?`<span style="color:#d8c49a">moving the ${pieceLabel(carry.p).toLowerCase()} · ${kname(key('build','KeyB'))} cancels · </span>`:pick)+(last?.ok?`<span style="color:#7cff4a">click to place · ${kname(key('reload','KeyR'))} / wheel turn</span>`:`<span style="color:#ff7a5c">${last?.why||'aim at the ground'}</span>`);
    bar.innerHTML=`<div style="color:#7cff4a;font-size:9px;letter-spacing:3px">BUILD · ${T.name.toUpperCase()} · ${structures()} / ${T.limit} · ${kname(key('build','KeyB'))} to leave · ${loose?'<span style="color:#f3c03a">OFF THE GRID</span>':'hold Alt: off the grid'}</div><div style="font-size:9px;letter-spacing:2px;margin-top:2px">${tabs}</div><div style="margin:3px 0">${row}</div><div>${state}</div>`;
  }
  let lastBar='';const paintSoon=()=>{const sig=[on,loose,kind,rot,carry?.p.id,last?.ok,last?.why,target?.id,target&&Math.ceil(target.hp),S.pieces.length,S.mats.scrap,S.mats.parts,S.mats.fuel,S.tier,S.roles?.lv.eng,S.fx?.choiceLabel?.(kind)].join('|');if(sig!==lastBar){lastBar=sig;paintBar();}};
  function setOn(v){on=v;ghost.visible=false;if(!v)drop();holdF=null;ringMesh.visible=v;if(!v&&target){shade(target);target=null;}lastBar='';paintBar();if(v)audio?.play?.('board',.3);}
  const refund=p=>{const out={};for(const [k,n] of Object.entries(PIECES[p.kind].cost))out[k]=Math.floor(n*.5*p.hp/p.max);return out;};
  function lift(p){   // hold F on a fixture: it comes up as the ghost, its own spot left empty in the checks
    if(session.phase==='fighting'){toast('Moving is day work',2);return false;}
    carry={p,kind,rot};kind=p.kind;rot=p.rot;tint(p,offCol);if(target===p)target=null;audio?.play?.('board',.4);toast(`Moving the ${pieceLabel(p).toLowerCase()} · click to set it down`,2);paintBar();return true;}
  function drop(){if(!carry)return;const c=carry;carry=null;kind=c.kind;rot=c.rot;if(S.pieces.includes(c.p))shade(c.p);lastBar='';}   // put back where it stood
  function place(){
    if(carry){if(!last?.ok)return false;const p=carry.p,c=check(p.kind,rot,last.point,last.o,p);if(!c.ok)return false;
      if(!S.pieces.includes(p)){drop();return false;}carry=null;move(p,c.x,c.y,c.z,c.rot??rot);kind=PIECES[kind].fix?'wall':kind;
      const was=kind;drop();kind=was;audio?.play?.('board',.7);host.emit('shelterMove',{p});paint();return true;}
    if(!last?.ok)return false;
    const c=check(kind,rot,last.point,last.o);if(!c.ok)return false;   // re-check: the pool may have changed this frame
    const cost=costOf(kind);pay(cost);const p=add(kind,c.x,c.y,c.z,c.rot??rot);if(!p)return false;
    audio?.play?.('buy',.7);host.emit('shelterBuild',{kind,cost,p});paint();return true;
  }
  function recycle(p){
    if(session.phase==='fighting'){toast('Recycling is day work',2);return false;}
    if(above(p).some(q=>!held(q,p))){toast('Take down the wall on top first',2);return false;}
    const back=refund(p);for(const [k,n] of Object.entries(back))S.mats[k]+=n;remove(p,'recycled');host.emit('shelterRecycle',{p});audio?.play?.('board',.6);
    toast(`Recycled · +${fmtMats(back)||'nothing'}`,1.6);paint();return true;
  }
  const live=()=>!!(K.debug?.getState?.().active&&api.getState?.().started&&!S.done);
  const altKey=e=>e.code==='AltLeft'||e.code==='AltRight';
  addEventListener('keydown',e=>{if(altKey(e)&&on&&live()){e.preventDefault();if(!loose){loose=true;lastBar='';}}},true);   // preventDefault: Alt alone would focus the browser's menu
  addEventListener('keyup',e=>{if(altKey(e)){if(on)e.preventDefault();if(loose){loose=false;lastBar='';}}},true);
  addEventListener('blur',()=>{loose=false;});
  addEventListener('keydown',e=>{
    if(e.repeat&&e.code!==key('build','KeyB'))return;
    if(e.code===key('build','KeyB')){if(!live())return;e.stopImmediatePropagation();if(!e.repeat)setOn(!on);return;}
    if(!on||!live())return;
    const n=/^Digit([1-9])$/.exec(e.code)?.[1];
    const list=tabList(PIECES[kind].tab|0);
    if(n&&list[n-1]){kind=list[n-1];e.stopImmediatePropagation();return;}
    if(e.code===key('swap','KeyQ')){const l=tabList(((PIECES[kind].tab|0)+1)%TABS.length);kind=l.find(k=>!locked(k))??l[0];e.stopImmediatePropagation();return;}   // the next tab, on its first piece this tier allows
    if(e.code===key('reload','KeyR')){rot=(rot+1)%4;e.stopImmediatePropagation();return;}
    if(e.code===key('grenade','KeyG')&&PIECES[kind].pick){e.stopImmediatePropagation();S.fx?.next?.(kind);lastBar='';return;}   // the gun or perk this fixture will offer
    if(e.code===key('use','KeyF')){e.stopImmediatePropagation();if(carry){place();return;}
      if(target&&PIECES[target.kind].fix){holdF={p:target,t:performance.now()};return;}   // a fixture: a tap recycles it (on the key's release), a hold picks it up
      if(target)recycle(target);return;}
  },true);
  addEventListener('keyup',e=>{if(e.code!==key('use','KeyF')||!holdF)return;const h=holdF;holdF=null;if(!on||!live())return;e.stopImmediatePropagation();
    if(S.pieces.includes(h.p)&&!carry)recycle(h.p);},true);
  addEventListener('mousedown',e=>{if(!on||!live()||e.button!==0)return;e.stopImmediatePropagation();place();},true);
  addEventListener('wheel',e=>{if(!on||!live())return;e.stopImmediatePropagation();rot=(rot+(e.deltaY>0?1:3))%4;},{capture:true,passive:true});
  const prevHold=host.holdFire;host.holdFire=Object.assign(()=>on||!!prevHold?.(),prevHold,{shelter:true});   // no shooting while the hands are building
  function updateGhost(){
    if(holdF&&performance.now()-holdF.t>=HOLD_MS){const h=holdF;holdF=null;if(S.pieces.includes(h.p))lift(h.p);}
    if(carry&&!S.pieces.includes(carry.p))drop();   // broken or recycled by a teammate meanwhile
    const a=aim();if(carry){a.piece=null;if(target){shade(target);target=null;}tint(carry.p,offCol);}
    if(a.piece&&a.top&&STACK.has(kind)&&STACK.has(a.piece.kind)){a.point=new THREE.Vector3(a.point.x,a.piece.box.max.y+.1,a.point.z);a.piece=null;}   // the top of a wall: stack on it
    if(a.piece&&a.piece!==target){if(target)shade(target);target=a.piece;tint(target,hot);}
    else if(!a.piece&&target){shade(target);target=null;}
    if(target){ghost.visible=false;last=null;return;}
    last=check(kind,rot,a.point,a.o,carry?.p);last.point=a.point;last.o=a.o;
    if(ghost.geometry!==geos[kind])ghost.geometry=geos[kind];
    ghost.position.set(last.x,last.y+.3,last.z);ghost.rotation.y=(last.rot??rot)*Math.PI/2;ghost.visible=!!last.box;
    ghostMat.color.setHex(last.ok?0x7cff4a:0xff4a3a);ringMesh.scale.setScalar(tier().radius);   // the ring follows the tier
  }
  ringMesh.scale.setScalar(tier().radius);

  // ---- repair and ammo (the use key, out of build mode) ------------------------------------------------------------
  const nearPiece=(maxD,pred)=>{const f=feet();let best=null,bd=maxD;for(const p of S.pieces){if(!pred(p))continue;
    const dx=Math.max(p.box.min.x-f.x,0,f.x-p.box.max.x),dz=Math.max(p.box.min.z-f.z,0,f.z-p.box.max.z),d=Math.hypot(dx,dz);if(d<bd&&f.y<p.box.max.y+40){bd=d;best=p;}}return best&&{p:best,d:bd};};
  const fix=()=>(S.tier>=3?.4:REPAIR)*(S.roles?.repairMul?.()??1);   // Stronghold: repairs restore 40%
  const repairCost=p=>{if(PIECES[p.kind].fix)return {scrap:Math.max(2,Math.ceil(Object.values(PIECES[p.kind].cost).reduce((a,b)=>a+b,0)*REPAIR))};const c={};for(const [k,n] of Object.entries(PIECES[p.kind].cost))c[k]=Math.max(1,Math.ceil(n*REPAIR*(1+(p.grade|0)*.5)));return c;};
  const canGrade=p=>GRADED[p.kind]&&(p.grade|0)<2&&S.tier>=GRADES[(p.grade|0)+1].tier;
  const ammoFull=()=>{const w=session.weapon,d=session.def;if(!w||!d)return true;return w.reserve>=(w.upgraded?d.upgrade?.maxAmmo??d.maxAmmo:d.maxAmmo)&&(S.tier<3||session.grenades>=4);};
  const rebuildable=p=>p.kind==='barricade'&&boardsOf(p)<BOARDS,REB=90;   // as close as to a window in regular zombies
  let rebAt=-9,useHeld=false;
  function rebuild(p){   // one board back on (free); points for it as at a window, up to 50 x the night per barricade per night
    if(session.time<rebAt)return false;rebAt=session.time+.75;
    const to=Math.min(p.max,(boardsOf(p)+1)*p.max/BOARDS),heal=to-p.hp;p.hp=to;boards(p,sideOf(p,feet()));shade(p);
    const n=Math.max(1,S.night|0);if(p.rewardNight!==n){p.rewardNight=n;p.reward=0;}if(p.reward<50*n){session.addPoints?.(10);p.reward+=10;}
    audio?.play?.('board',.8);host.emit('shelterRepair',{kind:p.kind,cost:{},p,heal,board:true});paint();return true;}
  const useKey=c=>c==='KeyF'||c==='KeyE'||c===binds().use;
  addEventListener('keydown',e=>{if(useKey(e.code))useHeld=true;});addEventListener('keyup',e=>{if(useKey(e.code))useHeld=false;});addEventListener('blur',()=>{useHeld=false;});
  (host.prompts??=[]).push({
    find(){if(on||S.done)return null;
      const fx=nearPiece(60,p=>PIECES[p.kind].fix&&!p.off&&p.hp>=p.max*.5);if(fx){const t=S.fx?.prompt(fx.p);if(t)return {text:t,distance:fx.d};}   // a fixture's own use first, unless it needs repair
      const g=nearPiece(70,p=>PIECES[p.kind].gate&&p.hp>=p.max*.5);if(g)return {text:g.p.open?'Close the gate':'Open the gate',distance:g.d};
      const a=nearPiece(60,p=>PIECES[p.kind].ammo);if(a&&!ammoFull())return {text:`Ammo Crate · refill ammo (${PIECES.ammo.ammo} Scrap)`,distance:a.d};
      const b=nearPiece(REB,rebuildable);if(b)return {text:`Hold F to rebuild barricade (${boardsOf(b.p)}/${BOARDS})`,distance:b.d};
      const r=nearPiece(50,p=>p.hp<p.max&&p.kind!=='barricade');if(r)return {text:`Repair ${pieceLabel(r.p)} ${Math.round(100*r.p.hp/r.p.max)}% (${fmtMats(repairCost(r.p))})`,distance:r.d};
      const u=nearPiece(50,canGrade);if(u)return {text:`Upgrade ${pieceLabel(u.p)} to ${GRADES[(u.p.grade|0)+1].name.toLowerCase()} (${fmtMats(gradeCost(u.p))})`,distance:u.d};
      return null;},
    use(){
      const fx=nearPiece(60,p=>PIECES[p.kind].fix&&!p.off&&p.hp>=p.max*.5);if(fx&&S.fx?.prompt(fx.p))return S.fx.use(fx.p);
      const g=nearPiece(70,p=>PIECES[p.kind].gate&&p.hp>=p.max*.5);if(g)return swing(g.p);
      const a=nearPiece(60,p=>PIECES[p.kind].ammo);
      if(a&&!ammoFull()){if((S.mats.scrap|0)<PIECES.ammo.ammo){toast(`Needs ${PIECES.ammo.ammo} Scrap`,2);return false;}
        S.mats.scrap-=PIECES.ammo.ammo;const w=session.weapon,d=session.def;w.reserve=w.upgraded?d.upgrade?.maxAmmo??d.maxAmmo:d.maxAmmo;if(S.tier>=3)session.grenades=Math.max(session.grenades,4);audio?.play?.('buy',.7);toast('Ammo refilled',1.4);paint();return true;}
      const b=nearPiece(REB,rebuildable);if(b)return rebuild(b.p);
      const r=nearPiece(50,p=>p.hp<p.max&&p.kind!=='barricade');
      if(!r){const u=nearPiece(50,canGrade);if(!u)return false;const c=gradeCost(u.p);
        if(!afford(c)){toast(`Needs ${fmtMats(c)}`,2);return false;}
        if(!regrade(u.p,(u.p.grade|0)+1))return false;pay(c);audio?.play?.('buy',.7);toast(`${pieceLabel(u.p)} · ${u.p.max} health`,1.6);host.emit('shelterUpgrade',{kind:u.p.kind,grade:u.p.grade,cost:c,p:u.p});paint();return true;}
      const c=repairCost(r.p);
      if(!afford(c)){toast(`Needs ${fmtMats(c)}`,2);return false;}
      const heal=r.p.max*fix();pay(c);r.p.hp=Math.min(r.p.max,r.p.hp+heal);if(r.p.off){r.p.off=false;r.p.dyn.enabled=true;toast(`The ${PIECES[r.p.kind].label} is back online`,1.6);}shade(r.p);audio?.play?.('board',.6);host.emit('shelterRepair',{kind:r.p.kind,cost:c,p:r.p,heal});paint();return true;}
  });

  function swing(p,open=!p.open,force=false){   // a gate: open has no collider; it won't shut on a player (force: co-op sync)
    if(!open&&!force){const f=feet();if(f.x>p.box.min.x-16&&f.x<p.box.max.x+16&&f.z>p.box.min.z-16&&f.z<p.box.max.z+16){toast('Step out of the gateway',1.4);return false;}}
    p.open=open;p.dyn.enabled=!open;setMatrix(p);audio?.play?.('board',.45);host.emit('shelterGate',{open,p,force});return true;
  }

  // ---- zombies: one walking into a piece stops there and tears at it -----------------------------------------------
  const inside=(p,v,pad)=>v.x>p.box.min.x-pad&&v.x<p.box.max.x+pad&&v.z>p.box.min.z-pad&&v.z<p.box.max.z+pad&&v.y<p.box.max.y-6&&v.y+60>p.box.min.y;
  const nearOn=(p,v)=>new THREE.Vector3(Math.max(p.box.min.x,Math.min(v.x,p.box.max.x)),v.y,Math.max(p.box.min.z,Math.min(v.z,p.box.max.z)));
  function stopBash(z){z.ai=null;z.shBash=null;z.shSlide=0;z.state='chase';z.repath=0;z.path=[];z.rig.play('walk');}
  function bash(z,p){
    z.shBash=p;z.shT=.2;z.shHit=false;z.state='chase';z.vel=0;
    z.ai=dt=>{
      const b=z.shBash;if(!b||b.hp<=0||b.open||b.off||S.done){stopBash(z);return;}
      const at=nearOn(b,z.root.position),want=Math.atan2(-(at.z-z.root.position.z),at.x-z.root.position.x);
      let dy=((want-z.root.rotation.y+Math.PI)%(2*Math.PI)+2*Math.PI)%(2*Math.PI)-Math.PI;z.root.rotation.y+=dy*Math.min(1,dt*6);
      const v=enemies.targetFor?.(z,feet())??{position:feet()},tp=v.position;   // a player close by on this side pulls it off the wall
      if(tp&&!v.core&&tp.distanceTo(z.root.position)<70&&world.lineClear(z.root.position.clone().setY(z.root.position.y+45),tp.clone().setY(tp.y+40))){stopBash(z);return;}
      z.shT-=dt;
      if(!z.shHit&&z.shT<BASH-.55){z.shHit=true;if(b.kind==='barricade')damage(b,Math.min(3,Math.ceil((S.spec?.bash?.(z)??1)/2))*PIECES.barricade.hp/BOARDS*(S.def?.bashHit?.(z,b)??1),z.root.position);   // one board a pull (a Breaker two, the Wrecker three); sheet metal and concrete boards take 2 and 3 pulls
        else damage(b,(z.tempo?.5:1)*(18+3*Math.max(0,S.night-1))*(z.kind==='dog'?.6:1)*(S.def?.bashHit?.(z,b)??1)*(S.spec?.bash?.(z)??1));const d=b.box.getCenter(new THREE.Vector3()).distanceTo(feet());if(d<900&&session.time-boardAt>.3&&(boardAt=session.time))audio?.play?.('board',Math.max(.15,.7-d/1400));}
      if(z.shT<=0){z.shT=BASH;z.shHit=false;z.rig.play('attack',false);}
    };
  }
  // ---- at night zombies make for the barricades first, as for the windows in regular zombies (shelter.js asks in place of the Core ring) ----
  const isB=p=>p.kind==='barricade'&&!p.off&&S.pieces.includes(p),BC=new THREE.Vector3(),cd=p=>{const c=p.box.getCenter(BC);return Math.hypot(c.x-corePos.x,c.z-corePos.z);};
  function barrierFor(z){
    let p=z.shBarr;
    if(z.shInside)return null;   // came in through one: the Core
    if(p&&z.shBarrIn&&sideOf(p,z.root.position)===sideOf(p,corePos)){z.shInside=true;z.shBarr=null;return null;}   // through it
    if(p&&!isB(p))z.shBarr=p=null;   // recycled or destroyed: pick again
    if(!p){
      if(session.time<(z.shBarrAt??-1))return null;z.shBarrAt=session.time+1.5;   // looked for one lately
      const zp=z.root.position,dc=Math.hypot(zp.x-corePos.x,zp.z-corePos.z);let best=Infinity;
      for(const q of S.pieces){
        if(!isB(q)||(cd(q)-30>dc&&sideOf(q,zp)===sideOf(q,corePos)))continue;const c=q.box.getCenter(BC);   // not one it is clearly inside of
        let n=0;for(const o of enemies.list)if(o.shBarr===q&&o.state!=='dead')n++;
        const sc=Math.hypot(c.x-zp.x,c.z-zp.z)*(1+.35*n)*(q.hp>0?1:1.25);if(sc<best){best=sc;p=q;}   // the nearest, spread out a little by how many already go there; a torn-open one is a way in too (as a broken window), boarded ones a little first
      }
      if(!p)return null;
      const a=p.rot*Math.PI/2,nx=Math.sin(a),nz=Math.cos(a),out=-sideOf(p,corePos),c=p.box.getCenter(new THREE.Vector3()),l=(Math.random()-.5)*36;   // out: the face away from the Core; l: a spot along it
      z.shBarr=p;z.shBarrIn=false;
      z.shBarrOut={barrier:true,position:new THREE.Vector3(c.x+nx*out*70+nz*l,p.box.min.y,c.z+nz*out*70-nx*l)};   // first in front of it
      z.shBarrGo={barrier:true,position:new THREE.Vector3(c.x-nx*out*90+nz*l,p.box.min.y,c.z-nz*out*90-nx*l)};   // then straight through: the bump starts the tearing
    }
    if(!z.shBarrIn&&z.root.position.distanceTo(z.shBarrOut.position)<100)z.shBarrIn=true;
    return z.shBarrIn?z.shBarrGo:z.shBarrOut;
  }
  host.on('update',(dt=1/60)=>{
    if(!api.getState?.().started)return;
    if(on){if(!live())setOn(false);else updateGhost();}
    if(on||warmBar)paintSoon();
    if(anims.length)stepBoards(Math.min(dt,.1));
    if(useHeld&&!on&&!S.done&&session.time>=rebAt){const b=nearPiece(REB,rebuildable);if(b)rebuild(b.p);}
    if(!S.pieces.length||S.client){for(const z of enemies.list)z.shPrev=null;return;}   // a guest's zombies are the host's: they bash there
    for(const z of enemies.list){
      const pos=z.root.position;
      if(z.ai||z.state!=='chase'||z.hop){z.shPrev=null;continue;}
      for(const p of S.pieces){
        if(!PIECES[p.kind].block||p.off||p.open||p.hp<=0||!inside(p,pos,ZR))continue;   // an open barricade (no boards): walk through
        if(S.spec?.over?.(z,p))break;   // specials.js: a Climber goes over instead
        const prev=z.shPrev;
        if(z.shBarr&&p!==z.shBarr&&p.kind!=='barricade'&&prev&&!inside(p,prev,ZR)&&(z.shSlide??0)<4){   // on its way to a barricade: round the wall, not through it
          const lx=p.box.max.x-p.box.min.x>p.box.max.z-p.box.min.z,t=z.shBarrOut.position,step=Math.hypot(pos.x-prev.x,pos.z-prev.z);
          if(z.shSlideAx!==lx||session.time-(z.shSlideT??-9)>1){const al=lx?t.x-prev.x:t.z-prev.z;z.shSlideAx=lx;z.shSlideDir=Math.abs(al)>40?Math.sign(al):(Math.random()<.5?-1:1);}   // which way along it: toward the barricade, kept while sliding (no dithering when it is straight behind)
          z.shSlideT=session.time;pos.copy(prev);if(lx)pos.x+=z.shSlideDir*step;else pos.z+=z.shSlideDir*step;
          if(inside(p,pos,ZR)){if(lx)pos.z=prev.z<(p.box.min.z+p.box.max.z)/2?p.box.min.z-ZR-1:p.box.max.z+ZR+1;else pos.x=prev.x<(p.box.min.x+p.box.max.x)/2?p.box.min.x-ZR-1:p.box.max.x+ZR+1;}   // round a corner: out to the face it is on
          if(S.pieces.some(q=>q!==z.shBarr&&PIECES[q.kind].block&&!q.off&&!q.open&&q.hp>0&&inside(q,pos,ZR))){pos.copy(prev);z.shSlide=(z.shSlide??0)+dt;}   // boxed in (a dead end): after 4 s it bashes after all
          else z.shSlide=Math.max(0,(z.shSlide??0)-dt*.5);
          break;
        }
        if(prev&&!inside(p,prev,ZR))pos.copy(prev);   // walked into it this frame: back to where it was
        else{const c=p.box.getCenter(new THREE.Vector3()),e={x:(p.box.max.x-p.box.min.x)/2+ZR+1,z:(p.box.max.z-p.box.min.z)/2+ZR+1},dx=pos.x-c.x,dz=pos.z-c.z;   // already inside (placed on it, a hitch): out by the shallow side
          if(e.x-Math.abs(dx)<e.z-Math.abs(dz))pos.x=c.x+Math.sign(dx||1)*e.x;else pos.z=c.z+Math.sign(dz||1)*e.z;}
        bash(z,p);break;
      }
      if(!z.ai)(z.shPrev??=new THREE.Vector3()).copy(pos);
    }
  });
  host.on('warmHud',on2=>{warmBar=!!on2;if(on2){last={ok:false,why:'aim at the ground'};}lastBar='';paintBar();});
  host.on('reset',()=>{for(const p of [...S.pieces])remove(p,'reset');setOn(false);S.tier=1;});
  setTimeout(()=>{if(!S.done)toast(`Press ${kname(key('build','KeyB'))} to build · walls cost Scrap from the Core`,5);},9000);
  return {get on(){return on;},pieces:S.pieces,add,remove,move,lift,get carry(){return carry?.p??null;},damage,check,shade,fixWhy,structures,swing,mat,feet,nearPiece,place:()=>place(),setOn,regrade,bump:id=>{uid=Math.max(uid,id);},above,ring:()=>ringMesh.scale.setScalar(tier().radius),recenter:()=>ringMesh.position.set(corePos.x,ctx.ground+3,corePos.z),get loose(){return loose;},set loose(v){loose=!!v;},set kind(k){kind=k;},set rot(r){rot=r;},aim,recycle,barrierFor};
}
