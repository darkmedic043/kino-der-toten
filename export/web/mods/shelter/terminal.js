// SHELTER OS: the Core's own terminal page (2026-12-12, user: "instead of a shelter app, a whole new page that has all the apps
// the shelter needs, only reachable in Shelter mode"). The Core's booth (terminal-booth/mod.js, spot.shelter) opens this in place of
// MelonTerm. Seven apps down the left: CORE (tier, Core, project, repair, call the night), STORES (materials, MEDIC kit, RADIO drop),
// BASE (what is built against this tier's limits), BLUEPRINTS (every piece, cost and the tier it opens at), CREW (roles), KIT (the
// team's guns for the Weapon Mounts), LOG (the match so far). Amber phosphor; the same CRT frame and glow radii as MelonTerm
// (desktop.js: new blur radii cost a Skia shader compile on NVIDIA D3D11), painted once behind the loading screen (warmHud).
import { PIECES, TABS, TIERS, FIX_LIMIT, GRADES } from './build.js';
import { SPECIALS } from './specials.js';
import { LINES } from './roles.js';

const APPS = [
  ['core', 'CORE', '<path d="M16 3 28 10v12L16 29 4 22V10z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="16" cy="16" r="4"/>'],
  ['stores', 'STORES', '<rect x="4" y="12" width="24" height="16" fill="none" stroke="currentColor" stroke-width="2"/><path d="M4 12 9 5h14l5 7" fill="none" stroke="currentColor" stroke-width="2"/><rect x="13" y="16" width="6" height="3"/>'],
  ['base', 'BASE', '<path d="M3 28V14l6-4 6 4v14M17 28V8l6-4 6 4v20" fill="none" stroke="currentColor" stroke-width="2"/><rect x="2" y="27" width="28" height="2"/>'],
  ['plans', 'BLUEPRINTS', '<path d="M5 4h22v24H5z" fill="none" stroke="currentColor" stroke-width="2"/><path d="M9 10h14M9 15h14M9 20h8" stroke="currentColor" stroke-width="2"/>'],
  ['crew', 'CREW', '<circle cx="11" cy="10" r="4" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="22" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3 27c0-6 4-9 8-9s8 3 8 9M18 27c0-4 2-7 5-7s6 3 6 7" fill="none" stroke="currentColor" stroke-width="2"/>'],
  ['kit', 'KIT', '<path d="M3 13h20l3-3h3v5h-4l-2 2H13l-2 8H6l1-8H3z" fill="none" stroke="currentColor" stroke-width="2"/>'],
  ['log', 'LOG', '<path d="M7 4h18v24H7z" fill="none" stroke="currentColor" stroke-width="2"/><path d="M11 10h3M11 15h3M11 20h3M17 10h4M17 15h4M17 20h4" stroke="currentColor" stroke-width="2"/>'],
];

