// Shelter nights, made heavy (2026-12-12, user: "make sure night times feel intense, lots of zombies, special zombies").
// The host decides everything here; guests hear the siren and horns from the phase and an `spfx` message.
// - a night's horde is bigger than a round's (NIGHT.total) and comes faster (spawn delay NIGHT.delay, more alive at once)
// - zombies run: a speed bonus by night, and a share of sprinters that grows each night (specials keep their own tuning)
// - surges: every 40-55 s the horde surges for 9 s: spawns every .3 s, 6 more alive, extra zombies, all of them running,
//   and one special forced in. A horn, a red SURGE on the HUD and a toast announce it.
// - a siren wails at dusk (the day's last 30 s) and again when the night falls.
// Sounds are made with WebAudio into audio.master (no files), so the volume setting and mute apply.
export const NIGHT={
  total:(n,p)=>Math.min(260,Math.round((22+8*n)*(1+.6*(p-1)))),   // night 1: 30, night 5: 62, night 10: 102 (solo)
  delay:n=>Math.max(.35,1.05*Math.pow(.92,n-1)),                   // s between spawns (a round's is 2 s and slower)
  alive:n=>Math.min(10,4+2*n),                                     // more alive at once than the round's 24 (solo)
  speed:n=>10+6*Math.min(n,12),                                    // added to every night zombie's speed
  sprint:n=>Math.min(.5,.1+.05*n),                                 // share that sprints (+50 more)
  surge:{first:30,every:[40,55],len:9,delay:.3,alive:6,speed:40,extra:n=>3+n},
};

