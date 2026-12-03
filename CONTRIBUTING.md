# Bedrock Dash: design and technical notes

Source file headers cite the sections below (`CONTRIBUTING.md "6. Rules"`).

## 1. Overview

A grid digging game in the browser: TypeScript, Vite, three.js, nipplejs. One cell is one world unit. The game logic is a pure tick-based cellular simulation; the view draws it as a one-block-deep voxel diorama (2.5D) followed by a scrolling camera.

## 2. Setup

```bash
npm install
npm run dev        # port 5211, /bedrock-dash/
npm run typecheck
npm run check      # headless asserts (scripts/check.ts)
npm run build
npm run preview    # then: python scripts/smoke.py   (Playwright, software GL)
```

Node 22.18+ runs `scripts/check.ts` natively; `scripts/ts-resolve.mjs` lets it load the extensionless `src/` imports. Because of Node's type stripping, code under `src/core` and `src/world` must avoid `enum` and constructor parameter properties.

## 3. Architecture

```text
src/
  core/    game (rules), difficulty, palette, save, random      — pure, no DOM / three.js
  core/    replay (input traces: encode, decode, pack)
  world/   caves (tiles, generator, names, ASCII parser), levels (authored caves, caveFor, daily, rush),
           solver (a bot that proves caves finishable)               — pure
  render/  view, characters (voxel rigs), models (boulders, gems, Help props),
           paint (procedural textures), preview (Help turntables), emblem (splash), tier
  fx/      audio (WebAudio synth + tune), effects (sparks, halos, motes, voxel debris)
  ui/      hud, menu, editor (cave editor and share codes)
  player/  input (keyboard, nipplejs joypad, gamepads)
  main.ts  composition root
```

`render/` reads game state and never writes it. `core/game.ts` imports `caveFor` from `world/levels.ts`, which imports the solver, which imports `Game`: a module cycle that is safe because none of them runs anything at import time. Structure, tiering, effects, menus, input and audio follow the sibling projects Mayhem Miner and Thrust Force; the rules, generator, cast, textures, look and UI theme are Bedrock Dash's own.

## 4. Tiles

One byte per cell (`world/caves.ts` `T`): space, dirt, brick, steel, boulder, gem, magic wall, amoeba, exit, hunter, gem bug, player, explosion, gem explosion, inbox, bomb, burning bomb, key, door, slime, two conveyors and the growing wall. `SOLID` lists the walls a digger can't pass (doors don't count: they unlock). `Game.aux` carries per-cell state that travels with the object: a creature's direction (0 up, 1 right, 2 down, 3 left), a boulder or gem's fall bit (bit 0), look variant (bits 2–4) and cells fallen so far (bits 5–7, capped at 7, reported with the landing so the view can scale the impact), or an explosion / inbox stage.

## 5. Generation and difficulty

`difficulty(n)` gives every knob for cave n. Bands of five caves (`BAND`), progress `t = (band + 0.25·within) / 9.25`, saturating at cave 50. The fill odds, wall runs, creature counts, quota share and clock all follow `t`. Mechanics debut one at a time (`MECHANICS`), each guaranteed in its debut cave: hunters in cave 2, gem bugs 3, amoeba 4, magic walls 6, bombs 8, keys and locked vaults 11, conveyors 13, slime 16, growing walls 19, floods 22. Every fifth cave is a 20 × 12 intermission.