const CSS = `
#shelterterm{position:fixed;inset:0;z-index:70;display:grid;place-items:center;background:radial-gradient(ellipse at center,transparent 55%,#0006 100%);
  font-family:'VT323','Courier New',ui-monospace,monospace;color:#ffc96b;user-select:none;--g:#ffc96b;--g2:#e09a3a;--dim:#7a5426;--bg:#140b02;--line:#6b4618;--ok:#9dff7a;--bad:#ff6b5a}
#shelterterm[hidden]{display:none}
#shelterterm.warm{opacity:0;pointer-events:none}
#shelterterm *{box-sizing:border-box}
#shelterterm .crt{position:relative;width:min(1120px,94vw);height:min(640px,86vh);background:#120a02;border:2px solid var(--line);border-radius:16px;overflow:hidden;
  box-shadow:0 0 0 8px #0a0703,0 0 0 10px #2a1c0c,0 18px 60px #000c,0 0 50px #ffa53a30,inset 0 0 110px #000c;display:flex;flex-direction:column;animation:st-on .35s ease-out}
@keyframes st-on{0%{transform:scaleY(.01) scaleX(.6)}60%{transform:scaleY(1) scaleX(1)}}
#shelterterm .flash{position:absolute;inset:0;z-index:10;pointer-events:none;background:#fff1d6;opacity:0;animation:st-flash .35s ease-out}
@keyframes st-flash{0%{opacity:.9}60%{opacity:.3}100%{opacity:0}}
#shelterterm .crt::after{content:'';position:absolute;inset:0;pointer-events:none;z-index:9;
  background:repeating-linear-gradient(0deg,#0006 0 1px,transparent 1px 3px),radial-gradient(ellipse at center,transparent 55%,#000a 100%)}
#shelterterm .glow{text-shadow:0 0 6px #ffb54799}
#shelterterm .bar{display:flex;align-items:center;gap:18px;padding:6px 16px;border-bottom:2px solid var(--line);font-size:20px;letter-spacing:1px;background:#1c1004}
#shelterterm .bar span{white-space:nowrap}#shelterterm .grow{flex:1}
#shelterterm .bar .x{font:inherit;font-size:20px;color:var(--g);background:none;border:2px solid var(--g2);padding:0 10px;cursor:pointer}
#shelterterm .bar .x:hover{background:var(--g);color:var(--bg);text-shadow:none}
#shelterterm .main{flex:1;min-height:0;display:grid;grid-template-columns:190px 1fr}
#shelterterm .side{border-right:2px solid var(--line);padding:10px 8px;display:flex;flex-direction:column;gap:4px;overflow:auto;background:#160c03}
#shelterterm .side button{display:flex;align-items:center;gap:10px;font:inherit;font-size:22px;letter-spacing:1px;color:var(--g2);background:none;border:2px solid transparent;padding:4px 8px;cursor:pointer;text-align:left}
#shelterterm .side button svg{flex:none;width:30px;height:30px;fill:currentColor}
#shelterterm .side button:hover{border-color:var(--line);color:var(--g)}
#shelterterm .side button.on{background:var(--g2);color:var(--bg);text-shadow:none}
#shelterterm .side button.live::after{content:'!';margin-left:auto;color:var(--ok)}#shelterterm .side button.on.live::after{color:var(--bg)}
#shelterterm .side .k{margin-left:auto;font-size:16px;color:var(--dim)}#shelterterm .side button.on .k{color:var(--bg)}
#shelterterm .pane{min-height:0;overflow:auto;padding:18px 26px;display:flex;flex-direction:column;gap:10px;font-size:22px;line-height:1.2}
#shelterterm h2{margin:0;font:inherit;font-size:38px;letter-spacing:2px;color:#ffe2a8}
#shelterterm h3{margin:6px 0 0;font:inherit;font-size:25px;letter-spacing:1px;color:var(--g)}
#shelterterm .state{align-self:flex-start;font-size:22px;padding:0 8px;border:2px solid var(--g)}#shelterterm .state.no{border-color:var(--bad);color:var(--bad)}#shelterterm .state.go{border-color:var(--ok);color:var(--ok)}
#shelterterm dl{margin:0;display:grid;grid-template-columns:max-content 1fr;gap:2px 18px}#shelterterm dt{color:var(--g2)}#shelterterm dd{margin:0}
#shelterterm ul{margin:0;padding:0;list-style:none}#shelterterm li{padding-left:26px;position:relative}
#shelterterm li::before{content:'>';position:absolute;left:4px;color:var(--g2)}#shelterterm li.ok::before{content:'[X]';left:0;color:var(--ok)}#shelterterm li.no{color:var(--dim)}#shelterterm li.no::before{content:'[ ]';left:0;color:var(--dim)}
#shelterterm .meter{height:14px;border:2px solid var(--g2);max-width:460px}#shelterterm .meter i{display:block;height:100%;background:var(--g)}
#shelterterm .meter.hp i{background:var(--ok)}#shelterterm .meter.low i{background:var(--bad)}
#shelterterm .row{display:flex;flex-wrap:wrap;gap:10px;align-items:center}
#shelterterm .buy{font:inherit;font-size:22px;letter-spacing:1px;padding:2px 14px;border:2px solid var(--g);background:var(--g);color:var(--bg);cursor:pointer;text-shadow:none}
#shelterterm .buy:hover{background:#ffe2a8}#shelterterm .buy[disabled]{background:none;color:var(--dim);border-color:var(--dim);cursor:default}
#shelterterm .msg{font-size:20px;color:var(--g2)}#shelterterm .msg.bad{color:var(--bad)}
#shelterterm .mats{display:flex;gap:14px;flex-wrap:wrap}#shelterterm .mat{min-width:150px;padding:6px 14px;border:2px solid var(--line);background:#1c1004}
#shelterterm .mat b{display:block;font-weight:normal;font-size:42px;color:#ffe2a8;line-height:1}
#shelterterm table{border-collapse:collapse;font-size:21px}#shelterterm td,#shelterterm th{padding:1px 14px 1px 0;text-align:left;font-weight:normal}
#shelterterm th{color:var(--g2);border-bottom:2px solid var(--line)}#shelterterm tr.no td{color:var(--dim)}#shelterterm td.n{text-align:right}
#shelterterm .card{padding:8px 14px;border:2px solid var(--line);background:#1c1004;display:flex;flex-direction:column;gap:4px}
#shelterterm .pane>*{flex:none}
#shelterterm .bar .when,#shelterterm .bar .hp{color:#ffe2a8}
@media (max-height:560px),(max-width:760px){#shelterterm .crt{width:98vw;height:96vh}#shelterterm .main{grid-template-columns:132px 1fr}
  #shelterterm .side button{font-size:18px;gap:6px;padding:2px 4px}#shelterterm .side button svg{width:22px;height:22px}#shelterterm .side .k{display:none}
  #shelterterm .bar{gap:10px;font-size:16px;padding:4px 10px}#shelterterm .bar .clock{display:none}#shelterterm .bar .x{font-size:16px;padding:0 6px}
  #shelterterm .pane{font-size:18px;padding:10px 14px;gap:6px}#shelterterm h2{font-size:28px}#shelterterm h3{font-size:21px}#shelterterm .buy{font-size:18px}
  #shelterterm table{font-size:17px}#shelterterm .mat b{font-size:30px}#shelterterm .mat{min-width:100px}}
#shelterterm .gun{display:flex;align-items:center;gap:10px}#shelterterm .gun i{width:12px;height:12px;flex:none;background:var(--c)}
`;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const cap = s => s[0].toUpperCase() + s.slice(1);
const cost = c => Object.entries(c ?? {}).filter(([, n]) => n).map(([k, n]) => `${n} ${cap(k)}`).join(' · ') || 'FREE';
const mm = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const tierOf = k => PIECES[k].fix ? FIX_LIMIT[k].findIndex(n => n > 0) : PIECES[k].tier | 0 || 1;