export function installNight(api,S,ctx){
  const {host,session,enemies,audio,toast}=api,K=window.kino,players=ctx.players;
  const H={surging:false,surges:0,next:0,left:0,base:null,stats:{spawned:0,sprinters:0,surgeSpawns:0,forced:0}};
  const host_=()=>!S.client;

  // ---- sounds -------------------------------------------------------------------------------------------------------
  function out(){const c=audio?.ctx;return c&&audio.master?c:null;}
  function siren(len=7,vol=.07){   // an air-raid wail: two detuned saws rising and falling, far off (lowpass + echo)
    const c=out();if(!c)return;const t=c.currentTime,g=c.createGain(),lp=c.createBiquadFilter(),dl=c.createDelay(1),fb=c.createGain();
    lp.type='lowpass';lp.frequency.value=1300;dl.delayTime.value=.33;fb.gain.value=.38;
    g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(vol,t+1.2);g.gain.setValueAtTime(vol,t+len-1.6);g.gain.linearRampToValueAtTime(0,t+len);
    g.connect(lp);lp.connect(audio.master);lp.connect(dl);dl.connect(fb);fb.connect(dl);dl.connect(audio.master);
    for(const d of [0,7]){const o=c.createOscillator();o.type='sawtooth';o.detune.value=d;
      o.frequency.setValueAtTime(190,t);const half=len/2;
      o.frequency.linearRampToValueAtTime(560,t+half*.8);o.frequency.setValueAtTime(560,t+half);o.frequency.linearRampToValueAtTime(240,t+len);
      o.connect(g);o.start(t);o.stop(t+len+.1);}
    setTimeout(()=>{try{g.disconnect();dl.disconnect();fb.disconnect();}catch{}},(len+3)*1000);
  }
  function horn(vol=.12){   // the surge: a low brass blast with a noise swell under it
    const c=out();if(!c)return;const t=c.currentTime,len=2.4,g=c.createGain(),lp=c.createBiquadFilter();
    lp.type='lowpass';lp.frequency.setValueAtTime(300,t);lp.frequency.linearRampToValueAtTime(900,t+.4);lp.frequency.linearRampToValueAtTime(400,t+len);
    g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(vol,t+.12);g.gain.setValueAtTime(vol,t+len-.9);g.gain.linearRampToValueAtTime(0,t+len);
    g.connect(lp);lp.connect(audio.master);
    for(const [f,d] of [[73,0],[73,9],[110,-5]]){const o=c.createOscillator();o.type='sawtooth';o.frequency.setValueAtTime(f*.94,t);o.frequency.linearRampToValueAtTime(f,t+.25);o.detune.value=d;o.connect(g);o.start(t);o.stop(t+len+.1);}
    const n=c.createBufferSource(),b=c.createBuffer(1,c.sampleRate*len,c.sampleRate),a=b.getChannelData(0);
    let v=0;for(let i=0;i<a.length;i++){v=(v+.02*(Math.random()*2-1))/1.02;a[i]=v*3;}   // brown noise
    const ng=c.createGain();ng.gain.setValueAtTime(0,t);ng.gain.linearRampToValueAtTime(vol*.8,t+1);ng.gain.linearRampToValueAtTime(0,t+len);
    n.buffer=b;n.connect(ng);ng.connect(lp);n.start(t);
    setTimeout(()=>{try{g.disconnect();ng.disconnect();}catch{}},(len+1)*1000);
  }

  // ---- night zombies run; surge zombies all run ------------------------------------------------------------------------
  const spawn0=enemies.spawn;
  enemies.spawn=function(...a){
    const z=spawn0.apply(this,a);
    if(!z||S.client||S.done||session.phase!=='fighting'||z.tempo||z.kind!=='zombie'||z.shSpec)return z;   // specials keep their tuning
    const n=S.night|0;let add=NIGHT.speed(n);H.stats.spawned++;
    if(H.surging){add+=NIGHT.surge.speed;H.stats.surgeSpawns++;}
    else if(Math.random()<NIGHT.sprint(n)){add+=50;H.stats.sprinters++;}
    z.speed=Math.min(210,z.speed+add);S.spec?.regait?.(z);
    return z;
  };

  // ---- the night: bigger horde, faster spawns, more alive at once, surges ------------------------------------------
  function alive(extra){if(H.base==null)H.base=enemies.maxAlive??24;enemies.maxAlive=H.base+extra;}
  function start(){
    const n=S.night|0;H.surging=false;H.surges=0;H.next=NIGHT.surge.first;H.left=0;
    if(host_()){session.total=NIGHT.total(n,players());alive(NIGHT.alive(n));}
    siren(5,.06);
  }
  function end(){
    H.surging=false;
    if(H.base!=null){enemies.maxAlive=H.base;H.base=null;}
  }
  function announce(n){horn();toast(n>1?`The horde surges again`:`The horde surges`,3);}
  function surge(){
    const n=S.night|0;H.surging=true;H.left=NIGHT.surge.len;H.surges++;
    session.total+=NIGHT.surge.extra(n)*Math.max(1,Math.round(players()*.7));
    alive(NIGHT.alive(n)+NIGHT.surge.alive);
    if(S.spec?.force?.())H.stats.forced++;   // one special in every surge (when the night's cap allows)
    announce(H.surges);K?.coop?.id&&K.coop.send?.('all',{t:'shelter',a:'spfx',k:'surge',n:H.surges});
    host.emit('shelterSurge',{night:n,surge:H.surges});
  }
  let duskRang=-1;
  host.on('update',dt=>{
    if(S.done||!api.getState?.().started)return;
    const ph=session.phase;
    if(ph==='preparing'&&session.countdown<=30&&session.countdown>0&&duskRang!==S.day){duskRang=S.day;siren(7,.07);toast('Dusk · they are coming',3);}
    if(ph!=='fighting'||S.client)return;
    const n=S.night|0,stillComing=session.spawned<session.total;
    if(H.surging){if((H.left-=dt)<=0){H.surging=false;alive(NIGHT.alive(n));H.next=NIGHT.surge.every[0]+Math.random()*(NIGHT.surge.every[1]-NIGHT.surge.every[0]);}}
    else if(!S.capped&&(H.next-=dt)<=0&&stillComing)surge();
    const d=H.surging?NIGHT.surge.delay:NIGHT.delay(n);
    if(enemies.nextSpawn>d)enemies.nextSpawn=d;   // enemies.update sets its own 2 s x .95^round after each spawn: cut it back
  });
  S.horde=H;H.start=start;H.end=end;H.surge=surge;H.announce=announce;H.siren=siren;H.horn=horn;
  return H;
}
