// The game options' own power-ups (2026-12-08, user: "add all the new power ups besides death machine ... then set up
// the bad power ups"). They only exist in a match whose power-up picker (game-options.js POWERUPS) switched them on:
//   good: Bonus Points (250-750 points), Zombie Blood (zombies lose you and wander, nothing hurts you), Bonfire Sale
//         (Pack-a-Punch costs 1000)
//   bad (red, red glow): Lose Points (10% of your points, at least 100), Empty Clip (every magazine emptied), Lose Perk
//         (a random perk you hold)
// Their models are built here from three.js shapes (fork-made, nothing ripped), in the same gold the other drops wear
// (the material powerups.js gave them, so no new shader); the bad ones wear a red copy of it. The power-up data entry
// loads a placeholder model (the x2, already loaded) that setup swaps for the built one, before the engine's warm-up.
// Each player's game runs the effect on a grab (engine collect -> mods 'powerup'), like the gobblegums' Free Perk.
// Menu pictures: icons/powerups/<id>.webp, rendered from dropModel() by .tools/build-powerup-icons-own.mjs.
import * as THREE from 'three';

export const DROP_DEFS={
  bonus_points:{name:'Bonus Points'},
  zombie_blood:{name:'Zombie Blood',timer:20},
  bonfire_sale:{name:'Bonfire Sale',timer:30},
  lose_points:{name:'Lose Points',bad:true},
  empty_clip:{name:'Empty Clip',bad:true},
  lose_perk:{name:'Lose Perk',bad:true},
};
const PLACEHOLDER='models/zombie_x2_icon.glb';
const BONFIRE_PRICE=1000,PACK_PRICE=5000;

// the data entries for the picked ones (prepare); `timer` puts them on the HUD's power-up timers (engine.js)
export function addDropDefs(data,ids){
  data.powerups??={};
  for(const id of ids){const d=DROP_DEFS[id];if(d)data.powerups[id]??={name:d.name,model:PLACEHOLDER,icon:`icons/powerups/${id}.webp`,mod:'game-options',special:true,timer:!!d.timer,bad:!!d.bad};}
  return data;
}

