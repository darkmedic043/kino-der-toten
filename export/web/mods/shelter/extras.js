// Shelter: more to build (2026-12-13, docs/fork/shelter.md "More to build"). The pieces' models, colliders and limits are
// in build.js (PIECES, SHAPES, FIX_LIMIT); what they do is here:
// - Watchtower: a deck at 154 on four legs, reached by a real ladder (a player-controller ladder volume on its +z face).
//   High ground: a player's own hits do +25% from a tower deck (and from the map's vantage points, vantage.js, through S.high).
// - Fire barrel: lit at night; zombies within 70 burn (host only). The flames are one instanced additive mesh, made at load.
// - Alarm bell: rung at night (the use key), every zombie within 1400 that isn't on a player goes for the bell for 12 s
//   (shelter.js asks S.decoy before the barricades); then it rests 60 s. A guest's ring goes to the host (coop.js 'bell').
// - Scrap press: each dawn turns 10 Scrap from the stores into 4 Parts; by day it can be cranked by hand (5 into 2, once a minute).
// - Fuel still: 1 Fuel each dawn, 2 with a running Generator within 400.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createLadderVolume } from '../../player-controller.js';
import { PIECES } from './build.js';

const KINDS=new Set(['tower','barrel','bell','press','still']);
const DECK=154,HIGH=1.25,BURN_R=70,BELL_T=12,BELL_REST=60,BELL_R=1400,CRANK_REST=60,STILL_GEN=400;

