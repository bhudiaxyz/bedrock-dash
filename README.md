# Bedrock Dash

A browser-based variant of the classic Boulder Dash: dig the dirt, grab the gems, dodge the boulders, beat the clock.

Cobble, a stubborn digger in a hooded leather cap and brass goggles, pickaxe in hand and lantern on the pack, tunnels through cave after cave of loose earth. Each cave asks for a quota of gems before its exit opens, and the clock is always running. Boulders and gems fall into every gap you leave and roll off each other, so one careless tunnel brings the roof down. Fireflies, hornets, scorpions, cave spiders and centipedes patrol the open passages and explode on contact. Butterflies, jewel beetles, ladybirds, luna moths and dragonflies do too, but crush one under a boulder and it bursts into nine gems.

The game is a homage to _Boulder Dash_ (Peter Liepa and Chris Gray, First Star Software, 1984) on the Commodore 64 and later the Amiga. The caves, characters, art, sound and code are all original. It's built with Three.js, TypeScript and Vite, on the architecture of the sibling project Mayhem Miner.

## Highlights

- **Six hand-built opening caves, then endless generated ones.** The first caves each teach one idea: digging, fireflies, pushing boulders and crushing a gem bug, boxing in the amoeba, a bonus round, the magic wall. After that every cave is built from a seed: a random fill of dirt, boulders and gems, brick runs, creature tunnels, amoeba pockets and magic walls. Cave 7 is the same cave on every device.
- **Every cave can be finished.** Before you see a cave, a bot plays it through with the real rules. If it can't reach the exit, the cave is regenerated (or, if it nearly made it, the gem quota is lowered to what it managed). Clocks leave you at least twice the time the bot needed.
- **Plan before you dig.** Each cave opens zoomed out while the start box flashes, so you can see the whole layout. Hold Tab (Y on a gamepad, ▦ on touch) at any time for the same view. When the exit opens, the camera swings over to show you where it is.
- **Difficulty and stars.** Choose Easy (a smaller quota, more time, five lives), Normal or Hard (a tighter clock) in Options. Every cleared cave earns one to three stars: one for clearing it, one for finishing with at least 30% of the clock left, one for five gems over the quota. Cave select shows your stars and best score for each.
- **The classic rules.** Boulders and gems fall and roll. A falling one crushes, a resting one doesn't. You push boulders sideways into gaps, and grab or dig the cell next to you without stepping in. Hunters hug the left-hand wall and gem bugs the right. Amoeba spreads until it's boxed in (gems) or grows too big (boulders). Magic walls turn falling boulders into gems for a while.
- **A gentle start.** Hunters arrive in cave 2, gem bugs in cave 3, amoeba in cave 4 and magic walls in cave 6. Difficulty steps up every five caves, from Topsoil to Bedrock at cave 50.
- **Bonus intermissions.** Every fifth cave is a small bonus round: dying there costs nothing, and finishing it earns a life.
- **New tricks as you go deeper.** Bombs to pick up and drop (cave 8), keys for locked gem vaults (11), conveyors (13), slime that rocks seep through (16), walls that grow into any gap (19) and rising floods (22).
- **More ways to play.** A **daily cave** (the same proven cave for everyone, all day), **gem rush** (collect all you can in 60 seconds), **replays** of your best run of every cave (▶ in Cave select), and a **cave editor**: draw a cave, let the bot check it can be finished, play it, and share it as a link. Two top-ten tables: **High scores** on your device and the online **Hall of fame**; a game good enough for either asks your name once and goes on each it makes. Behind the menu, the attract mode plays the bot's own runs.
- **Forgiving where it counts.** A red "!" and a beep warn you when a rock is coming down on you; on Easy your first death in a cave rewinds a few seconds instead.
- **Voxel everything.** Cobble and all ten creatures are rigged voxel models that walk, waddle, scuttle, flutter, dart and sting, with new species turning up as you go deeper (the last at cave 41). Cobble heaves at boulders, hacks through dirt with the pick, taps a foot when kept waiting, and hops with a grin at every gem. Dug dirt crumbles into voxel chunks and leaves broken edges; boulders roll as they move and land with a jolt that grows with the drop; explosions throw wreckage and leave nearby brick cracked; a death freezes for a beat with a white flash. Collected gems fly up to the counter, creatures flinch when you or a falling rock come near, the open exit lights up with a chasing frame of voxels and motes drawn into the doorway, glow-worms shine on the back wall, and the earth gets darker and richer the deeper you go. The cut gems tumble slowly and glow, fireflies leave embers, the amoeba bubbles, and Cobble's lantern flickers in the tunnels while undug earth sits in shadow. Every cave paints its own surfaces in colours from the 8-bit palette: a mix of three of ten dirt styles (loam, pebbly, clay, gravel, rooty, sandy, mossy, crystalline, shale, cracked), one of three brick bonds and three steel plates, its own back wall and gem colour. Even the title screen's emblem is voxels: a boulder teetering over a spinning gem.
- **Synthesised sound and music.** Every effect and an original chiptune are generated live with WebAudio, and the tune speeds up as the clock runs down. There are no audio files.
- **Desktop, tablet and phone.** Keyboard, touch joypad or gamepad, in either orientation. On touch screens the joypad and grab button get their own strip or side gutters, so your thumbs never cover the cave, and the game runs at a slightly gentler pace to suit a thumb on the joypad. A flick of the joypad moves exactly one cell; hold it to walk. Left-handed? Options puts the joypad on the right and the buttons on the left. Rendering quality adapts to the device; Options' Graphics setting overrides it (as does `?tier=high|mobile-high|mid|low`). To save battery, the game goes quiet whenever nothing is moving: paused, in a menu screen, or after 45 seconds on the title screen without a touch.

## Controls

| Action         | Keyboard                        | Touch           | Gamepad                |
| -------------- | ------------------------------- | --------------- | ---------------------- |
| Move and dig   | Arrows · W A S D                | Joypad          | Left stick · d-pad     |
| Grab in place  | Hold Space or Shift + direction | Hold ◆ + joypad | Hold A + direction     |
| Arm a bomb     | E · X                           | ✹               | X                      |
| See whole cave | Hold Tab                        | ▦ (tap again)   | Hold Y                 |
| Pause / resume | Esc                             | ❚❚              | Start                  |
| Sound on / off | M                               | Pause menu      | Pause menu             |
| Restart cave   | R (while paused)                | Pause menu      | Pause menu             |
| Menus          | Arrows · Enter · Esc            | Tap             | D-pad or stick · A · B |

## Play locally

```bash
npm install
npm run dev     # http://localhost:5211/bedrock-dash/
npm run build   # typecheck + production build into dist/
npm run check   # headless asserts over the rules, the generator and the GPU tiers
```

For the online high scores, put `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in `.env.local` (see `.env.example`); without them the game plays offline.

Setup, architecture and all technical detail are in [CONTRIBUTING.md](CONTRIBUTING.md).

## License

Released under the [MIT License](LICENSE). _Boulder Dash_ is a trademark of its owners; this is an independent, non-commercial homage. All levels, names, characters, art, sound and music are original and generated in code.