// models, about the size of the stock drops (the x2 is 22 wide), centred on the origin
export function dropModel(id,mat){
  const g=new THREE.Group(),add=(geo,x=0,y=0,z=0,rx=0,ry=0,rz=0)=>{const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);m.rotation.set(rx,ry,rz);g.add(m);return m;};
  const lathe=(pts,seg=20)=>new THREE.LatheGeometry(pts.map(([x,y])=>new THREE.Vector2(x,y)),seg);
  if(id==='bonus_points'||id==='lose_points'){   // the zombie dollar sign (as the world loot's points): an S of tube and a bar
    const r=3.4,pts=[];
    for(let a=20;a<=270;a+=10){const t=a*Math.PI/180;pts.push(new THREE.Vector3(r*Math.cos(t),r+r*Math.sin(t),0));}
    for(let a=80;a>=-160;a-=10){const t=a*Math.PI/180;pts.push(new THREE.Vector3(r*Math.cos(t),-r+r*Math.sin(t),0));}
    add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts),64,1.6,10));add(new THREE.CylinderGeometry(.95,.95,4*r+6,10));
    if(id==='lose_points')add(new THREE.BoxGeometry(5.5,1.8,1.8),-r-6.5,0,0);   // a minus sign before it
    g.scale.setScalar(1.5);
  }else if(id==='zombie_blood'){   // a corked vial and a drop of blood
    add(lathe([[0,-9],[1.4,-8.7],[2.3,-7.6],[2.5,-6],[2.5,7],[3.1,7.6],[3.1,8.4],[0,8.4]]));   // a round-bottomed test tube with a lip
    add(new THREE.CylinderGeometry(2.2,1.9,3.2,14),0,9.8,0);
    add(lathe([[0,-3.4],[2.2,-2.6],[2.9,-.6],[2.2,1.6],[1,3.6],[0,5.4]],16),6,-4,0);
    g.scale.setScalar(1.3);
  }else if(id==='bonfire_sale'){   // logs in a tepee and three flames
    for(const ry of [.62,-.62]){const log=add(new THREE.CylinderGeometry(1.4,1.4,17,9),0,-7.4,0,0,ry,Math.PI/2);log.rotation.order='YXZ';}   // two crossed logs
    const flame=(h,w)=>lathe([[0,0],[w,h*.18],[w*.9,h*.45],[w*.45,h*.75],[0,h]],14);
    add(flame(15,4.2),0,-6,0);add(flame(10,2.8),3,-6,1.4,0,0,-.25);add(flame(9,2.6),-2.8,-6,-1.2,0,0,.28);
    g.scale.setScalar(1.25);
  }else if(id==='empty_clip'){   // a curved box magazine, no rounds showing
    const sh=new THREE.Shape();sh.moveTo(-3,9);sh.lineTo(3,9);sh.quadraticCurveTo(3.4,-1,6.6,-9);sh.lineTo(.6,-10.4);sh.quadraticCurveTo(-2.6,-1.5,-3,9);
    const body=add(new THREE.ExtrudeGeometry(sh,{depth:2.8,bevelEnabled:true,bevelThickness:.35,bevelSize:.35,bevelSegments:2,curveSegments:10}),0,0,-1.4);
    add(new THREE.BoxGeometry(7.6,1.3,3.9),3.6,-9.9,0,0,0,.23);   // the floor plate
    add(new THREE.BoxGeometry(1,1.6,2.2),-2.4,9.9,0);add(new THREE.BoxGeometry(1,1.6,2.2),2.4,9.9,0);   // feed lips, nothing between them
    g.scale.setScalar(1.45);
  }else if(id==='lose_perk'){   // a perk bottle
    add(lathe([[0,-10],[3.6,-10],[4,-9],[4,1],[3.2,3.4],[1.5,5.8],[1.4,9],[1.75,9.6],[1.6,10.4],[0,10.4]]));
    add(new THREE.CylinderGeometry(4.15,4.15,6,20,1,true),0,-4.5,0);
    g.scale.setScalar(1.15);
  }
  return g;
}