Caves 1–6 are authored (`world/levels.ts` `AUTHORED`, ASCII in `parseCave`'s legend), each with a quota, clock and a tip for the intro card: dig and collect; fireflies circling brick; pushing boulders, with an optional gem bug to crush; boxing in the amoeba; a bonus intermission; a magic wall. From cave 7 on, `caveFor(n)` takes generator attempts until the solver finishes one.

The generator (`generateAttempt(n, attempt)`), seeded by `n * 7919 + 1337 + attempt * 104729`:

1. A steel border, then a random fill of dirt, boulders, gems and space.
2. Brick runs, then creature tunnels (a run of space with the creature in it). Gem bug tunnels get boulders lined up above them.
3. An amoeba pocket and a magic wall when the odds allow; then bomb pickups, a brick vault of gems with one door and its key elsewhere, a conveyor loaded with rocks, a slime shelf with rocks on it and space below, growing walls in pockets of space, and the flood (`floodAt` a third of the way into the clock, `floodEvery` so it would reach three quarters of the way up two thirds of the way in).
4. The inbox on the left quarter, the exit on the right quarter, a dirt apron round the inbox (and no boulder directly above it), and no creature or amoeba within `START_SAFE` cells.
5. A flood fill from the inbox through anything but steel, brick and magic wall. An unreachable exit gets a dirt tunnel carved to it. The quota is the band's share of the reachable gems, and a cave with fewer than quota + 3 reachable gems is reseeded.

The flood fill treats boulders as passable (they can be pushed or dropped), so it only proves reachability in principle. **The solver** (`world/solver.ts`) then plays the attempt with the real rules and seed: each tick it searches breadth-first from the digger to the nearest gem (the open exit once the quota is met) through safe cells (not under a falling rock or one about to drop, not within two cells of a creature, never stepping down from under a resting rock) and takes the first step, pushing boulders where there's room, picking up bombs and keys (it goes for a key when no gem is reachable), and keeping clear of burning bombs and a row above the flood. If it finishes, the cave is used and `solved` records its time, which floors the clock (`SOLVE_MARGIN` × on Hard). If it falls short but collected at least `MIN_NEED` gems, the quota is trimmed to what it managed and re-proven; otherwise the next attempt is tried. About half of first attempts are rejected; across caves 7–200 the bot never needed more than about half the clock. The checks assert every cave 1–200 is finished by the solver.

## 6. Rules

`Game.tick` runs at 8 Hz (`TICK`) of game time; `Game.pace` scales game time against real time (touch play uses `TOUCH_PACE` = 0.75 in main.ts, so 6 cells a second; rocks, creatures and the clock slow with it, so a cave allows the same moves), scanning cells top row first, left to right. A cell moved into is marked scanned so nothing moves twice.

- **Boulder / gem:** falls into space (and is then falling). A falling one landing on the digger or a creature explodes it. Onto an awake magic wall it drops through converted (boulder ⇄ gem) if the cell below is clear, else vanishes. The wall wakes on first contact, stays active `magicTime` seconds, then is dead. Otherwise it lands (thud / clink). Resting or falling on a round object (boulder, gem, brick), it rolls left, then right, if both the side cell and the one below it are clear.
- **Hunter:** explodes (into space) next to the digger or amoeba. Otherwise it turns left if that's open, else goes ahead, else turns right in place. **Gem bug:** the mirror image, and it explodes into gems.
- **Amoeba:** grows into adjacent dirt or space at `AMOEBA_SLOW` odds per cell per tick, `AMOEBA_FAST` after `amoebaSlow` seconds. With no room to grow it all turns to gems; at `AMOEBA_MAX` cells it all turns to boulders.
- **Explosion:** 3 × 3; steel and the exit survive. It lasts `BOOM_TICKS`, then becomes space or gems. Catching the digger, or the inbox before it hatches (which would otherwise leave a cave with no digger and a stopped clock), costs a life.
- **Digger:** one direction per tick (the most recent key wins). It moves into space or dirt, collects gems, and pushes a resting boulder sideways into space with odds 1 / `PUSH_ODDS` per tick. With snap held it digs or grabs the neighbouring cell without moving. Into the open exit completes the cave. The clock runs out → it explodes.
- **Score:** `gemValue` per gem up to the quota, `bonusValue` after. The clock pays `TIME_POINTS` per second at the exit. Extra life every 500. Intermissions: death is free and moves on; finishing earns a life.
- **Bombs:** a pickup adds one to `bombs`; an `Input.bomb` pulse arms one in the digger's cell, and it's left burning (`LIT`) in the cell the digger next steps out of. It goes off after `BOMB_FUSE` ticks: a 3 × 3 blast like any other (brick included).
- **Keys and doors:** a key sets `hasKey`; a door is a wall until the digger walks into it with a key.
- **Slime:** a rock resting on it seeps through to the space beneath at `SLIME_ODDS` per tick. **Conveyors:** a rock resting on one moves along it each tick while there's space. **Growing wall:** grows into space beside it at `GROW_ODDS` per tick per side.
- **Flood:** from `floodAt` the water line (`floodRow`) rises a row every `floodEvery` seconds; a digger at or below it drowns (an explosion).
- **Modes** (`Mode`): classic; single (one cave: daily, editor and shared caves, replays; finishing ends the run); rush (`RUSH_SECONDS`, no exit, the score is the gems; the bell ends it without an explosion).
- **Traces and rewind:** every play tick's input is recorded (`Game.trace`, `core/replay.ts`). With the cave and `attemptDeaths` (which seeds the randomness) a trace replays the attempt exactly; the checks prove it by replaying a solver run. On Easy the first death in a cave rewinds `REWIND_SECONDS`: the cave reloads with the attempt's seed and score and the trace minus those seconds re-runs silently.
- **Difficulty** (`SKILLS`, `Game` option `skill`): Easy asks for 75% of the quota, gives 1.3× the clock and five lives; Normal is as built; Hard gives 0.75× the clock, never under `SOLVE_MARGIN` × the solver's time. `Game.need` is the quota after the setting.
- **Result:** on completion `Game.result` holds the cave's points (earned there, with the time bonus) and stars: one for clearing, one for at least `STAR_TIME` of the clock left, one for `STAR_GEMS` gems over the quota.

## 7. Rendering

- **View:** one `InstancedMesh` per look. Steel, brick, magic wall and the four dirt variants are re-laid only when the game ticks or reloads (a restart resets the tick count, so the cell array's identity is checked too); the frame loop allocates nothing. Boulders, gems, glow halos, amoeba and explosions are posed every frame, interpolated by `game.alpha` and each cell's `dx / dy`.
- **Boulders and gems:** boulders are seeded voxel spheres (four variants); their roll angle derives from x, so they spin as they move with no extra state. Gems are flat-shaded cuts (brilliant and octahedron) with HDR colour (`toneMapped: false`), a per-instance flicker and glint, and an additive halo; bloom does the rest.
- **Camera:** shows about 12.5 rows on landscape and 11 columns on portrait, never more than the whole cave. It eases after the digger, clamped to the cave, from slightly above so the block tops show. It zooms out to the whole cave while the inbox flashes (a look before you play) and while an overview is held (`View.overview`), and swings to the exit for `EXIT_SHOW_MS` when it opens (main.ts holds the run meanwhile; the camera runs on real time so it can move). Rock landings shake it in proportion to the drop (`SHAKE_PER_DROP`, gems half), explosions more (`SHAKE_BLAST`).
- **Earth:** dirt darkens with distance from the nearest tunnel (`depthField`, down to `DEEP_DIM` at `DEEP` cells), and every dirt face that opens onto a tunnel gets a thin broken-soil lip (one instanced strip of sparse, half-height voxels across the front half of the face, turned to each side; no mirroring, since instanced meshes can't flip face winding). It is kept slight on purpose, so the digger stays clearly visible in narrow tunnels. Digging crumbles the cell into a few small voxel chunks (`Effects.debris`); landings throw grit and dust; explosions throw chunks of dirt, rock and fire (or gems).
- **New tiles:** door, slime (translucent, glowing), conveyors (their texture scrolls the way they run) and growing walls are still layers; bombs (a voxel bomb; burning ones swell faster as the fuse runs down, with a flickering spark), keys (a spinning gold voxel key) are posed per frame. Brick within two cells of a blast is drawn cracked. The flood is a translucent block up to the water line.
- **Readability:** a red voxel "!" blinks over the digger while a rock is falling onto it (`View.doomed`; main.ts beeps once); creatures within `ALARM_CELLS` of the digger, or with a rock falling on them, flinch and flap faster.
- **Atmosphere:** the lantern light flickers; hunters shed rising embers and gem bugs a twinkle of their gem colour (`TRAIL_EVERY`); amoeba cells bubble; `GLOW_WORMS` glowing threads dot the back wall; light shafts rise from the open exit; the back wall slides against the camera (`PARALLAX`) so it reads as further away. From cave 13 the palette darkens and enriches the earth band by band, and the deepest bands (from cave 31) mostly get glowworm walls and spores.
- **Characters:** `voxelFaces` emits only air-facing faces, each voxel brightness-jittered. Parts hang from joints, and poses ease by dt. Cobble (hooded leather cap with ear flaps, brass goggles, quilted teal coat, chunky boots, big mitts, pickaxe and lantern; about 18 voxels tall, drawn at `DIGGER_SCALE`) is deliberately unlike the sibling projects' overalled heroes. Poses: idle, tap (kept waiting), walk (a waddle), climb (pick swings overhead), push (a crouched heave; the view also turns Cobble side-on, leans it into the boulder's cell, makes the boulder quiver and kicks up boot dust) and snap. On every gem (`Game.gotAt`) Cobble hops with mitts and pick thrown up and grins for `GRIN` seconds. Creatures (`CREATURES`, first cave in brackets): hunters firefly (2), hornet (11), scorpion (21), cave spider (31), centipede (41); gem bugs butterfly (3), jewel beetle (13), ladybird (16), luna moth (23), dragonfly (33). `creatureFor(kind, n)` picks one species per kind per cave, newest first and rotating with n, so each newcomer is met soon after its debut; the cave paints it in its own seeded colour. Creatures are one cell long (the centipede has four segments to fit).
- **Textures** (`paint.ts`): 16 × 16 nearest-filtered canvases per cave: dirt in ten styles (`DIRT_STYLES`: loam, pebbly, clay, gravel, rooty, sandy, mossy, crystalline, shale, cracked), with two of the four variants in the theme's style and two in seeded second and third styles; brick in three bonds (`BRICK_STYLES`: running, ashlar, cobbles); steel in three plates (`STEEL_STYLES`: riveted, tread, banded) sharing one bevelled rim; rune-grooved magic wall with a glow map; amoeba. The back wall's rock and feature painters come from Mayhem Miner.
- **Palette** (`palette.ts`): twelve base themes from the 8-bit home-computer palette, each with a dirt, brick and steel style; from cave 13 on, hue and lightness are shifted and the three styles re-picked per cave.

## 8. UI, menus and progress (input, audio)

- **Splash:** a dirt field of pixel tiles, the emblem, the raster-striped title, and a ten-gem loader lit by the real boot steps. The emblem is pixel-art SVG until the JS runs, then `render/emblem.ts` replaces it with a small voxel turntable built from the game's models: a boulder teetering (and every five seconds rolling off and back) on a voxel dirt seam, dust falling, and a spinning, glowing gem with sparkles. It keeps the SVG without WebGL, draws one still frame under reduced motion, and doesn't render during play. Once ready, the splash becomes the main menu over a live attract cave, dimmed by a scrim so the menu stays the focus. Every surface is a bevelled tile (light top-left, dark bottom-right), the same bevel the in-game tiles are painted with.
- **Touch layout** (`pointer: coarse` in styles.css): nothing covers the cave. Portrait: a strip below the cave holds the joypad zone on the left (ending before the buttons), grab bottom-right, bomb to its left with `--gap` between, and map and pause in the strip above grab. Landscape: the joypad zone fills the left gutter; the right gutter has grab (1.2 × `--btn`) at the bottom, bomb above it, map and pause at the top, each centred. The bomb button (at least 56 px) only shows while a bomb is carried, with the count as a badge, and pulses while armed (ui/hud.ts).
- **Type:** Russo One (`--display`) for the title, dialog and intro headings; Barlow (`--text`) for buttons and reading text; Barlow Semi Condensed (`--cond`) for the HUD and small labels, with tabular figures so counters don't jitter. All three are Google Fonts loaded in index.html.
- **HUD:** a one-line strip across the top, after the original: gems needed (gems collected in gem rush), gem value, collected, time, score, best, lives, bombs carried (and armed) and the key. The screen flashes once when the exit opens; a collected gem flies up to the counter (`flyGem`). A death freezes for `DEATH_MS` with a flash before the blast plays out.
- **Save:** `bd-save` in localStorage `{ best, reached, seenHelp, skill, caves }`, merged over defaults (older saves load fine). `caves` maps a cave index to its best `{ points, stars }`; Cave select shows them. `daily` holds today's daily-cave best (reset by a new day), `rushBest` the gem rush record. Each cave's best run is saved under `bd-replays` with `REPLAY_VERSION`: bump it whenever the rules or generator change, or old replays will desync. Keep it backward-compatible. Mute is `bd-muted`.
- **Menu:** Play shared cave (for a `#cave=` link), Continue, New game, Daily cave (`dailyCave(dayNumber())`, played at Normal), Gem rush (a fresh `rushCave`), Cave select (stars, best, and ▶ to watch the best run; names come from `caveName`, so listing never generates or solves caves), Cave editor, Difficulty (cycles Easy / Normal / Hard), How to play, Sound.
- **Attract mode:** behind the menu each `ATTRACT` cave plays the solver's own run (its trace), silently, with full effects.
- **Editor** (`ui/editor.ts`): palette, drag-to-paint grid (letterboxed; pointer maths maps through the drawn area), quota and clock, Test play, Check (the solver), Share (copies a `#cave=` link), Clear. Share codes are `1.need.time.` plus the cells packed like traces; decoding validates size, border and one start and exit. The cave is kept in `bd-editor`. The intro card adds the authored caves' tips; a cleared cave shows its stars.
- **Input:** keys by `KeyboardEvent.code`; a four-way nipplejs joypad (dominant axis past a dead zone) plus a hold-to-grab button; gamepads. A tap shorter than a tick still moves once (`TAP_MS`, consumed by the next tick). Touch runs the game at `TOUCH_PACE`, since a joypad steers less precisely than keys, and the joypad's logic lives in `player/joy.ts` (pure, checked). The nipplejs stick is dynamic: its centre is wherever the thumb lands in a generous zone (a fixed centre read an off-centre touch as an instant push). It engages past `ENGAGE` and lets go below `RELEASE`, keeps its direction until the other axis leads by `TURN` (about ±15° around each diagonal, so a wobbling thumb doesn't throw in stray steps), turns a flick into exactly one step however short the touch, walks when still held at the next tick (counted in ticks, so walking has no stumble), turns at once while walking, and drops a turn made in the last `LIFT_MS` before the thumb lifts (the thumb rolling off). A fresh press while the digger stands still calls `Game.hurry()`, which runs the next tick at once: the first step starts the moment you press instead of up to a tick later. On screen the digger completes each step by mid-tick (`DIGGER_SLIDE` in view.ts), so letting go when it arrives stops it there. Overview: Tab held, pad Y held, or the touch ▦ button toggled (`overview()`). Bombs: E or X, pad X, or the touch ✹ button (a one-tick pulse; pad A alone is grab).
- **Audio:** a WebAudio synth, one sound per game event, and an original 8-bar E-minor tune with an oom-pah bass. Its tempo rises as the clock falls below 30%; the last ten seconds tick.

## 9. Frame loop and idle

`main.ts` frame(): the render rate is capped on phones and tablets (the tier's `maxFps`, 60; the menu's attract cave at `MENU_FPS`, 30). When nothing simulates (a paused run; on the menu a sheet or the editor open, reduced motion, or on touch devices `MENU_NAP` seconds without input) the loop runs `SETTLE` seconds of real time more, then stops requesting frames, sets `body.idle` (the splash's voxel emblem stops drawing too) and suspends the AudioContext (`suspendAudio`). Any key, pointer, wheel or resize event, a tab becoming visible, or a gamepad press (polled every 120 ms while asleep, since pads fire no events) calls `wake()`. After the sibling thrust-force project.

## 10. Quality tiers

`render/tier.ts` (shared with the sibling projects): high, mobile-high, mid and low trade DPR, MSAA, bloom, shadows, GTAO and particles. The Governor steps quality down at runtime on sustained slow frames: AO, then resolution, then bloom, then shadows. Force a tier with `?tier=`.

## 11. Checks and tooling

- `npm run check` (`scripts/check.ts`): cave invariants for caves 1–200 (six authored, the rest generated), every one finished by the solver, and mechanic debuts; the difficulty curve; rules on small ASCII labs (`parseCave`) covering the inbox (hatching, and being blown up), falling, crushing, rolling, digging, pushing, snap (and the pickup time the view's cheer reads), hunters, gem bugs, the quota and exit, amoeba, magic wall, timeout, game over, intermissions and extra lives, pace, landing strength, difficulty settings and stars, bombs, keys and doors, slime, conveyors, growing walls, the flood, trace packing and exact replay of a solver run, Easy's rewind, gem rush and single-cave mode; the later mechanics' debuts; voxel face culling; the creature roster (unique ids, every species builds, none early, each met within ten caves of its debut); GPU tiers and the governor. New rules or generator changes get an assert here.
- `python scripts/smoke.py` against `npm run preview`: boots desktop, portrait and landscape phones, starts a run, moves, presses the touch grab button, and pauses.
- `npm run format`: Prettier.
