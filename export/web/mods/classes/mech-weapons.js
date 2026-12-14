// The Pilot mech's arm weapons, modelled in code (no game assets), shared by the mech (third person, co-op mirrors) and
// the first-person cockpit arms (mech-model.js). Each weapon points down +Z from its mount with a `muzzle` node at the
// tip, sits on an armoured cuff that hides the forearm's end (z -9..3), and keeps its outer details on +X (the right
// arm is mirrored, so both face outwards). Static parts are merged into one mesh per material (bake), so a weapon is a
// handful of draw calls; the moving parts (rotor, drum, arcs, glows) stay separate and are driven by
// weapon.userData.tick(dt, {spin, charge, heat, fire, kick}) from the mech's update.
//   buildWeapon(id) -> THREE.Group      forearm(side) -> THREE.Group (first person: the arm the weapon is bolted to)
//   disposeWeapon(group)                weaponIds
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const weaponIds=['chaingun','rail','salvo','thermite','fist','arc'];

// ---- materials: Marcy's olive drab, her red, worn gunmetal; a small painted environment so metal reads as metal ------
// (the game's scenes have no environment map, so metallic surfaces rendered near black without one)
let mats=null;
function canvas(w,h,draw){const c=document.createElement('canvas');c.width=w;c.height=h;draw(c.getContext('2d'),w,h);return c;}
function envTexture(){
  const t=new THREE.CanvasTexture(canvas(256,128,(g,w,h)=>{
    const sky=g.createLinearGradient(0,0,0,h);sky.addColorStop(0,'#b8bfc8');sky.addColorStop(.42,'#6e6a63');sky.addColorStop(.5,'#3a352e');sky.addColorStop(1,'#120f0b');
    g.fillStyle=sky;g.fillRect(0,0,w,h);
    for(const [x,y,r,a] of [[40,22,26,.9],[150,30,34,.7],[215,18,18,.8],[100,52,40,.25]]){const s=g.createRadialGradient(x,y,0,x,y,r);s.addColorStop(0,`rgba(255,246,228,${a})`);s.addColorStop(1,'rgba(255,246,228,0)');g.fillStyle=s;g.fillRect(x-r,y-r,r*2,r*2);}   // soft boxes: highlights along the edges
  }));
  t.mapping=THREE.EquirectangularReflectionMapping;t.colorSpace=THREE.SRGBColorSpace;return t;
}
function wearTexture(){   // near-white so it tints the material colour: chipped edges, scratches, grime, panel seams
  const t=new THREE.CanvasTexture(canvas(256,256,(g,w,h)=>{
    g.fillStyle='#e4e4e4';g.fillRect(0,0,w,h);
    for(let i=0;i<1400;i++){const v=Math.random()<.5?255:150+Math.random()*60;g.fillStyle=`rgba(${v},${v},${v*.96},${Math.random()*.12})`;g.fillRect(Math.random()*w,Math.random()*h,1+Math.random()*7,1+Math.random()*2);}
    for(let i=0;i<60;i++){g.strokeStyle=`rgba(255,255,250,${.15+Math.random()*.25})`;g.lineWidth=.6;g.beginPath();const x=Math.random()*w,y=Math.random()*h;g.moveTo(x,y);g.lineTo(x+(Math.random()-.5)*30,y+(Math.random()-.5)*8);g.stroke();}
    g.strokeStyle='rgba(60,60,55,.55)';g.lineWidth=1.5;for(const [x,y,ww,hh] of [[6,6,120,90],[132,6,118,60],[132,72,118,110],[6,102,120,148]])g.strokeRect(x,y,ww,hh);
  }));
  t.colorSpace=THREE.SRGBColorSpace;t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(1/28,1/28);t.anisotropy=4;return t;   // extruded parts carry world-unit UVs: one tile per 28 units
}
function hazardTexture(rx,ry){
  const t=new THREE.CanvasTexture(canvas(64,64,(g,w,h)=>{g.fillStyle='#1c1b18';g.fillRect(0,0,w,h);g.fillStyle='#d9a12e';for(let x=-64;x<64;x+=16){g.beginPath();g.moveTo(x,0);g.lineTo(x+8,0);g.lineTo(x+8+64,64);g.lineTo(x+64,64);g.fill();}}));
  t.colorSpace=THREE.SRGBColorSpace;t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(rx,ry);return t;
}
function stencil(text,w=128,h=48){
  const t=new THREE.CanvasTexture(canvas(w,h,(g)=>{g.clearRect(0,0,w,h);g.fillStyle='rgba(235,230,215,.92)';g.font=`bold ${h*.72}px "Arial Narrow", Arial, sans-serif`;g.textAlign='center';g.textBaseline='middle';g.fillText(text,w/2,h/2+2);}));
  t.colorSpace=THREE.SRGBColorSpace;return t;
}
export function weaponMats(){
  if(mats)return mats;
  const env=envTexture(),wear=wearTexture();
  const std=o=>new THREE.MeshStandardMaterial({envMap:env,envMapIntensity:.85,...o});
  mats={env,
    armor:std({color:0x5a6a48,map:wear,metalness:.3,roughness:.58}),       // Marcy's olive drab
    armorDark:std({color:0x30382c,map:wear,metalness:.35,roughness:.6}),
    gun:std({color:0x4c5159,metalness:.62,roughness:.4}),                 // gunmetal
    steel:std({color:0xb9bec4,metalness:.92,roughness:.24}),
    chrome:std({color:0xe9edf1,metalness:1,roughness:.09,envMapIntensity:1.25}),
    black:std({color:0x1e2024,metalness:.45,roughness:.55}),
    bore:new THREE.MeshStandardMaterial({color:0x030303,metalness:0,roughness:1}),
    brass:std({color:0xcfa452,metalness:.92,roughness:.28}),
    copper:std({color:0xc97b4a,metalness:.92,roughness:.3}),
    ceramic:std({color:0xece6d6,metalness:0,roughness:.28}),
    rubber:std({color:0x18181a,metalness:0,roughness:.85,envMapIntensity:.3}),
    red:std({color:0xa02c1f,map:wear,metalness:.3,roughness:.5}),          // Marcy's red
    hazard:std({map:hazardTexture(1/6,1/6),metalness:.3,roughness:.55}),   // extruded parts (world-unit UVs)
    hazardBox:std({map:hazardTexture(3,.5),metalness:.3,roughness:.55}),   // boxes and cylinders (0..1 UVs)
    nose:std({color:0xd8d3c4,metalness:.2,roughness:.4}),
    unit:new THREE.MeshStandardMaterial({map:stencil('17'),transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,roughness:.6}),
  };
  return mats;
}
// per-weapon materials (their glow changes with that arm's heat or charge); disposed with the weapon
function glow(color,intensity=1){const m=new THREE.MeshStandardMaterial({color:0x0a0a0a,emissive:color,emissiveIntensity:intensity,roughness:.4,toneMapped:false});m.userData.own=true;return m;}
function glass(color){const m=new THREE.MeshStandardMaterial({color,transparent:true,opacity:.32,roughness:.05,metalness:.1,envMap:weaponMats().env,envMapIntensity:1.6,depthWrite:false});m.userData.own=true;return m;}

