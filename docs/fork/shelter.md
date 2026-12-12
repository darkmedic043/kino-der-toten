# Shelter mode and Fallow Crossing

Shelter is the Play screen's third mode (next to Standard and Gun Game), started 2026-12-10. It is a co-op base-defence mode loosely inspired by Counter-Strike Nexon's Zombie Shelter: days to scavenge and build, nights to hold a Core against the horde. The full design (v17, every system and the build order) is in the Helm note **"Shelter mode (design draft)"** (`b9180dc182`). This file covers what is built.

Build order (refining the map added as step 3 on 2026-12-11, user's request): 1 core loop (**done**), 2 gathering (**done**), 3 refine Fallow Crossing (art pass), 4 building (**done**), 5 tiers (**done**) and fixtures, 6 player tiers, 7 co-op, specials and bosses, 8 other maps, 9 the user's own map.

## Files

| File | What |
|---|---|
| `export/web/mods/shelter/gather.js` | Step 2: piles, backpack, delivery, day-kill drops, dawn refill (`installGathering`, called from shelter.js) |
| `export/web/mods/shelter/build.js` | Step 4: build mode, pieces, colliders, zombies bashing, repair, recycle, Ammo Crate (`installBuilding`, called from shelter.js) |
| `export/web/mods/shelter/tiers.js` | Step 5: tier projects, Core repair, the SHELTER app's data (`installTiers`, called from shelter.js) |
| `export/web/mods/shelter/shelter.js` | The mode: `installShelter(api, O)`, called from `mods/game-options/mod.js` when `O.mode==='shelter'` |
| `export/web/game-options.js` | `MODES` entry, rows `shNights` (code `H`: 10 / 15 / 20 / Endless = 0) and `shDay` (code `S`, day length %), `M=s` |
| `export/web/home.js` | A map card whose entry has `defaultMode` switches the mode when clicked (Fallow → Shelter) |
| `export/web/mods/maps.json` | Fallow Crossing entry: `shelter: {core:[0,49,0], radius:600}`, `defaultMode: "shelter"` |
| `.tools/make-shelter-map.py` | Python script (no Blender needed) that writes `mods/maps/fallow/fallow.glb` (box blockout) and `piles.json` (the gathering spots, `PILES`) |
| `export/web/mods/maps/thumbs/fallow.jpg` | Map card picture (Cycles render, 960x540) |

The game-options mod turns the Mystery Box, Pack-a-Punch and wall buys off in Shelter (`box:0, pap:0, walls:0`): guns will come from a Shelter kit (the player's own arsenal) in a later step. Results count as a custom game ("Shelter keeps its own records").

## Step 1: the core loop

The session's phases are reused: `preparing` (the countdown) is the **day**, `fighting` is the **night**, and the round number is the night number.

- **Day length** `dayLen(n)`: 240 s on day 1, 210 s on days 2-5, 180 s after, times `shDay/100`. The last 30 s is dusk (`DUSK`).
- **Skip to dusk**: prompt "Call the night" within 170 units of the Core by day while more than 31 s remain; sets the countdown to 30 and drops the carry.
- **Night cap** `nightCap(n) = min(240, 120 + 15(n-1))` s. If the horde isn't dead by then, `nightEnds` removes the rest and dawn comes with no carry (`S.capped`).
- **Carry**: a night cleared early adds the time left (up to 60 s) to the next day.
- **Night population** `roundPopulation(night+2, rules, players)`; night zombies spawn at the speed of round `round(2 + 1.6n)` (the `enemies.spawn` wrap raises `session.round` for the call). Dog rounds off (`nextDogRound = Infinity`).
- **Day walkers**: every 6-9 s, up to `4 + 2(players-1)` roaming zombies; `tempo` (they don't hold up the round) and not counted in `spawned`.
- **No points from kills**: a `scoreHit` wrap puts `points`/`totalScore` back. Materials replace them in step 2.
- **Core**: `CORE_MAX` 2500 HP. At night every non-tempo zombie targets its own point on a ring of radius 80 round the Core (`targetFor` wrap), unless a living player is within 260 of it. A swipe on the Core does half damage (`onDamage` wrap → `hurtCore`). Toast under 60%, at most every 8 s. Both wraps are re-applied every frame (`ensureWraps`), because the multiplayer mod re-sets them when it becomes host.
- **Dawn**: heals the Core 35% and drops a Max Ammo (both placeholders until repairs and supply crates exist).
- **Win**: survive `goal` nights (0 = Endless). **Lose**: the Core breaks, or the solo player goes down (the engine's "You survived N rounds" is rewritten).
- **Best**: nights held per `map|goal|shDay|difficulty` in localStorage `kino.mods.shelter` (`best`), not saved after cheats. Event `shelterEnd {won, nights}`.
- **Text**: a MutationObserver rewrites the engine's banners and menu status ("Round 3" → "Night 3 · OF 10 · HOLD THE CORE", "Round survived" → "Dawn", pause line).
- **HUD** `#shelter-hud`, top centre: day/night, time left, zombies left, Core bar. Painted in `warmHud`.
- **Darkness** `S.dark` (0 day, 1 night; the dusk ramp and a 15 s dawn fade): the engine's ambient/hemisphere/sun lights scale down to 16/16/6%, `LAMP_` lights fade in, sky and fog go warm-grey then near-black, fog density up to 3x. Lights are only driven, never added or toggled (CLAUDE.md lighting rule).
- **Core visual**: an octahedron and a ring over the map's housing, one point light; colour goes from melon green to red with damage, flashes on hits. Its group is `noMerge` / `noVisCull` (it moves).

State is on `kino.shelter` (`day, night, coreHp, coreMax, nightT, carry, done, dark, phase`; non-enumerable `dbg` with `session, enemies, corePos, core`).

On a map with no `shelter.core` the Core stands at the player spawn, and a toast says it is a preview (team-placed Cores come in step 7).

## Step 2: gathering

`gather.js`. Materials (`S.mats`, the team pool at the Core) and the backpack (`S.pack`, 20 in all, `S.packMax`). Nothing spends them yet (building and tiers do).

- **Piles** (`KINDS`): Scrap heap (3 hits, 2-3 Scrap each), Wreck (5 hits, 3 Scrap each, 20% a Part, a Part on the last), Parts crate (2 hits, 1 Part each, 1-2 Scrap on the last), Fuel can (1 Fuel). A pile shrinks as it's picked over and vanishes when empty.
- **Taking**: a melee swing that lands within 80 of a pile's edge, in front of you (watches `session.meleeLeft` jumping, as the loot mod's box knock does, checked .15 s later), or the use key on the prompt ("Scrap heap · melee or use to scavenge"). A full pack takes nothing ("Backpack full · carry it to the Core").
- **Delivering**: walk within 210 of the Core; the pack goes into the pool (event `shelterDeliver`).
- **Day kills** (not remote, day only): 4% one Part, 15% 1-3 Scrap, dropped as a small spinning pickup (collected within 70, gone after 45 s). Night kills drop nothing.
- **Going down** (`goingDown`, co-op): the pack drops where you fell as a bigger pickup that doesn't expire.
- **Dawn** (`shelterDawn {night, day}` from shelter.js): emptied piles refill if they are further than `(night-1) * 4 m` from the Core (at most 55% of the furthest pile), so the inner ones stay picked clean and the team goes further out each day.
- **Spots**: a Shelter map lists them in `<dir>/<entry.shelter.piles>` (`{scale, piles:[[x, z, kind]]}` in metres; y from a ray down). Other maps get 28 spots off the navmesh 250-2500 units from the Core (`autoSpots`, rough; step 8 refines it).
- **Drawing**: one InstancedMesh per kind (box models with vertex colours, merged, scaled by `KINDS[k].size`), one shared material; the pickups are a pool of 14 meshes made at load, each of the three pickup materials on one of them so all compile at load.
- **Collision** (since step 4): each pile but a Fuel can has one turned box collider in `world.dynamic` (`COL`: local width, height, depth and the model's own turn), shrinking with the pile (`.55+.45*hits/max` of its height) and removed when it empties; `window:true` (navmesh untouched), `shoot:true` (bullets stop on it).
- Fallow Crossing has 30 spots: 13 Scrap heaps, 4 Wrecks against the town wall, 8 Parts crates (market, depot, houses, gas station shop), 5 Fuel cans (gas station, depot, a house yard). The nearest is 28 m from the Core.
- Debug: `kino.shelter.dbg.gather` (`piles`, `take()` = the use key, `drop(at, mats)`, `refill(night)`).

## Step 4: building

`build.js` (`installBuilding(api, S, {corePos, ground, paint})`, debug `kino.shelter.dbg.build`). Pieces cost Scrap from the Core's pool (`S.mats`), placed pieces are in `S.pieces`.

| Piece (`PIECES`) | Size (w x h x d) | Cost | HP | |
|---|---|---|---|---|
| Wood wall | 128 x 128 x 12 | 6 Scrap | 1400 | |
| Half wall | 64 x 128 x 12 | 3 Scrap | 800 | |
| Barricade | 64 x 44 x 16 | 4 Scrap | 1100 | low: shoot over it |
| Floor | 128 x 8 x 128 | 5 Scrap | 900 | doesn't block zombies |
| Ammo Crate | 48 x 36 x 32 | 8 Scrap | 600 | use: refill your gun's reserve for 2 Scrap |

- **Build mode**: B (`build` in Settings → Keybinds; `ACTIONS` in settings.js) toggles it while the match runs. 1-5 or Q pick the piece, R or the wheel turn it 90°, click places, F recycles the piece you look at (day only, refunds half the cost scaled by its HP). The gun can't fire in build mode (`host.holdFire`). Bar `#shelter-build` at the bottom: tier, count / limit, pieces and costs, then "click to place", the reason it can't, or the targeted piece. A green or red ghost shows the spot, a ring the build radius.
- **Placing** (`check`): the aim ray hits the level or a piece's top; the spot snaps to a 32-unit grid anchored at the Core; y from a ray down (or a floor's top). Refused when outside the tier's radius, within 130 of the Core (zombies on the ring at 80 must still reach it), on ground uneven by more than 14, with level geometry in the way (rays along the piece at 18 and up to 90 up), overlapping another piece, on the player or a zombie, at the tier's limit, or unaffordable. Only 90° turns, so every piece is an axis-aligned box.
- **Tiers** (`TIERS`): the build radius and piece limit come from the Core's tier (step 5).
- **Colliders**: each piece is one box in `world.dynamic` with `window:true` (the square's navmesh polygons are huge, cutting them would close the whole square) and `shoot:true` (bullets and zombie swipes stop on it).
- **Zombies**: in the `update` handler a chasing zombie (no `ai`, not mid-hop) that walks into a blocking piece is put back where it was and starts bashing it (`z.ai`): faces the box, hits every 1.15 s for `18 + 3 x (night-1)` (half for tempo walkers, .6 for dogs), board sound at most every .3 s. It goes back to chasing when its target (a player, not the Core) is within 70 with a clear line. A piece that breaks plays `board`, toasts "A … went down" (4 s apart) and emits `shelterBreak`. A piece's colour darkens with its HP.
- **Repair**: the use key on a damaged piece within 50: +25% HP for a quarter of its cost (rounded up). Emits `shelterRepair`; `shelterBuild` on placing.
- **Drawing**: one InstancedMesh per kind (plank-and-post vertex-colour models, 96 each) under `SHELTER_build` (`noMerge`, `noVisCull`); ghost and ring are hidden meshes made at setup, so nothing compiles mid-game (147 programs before and after building, measured).
- Reset (new game) removes every piece and sets the tier back to Camp.
- Measured (2026-12-11, `scratch/shelter/play4.js`): a 512-unit box of 16 walls round the Core held all of night 1's first minute: 9 of 13 zombies bashing, none inside, the Core untouched, the weakest wall at 37%. The player walking into a wall stops at its face.

## Step 5: tiers and the Core's terminal

`tiers.js` (`installTiers(api, S, {corePos, build, paint})`, debug `kino.shelter.dbg.tiers`). The Core has four tiers (`TIERS` in build.js):

| Tier | Project cost | Build radius | Pieces | Core HP | Unlocks |
|---|---|---|---|---|---|
| Camp | (start) | 600 | 40 | 2500 | |
| Outpost | 60 Scrap, 10 Parts | 900 | 70 | 3500 | Sheet metal grade |
| Stronghold | 120 Scrap, 30 Parts, 5 Fuel | 1200 | 100 | 5000 | Ammo Crates refill grenades; repairs restore 40% (was 25%) |
| Fortress | 200 Scrap, 60 Parts, 15 Fuel | 1500 | 140 | 7000 | Concrete grade |

- **Projects**: a tier is a 20 s project (`BUILD_S`) paid up front from the Core's stores, started by day only, one at a time; it pauses at night ("PAUSED TILL DAY" on the HUD) and goes on the next day. When it ends the Core's max HP rises and its HP by the same amount, the ring grows, a toast names the unlocks and `shelterTier` fires (`shelterProject` at the start). Refusal reasons (`whyNot`): the match is over, highest tier, already building, "Projects start by day", "Needs … more".
- **Grades** (`GRADES` in build.js): walls, half walls and barricades upgrade with the use key while undamaged: Wood → Sheet metal (Outpost, 1.8x HP, costs Parts = half the Scrap cost) → Concrete (Fortress, 3x HP, Scrap + Parts). The HP ratio is kept; repairs of graded pieces cost 1.5x / 2x. Each grade has its own model (corrugated sheet with rust and rails; offset concrete courses; a metal barricade; a jersey barrier) and InstancedMesh (`kind+grade`), all made at setup. Emits `shelterUpgrade`.
- **Core repair**: 5 Scrap for +10% of the Core's max HP (`CORE_FIX`), any time.
- **Dawn**: the Core heals 20% (was 35%); the dawn Max Ammo only drops while no Ammo Crate stands.
- **Placing** also refuses a spot that overlaps another `world.dynamic` box (piles, the booth): "Something is in the way".
- **The Core's terminal**: on a map with a `shelter` entry, `terminal-booth` adds a compact booth signed THE CORE, 200 units in front of the Core facing it (`shelter.terminal: {position, yaw, model}` overrides). Its MelonTerm shows the **SHELTER** app (`desktop.js` `drawShelter`, hidden on other maps; its icon pulses while a project can start): tier, day/night and time to dusk, Core HP, stores, radius, pieces, nights, unlocks so far, the running project, the next tier (cost, radius, pieces, Core HP, unlocks) with START PROJECT (or the reason it can't), REPAIR CORE and CALL THE NIGHT (closes the terminal). Data: `kino.shelter.app.status()`, actions `kino.shelter.app.act('start'|'fix'|'night')` (true or a reason), passed as the desktop opts `shelter`/`shelterAct`.
- Measured (2026-12-11, `scratch/shelter/play5.js`): Camp → Outpost → Stronghold → Fortress, the Core 2500 → 3500 → 5000 → 7000, a wall upgraded to sheet metal (1400 → 2520 HP for 3 Parts), a project pausing at night, the SHELTER app driving all three actions; 153 programs before and after.

## Fallow Crossing (`fallow`)

Original map, a box blockout from `.tools/make-shelter-map.py` (run with `python3 .tools/make-shelter-map.py`; 742 boxes, 17 markers, 11 `LAMP_` lights, about 560 KB). A crossroads hamlet: the Core housing in the middle of a paved square (concrete base, metal top at 49 units, four bollards), buildings and yards round it, open ground for building, `ZSPAWN` markers at the edges. Scale 39.37, `exposure` 0.72, fog 0.00006. After a rebuild bump `?v=` in maps.json and run `node .tools/build-gz.mjs`. It needs a real art pass (Blender models, textures) later; the layout is what step 1 needed.

## Testing

- `MAP=fallow QS='opts=M%3Ds' ~/.local/bin/lowpri node .tools/warm-check.mjs`: ready in about 23 s, renderer about 1.3 GB, 145 programs.
- `MAP=fallow PLAY=scratch/shelter/play.js` (or `play2.js`) with `.tools/map-test.mjs` and `QS='opts=M%3Ds'` plays a match (the phone profile: the desktop one passed the 3 GB watchdog while loading). Renderer about 1.24 GB steady, 1.9 GB peak while loading.
- Measured (2026-12-10): night 1 = 13 zombies at speed 71-81, reaching the Core about 40 s in; an undefended Core falls about 70 s into night 1.
- `scratch/shelter/play5.js` checks tiers (projects, refusals, night pause), grades, Core repair and the SHELTER app.
- `scratch/shelter/play4.js` checks building (placing and refusals, recycle, collision, a night against a walled Core, repair, Ammo Crate).
- `scratch/shelter/play3.js` checks gathering (melee and use, full pack, delivery, a forced day-kill drop, the dawn refill); `look2.js` grabs a frame of each pile kind. Renderer peak about 1.1 GB.
- Frame grabs at night came out black from a rAF grab: grab in a `queueMicrotask` from a `kino.mods.on('update')` handler.

## Known gaps (step 1)

- Co-op: the Core's HP and the day clock are not synced between players yet (step 7).
- The dawn heal and Max Ammo are placeholders.
- No guns beyond the loadout yet (box, Pack-a-Punch and wall buys are off).
- Materials, piles and dropped packs are per player until co-op sync (step 7); a teammate can't pick up your dropped pack.
- Day walkers don't guard the big piles yet.
- Pieces are per player until co-op sync (step 7). No doors or stairs yet; floors only matter on uneven ground.