export function installDrops(api,ids,mult=1){
  const {host,session,powerups,enemies,player,shop,toast,world}=api;
  if(!powerups?.templates)return;
  const live=ids.filter(id=>DROP_DEFS[id]&&powerups.templates[id]);if(!live.length)return;
  // the gold the other drops wear, and a red copy of it (same program); a red glow for the bad ones
  let gold=null;for(const t of Object.values(powerups.templates))t?.traverse?.(o=>{if(!gold&&o.isMesh&&!Array.isArray(o.material))gold=o.material;});
  gold??=new THREE.MeshStandardMaterial({color:0x9e761d,emissive:0x362305,emissiveIntensity:.35,roughness:.38});
  const red=gold.clone();red.color.setHex(0x8e1a12);red.emissive.setHex(0x420604);
  const redAura=powerups.spriteMaterial.clone();redAura.color.setHex(0xff2a14);
  for(const id of live)powerups.templates[id]=dropModel(id,DROP_DEFS[id].bad?red:gold);
  if(live.some(id=>DROP_DEFS[id].bad)){
    const warm=new THREE.Sprite(redAura);warm.visible=false;(host.warmObjects??=[]).push?.(warm);   // the red glow's texture and program at load
    const spawn=powerups.spawn.bind(powerups);
    powerups.spawn=(type,...a)=>{const item=spawn(type,...a);if(item&&DROP_DEFS[type]?.bad){item.aura.material=redAura;for(const m of item.motes??[])m.material=redAura;}return item;};
  }
  const on=id=>(session.effects[id]??0)>session.time;
  const name=id=>api.perkInfo?.[id]?.name??id.replace(/^specialty_/,'');

  host.on('powerup',({type})=>{
    if(!DROP_DEFS[type])return;
    if(type==='bonus_points'){const n=50*(5+Math.floor(Math.random()*11));session.points+=n;session.totalScore+=n;toast(`Bonus Points · +${n}`,3);}
    else if(type==='lose_points'){const n=Math.min(session.points,Math.max(100,Math.round(session.points*.1/10)*10));session.points-=n;toast(`Lose Points · -${n}`,3);}
    else if(type==='empty_clip'){for(const w of session.inventory){w.mag=0;if(w.magL!=null)w.magL=0;}toast('Empty Clip',3);}
    else if(type==='lose_perk'){
      const held=[...session.perks];if(!held.length||session.permanentPerks){toast('Lose Perk · no perk to lose',3);return;}
      const id=held[Math.floor(Math.random()*held.length)];
      if(session.losePerk)session.losePerk(id);
      else{session.perks.delete(id);session.boughtPerks?.delete(id);session.health=Math.min(session.health,session.maxHealth);
        if(id==='specialty_additionalprimaryweapon'&&session.inventory.length>2){session.inventory.splice(2);session.slot=Math.min(1,session.slot);session.cancelReload?.();api.equipView?.();}}
      toast(`Lose Perk · ${name(id)}`,3);
    }
    else{session.effects[type]=session.time+DROP_DEFS[type].timer*mult;toast(DROP_DEFS[type].name,3);}
  });

  // Zombie Blood: every zombie loses you and wanders to a spot away from you (a new one every few seconds); a zombie with a
  // lure doesn't attack (enemies.js), and nothing else hurts you meanwhile. Wraps bo3-equipment's smoke lure (loaded first).
  if(live.includes('zombie_blood')&&enemies){
    const lure=enemies.lureTarget?.bind(enemies);
    enemies.lureTarget=z=>{
      if(!on('zombie_blood')){z.zbWander=null;return lure?lure(z):null;}
      let w=z.zbWander;
      if(!w||session.time>w.until){   // a window (or the map's player spots) away from you, as the Gersch's landing spots; else a point beyond the zombie
        const f=player.getFeetPosition(),zp=z.root.position;
        const spots=(world?.playerSpots?.(session)??(world?.spawnBarriers?.(session)??world?.barriers??[]).map(b=>b.inside)).filter(p=>p&&p.distanceTo(f)>350);
        let at=spots.length?spots[Math.floor(Math.random()*spots.length)]:null;
        if(!at){const a=Math.atan2(zp.z-f.z,zp.x-f.x)+(Math.random()-.5)*1.6,d=380+Math.random()*260;at=new THREE.Vector3(f.x+Math.cos(a)*d,zp.y,f.z+Math.sin(a)*d);}
        w=z.zbWander={until:session.time+4+Math.random()*3,at};}
      return w.at;
    };
    host.on('beforeDamage',e=>{if(e.amount>0&&on('zombie_blood'))e.amount=0;});
  }
  // Bonfire Sale: Pack-a-Punch costs 1000 (the machines charge a fixed 5000: the difference is lent and settled after)
  if(live.includes('bonfire_sale')&&session.beginPack){
    const begin=session.beginPack.bind(session);
    session.beginPack=(...a)=>{
      if(!on('bonfire_sale'))return begin(...a);
      const p=session.points,lend=PACK_PRICE-BONFIRE_PRICE;session.points+=lend;let ok=false;
      try{ok=begin(...a);}finally{if(!ok)session.points=p;else session.points=p-Math.min(BONFIRE_PRICE,Math.max(0,p+lend-session.points));}
      return ok;
    };
    const prompt=shop.packPrompt.bind(shop);shop.packPrompt=(...a)=>{const s=prompt(...a);return on('bonfire_sale')?String(s).replace(/· 5000$/,`· ${BONFIRE_PRICE} (Bonfire Sale)`):s;};
  }
}