// ---- modelling helpers ---------------------------------------------------------------------------------------------
const V2=(a,b)=>new THREE.Vector2(a,b);
const group=(name,...kids)=>{const g=new THREE.Group();g.name=name;kids.forEach(k=>g.add(k));return g;};
const at=(o,x=0,y=0,z=0,rx=0,ry=0,rz=0)=>{o.position.set(x,y,z);o.rotation.set(rx,ry,rz);return o;};
const flat=m=>{if(m.geometry.index)m.geometry=m.geometry.toNonIndexed();m.geometry.computeVertexNormals();return m;};
// a surface of revolution about +Z from [radius, z] pairs (going up in z faces outwards, coming back down faces in)
const lathe=(pts,m,seg=24)=>{const g=new THREE.LatheGeometry(pts.map(([r,z])=>V2(r,z)),seg);g.rotateX(Math.PI/2);return new THREE.Mesh(g,m);};
// a cross-section [x, y] extruded along Z from z0 to z1 (holes: more point lists), edges chamfered by `bev`
function shell(pts,z0,z1,m,bev=.6,holes=[]){
  const s=new THREE.Shape(pts.map(([x,y])=>V2(x,y)));for(const h of holes)s.holes.push(new THREE.Path(h.map(([x,y])=>V2(x,y))));
  const g=new THREE.ExtrudeGeometry(s,{depth:Math.max(.01,z1-z0-2*bev),bevelEnabled:bev>0,bevelThickness:bev,bevelSize:bev,bevelSegments:1,curveSegments:8});
  g.translate(0,0,z0+bev);return new THREE.Mesh(g,m);
}
// a side profile [z, y] extruded `w` wide across X (centred on x0), chamfered
function prism(pts,w,m,bev=.5,x0=0){
  const s=new THREE.Shape(pts.map(([z,y])=>V2(z,y))),d=Math.max(.01,w-2*bev);
  const g=new THREE.ExtrudeGeometry(s,{depth:d,bevelEnabled:bev>0,bevelThickness:bev,bevelSize:bev,bevelSegments:1,curveSegments:8});
  g.translate(0,0,-d/2);g.rotateY(-Math.PI/2);const o=new THREE.Mesh(g,m);o.position.x=x0;return o;
}
// a chamfered rectangle (w x h, corners cut by c), centred, or offset by (ox, oy)
const oct=(w,h,c,ox=0,oy=0)=>[[-w/2+c,-h/2],[w/2-c,-h/2],[w/2,-h/2+c],[w/2,h/2-c],[w/2-c,h/2],[-w/2+c,h/2],[-w/2,h/2-c],[-w/2,-h/2+c]].map(([x,y])=>[x+ox,y+oy]);
const circle=(r,ox=0,oy=0,n=18)=>Array.from({length:n},(_,i)=>{const a=-i/n*Math.PI*2;return [ox+Math.cos(a)*r,oy+Math.sin(a)*r];});
const box=(w,h,d,m,r=Math.min(w,h,d)*.15)=>new THREE.Mesh(new RoundedBoxGeometry(w,h,d,2,Math.max(.08,r)),m);
const rod=(r,z0,z1,m,seg=12,x=0,y=0)=>{const g=new THREE.CylinderGeometry(r,r,z1-z0,seg);g.rotateX(Math.PI/2);const o=new THREE.Mesh(g,m);o.position.set(x,y,(z0+z1)/2);return o;};
const rodX=(r,len,m,seg=12)=>{const g=new THREE.CylinderGeometry(r,r,len,seg);g.rotateZ(Math.PI/2);return new THREE.Mesh(g,m);};
const hose=(pts,r,m,seg=24)=>new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p=>new THREE.Vector3(...p))),seg,r,7),m);
// n hex bolt heads facing +Z on a circle of radius R at depth z
function bolts(g,n,R,z,r,m,a0=0){for(let i=0;i<n;i++){const a=a0+i/n*Math.PI*2;g.add(at(rod(r,z,z+r*.8,m,6),Math.cos(a)*R,Math.sin(a)*R,0));}}
const muzzleAt=(g,z,y=0)=>{const m=new THREE.Object3D();m.name='muzzle';m.position.set(0,y,z);g.add(m);return g;};
const rig=(name,...kids)=>{const g=group(name,...kids);g.userData.rig=true;return g;};   // a moving part: baked on its own

