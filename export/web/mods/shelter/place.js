// Shelter step 8 (2026-12-11): the team sets the Core down in the first minute of day 1 on maps not built for Shelter
// (cfg.auto). The Core starts on the spot site.js picked. Anyone can pick it up at its prompt (F), carry a ghost of it and
// set it down (F) on open walkable ground in the start area: flat, not cramped, off the machines, clear of the CORE
// terminal and no nearer the zombies' windows than 600 (or than the picked spot, if that is nearer). It stays where it is
// after 60 s, or as soon as anybody builds. In co-op the host's copy rules: a guest's set-down is an op ('place'), the
// snapshot carries the Core's spot and whether the window is still open ('cp', coop.js).
import * as THREE from 'three';
import { siteTools } from './site.js';
const WINDOW=60,REACH=120,AIM=900,LIFT=49,RING=80,TERM_CLEAR=160;

export function installPlacement(api,S,ctx){
  const {host,session,world,camera,toast,audio,scene,player}=api;
  const {core,corePos,paint}=ctx,cfg=api.map?.shelter??{};
  const T=siteTools(api);if(!T)return null;
  const term=cfg.terminal?.position?new THREE.Vector3(...cfg.terminal.position):null;
  const home=T.judge(new THREE.Vector3(corePos.x,S.ground,corePos.z));
  const minBar=Math.min(600,(home.bar??600)*.95);   // the picked spot always passes

  // ---- the ghost: the Core's gem and ring over a flat ring on the ground, green where it can go -----------------
  const gMat=new THREE.MeshBasicMaterial({color:0x7cff4a,transparent:true,opacity:.6,depthWrite:false});
  const rMat=new THREE.MeshBasicMaterial({color:0x7cff4a,transparent:true,opacity:.55,depthWrite:false,side:THREE.DoubleSide});
  const ghost=new THREE.Group();ghost.name='SHELTER_core_ghost';ghost.userData.noMerge=true;ghost.userData.noVisCull=true;
  const gem=new THREE.Mesh(new THREE.OctahedronGeometry(15),gMat);gem.position.y=LIFT+30;gem.scale.y=1.5;
  const band=new THREE.Mesh(new THREE.TorusGeometry(25,1.6,8,40),gMat);band.position.y=LIFT+30;band.rotation.x=Math.PI/2;
  const foot=new THREE.Mesh(new THREE.RingGeometry(RING-4,RING+4,64),rMat);foot.rotation.x=-Math.PI/2;foot.position.y=3;
  ghost.add(gem,band,foot);ghost.visible=false;scene.add(ghost);
  for(const m of [gem,foot])host.warmObjects?.push(new THREE.Mesh(m.geometry,m.material));   // the materials link at load, not at the first pick-up

  let open=true,carry=false,left=WINDOW,res=null,at=null,checkT=0;
  const feet=()=>player.getFeetPosition?.()??camera.position;
  const dir=new THREE.Vector3(),ray=new THREE.Ray();

  function judge(q){   // a navmesh point -> {ok, why, p}
    if(term&&Math.hypot(q.x-term.x,q.z-term.z)<TERM_CLEAR)return {ok:false,why:'Too close to the terminal',p:q};
    const r=T.judge(q);if(!r.ok)return r;
    if(r.bar<minBar)return {ok:false,why:'Too close to a zombie window',p:q};
    return r;
  }
  function aim(dt){   // where the camera looks, snapped to the navmesh; the full check at most 6 times a second
    camera.getWorldDirection(dir);ray.origin.copy(camera.position);ray.direction.copy(dir);
    const d=world.raycast(ray,0,AIM)?.distance;
    if(d==null){res={ok:false,why:'Aim at the ground',p:null};ghost.visible=false;return;}
    const hit=camera.position.clone().addScaledVector(dir,d),q=world.closest(hit,{x:40,y:90,z:40});
    if(!q||Math.hypot(q.x-hit.x,q.z-hit.z)>45){res={ok:false,why:'Not on walkable ground',p:null};at=null;ghost.position.copy(hit);}
    else{
      checkT-=dt;
      if(!at||(q.distanceTo(at)>18&&checkT<=0)){at=q.clone();checkT=1/6;res=judge(at);}
      ghost.position.copy(at??q);
    }
    ghost.visible=true;
    const c=res?.ok?0x7cff4a:0xff4a3a;gMat.color.setHex(c);rMat.color.setHex(c);
  }
  function moveTo(x,y,z){   // the Core and everything that keys off its spot; y is the ground under it
    S.ground=y;corePos.set(x,y+LIFT,z);core.position.copy(corePos);core.updateMatrix();core.updateMatrixWorld(true);
    S.dbg?.build?.recenter?.();
    for(const zb of api.enemies?.list??[])if(zb.shelterVictim?.core)zb.shelterVictim=null;   // ring targets are made afresh round the new spot
    paint?.();
  }
  function close(){if(!open)return;open=false;stopCarry();paint?.();}
  function stopCarry(){carry=false;ghost.visible=false;res=null;at=null;}
  function setDown(){
    if(!res?.ok||!at){toast(res?.why||'Aim at open ground',1.6);return false;}
    const p=at;stopCarry();
    if(S.client){S.coop?.op?.({a:'place',x:p.x,y:p.y,z:p.z});moveTo(p.x,p.y,p.z);open=false;}   // shown at once; the host's snapshot confirms it
    else place(p.x,p.y,p.z);
    audio?.play?.('buy',.8);toast('The Core is set · build round it',3);return true;
  }
  function place(x,y,z){if(!open)return false;moveTo(x,y,z);close();return true;}   // the host's word (its own set-down, or a guest's op)

  (host.prompts??=[]).push({
    find(){
      if(!open||S.done||session.phase==='fighting')return null;
      if(carry)return {text:res?.ok?'Set the Core down here':`Can't set the Core here · ${res?.why||'aim at open ground'}`,distance:0};
      const f=feet(),d=Math.hypot(f.x-corePos.x,f.z-corePos.z);if(d>REACH||Math.abs(f.y-S.ground)>120)return null;
      return {text:`Move the Core · it stays here in ${Math.ceil(Math.max(0,left))} s`,distance:Math.max(0,d-40)};
    },
    use(){
      if(!open)return false;
      if(carry)return setDown();
      if(S.dbg?.build?.on)S.dbg.build.setOn(false);
      carry=true;res=null;at=null;audio?.play?.('board',.6);toast('Aim at open ground and press F to set the Core down',3);return true;
    }});

  host.on('update',dt=>{
    if(!open||S.done||!api.getState?.().started)return;
    left-=dt;
    if(session.phase==='fighting'||(S.pieces?.length&&!carry)){if(!S.client)close();else stopCarry();return;}
    if(carry){
      aim(dt);
      if(left<=0){if(res?.ok)setDown();else{stopCarry();toast('The Core stays where it was',2);}}
    }
    if(!S.client&&left<=-1.5)close();   // a moment's grace for a guest's set-down on its way
  });
  host.on('reset',()=>{stopCarry();open=false;});
  setTimeout(()=>{if(open&&!S.done)toast(`The team has ${WINDOW} s to move the Core: walk up to it and press F`,6);},11500);

  return S.place={
    get open(){return open;},get carrying(){return carry;},get left(){return left;},ghost,judge,setDown,minBar,
    place,   // host: apply a set-down
    snap:()=>[Math.round(corePos.x),Math.round(S.ground),Math.round(corePos.z),open?1:0],
    sync(cp){   // guest: the host's snapshot
      if(!cp)return;const [x,y,z,o]=cp;
      if(Math.hypot(x-corePos.x,z-corePos.z)>2||Math.abs(y-S.ground)>2)moveTo(x,y,z);
      if(!o&&open){open=false;stopCarry();paint?.();}
    },
  };
}
