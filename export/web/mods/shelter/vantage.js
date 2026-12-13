// Shelter: vantage points (2026-12-13, docs/fork/shelter.md "Vantage points"). A map's lookouts (the firehouse's hose tower, the
// radio mast, the silo, the water tower, the church belfry on Fallow Crossing) have lost the bottom of their ladders; repair
// one at its foot for Scrap and Parts and a scrap ladder goes up to the old one, climbable for the rest of the match. A
// repaired deck is high ground (extras.js S.high: your hits +25%).
// Markers: VANTAGE_<id> (on the deck floor) and VANTAGE_<id>_FOOT (on the ground, facing the ladder; GLB extras
// {gapTop: metres, ladder: [x, z] metres, deck: [minX, minZ, maxX, maxZ] metres}), as nodes in the map or as "markers"
// [[name, x, y, z, yawDeg], ...] in the map's piles.json. The ladders are built at load and warmed; no lights.
// Co-op: the host's snapshot carries the repaired ids ('va'); a guest's repair is op 'vant' {id} (its spend goes through the deltas).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createLadderVolume } from '../../player-controller.js';

const COST={scrap:30,parts:6},REACH=90,GAP=2.7,DECK=2.6,OUT=.9;   // GAP, DECK (half size), OUT (foot to ladder) in metres
const NAMES={firehouse:'hose tower',mast:'radio mast',silo:'silo',tower:'water tower',belfry:'belfry'};