// Merge the static meshes under the weapon root and under each rig part into one mesh per material.
function bake(root){
  root.updateMatrixWorld(true);
  const rigs=[];root.traverse(o=>{if(o===root||o.userData.rig)rigs.push(o);});
  const inv=new THREE.Matrix4(),mat=new THREE.Matrix4();
  for(const r of rigs){
    inv.copy(r.matrixWorld).invert();const byMat=new Map();
    const visit=o=>{for(const c of [...o.children]){
      if(c.userData.rig)continue;
      visit(c);
      if(c.isMesh&&!c.userData.keep){
        let g=c.geometry.index?c.geometry.toNonIndexed():c.geometry.clone();
        for(const k of Object.keys(g.attributes))if(!['position','normal','uv'].includes(k))g.deleteAttribute(k);
        if(!g.attributes.uv)g.setAttribute('uv',new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count*2),2));
        g.applyMatrix4(mat.multiplyMatrices(inv,c.matrixWorld));if(mat.determinant()<0)flipWinding(g);
        (byMat.get(c.material)??byMat.set(c.material,[]).get(c.material)).push(g);c.geometry.dispose();c.removeFromParent();
      }else if(c.isGroup&&!c.children.length&&!c.name)c.removeFromParent();
    }};
    visit(r);
    for(const [m,gs] of byMat){const merged=mergeGeometries(gs,false);gs.forEach(g=>g.dispose());if(merged)r.add(new THREE.Mesh(merged,m));}
  }
  root.traverse(o=>{if(o.isMesh){o.castShadow=true;o.frustumCulled=false;}});
  return root;
}
function flipWinding(g){const p=g.attributes.position;for(const a of Object.values(g.attributes))for(let i=0;i<p.count;i+=3)for(let k=0;k<a.itemSize;k++){const t=a.array[(i+1)*a.itemSize+k];a.array[(i+1)*a.itemSize+k]=a.array[(i+2)*a.itemSize+k];a.array[(i+2)*a.itemSize+k]=t;}}

// The collar every weapon is bolted on with: octagonal, red band, a ring of bolts, two hydraulic lines running back.
function cuff(g,r=9.5){
  const M=weaponMats();
  g.add(flat(lathe([[r-3.5,-10],[r-.6,-9.6],[r,-8.6],[r,1.4],[r-.8,2.6],[r-3.5,3]],M.armorDark,8)));
  g.add(flat(lathe([[r+.35,-6.4],[r+.35,-3.6]],M.red,8)));
  bolts(g,8,r-1.9,2.6,.65,M.steel,Math.PI/8);
  g.add(hose([[r-1,3,-2],[r+1.5,1,-8],[r+1.8,-2,-16]],.75,M.rubber),hose([[r-1.5,-3,-1],[r+.8,-4.5,-8],[r+1.2,-6,-16]],.75,M.rubber));
}
// heat shimmer for a weapon's glow parts: tick helpers
const lerp=(a,b,k)=>a+(b-a)*k;