export function installShelterTerminal(api, S) {
  const { host, session } = api, K = window.kino;
  let root = null, pane = null, app = 'core', drawn = '', msg = '', clock = 0, hooks = null;
  const isOpen = () => !!root && !root.hidden && !root.classList.contains('warm');

  function build() {
    if (!document.getElementById('melonterm-font')) {
      const l = document.createElement('link'); l.id = 'melonterm-font'; l.rel = 'stylesheet';
      l.href = 'https://fonts.googleapis.com/css2?family=VT323&display=swap'; document.head.append(l);
    }
    const style = document.createElement('style'); style.textContent = CSS; document.head.append(style);
    root = document.createElement('div'); root.id = 'shelterterm'; root.hidden = true;
    root.innerHTML = `<div class="crt glow"><div class="flash"></div>
      <div class="bar"><span>SHELTER OS 1.0</span><span class="tier"></span><span class="grow"></span><span class="when"></span><span class="hp"></span><span class="clock"></span><button class="x">LOG OFF</button></div>
      <div class="main"><nav class="side">${APPS.map(([id, name, svg], i) => `<button data-app="${id}"><svg viewBox="0 0 32 32">${svg}</svg>${name}<span class="k">${i + 1}</span></button>`).join('')}</nav>
      <div class="pane"></div></div></div>`;
    document.body.append(root);
    pane = root.querySelector('.pane');
    root.querySelector('.x').addEventListener('click', () => close());
    for (const b of root.querySelectorAll('.side button')) b.addEventListener('click', () => pick(b.dataset.app));
    for (const t of ['click', 'mousedown', 'mouseup', 'pointerdown', 'wheel', 'contextmenu']) root.addEventListener(t, e => e.stopPropagation());
    // the game doesn't see key presses while the page is up (releases still go through, so a held W doesn't stick)
    addEventListener('keydown', e => {
      if (!isOpen()) return; e.stopPropagation();
      if (e.code === 'Escape') { e.preventDefault(); close(); return; }
      const n = /^Digit([1-9])$/.exec(e.code)?.[1]; if (n && APPS[n - 1]) { e.preventDefault(); pick(APPS[n - 1][0]); return; }
      if (e.code === 'ArrowDown' || e.code === 'ArrowUp' || e.code === 'Tab') {
        e.preventDefault(); const i = APPS.findIndex(a => a[0] === app), d = e.code === 'ArrowUp' || (e.code === 'Tab' && e.shiftKey) ? -1 : 1;
        pick(APPS[(i + d + APPS.length) % APPS.length][0]);
      }
    }, true);
    pane.addEventListener('click', e => {
      const b = e.target.closest('[data-a]'); if (!b || b.disabled) return;
      const a = b.dataset.a, r = K.shelter?.app?.act?.(a) ?? 'Not available';
      if (r === true && a === 'night') { close(); return; }
      msg = r === true ? '' : String(r); hooks?.onAct?.(a, r); draw(true);
    });
    return root;
  }
  function pick(id) { if (id === app) return; app = id; msg = ''; hooks?.onApp?.(id); draw(true); pane.scrollTop = 0; }

  // ---- data ------------------------------------------------------------------------------------------------------------
  const status = () => K.shelter?.app?.status?.() ?? null;
  const count = k => S.pieces.filter(p => p.kind === k).length;
  function kitList() { try { return S.fx?.kitInfo?.() ?? []; } catch { return []; } }

  function doors(st) {   // the map's doors on maps not built for Shelter (site.js): open, and the next ones the tier allows
    const D = S.doorInfo?.() ?? []; if (!D.length) return '';
    const open = D.filter(d => d.open).length, can = D.filter(d => !d.open && d.tier <= (st.tier | 0)).length, locked = D.filter(d => d.tier > (st.tier | 0));
    const nt = locked.length ? Math.min(...locked.map(d => d.tier)) : 0;
    return `<dt>DOORS</dt><dd>${open} / ${D.length} open${can ? ` · ${can} more for Scrap` : ''}${nt ? ` · ${locked.filter(d => d.tier === nt).length} more at ${esc(TIERS[nt]?.name ?? '')}` : ''}</dd>`;
  }
  // ---- the apps ----------------------------------------------------------------------------------------------------------
  const VIEWS = {
    core(st) {
      const hp = st.core[0] / st.core[1];
      const proj = st.project ? `<div class="state go">BUILDING ${esc(st.project.name.toUpperCase())} · ${st.project.paused ? 'PAUSED TILL DAY' : mm(st.project.left) + ' LEFT'}</div>` : '';
      const next = st.next ? `<h3>NEXT TIER: ${esc(st.next.name.toUpperCase())}</h3>
        <dl><dt>COST</dt><dd>${cost(st.next.cost)}</dd><dt>RADIUS</dt><dd>${st.radius} → ${st.next.radius}</dd><dt>PIECES</dt><dd>${st.limit} → ${st.next.limit}</dd><dt>CORE</dt><dd>${st.core[1]} → ${st.next.core} HP</dd></dl>
        ${st.next.unlocks?.length ? `<ul>${st.next.unlocks.map(u => `<li>${esc(u)}</li>`).join('')}</ul>` : ''}
        <div class="row"><button class="buy" data-a="start"${st.why ? ' disabled' : ''}>START PROJECT</button>${st.why ? `<span class="msg">${esc(st.why)}</span>` : ''}</div>`
        : '<div class="state go">HIGHEST TIER BUILT</div>';
      return `<h2>THE CORE · ${esc(st.name.toUpperCase())}</h2>
        <div class="state ${st.done ? '' : st.night ? 'no' : 'go'}">${st.done ? 'THE MATCH IS OVER' : st.night ? `NIGHT ${st.nights} · HOLD THE CORE` : `DAY ${st.day} · DUSK IN ${mm(st.left ?? 0)}`}</div>${proj}
        <dl><dt>CORE</dt><dd>${Math.ceil(st.core[0])} / ${st.core[1]} HP</dd></dl><div class="meter hp${hp < .3 ? ' low' : ''}"><i style="width:${(hp * 100).toFixed(1)}%"></i></div>
        <div class="row"><button class="buy" data-a="fix"${st.core[0] >= st.core[1] || st.done ? ' disabled' : ''}>REPAIR CORE · ${cost(st.fix?.cost)} · +${st.fix?.pct ?? 10}%</button>
        <button class="buy" data-a="night"${st.night || st.done ? ' disabled' : ''}>CALL THE NIGHT</button></div>
        <dl><dt>NIGHTS HELD</dt><dd>${st.nights}${st.goal ? ' / ' + st.goal : ''}</dd><dt>RADIUS</dt><dd>${st.radius}</dd><dt>PIECES</dt><dd>${st.pieces} / ${st.limit}</dd></dl>
        ${next}`;
    },
    stores(st) {
      const m = st.mats ?? {}, pack = S.pack ?? null;
      const md = st.medic, rd = st.radio;
      return `<h2>STORES</h2>
        <div class="mats">${['scrap', 'parts', 'fuel'].map(k => `<div class="mat">${k.toUpperCase()}<b>${m[k] ?? 0}</b></div>`).join('')}</div>
        ${pack ? `<div class="msg">YOUR PACK: ${esc(Object.entries(pack).filter(([, n]) => n).map(([k, n]) => `${n} ${cap(k)}`).join(' · ') || 'EMPTY')} · BRING IT TO THE CORE</div>` : ''}
        ${md ? `<h3>MEDIC KIT</h3><div class="card"><div>The hit that would put you down leaves you standing instead. One carried, one a day.</div>
          <div class="row"><button class="buy" data-a="medic"${md.why ? ' disabled' : ''}>BUY · ${cost(md.cost)}</button><span class="msg">${esc(md.held ? 'YOU CARRY ONE' : md.why ?? '')}</span></div></div>` : ''}
        ${rd ? `<h3>RADIO DROP</h3><div class="card"><div>Call in a supply crate: it lands at the Core at dawn with ${cost(rd.drop)} and a Max Ammo.</div>
          <div class="row"><button class="buy" data-a="radio"${rd.why ? ' disabled' : ''}>CALL · ${cost(rd.cost)}</button><span class="msg">${esc(rd.pending ? 'DROP AT DAWN' : rd.why ?? '')}</span></div></div>` : ''}`;
    },
    base(st) {
      const tier = Math.min(st.tier | 0, 4), hurt = S.pieces.filter(p => p.hp < p.max - .5), off = S.pieces.filter(p => p.off);
      const rows = Object.keys(PIECES).filter(k => count(k) || (PIECES[k].fix ? FIX_LIMIT[k][tier] : tierOf(k) <= tier)).map(k => {
        const P = PIECES[k], n = count(k), lim = P.fix ? FIX_LIMIT[k][tier] : null, grades = P.fix ? '' : GRADES.map((g, i) => S.pieces.filter(p => p.kind === k && (p.grade | 0) === i).length).map((c, i) => c && i ? ` · ${c} ${GRADES[i].name}` : '').join('');
        return `<tr><td>${esc(P.label)}</td><td class="n">${n}${lim != null ? ' / ' + lim : ''}</td><td>${grades.slice(3)}</td></tr>`;
      }).join('');
      const pw = st.power;
      return `<h2>BASE</h2>
        <dl><dt>PIECES</dt><dd>${st.pieces} / ${st.limit}</dd><dt>DAMAGED</dt><dd>${hurt.length ? `${hurt.length} piece${hurt.length > 1 ? 's' : ''} below full health` : 'NONE'}</dd>
        ${off.length ? `<dt>OFFLINE</dt><dd>${off.length} wrecked fixture${off.length > 1 ? 's' : ''}: hold F on one to repair it</dd>` : ''}
        ${pw?.gens ? `<dt>POWER</dt><dd>${pw.running} / ${pw.gens} generator${pw.gens > 1 ? 's' : ''} running${pw.offline ? ` · ${pw.offline} wrecked` : ''}</dd>` : ''}
        ${st.turrets ? `<dt>TURRETS</dt><dd>${st.turrets}</dd>` : ''}${doors(st)}</dl>
        <table><tr><th>PIECE</th><th>BUILT</th><th>UPGRADED</th></tr>${rows}</table>
        <div class="msg">BUILD MENU: HOLD B · UPGRADE OR REPAIR: F ON A PIECE</div>`;
    },
    plans(st) {
      const tier = Math.min(st.tier | 0, 4);
      return `<h2>BLUEPRINTS</h2>` + TABS.map((t, ti) => `<h3>${t.toUpperCase()}</h3><table><tr><th>PIECE</th><th>COST</th><th>OPENS AT</th><th>LIMIT NOW</th></tr>` +
        Object.keys(PIECES).filter(k => (PIECES[k].tab | 0) === ti).map(k => {
          const P = PIECES[k], need = tierOf(k), open = need <= tier, lim = P.fix ? FIX_LIMIT[k][tier] : null;
          return `<tr class="${open ? '' : 'no'}"><td>${esc(P.label)}</td><td>${cost(P.cost)}</td><td>${esc(TIERS[need]?.name ?? '-')}</td><td>${lim != null ? lim : open ? '-' : 'LOCKED'}</td></tr>`;
        }).join('') + '</table>').join('') +
        `<h3>TIERS</h3><ul>${TIERS.slice(1).map((T, i) => `<li class="${i + 1 <= tier ? 'ok' : 'no'}">${esc(T.name.toUpperCase())} · radius ${T.radius} · ${T.limit} pieces · Core ${T.core} HP${T.cost ? ' · ' + cost(T.cost) : ''}</li>`).join('')}</ul>`;
    },
    crew(st) {
      const roles = st.roles ?? [];
      return `<h2>CREW</h2><div class="msg">ROLES LEVEL UP FROM WHAT YOU DO: GATHERING (SCAVENGER), BUILDING AND REPAIRING (ENGINEER), FIGHTING AT NIGHT (GUARD).</div>` +
        roles.map(r => {
          const L = LINES[r.line], lo = r.lv ? L.need[r.lv - 1] : 0, f = r.next ? Math.min(1, (r.xp - lo) / (r.next - lo)) : 1;
          return `<div class="card" style="border-color:${L.col}"><div class="row"><b style="font-weight:normal;color:${L.col};font-size:26px">${esc(r.name.toUpperCase())} ${r.lv}</b>
            <span class="msg">${r.next ? `${Math.floor(r.xp)} / ${r.next} XP` : r.capped ? 'CAPPED AT THIS TIER' : 'MAX LEVEL'}</span></div>
            <div class="meter"><i style="width:${(f * 100).toFixed(0)}%;background:${L.col}"></i></div>
            <ul>${L.perks.map((p, i) => `<li class="${i < r.lv ? 'ok' : 'no'}">${esc(p)}</li>`).join('')}</ul></div>`;
        }).join('');
    },
    kit(st) {
      const kit = kitList(), mounts = S.fx?.status?.().mounts ?? [], lim = FIX_LIMIT.mount[Math.min(st.tier | 0, 4)];
      return `<h2>KIT</h2><div class="msg">THE GUNS YOUR TEAM BROUGHT (ARMORY PRESETS). WEAPON MOUNTS SELL THEM FOR SCRAP; HIGHER TIERS ALLOW RARER GUNS.</div>
        <dl><dt>MOUNTS</dt><dd>${mounts.length} / ${lim}</dd></dl>
        ${kit.length ? `<ul>${kit.map(g => `<li class="${mounts.includes(g.id) ? 'ok' : ''}"><span class="gun" style="--c:${esc(g.col)}"><i></i>${esc(g.name)} · <span style="color:${esc(g.col)}">${esc(String(g.rarity ?? '').toUpperCase())}</span></span></li>`).join('')}</ul>` : '<div class="state no">NO KIT GUNS</div>'}`;
    },
    log(st) {
      const sp = S.spec?.stats ?? {}, df = S.dbg?.def?.stats ?? {};
      const spec = Object.entries(SPECIALS).map(([k, v]) => `<tr><td>${esc(v.name)}</td><td class="n">${sp.spawned?.[k] | 0}</td><td class="n">${sp.killed?.[k] | 0}</td></tr>`).join('');
      return `<h2>LOG</h2>
        <dl><dt>DAY</dt><dd>${st.day}</dd><dt>NIGHTS HELD</dt><dd>${st.nights}${st.goal ? ' / ' + st.goal : ''}</dd><dt>KILLS</dt><dd>${session.kills | 0}</dd><dt>HEADSHOTS</dt><dd>${session.headshots | 0}</dd>
        <dt>TURRET KILLS</dt><dd>${df.kills | 0}</dd>${df.shocks ? `<dt>FENCE SHOCKS</dt><dd>${df.shocks}</dd>` : ''}${sp.climbs ? `<dt>WALLS CLIMBED</dt><dd>${sp.climbs}</dd>` : ''}${sp.spits ? `<dt>SPITS</dt><dd>${sp.spits} (${sp.spitHits | 0} on the base)</dd>` : ''}</dl>
        <h3>SPECIALS</h3><table><tr><th>TYPE</th><th>SEEN</th><th>KILLED</th></tr>${spec}</table>
        ${st.unlocked?.length ? `<h3>UNLOCKED</h3><ul>${st.unlocked.map(u => `<li class="ok">${esc(u)}</li>`).join('')}</ul>` : ''}`;
    },
  };

  function draw(force) {
    if (!root || root.hidden) return;
    const st = status();
    root.querySelector('.clock').textContent = new Date().toTimeString().slice(0, 5);
    if (!st) { pane.innerHTML = '<h2>SHELTER OS</h2><div class="state no">NO CORE FOUND</div>'; return; }
    root.querySelector('.tier').textContent = `· ${st.name.toUpperCase()}`;
    root.querySelector('.when').textContent = st.done ? 'MATCH OVER' : st.night ? `NIGHT ${st.nights}` : `DAY ${st.day} · ${mm(st.left ?? 0)}`;
    root.querySelector('.hp').textContent = `CORE ${Math.ceil(st.core[0])}/${st.core[1]}`;
    for (const b of root.querySelectorAll('.side button')) {
      b.classList.toggle('on', b.dataset.app === app);
      b.classList.toggle('live', b.dataset.app === 'core' && !st.why && !st.done && !!st.next && !st.project);
    }
    let html; try { html = VIEWS[app](st) + (msg ? `<div class="msg bad">${esc(msg.toUpperCase())}</div>` : ''); } catch (e) { console.warn('[shelter] terminal', e); html = `<div class="state no">${esc(app.toUpperCase())} FAILED</div>`; }
    if (!force && html === drawn) return; drawn = html;
    const top = pane.scrollTop; pane.innerHTML = html; pane.scrollTop = top;
  }

  function open(h) {
    if (!root) build(); root.classList.remove('warm'); root.hidden = false; hooks = h ?? null; msg = ''; drawn = '';
    for (const c of root.querySelectorAll('.crt, .crt .flash')) { c.style.animation = 'none'; void c.offsetWidth; c.style.animation = ''; }
    draw(true); clearInterval(clock); clock = setInterval(() => draw(false), 250);
    hooks?.onOpen?.();
    return page;
  }
  function close() {
    if (!isOpen()) return; root.hidden = true; clearInterval(clock); const h = hooks; hooks = null; h?.onClose?.();
  }
  host.on('warmHud', on => {   // painted once behind the loading screen, every app, so its glow and font are ready
    try {
      if (on) { if (!root) build(); if (isOpen()) return; root.hidden = false; root.classList.add('warm'); const was = app; for (const [id] of APPS) { app = id; draw(true); } app = was; draw(true); }
      else if (root?.classList.contains('warm')) { root.classList.remove('warm'); root.hidden = true; }
    } catch (e) { console.warn('[shelter] terminal warm', e); }
  });
  host.on('update', () => { if (isOpen() && (session.phase === 'reviving' || session.phase === 'gameover')) close(); });   // going down logs off
  const page = { open, close, isOpen, pick, get app() { return app; } };
  K.shelter.page = page;
  return page;
}
