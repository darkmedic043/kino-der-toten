// Shelter in co-op (step 7). The host owns the Core, the team's materials, the tier and its project, every placed piece,
// the piles' state and the RADIO drop; each player keeps their own backpack, roles, MEDIC kit and Mystery Box luck.
// The host sends a snapshot 5 times a second ({t:'shelter',a:'snap'}; the piece and pile lists only when they changed,
// and in full every 2 s). A guest does an action at once on its own copy and sends it as a numbered op the host applies;
// the snapshot carries the last op number the host has seen from each guest, so a spend or a new wall the host hasn't
// applied yet isn't undone by the next snapshot (materials are sent as deltas and replayed on top of the host's pool).
import { TIERS } from './build.js';

const MATS=['scrap','parts','fuel'],RATE=5,FULL_S=2;

export function installCoop(api,S,ctx){
  const {host,session}=api,K=window.kino,B=ctx.build;
  const net=()=>K.coop?.id?K.coop:null;
  Object.defineProperty(S,'client',{get:()=>!!(K.coop?.id&&!K.coop.isHost),configurable:true});
  const send=(to,m)=>net()?.send(to,{...m,t:'shelter'});
  const ready=()=>!!api.getState?.().ready;
  const stats={sent:0,got:0,applied:0,ops:{}};

  // ---- guest: ops and the materials delta ----------------------------------------------------------------------------
  let seq=0,shown=null;const pending=[];
  function op(m){if(!S.client)return false;flush();const o={...m,seq:++seq};pending.push(o);send('host',o);stats.sent++;return true;}
  function flush(){   // what this player spent or delivered since the last look, as one delta op
    if(!S.client){shown=null;pending.length=0;return;}
    if(!shown){shown={...S.mats};return;}
    const d={};let any=false;for(const k of MATS){const n=(S.mats[k]|0)-(shown[k]|0);if(n){d[k]=n;any=true;}}
    shown={...S.mats};if(!any)return;
    const o={a:'dm',d,seq:++seq};pending.push(o);send('host',o);stats.sent++;
  }
  const waiting=(a,f)=>pending.some(o=>o.a===a&&(!f||f(o)));
  let tmp=0;
  host.on('shelterBuild',({p,kind})=>{if(!S.client||!p)return;p.id=-(++tmp);const o={a:'add',kind,x:p.x,y:p.y,z:p.z,rot:p.rot,sel:p.sel??null,run:p.run!==false};op(o);p.seq=seq;});   // shown as mine until the host's copy arrives
  host.on('shelterRecycle',({p})=>{if(S.client&&p?.id>0)op({a:'rm',id:p.id});});
  host.on('shelterMove',({p})=>{if(S.client&&p?.id>0)op({a:'mv',id:p.id,x:p.x,y:p.y,z:p.z,rot:p.rot});});   // a fixture carried by holding F
  host.on('shelterRepair',({p,kind,heal})=>{if(!S.client)return;if(kind==='core')op({a:'core',n:heal});else if(p?.id>0)op({a:'fix',id:p.id,n:heal});});
  host.on('shelterUpgrade',({p,grade})=>{if(S.client&&p?.id>0)op({a:'grade',id:p.id,g:grade});});
  host.on('shelterGate',({p,open,force})=>{if(S.client&&!force&&p?.id>0)op({a:'gate',id:p.id,open});});
  host.on('shelterRetune',({p,to,t})=>{if(S.client&&p?.id>0)op({a:'retune',id:p.id,to,t});});
  host.on('shelterProject',({need})=>{if(S.client)op({a:'proj',need});});
  host.on('shelterGather',({i,hits})=>{if(S.client&&i>=0)op({a:'pile',i,hits});});
  host.on('shelterBell',({p})=>{if(S.client&&p?.id>0)op({a:'bell',id:p.id});});   // extras.js: the host's zombies answer the bell
  host.on('shelterRadio',({called,landed})=>{if(called)op({a:'call'});if(landed&&!S.client&&net())send('all',{a:'radio'});});
  host.on('shelterEnd',({won,why})=>{if(net()&&!S.client)send('all',{a:'end',won,why});});
  const cn=S.callNight;S.callNight=()=>{const r=cn();if(r===true)op({a:'night'});return r;};   // the dusk falls here at once; the host's clock follows
  S.coop={op,stats,pending,get client(){return S.client;}};

  // ---- guest: applying a snapshot -----------------------------------------------------------------------------------
  const byId=id=>S.pieces.find(p=>p.id===id);
  function apply(m){
    flush();const a=m.ack?.[net()?.id]|0;
    while(pending.length&&pending[0].seq<=a)pending.shift();
    for(const k of MATS)S.mats[k]=(m.mats[k]|0)+pending.reduce((s,o)=>s+(o.a==='dm'?o.d[k]|0:0),0);
    shown={...S.mats};
    if(m.tier>(S.tier|0)&&TIERS[m.tier]){S.project={tier:m.tier,name:TIERS[m.tier].name,t:0,need:1};ctx.tiers.finish();}   // the announcement and the ring, here too
    const drop=S.coreHp-m.core[0];S.coreMax=m.core[1];
    if(!waiting('core'))S.coreHp=m.core[0];
    if(drop>.5&&session.phase==='fighting')host.emit('shelterCoreHit',{n:drop});   // roles.js: this player's Guard can still raise the wave
    if(!waiting('proj'))S.project=m.proj?{tier:m.proj[0],name:TIERS[m.proj[0]]?.name??'',t:m.proj[1],need:m.proj[2],paused:!!m.proj[3]}:null;
    S.radio=!!m.radio;S.radioDay=m.rday;
    if(m.pc)pieces(m.pc,a);
    if(m.ph)piles(m.ph);
    if(m.cp&&!pending.some(o=>o.a==='place'))S.place?.sync?.(m.cp);   // place.js: where the team set the Core
    if(m.ev!==undefined)S.events?.sync?.(m.ev);   // events.js
    if(m.va!==undefined)S.vantage?.sync?.(m.va);   // vantage.js
    if(Array.isArray(m.kit))S.teamKit=m.kit.filter(id=>typeof id==='string');   // fixtures.js: the team's kits together
    if(m.sp)spLast=m.sp;if(spLast.length)S.spec?.apply?.(spLast);   // every snapshot: a mirror made after the list arrived gets its look too
    stats.applied++;ctx.paint?.();
  }
  function pieces(list,a){
    const want=new Map(list.map(r=>[r[0],r])),gone=new Set(pending.filter(o=>o.a==='rm').map(o=>o.id));
    for(const p of [...S.pieces]){
      if(p.id<0){if((p.seq|0)<=a)B.remove(p,'sync');continue;}   // mine: the host has its own copy now
      if(!want.has(p.id))B.remove(p,session.phase==='fighting'?'broken':'sync');
    }
    for(const [id,kind,x,y,z,rot,hp,max,grade,fl,sel,rt] of list){
      if(gone.has(id))continue;
      let p=byId(id);
      if(!p){p=B.add(kind,x,y,z,rot,sel);if(!p)continue;p.id=id;B.bump(id);}
      else if((Math.abs(p.x-x)>.5||Math.abs(p.z-z)>.5||Math.abs(p.y-y)>.5||p.rot!==rot)&&!waiting('mv',o=>o.id===id)&&B.carry!==p)B.move(p,x,y,z,rot);   // moved by someone (hold F)
      if((p.grade|0)!==grade&&!waiting('grade',o=>o.id===id))B.regrade(p,grade);
      p.max=max;
      const open=!!(fl&2),off=!!(fl&1);
      if(open!==!!p.open&&!waiting('gate',o=>o.id===id))B.swing(p,open,true);
      if(off!==!!p.off&&!waiting('fix',o=>o.id===id)){p.off=off;p.dyn.enabled=!off&&!p.open;}
      if(p.kind==='gen')p.run=!(fl&4);
      if((sel??null)!==(p.sel??null)){p.sel=sel;S.fx?.placed?.(p);}
      if(rt)p.retune={to:rt[0],t:rt[1]};else if(p.retune&&!waiting('retune',o=>o.id===id))p.retune=null;
      if(Math.abs(p.hp-hp)>.5&&!waiting('fix',o=>o.id===id))p.hp=hp;
      B.shade(p);
    }
  }
  function piles(hits){
    const P=S.piles??[];if(P.length!==hits.length)return;   // a map with random pile spots: each player keeps their own
    const mine=new Set(pending.filter(o=>o.a==='pile').map(o=>o.i));
    hits.forEach((h,i)=>{const s=P[i];if(s.hits!==h&&!mine.has(i)){s.hits=h;ctx.gather.place(s);}});
  }

  // ---- host: the snapshot and the ops -----------------------------------------------------------------------------
  const ack=new Map();let spLast=[],snapT=0,fullT=0,lastEv='',lastVa='',lastPc='',lastPh='',lastSp='',lastCp='',lastKit='';
  function snap(full){
    const pc=S.pieces.filter(p=>p.id>0).map(p=>[p.id,p.kind,p.x,p.y,p.z,p.rot,Math.round(p.hp*10)/10,p.max,p.grade|0,(p.off?1:0)|(p.open?2:0)|(p.run===false?4:0),p.sel??null,p.retune?[p.retune.to,Math.round(p.retune.t*10)/10]:0]);
    const ph=(S.piles??[]).map(s=>s.hits),pcs=JSON.stringify(pc),phs=ph.join(',');
    const m={a:'snap',mats:{...S.mats},core:[Math.round(S.coreHp*10)/10,S.coreMax],tier:S.tier|0,
      proj:S.project?[S.project.tier,Math.round(S.project.t*10)/10,S.project.need,S.project.paused?1:0]:0,radio:S.radio?1:0,rday:S.radioDay??null,ack:Object.fromEntries(ack)};
    if(full||pcs!==lastPc){m.pc=pc;lastPc=pcs;}
    if(full||phs!==lastPh){m.ph=ph;lastPh=phs;}
    const cp=S.place?.snap?.();if(cp){const cps=cp.join(',');if(full||cps!==lastCp){m.cp=cp;lastCp=cps;}}
    const kit=S.teamKitNow?.()??[],kits=kit.join(',');if(full||kits!==lastKit){m.kit=kit;lastKit=kits;}
    {const ev=S.events?.snap?.()??0,evs=JSON.stringify(ev);if(full||evs!==lastEv){m.ev=ev;lastEv=evs;}}   // events.js: the day's event
    {const va=S.vantage?.snap?.()??0,vs=JSON.stringify(va);if(full||vs!==lastVa){m.va=va;lastVa=vs;}}   // vantage.js: repaired ladders
    const sp=S.spec?.list?.()??[],sps=JSON.stringify(sp);if(full||sps!==lastSp){m.sp=sp;lastSp=sps;}   // specials.js: which zombies are special
    return m;
  }
  function hostOp(m,from){
    if(m.seq)ack.set(from,m.seq);
    const p=m.id!=null?byId(m.id):null;stats.ops[m.a]=(stats.ops[m.a]|0)+1;
    switch(m.a){
      case 'dm':for(const k of MATS)if(m.d?.[k])S.mats[k]=Math.max(0,(S.mats[k]|0)+m.d[k]);break;
      case 'add':{const q=B.add(m.kind,m.x,m.y,m.z,m.rot,m.sel);if(q&&q.kind==='gen')q.run=m.run!==false;break;}
      case 'rm':if(p)B.remove(p,'recycled');break;
      case 'mv':if(p&&[m.x,m.y,m.z].every(Number.isFinite))B.move(p,m.x,m.y,m.z,(m.rot|0)&3);break;
      case 'fix':if(p){p.hp=Math.min(p.max,p.hp+(+m.n||0));if(p.off){p.off=false;p.dyn.enabled=!p.open;}B.shade(p);}break;
      case 'grade':if(p&&(p.grade|0)<m.g)B.regrade(p,m.g);break;
      case 'gate':if(p)B.swing(p,!!m.open,true);break;
      case 'retune':if(p&&!p.retune)p.retune={to:m.to,t:+m.t||0};break;
      case 'pile':{const s=S.piles?.[m.i];if(s&&s.hits>0){s.hits=Math.max(0,Math.min(s.hits,m.hits|0));ctx.gather.place(s);}break;}
      case 'core':S.coreHp=Math.min(S.coreMax,S.coreHp+(+m.n||0));break;
      case 'proj':{const T=TIERS[(S.tier|0)+1];if(!S.project&&T)S.project={tier:S.tier+1,name:T.name,t:0,need:m.need||60,paused:false};break;}
      case 'night':S.callNight?.();break;
      case 'bell':if(p)S.ext?.ring?.(p);break;
      case 'ev':S.events?.op?.(m);break;
      case 'vant':S.vantage?.op?.(m);break;
      case 'call':if(!S.radio){S.radio=true;S.radioDay=S.day;}break;
      case 'wave':ctx.roles?.wave?.(true);break;
      case 'place':if([m.x,m.y,m.z].every(Number.isFinite))S.place?.place?.(m.x,m.y,m.z);break;
    }
    ctx.paint?.();
  }

  let subscribed=false;
  function subscribe(){
    const n=K.coop;if(!n||subscribed)return;subscribed=true;
    n.on('shelter',(m,from)=>{
      stats.got++;
      if(m.a==='snap'){if(S.client&&ready())apply(m);return;}
      if(m.a==='end'){if(S.client)S.finish?.(m.won,m.why);return;}
      if(m.a==='radio'){if(S.client)ctx.def?.landed?.();return;}
      if(m.a==='spfx'){if(S.client)S.spec?.fx?.(m);return;}   // specials.js: acid, slams, the boss toasts   // the drop landed at the host: max ammo and the toast here too
      if(!n.isHost)return;
      if(m.a==='hello'){if(Array.isArray(m.kit))S.kits?.set(from,m.kit.filter(id=>typeof id==='string').slice(0,60));send(from,snap(true));return;}
      hostOp(m,from);
    });
    n.on('left',id=>{ack.delete(id);S.kits?.delete(id);});
    n.on('host',()=>{pending.length=0;shown=null;if(n.isHost&&S.teamKit){S.kits?.set('team',S.teamKit);S.teamKit=null;}});   // a new host keeps the team's kit it was sent   // migrated: whoever hosts now starts from what they had
  }
  host.on('ready',()=>{subscribe();if(S.client)send('host',{a:'hello',kit:S.ownKit?.()??[]});});
  host.on('start',subscribe);
  host.on('update',dt=>{
    if(!net())return;
    if(S.client){flush();return;}
    if((snapT-=dt)>0)return;snapT=1/RATE;
    const full=(fullT-=1/RATE)<=0;if(full)fullT=FULL_S;
    send('all',snap(full));
  });
  host.on('reset',()=>{pending.length=0;shown=null;ack.clear();lastPc=lastPh=lastSp=lastCp='';spLast=[];});
  return {op,snap,apply,hostOp,stats,pending,ack,subscribe};
}