// ---- the weapons ---------------------------------------------------------------------------------------------------
const BUILD={
  // Thresher Chaingun: a six-barrel rotary cannon. Receiver and drive motor, an armoured hood, the belt coming up from
  // an ammo can underneath; the barrel cluster spins up (spin) and its muzzles glow with heat.
  chaingun(){
    const M=weaponMats(),g=group('chaingun'),heat=glow(0xff5a14,0);cuff(g);
    g.add(shell(oct(17,16,4.5),1,17,M.gun,.8));                                                                  // receiver
    g.add(prism([[-4,7],[18,7],[22,4.5],[22,8.5],[17,12.5],[-1,12.5],[-4,10]],19,M.armor,.7));                 // hood
    g.add(at(box(19.6,1.2,4.2,M.red,.3),0,12.9,6));
    for(const z of [9,12,15])g.add(at(box(14,.5,1.2,M.black,.2),0,13.1,z));                                       // hood vents
    g.add(rod(3.8,0,16,M.gun,16,10.5,-3.5),rod(2.4,16,19,M.steel,12,10.5,-3.5));                                  // drive motor (outer side)
    for(const z of [2,5,8,11,14])g.add(flat(lathe([[4.7,z],[4.7,z+1.2]],M.black,16)).translateX(10.5).translateY(-3.5));
    g.add(hose([[10.5,0,2],[7,5,-3],[4,8,-8]],.6,M.rubber));
    // ammo can under the receiver and the belt feeding up into its outer side
    g.add(at(box(13,11,17,M.armorDark,1.2),2,-14.5,5),at(box(13.4,2.5,17.4,M.hazardBox,.4),2,-11.2,5),at(box(4,2,6,M.steel,.6),2,-20.4,5));
    const belt=new THREE.CatmullRomCurve3([[6,-9,7],[9.5,-7,8],[11,-3.5,9.5],[9.2,0,10.5]].map(p=>new THREE.Vector3(...p)));
    for(let i=0;i<9;i++){const p=belt.getPoint(i/8);g.add(at(lathe([[0,-2.6],[1,-2.6],[1,1.2],[.7,1.9],[.55,2.9],[0,3.3]],M.brass,10),p.x,p.y,p.z),at(box(2.6,.9,1.4,M.black,.2),p.x,p.y,p.z-1));}   // rounds lie along the barrels
    // the rotor: rear drum, six barrels with a mid and a front clamp, spindle
    const spin=rig('spin');spin.position.z=17;
    spin.add(flat(lathe([[2,0],[7.4,0],[8,1],[8,6],[7.4,7],[2,7]],M.gun,12)));
    for(let i=0;i<6;i++){const a=i/6*Math.PI*2,x=Math.cos(a)*5.1,y=Math.sin(a)*5.1;
      spin.add(at(lathe([[1.95,5],[1.95,12],[1.55,13],[1.55,41.5],[1.85,42],[1.85,44],[.9,44],[.9,40]],M.gun,12),x,y,0));
      spin.add(at(lathe([[1.9,42.2],[1.9,44.1],[.95,44.1]],heat,12),x,y,0),at(rod(.9,43.6,44.2,M.bore,10),x,y,0));}
    spin.add(flat(lathe([[1.8,15],[7.2,15],[7.2,17.5],[1.8,17.5]],M.steel,6)),flat(lathe([[1.8,33.5],[7.4,33.5],[7.4,36.5],[1.8,36.5]],M.gun,6)));
    for(let i=0;i<6;i++){const a=(i+.5)/6*Math.PI*2;spin.add(at(rod(.55,33.4,36.8,M.steel,6),Math.cos(a)*6.6,Math.sin(a)*6.6,0));}
    spin.add(rod(1.3,0,45,M.steel,10));
    g.add(spin);g.userData.heat=heat;
    g.userData.tick=(dt,s)=>{spin.rotation.z+=dt*32*s.spin;heat.emissiveIntensity=lerp(heat.emissiveIntensity,s.heat*3.2+(s.fire?.4:0),Math.min(1,dt*6));};
    return muzzleAt(bake(g),62);
  },
  // Longbow Rail: two long magnetic rails with copper contact strips over a capacitor housing, four accelerator rings
  // that light in sequence as it charges, the bore glowing between the rails.
  rail(){
    const M=weaponMats(),g=group('rail'),core=glow(0x58c8ff,.4),cells=glow(0x58c8ff,.6),rings=[0,1,2].map(()=>glow(0x58c8ff,.25));cuff(g);
    g.add(shell(oct(18,18,4.5),1,21,M.armor,.9));                                                                // capacitor housing
    g.add(at(box(18.6,1.4,4,M.red,.3),0,0,4).translateY(9.4));
    for(const z of [7,12,17]){g.add(at(rodX(2.6,15,M.gun,14),0,11.5,z));g.add(at(new THREE.Mesh(new THREE.CylinderGeometry(2.75,2.75,4,14).rotateZ(Math.PI/2),cells),0,11.5,z));}   // capacitor cells on top
    for(let i=0;i<7;i++)g.add(at(box(13,4.2,.6,M.black,.15),0,-10.6,4+i*2.3));                                   // heat-sink fins underneath
    g.add(prism([[18,-9.5],[52,-7],[56,-4.5],[18,-4.5]],11,M.armorDark,.6));                                       // spine joining the rails
    for(const x of [-1,1]){
      g.add(prism([[16,-5.4],[60,-4.4],[68,-1],[68,1],[60,4.4],[16,5.4]],3.4,M.gun,.5,x*4.7));                            // the rails
      g.add(at(box(.6,3.6,46,M.copper,.2),x*2.75,0,41));                                                            // contact strips
    }
    g.add(at(box(1.7,2.4,48,core,.3),0,0,42));                                                                      // the bore
    rings.forEach((rm,i)=>{const z=28+i*12;g.add(shell(oct(16.5,17,5),z,z+2.4,i===1?M.armor:M.gun,.4,[oct(11.8,12.6,3.2)]));
      g.add(at(new THREE.Mesh(new THREE.TorusGeometry(6,.45,8,24),rm),0,0,z+2.5));bolts(g,4,7.2,z+2.3,.45,M.steel,Math.PI/4);});
    g.userData.tick=(dt,s)=>{const c=s.charge;
      g.userData.flash=Math.max(0,(g.userData.flash??0)-dt*3);if(g.userData.last>.05&&c===0)g.userData.flash=1;g.userData.last=c;
      const f=g.userData.flash,p=.5+.5*Math.sin(performance.now()*.02);
      core.emissiveIntensity=.35+c*5+f*8+(c>.99?p*2:0);cells.emissiveIntensity=.5+c*3+f*3;
      rings.forEach((m,i)=>{m.emissiveIntensity=(c>(i+1)/4?2.5+c*3:.25)+f*6;});};
    return muzzleAt(bake(g),68);
  },
  // Quad Rocket Pod: an armoured launcher box with four tubes (warheads showing), a sensor with a blinking lens, a
  // shutter visor, hazard panel and rear exhaust grille.
  salvo(){
    const M=weaponMats(),g=group('salvo'),lens=glow(0xff3020,2);cuff(g,10.5);
    g.add(shell(oct(26,26,5.5),0,22,M.armor,1));                                                                   // pod
    g.add(shell(oct(27.4,27.4,5.8),5,8,M.red,.3));                                                                 // red band
    g.add(shell(oct(27,27,5.6),21.5,25,M.armorDark,.6,[[-6,-6],[6,-6],[-6,6],[6,6]].map(([x,y])=>circle(4.3,x,y))));   // face plate
    for(const [x,y] of [[-6,-6],[6,-6],[-6,6],[6,6]]){
      g.add(at(lathe([[4.25,8],[4.25,25.4],[4.9,25.4],[4.9,26.2],[3.6,26.2],[3.6,10]],M.gun,20),x,y,0));             // tube with a lip
      g.add(at(lathe([[0,14],[3.1,14],[3.1,20],[2.6,22.4],[1.6,24.3],[.5,25.2],[0,25.3]],M.nose,16),x,y,0),at(lathe([[3.15,18.2],[3.15,19.6]],M.red,16),x,y,0));   // warhead
    }
    g.add(prism([[-1,14.5],[21,14.5],[26,13.5],[26,16],[20,18.5],[1,18.5]],23,M.armorDark,.7));                      // shutter visor
    g.add(at(box(6,5,8,M.gun,.8),9,17,6),at(new THREE.Mesh(new THREE.CircleGeometry(1.5,16),lens),9,17,10.05));      // sensor + lens
    g.add(prism([[1,-11],[19,-11],[22,-8],[22,8],[19,10],[1,10]],2.4,M.armorDark,.5,14.6),at(box(1,2.4,19,M.hazardBox,.3),16,-8.6,11.5));   // outer side plate
    for(const [y,z] of [[7,3],[7,19],[-6,3],[-6,19]])g.add(at(rod(.6,0,.6,M.steel,6),0,0,0).translateX(16).translateY(y).translateZ(z).rotateY(Math.PI/2));
    g.add(rod(1,0,8,M.steel,8,17,4),at(box(2.4,2,2,M.gun,.4),15.8,4,0),at(box(2.4,2,2,M.gun,.4),15.8,4,8));   // grab rail
    for(let i=0;i<5;i++)g.add(at(box(18,1.3,1.4,M.black,.3),0,-8+i*4,-.6));                                        // exhaust grille
    g.userData.tick=(dt,s)=>{lens.emissiveIntensity=(performance.now()%900<450?2.5:.4)+s.heat*2;};
    return muzzleAt(bake(g),26);
  },
  // Thermite Launcher: a revolver drum of six incendiary shells (turns a chamber per shot), a short fat barrel under a
  // vented heat shield, a fuel tank with a glowing gauge and a pilot flame in the muzzle.
  thermite(){
    const M=weaponMats(),g=group('thermite'),pilot=glow(0xff7a1a,2),gauge=glow(0xff9a2a,1.5);cuff(g);
    g.add(shell(oct(16,16,4),1,11,M.gun,.7));
    const drum=rig('drum');drum.position.z=10.5;
    drum.add(flat(lathe([[2,0],[9,0],[10.6,1.6],[10.6,11.8],[9,13.4],[2,13.4]],M.armorDark,6)));
    for(let i=0;i<6;i++){const a=(i+.5)/6*Math.PI*2;drum.add(at(box(2.2,1.2,9,M.black,.3),Math.cos(a)*10.3,Math.sin(a)*10.3,6.7,0,0,a));}
    for(let i=0;i<6;i++){const a=i/6*Math.PI*2,x=Math.cos(a)*5.8,y=Math.sin(a)*5.8;drum.add(at(lathe([[2.6,13.2],[2.6,14],[2.1,14.6],[1,15.3],[0,15.5]],M.copper,12),x,y,0),at(lathe([[2.7,13.3],[2.7,13.9]],M.red,12),x,y,0));}
    drum.add(rod(1.4,-1,15,M.steel,10));g.add(drum);
    g.add(lathe([[3.4,24],[5.4,24],[5.4,27],[4.6,28],[4.6,42],[5.9,43],[5.9,48.5],[3.9,48.5],[3.9,30]],M.gun,22));      // barrel + brake
    for(let i=0;i<4;i++)g.add(at(box(.9,3,4.5,M.bore,.2),0,0,45.6,0,0,i*Math.PI/4));                                  // brake ports
    const shield=new THREE.Mesh(new THREE.CylinderGeometry(6.6,6.6,15,20,1,true,-Math.PI*.42,Math.PI*.84).rotateX(Math.PI/2),M.armor);at(shield,0,0,35.5);g.add(shield);
    for(let i=0;i<5;i++)for(const a of [-.6,0,.6])g.add(at(box(1.1,.6,1.8,M.bore,.2),Math.sin(a)*6.75,Math.cos(a)*6.75,30+i*2.6,0,0,-a));   // shield vents
    g.add(at(rod(3.6,14,36,M.red,16),0,-10.5,0),at(lathe([[3.6,36],[3.2,37.6],[1.6,38.6],[0,38.8]],M.steel,16),0,-10.5,0),at(lathe([[0,12.2],[1.6,12.4],[3.2,13.4],[3.6,14]],M.steel,16),0,-10.5,0));
    g.add(at(rod(3.75,21,23,M.hazardBox,16),0,-10.5,0),at(box(.5,1.8,6,gauge,.2),3.6,-10.5,28));                           // hazard band, gauge window
    g.add(hose([[0,-10.5,38.5],[0,-9,41],[0,-5.6,42]],.7,M.rubber),hose([[2.5,-8,14],[5,-5,9],[6,-2,4]],.7,M.rubber));
    g.add(at(new THREE.Mesh(new THREE.TorusGeometry(3.4,.55,8,20),pilot),0,0,47.8));
    g.userData.tick=(dt,s)=>{
      if(s.kick>(g.userData.k??0)+.3)g.userData.turn=(g.userData.turn??0)+Math.PI/3;g.userData.k=s.kick;   // a chamber per shot
      drum.rotation.z=lerp(drum.rotation.z,g.userData.turn??0,Math.min(1,dt*14));
      pilot.emissiveIntensity=1.6+Math.random()*.8+s.heat*2;gauge.emissiveIntensity=.8+s.heat*2.5;};
    return muzzleAt(bake(g),49);
  },
  // Hydraulic Fist: a clenched armoured gauntlet: chunky segmented fingers curled under, armour caps over the knuckles
  // with a steel striking bar and studs, a thumb across the front, the back-of-hand plate with vents that glow as it
  // heats, and a hydraulic ram along each side.
  fist(){
    const M=weaponMats(),g=group('fist'),vent=glow(0xff6a1a,.3);cuff(g,10);
    g.add(shell(oct(19,16,4.5),1,10,M.gun,.7));                                                                    // wrist
    g.add(at(box(21,12,14,M.gun,2),0,-1,16));                                                                       // palm
    g.add(prism([[6.5,5],[20,5.5],[23.5,4],[23.5,7.5],[20,9.8],[9,9.4],[6,7]],22,M.armor,.8));                    // back-of-hand plate
    g.add(at(box(22.4,1,3.4,M.red,.3),0,9.7,12.5));
    for(let i=0;i<3;i++)g.add(at(box(3.6,.7,1.2,vent,.2),-5.5+i*5.5,9.5,17.5));                                     // vents
    for(let i=0;i<4;i++){const x=-7.8+i*5.2,len=[6.6,5.2,4.2];
      let j=at(group(''),x,2.6,23.5,.22);g.add(j);
      for(let k=0;k<3;k++){
        j.add(at(rodX(2.2,4.9,M.steel,12),0,0,0),at(box(4.7,5,len[k],k?M.gun:M.armorDark,.9),0,0,len[k]/2));
        if(k===0)j.add(at(box(5,1.6,len[k]*.9,M.armor,.5),0,2.8,len[k]/2));                                        // knuckle cap
        const n=at(group(''),0,0,len[k],[1.45,1.35,0][k]);j.add(n);j=n;}}
    g.add(at(box(22.6,3.2,3.4,M.steel,.9),0,6.2,27.2,-.15));                                                         // striking bar
    for(let i=0;i<4;i++)g.add(at(lathe([[1.4,0],[1.4,.7],[.45,2.4],[0,2.6]],M.chrome,10),-7.8+i*5.2,6.6,28.8,-.15));   // studs
    {let j=at(group(''),-10.5,-3.5,15,0,.95,0);g.add(j);for(const [len,turn] of [[6.4,.9],[5.2,0]]){j.add(at(rodX(2.2,5,M.steel,10),0,0,0).rotateZ(Math.PI/2),at(box(5.2,5,len,M.gun,.9),0,0,len/2));const n=at(group(''),0,0,len,0,turn,0);j.add(n);j=n;}}   // thumb across the front
    for(const x of [-1,1]){g.add(rod(2,-6,8,M.gun,12,x*11.6,3),rod(1.2,8,18,M.steel,10,x*11.6,3),at(box(3.4,3.4,3,M.gun,.6),x*11.6,3,18.5),at(box(3.4,3.4,3,M.gun,.6),x*11.6,3,-6));}   // rams
    g.add(hose([[11.6,5,-5],[10,8,-9],[8,9,-14]],.65,M.rubber));
    g.userData.tick=(dt,s)=>{vent.emissiveIntensity=lerp(vent.emissiveIntensity,.3+s.heat*4,Math.min(1,dt*5));};
    return muzzleAt(bake(g),31);
  },
  // Arc Thrower: a Tesla coil gun. Ceramic insulator stack on the housing, a flat spiral primary of copper tube, the
  // tall wound secondary, three insulated posts and the chrome top-load torus, with a glowing electrode at its heart and
  // live arcs crawling over it (more and longer while firing).
  arc(){
    const M=weaponMats(),g=group('arc'),core=glow(0x8fdcff,2),coilGlow=glass(0x9fe4ff);cuff(g);
    g.add(shell(oct(18,18,4.5),1,12,M.armorDark,.9),shell(oct(18.6,18.6,4.7),8.5,10.5,M.hazard,.2));
    const ins=[];for(let i=0;i<7;i++){const z=12+i*1.3;ins.push([5.6,z],[5.6,z+.45],[4.3,z+.75],[4.3,z+1.3]);}g.add(lathe([[2,12],...ins],M.ceramic,24));   // insulator stack
    const helix=[];for(let i=0;i<=72;i++){const a=i/72*Math.PI*2*3.2,r=6.2+i/72*3;helix.push(new THREE.Vector3(Math.cos(a)*r,Math.sin(a)*r,22.2+i/72*.6));}
    g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(helix),160,.7,8),M.copper));          // primary: a flat copper spiral
    const wind=[];for(let i=0;i<34;i++){const z=21+i*.5,r=4.5-i*.012;wind.push([r,z],[r+.18,z+.25]);}g.add(lathe([[1,20.4],[4.8,20.4],...wind,[4,38.4],[1,38.4]],M.copper,28));   // secondary winding
    g.add(lathe([[5.3,20.6],[5.3,37.6]],coilGlow,28));
    for(let i=0;i<3;i++){const a=i/3*Math.PI*2+Math.PI/2,x=Math.cos(a)*9.6,y=Math.sin(a)*9.6;
      g.add(rod(.7,10,40,M.black,8,x,y));for(const z of [16,24,32])g.add(at(lathe([[.7,z],[1.6,z+.4],[1.6,z+1.6],[.7,z+2]],M.ceramic,10),x,y,0));}
    g.add(at(new THREE.Mesh(new THREE.TorusGeometry(6.8,2.7,18,40),M.chrome),0,0,41.5));                            // top load
    g.add(lathe([[0,38],[1.1,38],[1.1,43],[0,43]],M.steel,10));
    const orb=at(new THREE.Mesh(new THREE.SphereGeometry(2.3,20,14),core),0,0,44.4);orb.userData.keep=true;g.add(orb);
    // the arcs: jagged bolts regenerated every few frames from the torus to the electrode, and out ahead when firing. Each
    // is two crossed ribbons (so it has width from any side), updated in place.
    const N=6,S=9,P=S+1,pos=new Float32Array(N*P*4*3),idx=[],geo=new THREE.BufferGeometry();
    for(let k=0;k<N;k++)for(let i=0;i<S;i++)for(const r of [0,2]){const o=(k*P+i)*4+r,n=o+4;idx.push(o,o+1,n+1,o,n+1,n);}
    geo.setAttribute('position',new THREE.BufferAttribute(pos,3));geo.setIndex(idx);
    const arcs=new THREE.Mesh(geo,new THREE.MeshBasicMaterial({color:0xbfe9ff,transparent:true,opacity:.9,blending:THREE.AdditiveBlending,depthWrite:false,side:THREE.DoubleSide,toneMapped:false}));
    arcs.material.userData.own=true;arcs.frustumCulled=false;arcs.userData.rig=true;g.add(arcs);
    const a=new THREE.Vector3(),b=new THREE.Vector3(),pts=Array.from({length:P},()=>new THREE.Vector3()),d=new THREE.Vector3(),u=new THREE.Vector3(),w=new THREE.Vector3(),X=new THREE.Vector3(1,0,0),Y=new THREE.Vector3(0,1,0);
    let next=0;
    g.userData.tick=(dt,s)=>{
      const now=performance.now()/1000,live=s.fire?1:0;
      core.emissiveIntensity=1.6+live*3+Math.random()*(.6+live*2)+s.heat;coilGlow.opacity=.2+live*.25+Math.random()*.08;
      if(now<next)return;next=now+.045;
      const count=live?N:(Math.random()<.35?1+(Math.random()*2|0):0);
      pos.fill(0);
      for(let k=0;k<count;k++){
        const ang=Math.random()*Math.PI*2,far=live&&k<3;a.set(Math.cos(ang)*6.8,Math.sin(ang)*6.8,41.5+(Math.random()-.5)*3);
        if(far)b.set((Math.random()-.5)*14,(Math.random()-.5)*14,62+Math.random()*16);else b.set(0,0,44.4);
        const jag=far?3.2:1.4,width=far?.38:.26;
        for(let i=0;i<P;i++){pts[i].lerpVectors(a,b,i/S);if(i&&i<S)pts[i].add(d.set((Math.random()-.5)*jag,(Math.random()-.5)*jag,(Math.random()-.5)*jag*.6));}
        for(let i=0;i<P;i++){
          d.subVectors(pts[Math.min(S,i+1)],pts[Math.max(0,i-1)]).normalize();u.crossVectors(d,Math.abs(d.y)<.9?Y:X).normalize();w.crossVectors(d,u);
          const t=width*(i===0||i===S?.4:1),o=((k*P+i)*4)*3;
          for(const [j,v,sg] of [[0,u,-1],[1,u,1],[2,w,-1],[3,w,1]]){pos[o+j*3]=pts[i].x+v.x*t*sg;pos[o+j*3+1]=pts[i].y+v.y*t*sg;pos[o+j*3+2]=pts[i].z+v.z*t*sg;}
        }
      }
      geo.attributes.position.needsUpdate=true;arcs.visible=count>0;};
    return muzzleAt(bake(g),46);
  },
  // the rear gunner's machine gun (Rear Hardpoint): receiver, jacketed barrel, box magazine, spade grips
  mg(){
    const M=weaponMats(),g=group('mg');
    g.add(shell(oct(7,8.5,2),-6,12,M.gun,.5),prism([[-6,4.2],[10,4.2],[12,3],[12,5.6],[-4,5.6]],7.4,M.armorDark,.4));
    g.add(lathe([[1.9,12],[1.9,30],[1.3,30.5],[1.3,38],[1.7,38.4],[1.7,40],[.7,40],[.7,36]],M.gun,14).translateY(.5));
    for(let i=0;i<5;i++)g.add(at(box(.5,.9,1.8,M.bore,.2),0,2.45,14+i*3.4));
    g.add(at(box(5,9,7,M.armorDark,.8),-5.5,-3,4),at(box(5.4,1.6,7.4,M.red,.3),-5.5,1.2,4));                      // ammo box
    for(const x of [-1,1])g.add(at(rod(.9,-12,-6,M.rubber,8),x*3.2,-1,0),at(rodX(.7,2,M.steel,8),x*2.2,-1,-8.5));   // spade grips
    g.add(at(box(12,8,1.6,M.armor,.5),0,3,9));                                                                       // gun shield
    return muzzleAt(bake(g),41,.5);
  },
};
export function buildWeapon(id){const g=(BUILD[id]??BUILD.chaingun)();g.userData.id=id;return g;}
export function disposeWeapon(g){g?.traverse(o=>{o.geometry?.dispose();for(const m of [o.material].flat())if(m?.userData.own)m.dispose();});}