export function installExtras(api,S,ctx){
  const {host,session,enemies,scene,toast,audio,player}=api,B=ctx.build;
  const isNight=()=>session.phase==='fighting'&&!S.done;
  const live=p=>S.pieces.includes(p)&&!p.off&&p.hp>0;
  const of=k=>S.pieces.filter(p=>p.kind===k&&live(p));

  // ---- high ground: tower decks, and whatever vantage.js adds -----------------------------------------------------
  const highs=new Set();
  S.high={add:b=>highs.add(b),delete:b=>highs.delete(b),
    on(){const f=B.feet();for(const b of highs)if(f.x>b.min.x&&f.x<b.max.x&&f.z>b.min.z&&f.z<b.max.z&&f.y>b.min.y-6&&f.y<b.min.y+60)return true;return false;}};
  host.on('beforeEnemyDamage',e=>{if(!host.remoteDamage&&!S.turretHit&&highs.size&&e.cause!=='turret'&&e.cause!=='shelter'&&S.high.on())e.amount*=HIGH;});   // an event: co-op guests apply their own
  let wasHigh=false,highToast=-99;

  // ---- towers: a ladder volume each, and a deck box ---------------------------------------------------------------
  const towers=new Map();   // piece -> {ladder, deck}
  function towerOn(p){
    const a=p.rot*Math.PI/2,sn=Math.sin(a),cs=Math.cos(a);
    const ladder=createLadderVolume({name:'shelter tower',center:{x:p.x+51*sn,y:p.y+DECK/2,z:p.z+51*cs},right:{x:cs,y:0,z:-sn},normal:{x:sn,y:0,z:cs},halfWidth:14,halfDepth:4,bottom:p.y,top:p.y+DECK});
    const deck=new THREE.Box3(new THREE.Vector3(p.x-48,p.y+DECK,p.z-48),new THREE.Vector3(p.x+48,p.y+DECK+40,p.z+48));
    const t=towers.get(p);if(t)towerOff(p);towers.set(p,{ladder,deck});highs.add(deck);
  }
  function towerOff(p){const t=towers.get(p);if(!t)return;towers.delete(p);highs.delete(t.deck);const i=player.ladders?.indexOf(t.ladder)??-1;if(i>=0)player.ladders.splice(i,1);if(player._ladder===t.ladder)player._releaseLadder?.();}
  function syncLadders(){   // a tower's ladder is there while it stands; put back if the map's setLadders replaced the list
    if(!player.ladders)return;
    for(const [p,t] of towers){const has=player.ladders.includes(t.ladder),want=live(p);
      if(want&&!has)player.ladders.push(t.ladder);else if(!want&&has){player.ladders.splice(player.ladders.indexOf(t.ladder),1);if(player._ladder===t.ladder)player._releaseLadder?.();}
      if(want)highs.add(t.deck);else highs.delete(t.deck);}
  }

  // ---- fire barrels: one instanced flame mesh (made now, every instance at zero scale) ----------------------------
  const FLAMES=8;
  const fGeo=(()=>{const gs=[[9,30,7,0xff6a1a,0],[6,22,6,0xffc040,.3],[3.5,14,5,0xfff0a0,.1]].map(([r,h,n,c,ry])=>{const g=new THREE.ConeGeometry(r,h,n,1,true);g.translate(0,h/2,0);g.rotateY(ry);g.deleteAttribute('uv');
    const col=new THREE.Color(c),a=new Float32Array(g.attributes.position.count*3);for(let i=0;i<a.length;i+=3){const k=g.attributes.position.getY(i/3)/h;a[i]=col.r*(1-k*.7);a[i+1]=col.g*(1-k*.85);a[i+2]=col.b*(1-k);}   // fades up the flame
    g.setAttribute('color',new THREE.BufferAttribute(a,3));return g;});const m=mergeGeometries(gs);for(const g of gs)g.dispose();return m;})();
  const fMat=new THREE.MeshBasicMaterial({vertexColors:true,transparent:true,blending:THREE.AdditiveBlending,depthWrite:false,side:THREE.DoubleSide,toneMapped:false,fog:false});
  const flames=new THREE.InstancedMesh(fGeo,fMat,FLAMES);flames.name='SHELTER_flames';flames.frustumCulled=false;flames.userData.noMerge=true;flames.userData.noVisCull=true;flames.renderOrder=4;
  const zero=new THREE.Matrix4().makeScale(0,0,0),m4=new THREE.Matrix4(),fq=new THREE.Quaternion(),fp=new THREE.Vector3(),fs=new THREE.Vector3(),UP=new THREE.Vector3(0,1,0);
  for(let i=0;i<FLAMES;i++)flames.setMatrixAt(i,zero);scene.add(flames);
  let burnT=0,flameT=0;
  function stepFlames(dt){
    flameT+=dt;const lit=isNight()?of('barrel').slice(0,FLAMES):[];
    for(let i=0;i<FLAMES;i++){const p=lit[i];if(!p){flames.setMatrixAt(i,zero);continue;}
      const t=flameT*7+i*1.7,k=1+.18*Math.sin(t)+.1*Math.sin(t*2.3+1);fp.set(p.x,p.y+35,p.z);fq.setFromAxisAngle(UP,flameT*1.3+i);fs.set(1+.08*Math.sin(t*1.4),k,1+.08*Math.cos(t*1.1));
      flames.setMatrixAt(i,m4.compose(fp,fq,fs));}
    flames.instanceMatrix.needsUpdate=true;
    if(S.client||!lit.length)return;
    if((burnT-=dt)>0)return;burnT=.25;
    for(const p of lit)for(const z of enemies.list){if(z.state==='dead'||z.health<=0)continue;const zp=z.root.position;
      if(Math.hypot(zp.x-p.x,zp.z-p.z)>BURN_R||Math.abs(zp.y-p.y)>60)continue;
      S.turretHit=true;try{enemies.hurt(z,(z.maxHealth||z.health)*.015+7.5,false,false,'shelter',false);}finally{S.turretHit=false;}}   // 6% of its health and 30 a second; not the player's kill
  }

  // ---- the alarm bell ---------------------------------------------------------------------------------------------
  let bell=null,bellAt=-999;   // bell: {p, until}
  function ding(vol=.16){   // a struck bronze bell: inharmonic partials, a long decay, a little echo
    const c=audio?.ctx;if(!c||!audio.master)return;const t=c.currentTime,g=c.createGain();g.gain.value=vol;g.connect(audio.master);
    for(const [f,a,d] of [[392,1,3.2],[392*2.01,.5,2.2],[392*2.76,.35,1.6],[392*5.4,.18,.8],[392*.5,.4,3.8]]){const o=c.createOscillator(),e=c.createGain();o.frequency.value=f;
      e.gain.setValueAtTime(0,t);e.gain.linearRampToValueAtTime(a,t+.005);e.gain.exponentialRampToValueAtTime(.0005,t+d);o.connect(e);e.connect(g);o.start(t);o.stop(t+d+.05);}
    setTimeout(()=>{try{g.disconnect();}catch{}},4500);
  }
  function ring(p,remote){
    if(!isNight()){if(!remote)toast('The bell only draws them at night',1.6);return false;}
    if(session.time<bellAt+BELL_REST&&!remote){toast(`The bell rope is still swinging · ${Math.ceil(bellAt+BELL_REST-session.time)} s`,1.4);return false;}
    bellAt=session.time;bell={p,until:session.time+BELL_T,pos:new THREE.Vector3(p.x,p.y,p.z)};let n=0;
    for(let i=0;i<4;i++)setTimeout(()=>ding(.16-i*.025),i*700);
    if(!S.client){for(const z of enemies.list)if(z.state!=='dead'&&!z.tempo&&z.root.position.distanceTo(bell.pos)<BELL_R){z.shBell=bell;n++;}}
    if(!remote){host.emit('shelterBell',{p});toast(S.client?'The bell rings out':`The bell rings out · ${n} turn toward it`,2);}
    return true;
  }
  S.decoy=z=>{   // shelter.js: before the barricades, a zombie the bell called walks to it (and tears at it)
    if(!bell||z.shBell!==bell)return null;
    if(session.time>bell.until||!live(bell.p)){z.shBell=null;return null;}
    return {barrier:true,position:bell.pos};
  };

  // ---- the press and the still -----------------------------------------------------------------------------------
  const crankAt=new Map();
  host.on('shelterDawn',()=>{bell=null;dawn();});
  function dawn(){
    if(S.client||S.done)return;
    let parts=0,fuel=0;
    for(const p of of('press'))if((S.mats.scrap|0)>=10){S.mats.scrap-=10;S.mats.parts=(S.mats.parts|0)+4;parts+=4;}
    const gens=of('gen').filter(g=>g.run!==false);
    for(const p of of('still')){const n=gens.some(g=>Math.hypot(g.x-p.x,g.z-p.z)<STILL_GEN)?2:1;S.mats.fuel=(S.mats.fuel|0)+n;fuel+=n;}
    if(parts||fuel)setTimeout(()=>toast(`The workshop ran overnight · ${[parts&&`+${parts} Parts`,fuel&&`+${fuel} Fuel`].filter(Boolean).join(', ')}`,3),4200);
    ctx.paint?.();return {parts,fuel};
  }

  // ---- fixtures.js hands these kinds here --------------------------------------------------------------------------
  const ext=S.ext={
    has:k=>KINDS.has(k),
    placed(p){if(p.kind==='tower'){towerOn(p);syncLadders();}},
    removed(p){if(p.kind==='tower')towerOff(p);crankAt.delete(p);if(bell?.p===p)bell=null;},
    moved(p){if(p.kind==='tower'){towerOn(p);syncLadders();}if(bell?.p===p)bell.pos.set(p.x,p.y,p.z);},
    prompt(p){
      switch(p.kind){
        case 'tower':return '';   // the ladder is the way up
        case 'barrel':return isNight()?'':'Fire barrel · lights itself at dusk';
        case 'bell':{const w=Math.ceil(bellAt+BELL_REST-session.time);return isNight()?(w>0?`Alarm bell · ready in ${w} s`:'Ring the alarm bell · draws the horde here'):'Alarm bell · ring it at night to draw them';}
        case 'press':{const w=Math.ceil((crankAt.get(p)??-999)+CRANK_REST-session.time);return w>0?`Scrap press · cooling ${w} s · 10 Scrap into 4 Parts at dawn`:'Crank the scrap press · 5 Scrap into 2 Parts';}
        case 'still':return 'Fuel still · 1 Fuel each dawn (2 beside a running Generator)';
      }
      return '';
    },
    use(p){
      if(p.kind==='bell')return ring(p,false);
      if(p.kind==='press'){if(session.time<(crankAt.get(p)??-999)+CRANK_REST)return false;if((S.mats.scrap|0)<5){toast('Needs 5 Scrap',1.6);return false;}
        S.mats.scrap-=5;S.mats.parts=(S.mats.parts|0)+2;crankAt.set(p,session.time);audio?.play?.('board',.7);toast('+2 Parts',1.2);ctx.paint?.();return true;}
      return false;
    },
    ring:p=>ring(p,true),
    towers:()=>[...towers.keys()],dawn,
  };

  host.on('update',(dt=1/60)=>{
    if(!api.getState?.().started)return;dt=Math.min(dt,.1);
    if(towers.size)syncLadders();
    stepFlames(dt);
    if(bell&&session.time>bell.until)bell=null;
    if(highs.size){const h=S.high.on();if(h&&!wasHigh&&session.time-highToast>20){highToast=session.time;toast('High ground · your hits do 25% more',1.8);}wasHigh=h;}
  });
  host.on('reset',()=>{for(const p of [...towers.keys()])towerOff(p);bell=null;bellAt=-999;crankAt.clear();for(let i=0;i<FLAMES;i++)flames.setMatrixAt(i,zero);flames.instanceMatrix.needsUpdate=true;});
  return ext;
}
