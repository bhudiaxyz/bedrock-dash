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
  world/   caves (tiles, generator, names, ASCII parser)         — pure
  render/  view, characters (voxel rigs), models (boulders, gems, Help props),
           paint (procedural textures), preview (Help turntables), emblem (splash), tier
  fx/      audio (WebAudio synth + tune), effects (sparks, halos, motes)
  ui/      hud, menu
  player/  input (keyboard, nipplejs joypad, gamepads)
  main.ts  composition root
```

`render/` reads game state and never writes it. Structure, tiering, effects, menus, input and audio follow the sibling projects Mayhem Miner and Thrust Force; the rules, generator, cast, textures, look and UI theme are Bedrock Dash's own.

## 4. Tiles

One byte per cell (`world/caves.ts` `T`): space, dirt, brick, steel, boulder, gem, magic wall, amoeba, exit, hunter, gem bug, player, explosion, gem explosion, inbox. `Game.aux` carries per-cell state that travels with the object: a creature's direction (0 up, 1 right, 2 down, 3 left), a boulder or gem's fall bit (bit 0) and look variant (bits 2–4), or an explosion / inbox stage.

## 5. Generation and difficulty

`difficulty(n)` gives every knob for cave n. Bands of five caves (`BAND`), progress `t = (band + 0.25·within) / 9.25`, saturating at cave 50. The fill odds, wall runs, creature counts, quota share and clock all follow `t`. Mechanics debut one at a time (`MECHANICS`): hunters in cave 2, gem bugs in cave 3, amoeba in cave 4 and magic walls in cave 6, each guaranteed in its debut cave. Every fifth cave is a 20 × 12 intermission.

The generator (`generate(n)`), seeded by `n * 7919 + 1337 + attempt * 104729`:

1. A steel border, then a random fill of dirt, boulders, gems and space.
2. Brick runs, then creature tunnels (a run of space with the creature in it). Gem bug tunnels get boulders lined up above them.
3. An amoeba pocket and a magic wall when the odds allow.
4. The inbox on the left quarter, the exit on the right quarter, a dirt apron round the inbox (and no boulder directly above it), and no creature or amoeba within `START_SAFE` cells.
5. A flood fill from the inbox through anything but steel, brick and magic wall. An unreachable exit gets a dirt tunnel carved to it. The quota is the band's share of the reachable gems, and a cave with fewer than quota + 3 reachable gems is reseeded.

The flood fill treats boulders as passable (they can be pushed or dropped), so a cave is fair by construction rather than proven solvable. The checks assert the invariants above for caves 1–200.

## 6. Rules

`Game.tick` runs at 8 Hz (`TICK`) of game time; `Game.pace` scales game time against real time (touch play uses `TOUCH_PACE` = 0.75 in main.ts, so 6 cells a second; rocks, creatures and the clock slow with it, so a cave allows the same moves), scanning cells top row first, left to right. A cell moved into is marked scanned so nothing moves twice.

- **Boulder / gem:** falls into space (and is then falling). A falling one landing on the digger or a creature explodes it. Onto an awake magic wall it drops through converted (boulder ⇄ gem) if the cell below is clear, else vanishes. The wall wakes on first contact, stays active `magicTime` seconds, then is dead. Otherwise it lands (thud / clink). Resting or falling on a round object (boulder, gem, brick), it rolls left, then right, if both the side cell and the one below it are clear.
- **Hunter:** explodes (into space) next to the digger or amoeba. Otherwise it turns left if that's open, else goes ahead, else turns right in place. **Gem bug:** the mirror image, and it explodes into gems.
- **Amoeba:** grows into adjacent dirt or space at `AMOEBA_SLOW` odds per cell per tick, `AMOEBA_FAST` after `amoebaSlow` seconds. With no room to grow it all turns to gems; at `AMOEBA_MAX` cells it all turns to boulders.
- **Explosion:** 3 × 3; steel and the exit survive. It lasts `BOOM_TICKS`, then becomes space or gems. Catching the digger, or the inbox before it hatches (which would otherwise leave a cave with no digger and a stopped clock), costs a life.
- **Digger:** one direction per tick (the most recent key wins). It moves into space or dirt, collects gems, and pushes a resting boulder sideways into space with odds 1 / `PUSH_ODDS` per tick. With snap held it digs or grabs the neighbouring cell without moving. Into the open exit completes the cave. The clock runs out → it explodes.
- **Score:** `gemValue` per gem up to the quota, `bonusValue` after. The clock pays `TIME_POINTS` per second at the exit. Extra life every 500. Intermissions: death is free and moves on; finishing earns a life.

## 7. Rendering

- **View:** one `InstancedMesh` per look. Steel, brick, magic wall and the four dirt variants are re-laid only when the game ticks or reloads (a restart resets the tick count, so the cell array's identity is checked too); the frame loop allocates nothing. Boulders, gems, glow halos, amoeba and explosions are posed every frame, interpolated by `game.alpha` and each cell's `dx / dy`.
- **Boulders and gems:** boulders are seeded voxel spheres (four variants); their roll angle derives from x, so they spin as they move with no extra state. Gems are flat-shaded cuts (brilliant and octahedron) with HDR colour (`toneMapped: false`), a per-instance flicker and glint, and an additive halo; bloom does the rest.
- **Camera:** shows about 12.5 rows on landscape and 11 columns on portrait, never more than the whole cave. It eases after the digger, clamped to the cave, from slightly above so the block tops show.
- **Characters:** `voxelFaces` emits only air-facing faces, each voxel brightness-jittered. Parts hang from joints, and poses ease by dt. Cobble (hooded leather cap with ear flaps, brass goggles, quilted teal coat, chunky boots, big mitts, pickaxe and lantern; about 18 voxels tall, drawn at `DIGGER_SCALE`) is deliberately unlike the sibling projects' overalled heroes. Poses: idle, tap (kept waiting), walk (a waddle), climb (pick swings overhead), push (a crouched heave; the view also turns Cobble side-on, leans it into the boulder's cell, makes the boulder quiver and kicks up boot dust) and snap. On every gem (`Game.gotAt`) Cobble hops with mitts and pick thrown up and grins for `GRIN` seconds. Creatures (`CREATURES`, first cave in brackets): hunters firefly (2), hornet (11), scorpion (21), cave spider (31), centipede (41); gem bugs butterfly (3), jewel beetle (13), ladybird (16), luna moth (23), dragonfly (33). `creatureFor(kind, n)` picks one species per kind per cave, newest first and rotating with n, so each newcomer is met soon after its debut; the cave paints it in its own seeded colour. Creatures are one cell long (the centipede has four segments to fit).
- **Textures** (`paint.ts`): 16 × 16 nearest-filtered canvases per cave: dirt in ten styles (`DIRT_STYLES`: loam, pebbly, clay, gravel, rooty, sandy, mossy, crystalline, shale, cracked), with two of the four variants in the theme's style and two in seeded second and third styles; brick in three bonds (`BRICK_STYLES`: running, ashlar, cobbles); steel in three plates (`STEEL_STYLES`: riveted, tread, banded) sharing one bevelled rim; rune-grooved magic wall with a glow map; amoeba. The back wall's rock and feature painters come from Mayhem Miner.
- **Palette** (`palette.ts`): twelve base themes from the 8-bit home-computer palette, each with a dirt, brick and steel style; from cave 13 on, hue and lightness are shifted and the three styles re-picked per cave.

## 8. UI, menus and progress (input, audio)

- **Splash:** a dirt field of pixel tiles, the emblem, the raster-striped Silkscreen title, and a ten-gem loader lit by the real boot steps. The emblem is pixel-art SVG until the JS runs, then `render/emblem.ts` replaces it with a small voxel turntable built from the game's models: a boulder teetering (and every five seconds rolling off and back) on a voxel dirt seam, dust falling, and a spinning, glowing gem with sparkles. It keeps the SVG without WebGL, draws one still frame under reduced motion, and doesn't render during play. Once ready, the splash becomes the main menu over a live attract cave, dimmed by a scrim so the menu stays the focus. Every surface is a bevelled tile (light top-left, dark bottom-right), the same bevel the in-game tiles are painted with.
- **HUD:** a one-line strip across the top, after the original: gems needed, gem value, collected, time, score, best, lives. The screen flashes once when the exit opens.
- **Save:** `bd-save` in localStorage `{ best, reached, seenHelp }`, merged over defaults. Keep it backward-compatible. Mute is `bd-muted`.
- **Input:** keys by `KeyboardEvent.code`; a four-way nipplejs joypad (dominant axis past a dead zone) plus a hold-to-grab button; gamepads. A tap shorter than a tick still moves once (`TAP_MS`, consumed by the next tick). Touch runs the game at `TOUCH_PACE`, since a joypad steers less precisely than keys.
- **Audio:** a WebAudio synth, one sound per game event, and an original 8-bar E-minor tune with an oom-pah bass. Its tempo rises as the clock falls below 30%; the last ten seconds tick.

## 9. Quality tiers

`render/tier.ts` (shared with the sibling projects): high, mobile-high, mid and low trade DPR, MSAA, bloom, shadows, GTAO and particles. The Governor steps quality down at runtime on sustained slow frames: AO, then resolution, then bloom, then shadows. Force a tier with `?tier=`.

## 10. Checks and tooling

- `npm run check` (`scripts/check.ts`): generated-cave invariants for caves 1–200 and mechanic debuts; the difficulty curve; rules on small ASCII labs (`parseCave`) covering the inbox (hatching, and being blown up), falling, crushing, rolling, digging, pushing, snap (and the pickup time the view's cheer reads), hunters, gem bugs, the quota and exit, amoeba, magic wall, timeout, game over, intermissions and extra lives, and pace; voxel face culling; the creature roster (unique ids, every species builds, none early, each met within ten caves of its debut); GPU tiers and the governor. New rules or generator changes get an assert here.
- `python scripts/smoke.py` against `npm run preview`: boots desktop, portrait and landscape phones, starts a run, moves, presses the touch grab button, and pauses.
- `npm run format`: Prettier.