export function installVantage(api,S,ctx){
  const {host,scene,toast,audio,player,world}=api,B=ctx.build,entry=ctx.entry??{},U=entry.scale??1;
  const down=new THREE.Vector3(0,-1,0);
  const floorAt=p=>{const h=world.raycast?.(new THREE.Ray(new THREE.Vector3(p.x,p.y+60,p.z),down),0,400);return h?.position?h.position.y:p.y;};
  const list=[];   // {id, name, foot, top, deck(Box3), ladder(volume), model, done}

  // ---- the scrap ladder: two pipe rails, rebar rungs, wire ties, a plate at the bottom ------------------------------
  const pipe=new THREE.MeshStandardMaterial({color:0x6e4b33,roughness:.78,metalness:.55,name:'shelter_vantage_pipe'});
  const plate=new THREE.MeshStandardMaterial({color:0x58605a,roughness:.7,metalness:.45,name:'shelter_vantage_plate'});
  function ladderModel(h){
    const rails=[],rungs=[];
    for(const s of [-12,12]){const g=new THREE.CylinderGeometry(1.4,1.6,h,7);g.translate(s,h/2,0);rails.push(g);}
    for(let y=16,i=0;y<h-6;y+=27,i++){const g=new THREE.CylinderGeometry(.75,.75,26,5);g.rotateZ(Math.PI/2);g.rotateY((i%3-1)*.05);g.translate(0,y+(i%2)*1.5,0);rungs.push(g);
      for(const s of [-12,12]){const w=new THREE.TorusGeometry(1.9,.35,4,8);w.rotateX(Math.PI/2);w.translate(s,y+1,0);rungs.push(w);}}   // wire ties at each rung
    const r=new THREE.Mesh(mergeGeometries([...rails,...rungs]),pipe),p=new THREE.Mesh(new THREE.BoxGeometry(34,3,14),plate);p.position.y=1.5;
    [...rails,...rungs].forEach(g=>g.dispose());
    const g=new THREE.Group();g.name='SHELTER_vantage_ladder';g.add(r,p);r.castShadow=p.castShadow=true;g.userData.noMerge=true;return g;
  }

  // ---- markers ----------------------------------------------------------------------------------------------------
  const RX=/^VANTAGE_([A-Za-z0-9]+?)(_FOOT)?(?:_\d+)?$/i;
  function fromNodes(){const m={};const q=new THREE.Quaternion(),e=new THREE.Euler();
    for(const root of [world.root,scene])root?.traverse?.(o=>{const r=RX.exec(o.name??'');if(!r)return;o.updateWorldMatrix?.(true,false);
      const p=new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);o.getWorldQuaternion(q);e.setFromQuaternion(q,'YXZ');
      const k=r[1].toLowerCase(),v=m[k]??={};v[r[2]?'foot':'top']={pos:p,yaw:e.y,x:o.userData??{}};});
    return m;}
  function fromJson(j){const m={},sc=j.scale??U;
    for(const [name,x,y,z,yaw] of j.markers??[]){const r=RX.exec(name);if(!r)continue;const k=r[1].toLowerCase(),v=m[k]??={};
      v[r[2]?'foot':'top']={pos:new THREE.Vector3(x*sc,y*sc,z*sc),yaw:(yaw??0)*Math.PI/180,x:{}};}
    return m;}
  function make(m){
    for(const [id,v] of Object.entries(m)){if(!v.top||!v.foot||list.some(l=>l.id===id))continue;
      const f=v.foot.pos.clone(),t=v.top.pos.clone(),fx=v.foot.x??{},tx=v.top.x??{};f.y=floorAt(f);
      let n=new THREE.Vector3(f.x-t.x,0,f.z-t.z);   // ladder to foot: the way a climber faces it from
      let L;
      if(Array.isArray(fx.ladder)){L=new THREE.Vector3(fx.ladder[0]*U,f.y,fx.ladder[1]*U);n.set(f.x-L.x,0,f.z-L.z);}
      if(n.lengthSq()<1)n.set(-Math.sin(v.foot.yaw),0,-Math.cos(v.foot.yaw)).negate();
      n.normalize();L??=f.clone().addScaledVector(n,-OUT*U);
      const gap=(fx.gapTop??GAP)*U,top=t.y,bot=f.y;
      const right={x:n.z,y:0,z:-n.x};
      const ladder=createLadderVolume({name:'shelter vantage '+id,center:{x:L.x,y:(bot+top)/2,z:L.z},right,normal:{x:n.x,y:0,z:n.z},halfWidth:14,halfDepth:5,bottom:bot,top});
      const d=Array.isArray(tx.deck)?tx.deck.map(a=>a*U):[t.x-DECK*U,t.z-DECK*U,t.x+DECK*U,t.z+DECK*U];
      const deck=new THREE.Box3(new THREE.Vector3(d[0],top,d[1]),new THREE.Vector3(d[2],top+200,d[3]));
      const model=ladderModel(gap+24);model.position.set(L.x+n.x*2,bot,L.z+n.z*2);model.rotation.y=Math.atan2(n.x,n.z);model.updateMatrixWorld(true);
      (host.warmObjects??=[]).push(model);
      list.push({id,name:NAMES[id]??id,foot:f,top,deck,ladder,model,done:false,seen:false});
    }
  }
  make(fromNodes());
  if(!list.length&&entry.dir&&entry.shelter?.piles){   // the map's piles.json copy of its markers
    const ready=fetch(entry.dir+entry.shelter.piles).then(r=>r.ok?r.json():null).then(j=>{if(j?.markers)make(fromJson(j));}).catch(e=>console.warn('[shelter] vantage markers',e));
    (host.pending??=[]).push(ready);
  }

  // ---- repair ------------------------------------------------------------------------------------------------------
  function on(v,quiet){
    if(v.done)return;v.done=true;scene.add(v.model);v.model.updateMatrixWorld(true);S.high?.add(v.deck);sync();
    if(!quiet){audio?.play?.('board',.8);toast(`The ${v.name} ladder is back up · climb it for high ground`,2.6);}
  }
  function off(v){if(!v.done)return;v.done=false;v.model.removeFromParent();S.high?.delete(v.deck);drop(v);}
  function drop(v){const i=player.ladders?.indexOf(v.ladder)??-1;if(i>=0)player.ladders.splice(i,1);if(player._ladder===v.ladder)player._releaseLadder?.();}
  function sync(){   // a repaired ladder stays in the player's list, also when the map's setLadders replaced it
    if(!player.ladders)player.ladders=[];
    for(const v of list){const has=player.ladders.includes(v.ladder);if(v.done&&!has)player.ladders.push(v.ladder);else if(!v.done&&has)drop(v);}
  }
  const near=()=>{const f=B.feet();let best=null,bd=REACH;for(const v of list){if(v.done)continue;const d=Math.hypot(v.foot.x-f.x,v.foot.z-f.z);if(d<bd&&Math.abs(f.y-v.foot.y)<90){bd=d;best=v;}}return best&&{v:best,d:bd};};
  const P={
    find(){if(S.done||!list.length)return null;const n=near();if(!n)return null;return {text:`Repair the ${n.v.name} ladder · ${COST.scrap} Scrap, ${COST.parts} Parts`,distance:Math.max(1,n.d-30)};},
    use(){const n=near();if(!n)return false;
      if((S.mats.scrap|0)<COST.scrap||(S.mats.parts|0)<COST.parts){toast(`Needs ${COST.scrap} Scrap and ${COST.parts} Parts`,2);return false;}
      S.mats.scrap-=COST.scrap;S.mats.parts-=COST.parts;on(n.v);if(S.client)S.coop?.op?.({a:'vant',id:n.v.id});ctx.paint?.();return true;}
  };(host.prompts??=[]).push(P);

  host.on('update',dt=>{
    if(!dt||!list.some(v=>v.done))return;sync();
    const f=B.feet();for(const v of list)if(v.done&&!v.seen&&f.x>v.deck.min.x&&f.x<v.deck.max.x&&f.z>v.deck.min.z&&f.z<v.deck.max.z&&f.y>v.top-6){v.seen=true;toast(`Up on the ${v.name} · you can see the whole town from here`,2.4);}
  });
  host.on('reset',()=>{for(const v of list){off(v);v.seen=false;}});

  return {
    snap(){const a=list.filter(v=>v.done).map(v=>v.id);return a.length?a:0;},
    sync(a){const ids=new Set(a||[]);for(const v of list){if(ids.has(v.id))on(v,v.done);else off(v);}},   // guests: what the host has
    op(m){const v=list.find(v=>v.id===m.id);if(v)on(v,true);},
    add(markers){make(fromJson({markers,scale:1}));},   // tests and the console: [[name,x,y,z,yawDeg]] in game units
    prompt:P,climbable:v=>!!player.ladders?.includes(v.ladder),
    get list(){return list;},repair:id=>{const v=list.find(v=>v.id===id);if(v)on(v);},
  };
}