// ---- the first-person forearm: from the cuff back past the bottom of the screen (towards the shoulder) ----------------
export function forearm(side){
  const M=weaponMats(),g=group('forearm_'+side),out=side==='left'?1:-1;   // +X is outwards on the left arm (the right isn't mirrored: its stencil must read)
  g.add(shell(oct(16,15,4.5),-74,-7,M.gun,1));                                                                   // forearm frame
  g.add(prism([[-70,7],[-12,7],[-7,5.5],[-7,9.5],[-13,11.2],[-66,11.2]],13,M.armorDark,.7));                     // top armour
  g.add(at(box(2.4,.8,26,M.red,.2),out*-3.6,11.6,-42));
  const unit=new THREE.Mesh(new THREE.PlaneGeometry(9,3.4),M.unit);unit.userData.keep=true;at(unit,out*8.6,1,-30,0,out*Math.PI/2,0);g.add(unit);
  for(let i=0;i<4;i++)g.add(at(box(.6,6,1.4,M.black,.2),out*8.6,-1,-52+i*3));                                     // side vents
  g.add(rod(2.4,-62,-36,M.gun,12,0,-9.5),rod(1.4,-36,-12,M.steel,10,0,-9.5),at(box(5,4,4,M.gun,.6),0,-9.5,-11),at(box(5,4,4,M.gun,.6),0,-9.5,-64));   // underside ram
  g.add(hose([[out*7,3,-9],[out*10,1,-30],[out*9.5,-2,-60]],.85,M.rubber),hose([[out*6,-4,-9],[out*9,-5,-34],[out*8.5,-6,-62]],.85,M.rubber));
  g.add(at(rodX(7.5,18,M.gun,16),0,0,-76),at(rodX(4,19.4,M.steel,12),0,0,-76));                                  // elbow
  bake(g);unit.removeFromParent();g.add(unit);
  return g;
}
