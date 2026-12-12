# Shelter mode and Fallow Crossing

Shelter is the Play screen's third mode (next to Standard and Gun Game), started 2026-12-10. It is a co-op base-defence mode loosely inspired by Counter-Strike Nexon's Zombie Shelter: days to scavenge and build, nights to hold a Core against the horde. The full design (v17, every system and the build order) is in the Helm note **"Shelter mode (design draft)"** (`b9180dc182`). This file covers what is built.

Build order (refining the map added as step 3 on 2026-12-11, user's request): 1 core loop (**done**), 2 gathering (**done**), 3 refine Fallow Crossing (art pass, **done**), 4 building (**done**), 5 tiers, fixtures, defences and services (**done**; still to do: the kit picker), 6 player tiers (**done**), 7 co-op, specials and bosses, 8 other maps, 9 the user's own map.

## Files

| File | What |
|---|---|
| `export/web/mods/shelter/gather.js` | Step 2: piles, backpack, delivery, day-kill drops, dawn refill (`installGathering`, called from shelter.js) |
| `export/web/mods/shelter/build.js` | Step 4: build mode, pieces, colliders, zombies bashing, repair, recycle, Ammo Crate (`installBuilding`, called from shelter.js) |
| `export/web/mods/shelter/tiers.js` | Step 5: tier projects, Core repair, the SHELTER app's data (`installTiers`, called from shelter.js) |
| `export/web/mods/shelter/fixtures.js` | Step 5: Weapon Mount, Perk Machine, Mystery Box and Pack-a-Punch at runtime (`installFixtures`, sets `S.fx`) |
| `export/web/mods/shelter/defences.js` | Step 5: turrets, generators and power, spike strips, electric fences, the MEDIC kit and the RADIO drop (`installDefences`, `S.dbg.def`) |
| `export/web/mods/shelter/roles.js` | Step 6: the Scavenger, Engineer and Guard lines (`installRoles`, `S.roles`), the shield wave, pile markers |
| `export/web/mods/shelter/coop.js` | Step 7: co-op sync of the shared state (`installCoop`, `S.coop`, `S.client`): materials, pieces, the Core, tiers, piles, RADIO, the end |
| `export/web/mods/shelter/specials.js` | Step 7: special night zombies (Breaker, Climber, Spitter) and the boss nights' Wrecker (`installSpecials`, `S.spec`, `S.boss`) |
| `export/web/mods/shelter/site.js` | Step 8: Shelter on custom maps not built for it: an automatic Core and terminal spot (`shelterSite`, its checks in `siteTools`) and doors that cost Scrap (`scrapDoors`) |
| `export/web/mods/shelter/place.js` | Step 8: the team moves the Core in the first minute of day 1 on those maps (`installPlacement`, `K.shelter.place`) |
| `.tools/build_fallow_map.py`, `.tools/fallow_textures.py` | Step 3: Fallow Crossing's Blender build and its procedural textures |
| `.tools/fallow_props.py`, `.tools/fallow_kit_tex.py` | Fallow's prop kit modelled in Blender and its two texture atlases (the props pass, 2026-12-11) |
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

### Fixtures (step 5, 2026-12-11)

The shop the team builds: four more pieces in the BUILD menu (the Shop tab of the build bar; see Defences for the tabs), placed like walls but with a **limit per kind and tier** (`FIX_LIMIT` in build.js) that doesn't count against the structure limit. `fixtures.js` runs them (`S.fx`).

| Fixture | Size | Cost to place | HP | Camp / Outpost / Stronghold / Fortress | Use |
|---|---|---|---|---|---|
| Weapon Mount | 64 x 72 x 14 | 10 Scrap | 900 | 2 / 4 / 6 / 8 | buy its gun for Parts by rarity (Common 3, Uncommon 5, Rare 8, Epic 12, Legendary 18); held: ammo for 3 Scrap (6 upgraded) |
| Perk Machine | 44 x 100 x 36 | 15 Parts, 2 Fuel | 1600 | 0 / 2 / 4 / 6 | drink its perk for 6 + 3 per perk held Parts; held: **retune** by day to the next perk without a machine (5 Parts, 10 s) |
| Mystery Box | 76 x 40 x 36 | 20 Scrap, 10 Parts | 1600 | 0 / 1 / 1 / 1 | a roll for 6 Parts (3 s, offer 10 s) |
| Pack-a-Punch | 72 x 92 x 48 | 40 Scrap, 30 Parts, 5 Fuel | 2500 | 0 / 0 / 0 / 1 | 30 Parts an upgrade |

- **Choosing while placing**: a mount sells one gun, a machine serves one perk, picked with the grenade key (G) in build mode ("G: <choice>" on the bar). A mount's choices are the kit's guns of the rarities the tier allows (Camp: Common, Uncommon; each tier adds the next) and not on another mount; a machine's are the drinkable perks (`perkInfo` with a `perkDrinks` entry) not on another machine. A mount is tinted by its gun's rarity colour, a machine by its perk's colour. **The kit is the player's Mystery Box list** (non-wonder guns) until the kit picker is built.
- **Buying** goes through the engine: `session.giveWeapon` + `equipView` (mounts, box), `shop.buyPerk` (the drink animation, sound, toast), `shop.usePack` (the engine's 4.35 s pack, then "Take …" for 15 s). Shelter has no points and the map's power and Pack-a-Punch are off there, so `free()` gives the session 1e9 points and power for the call and restores both, and the game-options "Pack-a-Punch is off" override on the session is lifted for that one call; the materials are charged after the engine call succeeds.
- **The box** rolls by itself (the map's Mystery Box stays off): the pool as in `mystery-box.js start()` (the player's box list, rarity weights, nothing held), the teddy chance 0 for the first 3 rolls, then .15, then .3 from the 8th. The teddy **locks the box till dawn** (the use count resets then). Monkey Bombs come out of it too.
- **Offline, never lost**: a fixture at 0 HP goes offline (dark, its collider off so zombies walk through, no use, `shelterBreak` with `fixture: true`) until repaired: repair costs Scrap = a quarter of its placing cost (all materials summed), and the first repair brings it back. Recycle by day works as for any piece. A retune waits while its machine is offline.
- Events: `shelterFixture {kind, sel}` on placing, `shelterShop {kind, id}` on a sale. The SHELTER app lists the fixture limits in the unlocks (the `unlocks` of `TIERS`).
- Not built yet (design note): mounts snapping to a wall's face and showing their gun (the wall-chalk look), the Perk Mixer, moving a fixture by holding F, the Shelter kit picker.
- Measured (2026-12-11, `scratch/shelter/play6.js`, Fallow, phone profile): Camp refuses perk machine/box ("Unlocks at Outpost") and Pack-a-Punch ("Unlocks at Fortress") and a third mount ("Weapon Mount limit reached (2 at Camp)"); Olympia bought for 3 Parts, ammo for 3 Scrap; Quick Revive drunk for 6 Parts (+5 for the retune), retuned to Speed Cola; four box rolls (Python, CZ75, Python), the teddy on the 5th locked it; the Python Pack-a-Punched to the Cobra for 30 Parts; a wrecked Pack-a-Punch offline, back after one 19-Scrap repair at 1000/2500. Placing fixtures compiles nothing (`play6b.js`: 68 program names before and after). Renderer peak 1.08-1.25 GB.
- **Late programs that are not Shelter's** (`play6c.js`, same with a plain `giveWeapon`): the first Olympia compiles `mtl_clan_tag` and the first Cobra the Python's `camo-pap` program (153 → 155). The engine's weapon warm-up misses both on every map; a job for the warm-up, not for the fixtures.

### Defences and services (step 5, 2026-12-11)

The build bar has three **tabs** (`TABS` in build.js): Structures, Shop (the fixtures), Defences. **Q** moves to the next tab, digits pick within it; only the current tab's row is drawn, and a piece the tier hasn't unlocked is dimmed with the tier's name in place of its cost ("Unlocks at Outpost" when you try it). New pieces (build.js `PIECES`; `defences.js` runs them, `S.dbg.def`):

| Piece | Size | Cost | HP | Needs | Limit (Camp / Outpost / Stronghold / Fortress) |
|---|---|---|---|---|---|
| Gate (Structures) | 128 x 128 x 14 | 10 Scrap | 1400 | Outpost | structure limit |
| Spike strip | 128 x 10 x 32 | 6 Scrap, 2 Parts | 700 | Outpost | structure limit |
| Electric fence | 128 x 112 x 10 | 12 Scrap, 6 Parts | 1600 | Stronghold, power | structure limit |
| Light turret | 40 x 56 x 40 | 14 Scrap, 6 Parts | 1200 | | 0 / 2 / 3 / 4 |
| Twin turret | 48 x 62 x 48 | 22 Scrap, 14 Parts, 2 Fuel | 1800 | power | 0 / 0 / 2 / 3 |
| Heavy turret | 64 x 74 x 64 | 35 Scrap, 28 Parts, 4 Fuel | 2600 | power | 0 / 0 / 0 / 2 |
| Generator | 72 x 56 x 44 | 25 Scrap, 15 Parts, 2 Fuel | 2000 | | 0 / 0 / 1 / 2 |

- **Turrets** (`TURRETS`): Light 700 range, 4 shots/s, damage `zombieHealth*.1+18`; Twin 850, 9/s, `*.09+16`, two barrels; Heavy 1100, 1.2/s, `*.55+80` plus half that in a 110 splash (explosion fx). Each retargets every .2 s to the nearest living zombie in range with a clear line (`world.lineClear`, with the turret's own collider switched off for the scan, or the ray starts inside it and nothing is ever clear), turns its head at a capped rate and fires within .15 rad: a pooled tracer (48 line segments, one draw), the muzzle flash and a throttled shot sound (HK21, the L96 for the Heavy). The heads are InstancedMeshes per kind on build.js's material; a turret piece gets a head slot when it appears and frees it when recycled. Offline or unpowered = silent.
- **Power**: a **running Generator** powers pieces within 900 units. At dusk (`shelterDusk`, emitted by shelter.js) each online generator burns 1 Fuel or stops for the night with a toast; one placed at night burns its Fuel at once; dawn restarts them. Unpowered pieces are tinted blue-grey, a dry generator dull (checked every .5 s).
- **Spike strip**: no collider; a zombie on it walks at x.45 speed (restored when it leaves) and takes `zombieHealth*.05+8` every .5 s, the strip 10 damage a tick.
- **Electric fence**: a wall that shocks the zombie bashing it (`S.def.bashHit`, called from build.js's bash loop): `zombieHealth*.45+40`, a ground bolt, its next swing .7 s later, and the fence takes half damage. Unpowered it is a plain wall.
- **Gate**: a wall you open and close with the use key (within 70, at half HP or more): it swings 90 degrees about its left post and its collider goes off; it won't close on a player standing in it ("Step out of the gateway"). Zombies ignore an open gate.
- **MEDIC kit** (Outpost, the SHELTER app): 10 Parts, one carried, one a day. The hit that would down you uses it instead: back to 60% health and 3 s untouchable (wraps `session.damage`).
- **RADIO drop** (Stronghold, the SHELTER app): 3 Fuel, by day, once a day; at dawn the drop lands: +35 Scrap, +15 Parts and a Max Ammo. The SHELTER app shows POWER, MEDIC and RADIO rows and both buttons with the reason when refused.
- Not built: floodlights (a light added mid-game recompiles every lit program; they would need lights made at setup and driven by intensity), the kit picker, turrets picking targets by threat.
- Measured (2026-12-11, `scratch/shelter/play7.js`, Fallow, phone profile): every check passed: Camp locks, gate open/close, a Light turret killing a zombie (5 shots), a spike strip slowing 52 → 23.4 with 3 ticks, a Twin turret silent and tinted until a generator went down, then killing; Fuel 40 → 39 at dusk, a dry generator stopping and unpowering the Twin, dawn restoring both; a fence shock taking a zombie from 150 to 42.5 HP at factor .5; the MEDIC saving a 10 HP player from an 80 hit (health 90); the RADIO paying +35/+15 at dawn; a Heavy turret killing 3 grouped zombies in 2 shots; head slots freed on recycling. **153 programs before and after** (nothing compiles mid-game). Renderer peak 1.03-1.06 GB.

## Step 6: player tiers (2026-12-11)

No role pick: three skill lines level during the match by doing that thing (`roles.js`, `S.roles`, `LINES`). Per player and per match (nothing saved).

| Line | Earned by | Lv 1 | Lv 2 | Lv 3 |
|---|---|---|---|---|
| Scavenger | 60 / 200 / 500 materials delivered to the Core (`shelterDeliver`) | +10 pack (`S.packMax`) | a pile hit gives +1 of what it gave most of (`pileBonus`, called in gather.js `takeFrom`) | the 12 nearest unpicked piles (200-3000 away) marked through walls: plain HUD diamonds coloured by kind (`#shelter-piles`) |
| Engineer | 40 / 150 / 400 materials spent building, upgrading or repairing (`shelterBuild`/`Upgrade`/`Repair` costs) | builds 10% cheaper (`costOf` in build.js, rounded, at least 1; the bar shows it) | a repair restores twice as much for the same cost (`repairMul`) | turrets hit 25% harder (`turretMul`, defences.js) |
| Guard | 30 / 120 / 300: a night kill is 1, a revive (`reviveDone`) 5 | +15% damage at night (wraps `enemies.hurt`; causes `turret` and `shelter` are left alone) | revives 30% faster (chains `kino.reviveRate`) | **shield wave**: when the Core takes 6% of its health within 4 s (`shelterCoreHit`, emitted by shelter.js `hurtCore`), every zombie within 420 of it takes a quarter of a zombie's health, is shoved 110 outward (if the line is clear) and held 2.5 s (pinned, animation at .15); 8 green ground bolts; 90 s cooldown |

- **Two lines max**: a line can pass level 1 only while fewer than two other lines are past it; the capped one shows "(cap)" on the HUD and stops at 1.
- Kills by turrets, spikes, fences and the wave are not the player's (`S.turretHit` set round their `enemies.hurt`), and day kills don't count.
- Level-up: an announcement with the new perk, `shelterRole {line, level}`. The Shelter HUD has three small bars (SCAV / ENG / GUARD); the SHELTER app has a ROLES row and `status().roles`.
- Co-op: each player's lines are their own; the Engineer's turret bonus applies to every turret the local game runs (pieces are per player until step 7).
- Measured (2026-12-11, `scratch/shelter/play8.js`): delivering 25 then 180 took Scavenger to 2 (pack 30, a 2-Scrap hit gave 3); 45 then 120 of build value took Engineer to 2 (Wood wall 6 → 5 Scrap, Ammo Crate 8 → 7; repair share .25 → .5); Guard then stopped at 1 with 411 XP ("(cap)"); a day kill gave 0, a night kill 1; at Guard 3 a 10 hit did 11.5 (a turret's 10 stayed 10), revive rate 1.429, 80 Core damage = no wave, +90 = a wave (four zombies 150-180 out thrown to 260-290, 450 → 413 health, held, free after 2.5 s), a third hit inside the cooldown none; 5 pile markers at Scavenger 3, 0 at 2. **153 programs before and after**; renderer peak 1.0-1.1 GB.

## Step 7: co-op sync (2026-12-11)

Shelter rides on the multiplayer mod's room (`kino.coop`): the host runs the zombies, the clock and every outcome as before; `coop.js` keeps the Shelter state shared. All messages are `{t:'shelter',a:...}`.

- **Who decides.** The host owns materials, pieces (HP, grade, gate, power, perk picks, retunes), the Core, tier and project, piles, RADIO and the end. `S.client` (a getter: in a room and not the host) switches off on guests everything that decides an outcome: structure damage and the zombies' bashing (build.js), turret hits, the dusk fuel burn and the dawn RADIO landing (defences.js), the project clock (tiers.js), the day walkers, night ends and the dawn Core heal (shelter.js). Killing zombies is already the host's (the multiplayer mod relays a guest's damage as `dmg`).
- **Guest actions are ops.** Each local action still runs at once on the guest (no wait) and is sent as an op with an increasing `seq`, kept in `pending` until the host's snapshot acks it (`ack[id]`): `dm` (material deltas, batched once a frame), `add` (a new piece gets a temporary negative id until the host's copy arrives), `rm`, `fix`/`core` (repairs carry their `heal`), `grade`, `gate`, `retune`, `proj`, `pile` (`{i,hits}`), `night` (Call Night), `call` (RADIO) and `wave` (a guest's Guard shield wave: the host shoves and hurts the zombies; the guest keeps its own cooldown). The host clamps materials at 0.
- **Snapshots.** 5 Hz: mats, `core:[hp,max]`, tier, project `[tier,t,need,paused]`, radio and acks; `pc` (pieces: `[id,kind,x,y,z,rot,hp,max,grade,flags,sel,retune]`, flags 1 off, 2 open, 4 generator not running) and `ph` (pile hits) only when changed, and in full every 2 s. `hello` from a guest (at its ready) gets a full one. A guest's own pending ops are laid over every snapshot (mats = host + pending deltas; a piece, the Core or the project with an op of that kind pending keeps the guest's value), so nothing jumps back while the host catches up.
- **Applying.** Missing pieces are added with `B.add` and the host's id (`B.bump` keeps local ids clear of it), gone ones removed ('broken' at night, so they break as they would locally), gates swing with `B.swing(p,open,true)`, a tier rise runs `tiers.finish()` (the same announcement), a Core drop at night emits `shelterCoreHit` (so a guest's Guard can raise its wave), `end` runs `S.finish(won, why)`, `radio` runs `def.landed()` (max ammo and the toast).
- **Per player, on purpose.** Pack contents, player tiers (roles), MEDIC kits, the Mystery Box teddy lock and its rolls.
- **Roles' night bonus** moved from an `enemies.hurt` wrap to `beforeEnemyDamage` (the multiplayer mod replaces `enemies.hurt` on guests, after shelter loads); the host skips it for relayed guest damage (`host.remoteDamage`), the guest's own handler has already applied it.
- **Limits.** Piles sync only when both sides have the same count (maps with random pile spots don't sync them); two players spending the same materials at once can both succeed locally and the host clamps at 0; a host migration drops pending ops. Not yet played with two real browsers.
- Measured (2026-12-11, `scratch/shelter/play9.js`, a fake `kino.coop` that plays host then guest): host: a `dm` took Scrap 100 → 105 and Parts 20 → 17, `add` then `fix` put a wall at 1050 / 1400, `gate` opened it (collider off), `core` 2400 → 2440, `pile` 3 → 2, `hello` got a full snapshot, acks `{g1:8}`, after an `rm` the next snapshot (126 ms) carried `pc`, later ones none; guest: a snapshot set mats, Core and a turret at its place (a wall 420 / 1400), spending 7 Scrap sent `{scrap:-7}` and stayed 43 before and after the ack, a temporary wall (id -1) was swapped for the host's 9002 at the ack, damage did nothing, tier 1 → 2 from a snapshot, the RADIO toast and the end ("Shelter lost · The Core was destroyed on night 0"). **153 programs before and after**; renderer peak 1.0 GB. play8 still passes (night 10 → 11.5, waves [0,1,1]).

### Specials and boss nights (step 7, 2026-12-11)

`specials.js` wraps `enemies.spawn`: on the host, a night spawn (zombie kind, not the boss's own) may come out as a special. Chance `min(.2, .04 + .016 × night)` from night 2, at most `2 + floor(night / 2)` alive, picked by weight among the kinds open that night. Specials are ordinary zombies scaled and retuned (`look`: size and hit box; `make`: health and speed; `regait`: the walk clip that fits the new speed), so nothing new is compiled (programs stay 153).

| Kind | From night | Size | Health | Speed | Structures | Core |
|---|---|---|---|---|---|---|
| Breaker | 2 | 1.22 | ×3 | ×.72 | ×3 | ×2 |
| Climber | 3 | .9 | ×.8 | ×1.2 | goes over | ×1 |
| Spitter | 4, only while a turret stands | 1.05 | ×1.5 | ×.9 | ×1 | ×1 |

- **Climber**: where a zombie would bash a wall, half wall, barricade or gate (`build.js` asks `S.spec.over(z,p)` first), it arcs over the piece's thin side instead: 0.7 + h/220 s, lifted h + 10, landing on the navmesh (`world.closest`). Never over a fence, turret or fixture.
- **Spitter**: every 0.5 s it looks for a turret within 640 that it can see (`world.lineClear`, the turret's own box switched off for the ray); in range it stops, winds up 0.55 s and spits every 2.6 s. The glob is an fx glow sprite that flies 0.75 s and does 80 to the piece (host only), with a green burst. Guests draw the glob from an `spfx` message.
- **The Wrecker** (boss nights: night 5, every 5th after it, and the last night of a set length): spawned 18 s into the night at the spawn point farthest from the Core (any open spawn point if none can reach the Core, a navmesh point 1600 out if the map has none), size 1.9, speed 52, health × (18 + 12 a player), × 1.6 on the last night. Every 7 s, with a player within 210 or a piece within 108, it slams: a 0.9 s wind-up (in chase or while bashing), then an explosion, a camera shake, 240 + 30 × night to every piece within 260 and 45 to every player within 180. It bashes ×6 and hits the Core ×4. The night clock waits while it lives (`S.boss`); after the night's length + 200 s it falls back into the dark (no cache). Killed, it leaves 25 Parts and 40 Scrap at the Core (twice that on the last night) and emits `shelterBoss`. A bar at the top (`#shelter-boss`, no blur or shadow, painted by `warmHud`) shows its health.
- Every special killed puts 2 Parts in the stores. `S.spec.stats` counts spawns, kills, spits, climbs, slams, bosses and caches.
- **Co-op**: the snapshot carries `sp` (`[[id,type]]`, the boss as `[id,'boss',max,final]`) when it changes and on a full snapshot; guests apply the look to the mirrored zombies. Spit, slam and the boss toasts go as `spfx`.
- Measured (2026-12-11, `scratch/shelter/play10.js`): night 1 rolled none, night 6 rolled 2 Breakers and 3 Climbers in a run; against a box of 16 walls a Breaker did 693 to the walls in the time a normal zombie did 297; a Breaker's Core hit 50 against 25; a Climber went over a wall and stood inside 4.1 s later; a Spitter 577 from a turret hit it after 1.4 s (1107 / 1200); the Wrecker had 30× a zombie's health alone, the bar showed, the clock held, its first slam came 4.5 s in and took a wall from 1400 to 1010; killing it gave 25 Parts and 40 Scrap; programs 153 throughout, renderer peak 1.15 GB.

## Step 8: other maps (2026-12-11, first part)

Shelter can be picked on any custom map (Play → mode Shelter). A map entry with `shelter.core` keeps its own spot (Fallow). Without one, on maps with a navmesh, `shelterSite(api)` (`site.js`) picks the Core's spot once and writes `api.map.shelter = {core, ground, terminal:{position, yaw}, auto:true}`; terminal-booth's setup calls it (it runs before game-options, and builds the CORE booth from that entry) and `installShelter` calls it again (memoised). Kino and Moon (no navmesh) keep the old preview at the spawn.

- Candidates: navmesh points on rings 125 apart out to 2000 from the spawn (16 a ring, one per 60-unit cell), within 400 in height of the spawn's navmesh point and walking back to it **with the doors shut** (the engine shuts them with `setDoors` before the mods start, so the path keeps to the start area).
- Kept only when flat (floor 110 out in six directions within 22 of the spot's height), open (12 horizontal rays at 40 height, the shortest at least 110), at least 140 from any machine, wall buy or box, and 120 from the spawn.
- Score: average openness (rays capped at 600) + 0.6 × the distance to the nearest barrier point (capped 1400; −600 under 600) − 0.15 × the distance from the spawn.
- The terminal stands 200 out in the most open direction that has 280 clear, on the navmesh within 40 in height and reachable, facing the Core (`yaw = atan2(core − terminal)` in degrees); else 200 south.
- `cfg.ground` is the Core's floor height (`installShelter` read the spawn's height before, wrong for a site away from the spawn).
- **Doors cost Scrap** (`scrapDoors`, on auto sites): each bought door's interaction becomes `kind:'custom'` with `hidden` (open), `text` ("Open door · N Scrap", N = cost/50, at least 5: 1000 → 20, 750 → 15) and `use` (spends the team's Scrap, opens it through `session.openDoors` + `world.setDoors`, so the multiplayer mod's door sync carries it). Its `position` is a getter 50 past the nearest point of the door's box, so the prompt range matches the old door prompt. Electric and scripted doors are left alone. The map's own perk machines' prompts are hidden (`hidden` on the `perk` interactions present at setup; Shelter's Perk Machines are fixtures added later).
- A toast tells players the map was not built for Shelter.
- Measured (`scratch/shelter/play11.js`): Cheese Cube picked a spot 375 from the spawn on the ground floor (the spawn stands on a raised block), 17 doors converted, a 2000-point door 40 Scrap, refused with 0 Scrap, opened with 100 (60 left, zone1 opened); Nuketown picked a spot 370 from the spawn, 21 doors, 15 Scrap for a 750 door. Programs unchanged (153 / 247), renderer peak 1.1-1.3 GB.
- **Team placement** (`place.js`, 2026-12-11): on these maps the team has the first 60 s of day 1 to move the Core. It starts on the automatic spot; at the Core the prompt reads "Move the Core · it stays here in N s" (F). The carrier gets a ghost of the Core (gem, band and a ground ring of the night ring's radius, green or red) where the camera points, snapped to the navmesh, and the prompt says why a spot fails; F sets it down. A spot must pass `siteTools().judge` (walks back to the spawn with the doors shut, a floor ring 110 out within 22 units, 110 open in every direction, 140 from a machine), stand 160 from the CORE terminal (the booth stays where `shelterSite` put it: booths never move) and be no nearer the zombies' windows than 600, or than the automatic spot if that is nearer (so it always passes; Cheese Cube's is 63 from one). The window closes after 60 s, at the first piece built, or at dusk; building is refused while someone carries the Core. Moving it sets `corePos` (shared by every module) and `S.ground` (now live: gather.js and build.js read `ctx.ground`), recentres build.js's radius ring (`recenter()`) and drops zombies' old ring targets. Co-op: a guest's set-down is op `place`, and the snapshot carries `cp: [x, ground, z, open]`. Gathering spots stay where they were picked round the first spot. The ghost's materials are in `host.warmObjects` (no program compiles at the pick-up: 153 before and after). Tested on Cheese Cube (`scratch/shelter/play12.js`: 303 grid points, 10 pass; set down 115 away; prompt, ring and window close; `look12.js` for the ghost; renderer 1.25 GB lite, 2.2 GB real).
- **Kino and Moon (2026-12-12)**: both maps now carry the custom maps' world interface (core.md, Engine and maps), so the automatic site, Scrap doors, team placement and piles run there unchanged. Kino: the Core picked -39,132,1014 by the lobby spawn, 10 Scrap doors, 4 machines hidden. Moon: `shelterSite` calls `world.stayAt(map.shelter?.home ?? 'receiving')`, so the game starts in Receiving Bay at round 1 with the teleporters off (`lockArea`) and restarts there; the station has air and gravity from the start (Moon's `state.power` on, the session's power flag off, so the machines still need the switch; the lunar surface still needs the P.E.S.); 13 Scrap doors (Moon's own trigger boxes), 8 machines hidden. Bought doors set their `flag` too (`session.flags`).
- **Piles on these maps** (`gather.js autoSpots`, 2026-12-12): up to 28, 220 apart and 250 from the Core; the first 10 found that walk to the Core with every door shut go first (the team starts with no Scrap), the rest anywhere. A spot must be inside a play zone (`world.playableAt`, Kino and Moon: not the zombies' spaces outside) or, on custom maps, inside the box the spawn, doors, machines, wall buys and windows span (+500 / +250 up). `floorAt` casts from the spot's own height (it cast from the Core's floor before, which dropped Cheese Cube's upper-floor piles to the ground and put 10 of Moon's outside the zones). Measured: Kino 28 piles, 9 reachable at the start; Moon 28 / 6; Cheese Cube (a tower, floors up to 4,700) 17-21 / 2-3.
- Moon's first arrival in Receiving Bay compiles about 12 shader programs in plain Moon too (a real teleporter trip): a Moon warm-up gap, not Shelter's.
- Still to do in step 8: the map's own boss (the Wrecker stands in).

## Fallow Crossing (`fallow`)

Original map. Until 2026-12-11 it was a box blockout from `.tools/make-shelter-map.py` (742 boxes, about 560 KB; the script still writes that version). A crossroads hamlet: the Core housing in the middle of a paved 40 m square (`shelter.core` at 49 units), the market hall (NE), the gas station (NW), two houses and a shed (SW), the depot and the FALLOW water tower (SE), wrecked cars, poles and a scrap barricade ring at 62 m with player-only gaps, fields and trees beyond. Scale 39.37, `exposure` 0.72, fog 0.00006.

Step 3, the art pass (2026-12-11, commit `8a8ef545`): Fallow Crossing is built by `.tools/build_fallow_map.py`, a headless Blender script (`blender -b -P .tools/build_fallow_map.py`, under the 8G memory scope; about 9 s, plus about 8 s for the Cycles card; `--no-thumb`, `--thumb-only`, `--samples N`, `--cam x,y,z x,y,z`). It writes `fallow.glb` directly from its own geometry helpers, merged per material in 40 m cells so the static batches stay small (8.95 MB, 3.1 MB gzipped; 366 meshes, 136k triangles, 25 images). The textures are original procedural ones from `.tools/fallow_textures.py` (numpy, embedded, 512-1024 px); vertex colours tint them. Collision is a separate set of 375 boxes in `COL_world`: when a `COL_` mesh exists, only those boxes make collision and the navmesh. Barricade gaps are player-only `CLIP_gaps`. Each collision quad is wound to face out of its box (`col_mesh`): the face table `HEX_F` winds inwards, and until 2026-12-11 (map `?v=4`) that made the ground's top a ceiling to Recast, so the navmesh held only 591 polygons on box undersides up at roof height, `world.closest` found nothing in the town, no spawn point reached the Core and specials could not path (8,834 polygons since). The script prints `CHECK piles/markers in collision`, which must say none, because `gather.js`'s `floorAt` would put a pile on a box roof. It also writes `piles.json` (30 spots; wrecks by the barricade, crates near buildings). The square (±20 m) must stay flat and free of props, since it is the build ground. After a rebuild: bump `fallow.glb?v=` in `maps.json`, then run `node .tools/map-lite.mjs fallow --force` and `node .tools/build-gz.mjs`. Known limits: the barricade is blocky up close, buildings have no interior ceilings (the market's roof underside is dark from inside), the fields are flat. warm-check after it: ready in 22.5 s, renderer 1.3 GB at ready (1.93 GB peak while loading), 153 programs.

The props pass (2026-12-11, user: "make sure it has proper textures and props, use blender if need be"): the box crates, barrels, tyres and cars were replaced by a prop kit modelled in Blender, `.tools/fallow_props.py` (bmesh, lathes, bevel/subsurf/boolean modifiers, evaluated once into triangle lists with angle-based normals and atlas UVs; Blender (x, y, z) = game (x, z, -y)). Kits: `crate`/`crate2` (slatted), `carton`, `drum`, `tyre` (400 triangles, the gas station stack) and `tyrelo` (120, every barricade and junk-heap stack: 447 copies), `car`/`carwreck`, `dumpster`, `cone`, `hydrant`, `sandbag`, `bale` (round) / `balesq`, `bag0`/`bag1`, `ac`, `propane`, `transformer`, `sign_<kind>` (town, stop, yield, speed; plates face game +z), `tarp0-2` (tinted canvas), `rubble0-1`, `wire`, `cans`. Their textures are two original 1024 px atlases from `.tools/fallow_kit_tex.py` (`kit`: wood, burlap, straw, cardboard, rubber, paper, plastic, concrete, canvas; `kitm`: paint, drums, steel, rims, grille, tread plate, labels, signs), which also adds `dirt`, `gravel` and `tiles` ground textures and a grass normal map. Import `fallow_textures` first (it imports `fallow_kit_tex` at its end; the other order is circular); both need Blender's Python (numpy). In the build script, `place(kit, xf, tint, s, shade)` drops a copy into the buckets and `prop(name, x, z, yaw, y, tint_c, s, col=(w,h,d))` adds a collision box too; crate/barrel/tyre/car keep their old call sites. New dressing: signs at every road into the square, hydrants, cones, four 4-layer sandbag nests, a propane cage, AC units, pole transformers, tarps, rubble, barbed wire along the barricade gaps, cartons in the depot and shop, a gravel lot, lawns, tiled floors in the market and gas shop, square bales outside the wall, and the inside of the gable roofs. The grass tufts skip building interiors (`ROOMS`). The build prints `KIT placed (copies, triangles)`. Result (`?v=5`): 17.65 MB GLB, 396 meshes, 266,575 triangles (was 8.95 MB, 136k), 35 images, 431 collision boxes, about 30 s to build. On the REAL textures the renderer peaks at about 2.1 GB while loading (2.06 GB before) and at 1.07 GB on the light copy's plays; play3 and play4 passed unchanged.

The surroundings (2026-12-11, `?v=6`): past the 110 m ground square the land is a heightfield (`far_h`): flat at the edge, rising from about 120 m to low rolling hills 10-40 m high by 300-700 m (the camera's far plane is 762 m), stubble gold with green patches, paler on the tops. Geometry beyond 125 m goes into 250 m bucket cells, not 40 m ones. The windbreak trees stand on it (`tree(..., y0=)`). Four ploughed fields lie in the corners outside the wall (`FIELDS`; ridged furrows 0.9 m apart; trees and bales keep out with `in_field`). Zombies come in along the roads and through the field gaps, so the corners are free, and none of this has collision: the collision ground stays a flat box. Inside the wall, about two thirds of the I-beam posts are propped by raking timber braces with foot blocks (`BRACES`, 87, no collision), and short stretches of two-course sandbags sit at its foot (`BAGRUNS`, 138 bags, one collision box each stretch); both skip the piles' and spawns' clear zones. The `rust` texture has a normal map now. 287k triangles, 19.0 MB, 444 collision boxes; play3 and play4 pass, with the renderer peaking at about 2.08 GB on the real model and 1.05 GB on the light copy.

The interiors (2026-12-12, `?v=7`; user: "is the map done?"): renders from inside (`scratch/fallow/view.py`, a Cycles view of the built scene, not committed) showed three windbreak trees growing inside the gas station shop, because trees and hay bales were placed by radius (72-104 m) and the wall is a square: on the diagonals that radius is inside the town. Both now also need `max(|x|, |z|) > 66`. The two houses and the shop were bare rooms, so the kit gained furniture (front = local +x, so game yaw 0 faces +x): `table`, `chair`, `sofa`, `bed`, `counter` (kitchen run with a sink), `fridge`, `stove`, `bookcase` (random books), `wardrobe`, `tv` (a CRT on a stand), `rug` (place at `y=.03`, the floor height, or the floor hides it), `gondola` (a two-sided shop shelf with tins and boxes, gaps where it was looted), `cooler` (a drinks cooler with its glass smashed out: the map's `glass` is opaque, so bottles behind glass would never show) and `rack` (magazines). House A: a living room west of the partition (sofa, rug, TV, bookcase) and a kitchen east (counter under the south window, fridge, stove, table and two chairs); house B: a bed and wardrobe at the back, a sofa, rug and TV, a bookcase and a table by the side door (the three old box stand-ins are gone); the shop: two gondolas, the cooler (replacing a white box), a rack and tins on the counter. Big pieces have collision boxes; all of it keeps 3 m clear of the piles. 304k triangles, 19.7 MB, 460 collision boxes; play3 and play4 pass unchanged (renderer peaks 1.06 and 1.04 GB on the light copy, no browsers left). Still bare: the shed and the depot's office corner.

## Testing

- `MAP=fallow QS='opts=M%3Ds' ~/.local/bin/lowpri node .tools/warm-check.mjs`: ready in about 23 s, renderer about 1.3 GB, 145 programs.
- `MAP=fallow PLAY=scratch/shelter/play.js` (or `play2.js`) with `.tools/map-test.mjs` and `QS='opts=M%3Ds'` plays a match (the phone profile: the desktop one passed the 3 GB watchdog while loading). Renderer about 1.24 GB steady, 1.9 GB peak while loading.
- Measured (2026-12-10): night 1 = 13 zombies at speed 71-81, reaching the Core about 40 s in; an undefended Core falls about 70 s into night 1.
- `scratch/shelter/play8.js` checks player tiers (each line's levels and perks, the two-line cap, night and turret kills, the shield wave, pile markers).
- `scratch/shelter/play11.js` checks the automatic site on a map without one (`MAP=cheese-cube QS='opts=M%3Ds'`): the chosen spot, the CORE booth, Scrap doors (prompt, refusal, open).
- `scratch/shelter/play10.js` checks specials and the Wrecker (the roll, Breaker against walls and the Core, a Climber over a wall, a Spitter against a turret, the boss's spawn, bar, held clock, slam and cache, the guest look).
- `scratch/shelter/play9.js` checks co-op sync with a fake `kino.coop` (host ops, snapshots, guest apply with pending ops, temporary pieces, the end).
- `scratch/shelter/play7.js` checks defences and services (tabs and locks, gate, the three turrets, spikes, power and Fuel, fence, MEDIC, RADIO, head slots).
- `scratch/shelter/play6.js` checks fixtures (tier limits, mount buy and ammo, perk drink and retune, box rolls and the teddy lock, Pack-a-Punch, offline and repair, the build bar); `play6b.js` lists programs added by placing and using them.
- `scratch/shelter/play5.js` checks tiers (projects, refusals, night pause), grades, Core repair and the SHELTER app.
- `scratch/shelter/play4.js` checks building (placing and refusals, recycle, collision, a night against a walled Core, repair, Ammo Crate).
- `scratch/shelter/play3.js` checks gathering (melee and use, full pack, delivery, a forced day-kill drop, the dawn refill); `look2.js` grabs a frame of each pile kind. Renderer peak about 1.1 GB.
- Frame grabs at night came out black from a rAF grab: grab in a `queueMicrotask` from a `kino.mods.on('update')` handler.

## Known gaps (step 1)

- Co-op: the Core's HP and the day clock are not synced between players yet (step 7).
- The dawn heal and Max Ammo are placeholders.
- The map's box, Pack-a-Punch and wall buys stay off; guns come from the fixtures (step 5). No kit picker yet: the kit is the Mystery Box list.
- Materials, piles and dropped packs are per player until co-op sync (step 7); a teammate can't pick up your dropped pack.
- Day walkers don't guard the big piles yet.
- Pieces are per player until co-op sync (step 7). No doors or stairs yet; floors only matter on uneven ground.
