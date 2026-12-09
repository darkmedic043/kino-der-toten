// Ported from the locally extracted T5 GSC and mp/zombiemode.csv.
export function zombieHealth(round, rules = {}) {
  let health=rules.zombie_health_start??150;
  for(let i=2;i<=round;i++) health=i>=10?health+Math.trunc(health*(rules.zombie_health_increase_multiplier??.1)):Math.trunc(health+(rules.zombie_health_increase??100));
  return health;
}
export function roundPopulation(round, rules = {}, players=1) {
  let multiplier=Math.max(1,round/5);
  if(round>=10) multiplier*=round*.15;
  const max=(rules.zombie_max_ai??24)+Math.trunc((players===1?.5:players-1)*(rules.zombie_ai_per_player??6)*multiplier);
  return Math.trunc(max*([0,.25,.3,.5,.7,.9][round]??1));
}
// Dual wield (not upstream): each gun has its own mag. weapon.mag stays the pair's total (what every refill, mod and
// HUD reads) and weapon.magL is the left gun's share; the right gun holds the rest. The left gun's mag is half the clip
// (rounded down), and ammo added to the total tops the right gun up first, then the left. firesBoth: the XMG's trigger
// fires both guns together (its aim button is lockdown), the other dual guns fire one per trigger. def.clipLeft: a pair
// whose guns differ (the Ray Gun Mk3: 3 left, 15 right) sets the left gun's mag; def.fireTimeLeft its rate.
export const firesBoth=def=>!!(def?.dualWield&&def.lockdown);
export const leftClip=def=>def.clipLeft??Math.floor(def.clipSize/2);
export function dualMags(w,def){
  if(!w||!def?.dualWield)return null;
  const half=leftClip(def),right=def.clipSize-half;
  let left=Math.max(0,Math.min(w.magL??Math.floor(w.mag/2),half,w.mag));if(w.mag-left>right)left=Math.min(half,w.mag-right);
  w.magL=left;return {left,right:w.mag-left};
}
export function makeWeapon(def, full=false) {
  return {id:def.id,mag:def.clipSize,reserve:full?def.maxAmmo:def.startAmmo,upgraded:false};
}
// _zombiemode_powerups.gsc and zombie_theater.gsc: shuffled drop deck,
// 3% random chance, growing earned-score threshold and four drops per round.
export const DROP_TYPES=['nuke','insta_kill','double_points','full_ammo','carpenter','fire_sale'];
export class PowerupDirector {
  constructor(session){this.reset(session);}
  reset(s){this.round=s.round;this.count=0;this.deck=[];this.pending=false;this.increment=s.data.rules.zombie_powerup_drop_increment??2000;this.nextScore=s.totalScore+this.increment;}
  observe(s){
    if(this.round!==s.round){this.round=s.round;this.count=0;}
    if(s.totalScore>this.nextScore){this.increment*=1.14;this.nextScore=s.totalScore+this.increment;this.pending=true;}
  }
  tryDrop(s,{playable=true,kind='zombie',destroyedWindows=0,boxMoves=0}={}){
    this.observe(s);
    if(!playable||kind==='dog'||this.count>=Math.max(1,Math.round((s.data.rules.zombie_powerup_drop_max_per_round??4)*(this.rate??1))))return null;
    if(s.random()>=.03*(this.rate??1)&&!this.pending)return null;   // this.rate: the game options' drop rate
    const types=this.types??DROP_TYPES;   // this.types: the game options' power-up picker (mods/game-options)
    for(let attempts=0;attempts<types.length*2;attempts++){
      if(!this.deck.length){this.deck=types.slice();for(let i=this.deck.length-1;i>0;i--){const j=Math.floor(s.random()*(i+1));[this.deck[i],this.deck[j]]=[this.deck[j],this.deck[i]];}}
      const type=this.deck.shift();
      if(s.round===1&&['nuke','fire_sale'].includes(type)||type==='carpenter'&&destroyedWindows<5||type==='fire_sale'&&(!boxMoves||s.effects.fire_sale>s.time))continue;
      this.count++;this.pending=false;return type;
    }
    return null;
  }
}
export const POWERUP_LIFETIME=26.5;
export function powerupVisible(age){
  if(age<15)return true;if(age>=POWERUP_LIFETIME)return false;
  const frame=age<22.5?Math.floor((age-15)/.5):age<25?15+Math.floor((age-22.5)/.25):25+Math.floor((age-25)/.1);
  return frame%2===0;
}
// Cold War / BO6 / BO7-style perk pricing: every perk costs the same, set by how many you already hold (a drink in
// progress counts): 2500 for the first, +500 for each one after, no cap (user decision, 2026-10-11). Every purchase
// path (machines, the terminal, Moon, Cheese Cube) charges `session.perkPrice`; the tables' own `price` fields are no
// longer read for buying.
export const PERK_BASE_PRICE=2500,PERK_PRICE_STEP=500;
export function perkPrice(owned){return PERK_BASE_PRICE+PERK_PRICE_STEP*Math.max(0,owned);}
export class Session {
  constructor(data, random=Math.random) {this.data=data;this.random=random;this.reset();}
  reset() {
    this.time=0;this.round=1;this.countdown=6;this.phase='preparing';this.health=100;
    this.points=this.data.rules.zombie_score_start_1p??500;this.kills=0;this.headshots=0;this.shots=0;this.hits=0;
    this.inventory=[makeWeapon(this.data.weapons.m1911_zm)];this.slot=0;this.reloadLeft=0;this.reloadStage=null;this.reloadSerial=0;this.reloadDuration=0;this.fireLeft=0;this.fireLeftL=0;this.hand='right';
    this.perks=new Set();this.boughtPerks=new Set();this.flags=new Set(['always_on']);this.openDoors=new Set();this.power=false;this.revives=0;
    this.effects={};this.damageTime=-100;this.grenades=4;this.meleeLeft=0;this.spawned=0;this.killed=0;
    this.bowie=false;this.totalScore=this.points;this.drops=new PowerupDirector(this);this.drinking=null;this.drinkLeft=0;
    this.nextDogRound=5+Math.floor(this.random()*3);this.dogRound=false;this.dogRounds=0;this.total=roundPopulation(1,this.data.rules);
    this.teleporter='unlinked';this.teleportTime=0;this.lastEvent='Survive the night';this.doubleUntil=0;
  }
  get weapon(){return this.inventory[this.slot];}
  get def(){const d=this.data.weapons[this.weapon.id];return this.weapon.upgraded?{...d,...d.upgrade,upgraded:true,name:d.ownPackName?d.name:d.name+' • Pack-a-Punch'}:d;}
  get maxHealth(){return this.perks.has('specialty_armorvest')?250:100;}
  // Only perks you paid for raise the price (user, 2026-10-16): free ones (gobblegums, Easter eggs, Moon's random perk,
  // cheats) don't. boughtPerks is marked by the paid paths (engine buyPerk, Moon buyPerk, Cheese Cube's machines);
  // a perk lost on going down forgets it was bought.
  // the price of one perk: perkPrice with this.perkFor set, for a getter that prices perks one by one (the game options'
  // perk limit charges each perk's own price, mods/game-options)
  priceOfPerk(id){this.perkFor=id;try{return this.perkPrice;}finally{this.perkFor=null;}}
  get perkPrice(){const b=this.boughtPerks??=new Set();let n=0;for(const p of this.perks)if(b.has(p))n++;if(this.drinking&&!this.perks.has(this.drinking)&&b.has(this.drinking))n++;return perkPrice(n);}
  markBought(id){(this.boughtPerks??=new Set()).add(id);}
  addPoints(n){const value=n*(this.effects.double_points>this.time?2:1);this.points+=value;this.totalScore+=value;}
  spend(n){if(this.points<n)return false;this.points-=n;return true;}
  damage(n){
    if(this.phase==='gameover'||this.phase==='reviving'||this.effects.invulnerable>this.time)return false;
    this.health=Math.max(0,this.health-n);this.damageTime=this.time;
    if(this.health<=0){
      this.drinking=null;this.drinkLeft=0;
      // Quick Revive is Cold War / BO6's (fork): no solo self-revive; it halves the regen delay (below) and co-op revives
      this.phase='gameover';this.lastEvent='Game over';
    } return true;
  }
  update(dt){
    if(this.phase==='gameover')return;
    this.time+=dt;this.fireOver=this.fireLeft>0?Math.max(0,dt-this.fireLeft):0;this.fireOverL=(this.fireLeftL??0)>0?Math.max(0,dt-this.fireLeftL):0;this.fireLeft=Math.max(0,this.fireLeft-dt);this.fireLeftL=Math.max(0,(this.fireLeftL??0)-dt);this.meleeLeft=Math.max(0,this.meleeLeft-dt);   // fireOver: how far into this frame the gun came ready (fire() takes it off the next wait, so a held trigger keeps the gun's real rate between frames)
    this.drops.observe(this);
    if(this.drinking){this.drinkLeft=Math.max(0,this.drinkLeft-dt);if(!this.drinkLeft){this.perks.add(this.drinking);this.drinking=null;this.health=this.maxHealth;}}
    let reloadDt=dt;
    while(this.reloadLeft>0&&reloadDt>=this.reloadLeft){reloadDt-=this.reloadLeft;this.finishReloadStage();}
    if(this.reloadLeft>0)this.reloadLeft-=reloadDt;
    if(this.phase==='reviving'){this.reviveLeft-=dt;if(this.reviveLeft<=0){this.health=100;this.phase='fighting';this.effects.invulnerable=this.time+5;}return;}
    if(this.time-this.damageTime>(this.perks.has('specialty_quickrevive')?2:4)) this.health=Math.min(this.maxHealth,this.health+dt*this.maxHealth*.25);
    if(this.phase==='preparing'){this.countdown-=dt;if(this.countdown<=0){this.phase='fighting';this.lastEvent=this.dogRound?'Fetch their souls':'Round '+this.round;}}
  }
  fire(){
    if(this.phase==='gameover'||this.phase==='reviving'||this.drinking||this.meleeLeft>0||(this.reloadLeft>0&&!this.reloadSpares(this.hand))||this.fireLeft>0||this.handMag()===0)return false;
    if(this.hand==='left'&&this.def.dualWield)this.weapon.magL--;
    this.weapon.mag--;this.shots++;const ft=(this.hand==='left'&&this.def.dualWield&&this.def.fireTimeLeft||this.def.fireTime)*(firesBoth(this.def)?2:1)/(this.perks.has('specialty_rof')?1.33:1);this.fireLeft=ft-Math.min(this.fireOver??0,ft*.5);this.fireOver=0;return true;
  }
  // rounds in one gun of a dual pair (the whole mag otherwise)
  handMag(hand=this.hand){const m=dualMags(this.weapon,this.def);return m?m[hand==='left'?'left':'right']:this.weapon.mag;}
  // Fires the left gun of a dual pair: its cooldown (fireLeftL) stands in as fireLeft for the call, so fire() and the
  // mods that wrap it (fire-rate boosts adjust fireLeft after a shot) time that gun.
  fireHand(hand){
    if(hand!=='left'||!this.def.dualWield)return this.fire();
    this.hand='left';[this.fireLeft,this.fireLeftL]=[this.fireLeftL??0,this.fireLeft];[this.fireOver,this.fireOverL]=[this.fireOverL??0,this.fireOver??0];
    try{return this.fire();}finally{this.hand='right';[this.fireLeft,this.fireLeftL]=[this.fireLeftL,this.fireLeft];[this.fireOver,this.fireOverL]=[this.fireOverL,this.fireOver];}
  }
  reload(){
    if(this.phase==='gameover'||this.phase==='reviving'||this.drinking||this.meleeLeft>0||this.reloadLeft>0||this.weapon.reserve<=0||this.weapon.mag>=this.def.clipSize)return false;
    // dual wield: only the guns that aren't full reload (reloadHand 'left', 'right' or 'both'), the other one keeps firing
    const m=!this.def.segmentedReload&&dualMags(this.weapon,this.def),half=leftClip(this.def);
    this.reloadHand=m?(m.left<half&&m.right<this.def.clipSize-half?'both':m.left<half?'left':'right'):null;
    this.reloadEmpty=m&&this.reloadHand!=='both'?m[this.reloadHand]===0:this.weapon.mag===0;this.reloadInterrupted=false;
    this.setReloadStage(this.def.segmentedReload?(this.def.reloadStartTime>0?'start':'shell'):'magazine');return true;
  }
  setReloadStage(stage){
    this.reloadStage=stage;this.reloadSerial++;
    const d=this.def,duration=stage==='start'?d.reloadStartTime:stage==='end'?d.reloadEndTime:stage==='magazine'&&this.reloadEmpty?d.reloadEmptyTime:d.reloadTime;
    this.reloadDuration=this.reloadLeft=Math.max(.01,duration)/(this.perks.has('specialty_fastreload')?2:1);
  }
  finishReloadStage(){
    const stage=this.reloadStage,d=this.def;
    const add=stage==='start'?d.reloadStartAdd:stage==='shell'?Math.max(1,d.reloadAmmoAdd):stage==='magazine'?d.clipSize:0;
    const m=stage==='magazine'&&this.reloadHand&&this.reloadHand!=='both'&&dualMags(this.weapon,d),half=leftClip(d);
    // one gun of a pair: only its own mag fills (the left's share is raised itself, the total would top the right up first)
    const amount=Math.min(add,m?(this.reloadHand==='left'?half-m.left:d.clipSize-half-m.right):d.clipSize-this.weapon.mag,this.weapon.reserve);
    if(m&&this.reloadHand==='left')this.weapon.magL=m.left+amount;this.weapon.mag+=amount;this.weapon.reserve-=amount;
    if(stage==='end'||stage==='magazine'){this.cancelReload();return;}
    this.setReloadStage(this.reloadInterrupted||this.weapon.mag===d.clipSize||this.weapon.reserve===0?'end':'shell');
  }
  interruptReload(){if(this.def.segmentedReload&&this.reloadLeft>0&&this.weapon.mag>0)this.reloadInterrupted=true;}
  cancelReload(){this.reloadLeft=0;this.reloadStage=null;this.reloadHand=null;}
  // the gun of a dual pair that isn't reloading may fire meanwhile
  reloadSpares(hand){return !!this.reloadHand&&this.reloadHand!=='both'&&this.reloadHand!==(hand==='left'?'left':'right');}
  switchWeapon(slot){if(this.drinking||this.meleeLeft>0||this.inventory.length<2)return;this.slot=(slot??(this.slot+1))%this.inventory.length;this.cancelReload();this.fireLeftL=this.fireLeft=Math.max(.2,this.def.raiseTime??0);}
  drink(perk){
    const d=this.data.perkDrinks?.[perk];if(!d||this.drinking||this.perks.has(perk)||this.phase==='gameover'||this.phase==='reviving')return false;
    this.cancelReload();this.drinking=perk;this.drinkLeft=d.raiseTime+d.dropTime;return true;
  }
  // Mule Kick (specialty_additionalprimaryweapon, fork): a third weapon slot while the perk lasts
  get weaponSlots(){return this.perks.has('specialty_additionalprimaryweapon')?3:2;}
  // losing every perk (downed) also loses Mule Kick's third weapon
  clearPerks(){this.perks.clear();this.boughtPerks?.clear();if(this.inventory.length>2){this.inventory.splice(2);this.slot=Math.min(this.slot,1);this.cancelReload();}}
  giveWeapon(id){
    const owned=this.inventory.find(w=>w.id===id);
    if(owned){this.slot=this.inventory.indexOf(owned);owned.mag=this.def.clipSize;owned.reserve=this.def.maxAmmo;this.cancelReload();return;}
    const w=makeWeapon(this.data.weapons[id],true);
    if(this.inventory.length<this.weaponSlots){this.inventory.push(w);this.slot=this.inventory.length-1;}else this.inventory[this.slot]=w;
    this.cancelReload();
  }
  // tempo: a T.E.D.D. task's extra zombie (mods/tedd-tasks): 20/30/40 a kill, nothing a hit, and not part of the round's count
  scoreHit(killed=false,head=false,melee=false,tempo=false){
    this.hits++;
    const pts=n=>tempo?Math.round(n*.03)*10:n;
    if(killed){this.kills++;if(!tempo)this.killed++;if(head)this.headshots++;this.addPoints(pts(melee?130:head?100:60));}
    else this.addPoints(pts(10));
  }
  nextRound(){
    this.round++;this.dogRound=this.round===this.nextDogRound;
    if(this.dogRound){this.nextDogRound=this.round+4+Math.floor(this.random()*2);this.dogRounds++;}
    this.total=this.dogRound?(this.dogRounds<3?6:8):roundPopulation(this.round,this.data.rules);
    this.spawned=0;this.killed=0;this.phase='preparing';this.countdown=10;this.grenades=Math.min(4,this.grenades+2);
    this.lastEvent='Round survived';
  }
  powerup(type){
    if(type==='full_ammo'){for(const w of this.inventory){const d=this.data.weapons[w.id];w.reserve=w.upgraded?d.upgrade?.maxAmmo??d.maxAmmo:d.maxAmmo;}this.grenades=4;}
    if(type==='double_points'||type==='insta_kill'||type==='fire_sale')this.effects[type]=this.time+30;
    if(type==='nuke')this.addPoints(400);
    if(type==='carpenter')this.addPoints(200);
  }
  snapshot(){return {totalScore:this.totalScore,drinking:this.drinking,drinkLeft:this.drinkLeft,dropCount:this.drops.count,nextDogRound:this.nextDogRound,round:this.round,phase:this.phase,time:this.time,health:this.health,maxHealth:this.maxHealth,points:this.points,kills:this.kills,headshots:this.headshots,total:this.total,spawned:this.spawned,killed:this.killed,weapon:{...this.weapon,name:this.def.name},inventory:this.inventory.map(w=>({...w})),reloadLeft:this.reloadLeft,reloadStage:this.reloadStage,reloadDuration:this.reloadDuration,meleeLeft:this.meleeLeft,bowie:this.bowie,perks:[...this.perks],power:this.power,flags:[...this.flags],openDoors:[...this.openDoors],effects:{...this.effects},teleporter:this.teleporter,grenades:this.grenades,dogRound:this.dogRound};}
}
