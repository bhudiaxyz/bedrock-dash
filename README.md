# Bedrock Dash

A browser clone of the classic Boulder Dash: dig the dirt, grab the gems, dodge the boulders, beat the clock.

Cobble, a stubborn digger in a hooded leather cap and brass goggles, pickaxe in hand and lantern on the pack, tunnels through cave after cave of loose earth. Each cave asks for a quota of gems before its exit opens, and the clock is always running. Boulders and gems fall into every gap you leave and roll off each other, so one careless tunnel brings the roof down. Fireflies, hornets, scorpions, cave spiders and centipedes patrol the open passages and explode on contact. Butterflies, jewel beetles, ladybirds, luna moths and dragonflies do too, but crush one under a boulder and it bursts into nine gems.

The game is a homage to _Boulder Dash_ (Peter Liepa and Chris Gray, First Star Software, 1984) on the Commodore 64 and later the Amiga. The caves, characters, art, sound and code are all original. It's built with Three.js, TypeScript and Vite, on the architecture of the sibling project Mayhem Miner.

## Highlights

- **Endless generated caves.** Every cave is built from a seed: a random fill of dirt, boulders and gems, brick runs, creature tunnels, amoeba pockets and magic walls. A flood fill makes sure the exit and enough gems are always reachable. Cave 7 is the same cave on every device.
- **The classic rules.** Boulders and gems fall and roll. A falling one crushes, a resting one doesn't. You push boulders sideways into gaps, and grab or dig the cell next to you without stepping in. Hunters hug the left-hand wall and gem bugs the right. Amoeba spreads until it's boxed in (gems) or grows too big (boulders). Magic walls turn falling boulders into gems for a while.
- **A gentle start.** Hunters arrive in cave 2, gem bugs in cave 3, amoeba in cave 4 and magic walls in cave 6. Difficulty steps up every five caves, from Topsoil to Bedrock at cave 50.
- **Bonus intermissions.** Every fifth cave is a small bonus round: dying there costs nothing, and finishing it earns a life.
- **Voxel everything.** Cobble and all ten creatures are rigged voxel models that walk, waddle, scuttle, flutter, dart and sting, with new species turning up as you go deeper (the last at cave 41). Cobble heaves at boulders, hacks through dirt with the pick, taps a foot when kept waiting, and hops with a grin at every gem. The cut gems tumble slowly and glow, and boulders roll as they move. Every cave paints its own surfaces in colours from the 8-bit palette: a mix of three of ten dirt styles (loam, pebbly, clay, gravel, rooty, sandy, mossy, crystalline, shale, cracked), one of three brick bonds and three steel plates, its own back wall and gem colour. Even the title screen's emblem is voxels: a boulder teetering over a spinning gem.
- **Synthesised sound and music.** Every effect and an original chiptune are generated live with WebAudio, and the tune speeds up as the clock runs down. There are no audio files.
- **Desktop, tablet and phone.** Keyboard, touch joypad or gamepad, in either orientation. On touch screens the joypad and grab button get their own strip or side gutters, so your thumbs never cover the cave, and the game runs at a slightly gentler pace to suit a thumb on the joypad. Rendering quality adapts to the device (override with `?tier=high|mobile-high|mid|low`).

## Controls

| Action         | Keyboard                        | Touch           | Gamepad                 |
| -------------- | ------------------------------- | --------------- | ----------------------- |
| Move and dig   | Arrows · W A S D                | Joypad          | Left stick · d-pad      |
| Grab in place  | Hold Space or Shift + direction | Hold ◆ + joypad | Hold A or X + direction |
| Pause / resume | Esc                             | ❚❚              | Start                   |
| Sound on / off | M                               | Pause menu      | Pause menu              |
| Restart cave   | R (while paused)                | Pause menu      | Pause menu              |
| Menus          | Arrows · Enter · Esc            | Tap             | D-pad or stick · A · B  |

## Play locally

```bash
npm install
npm run dev     # http://localhost:5211/bedrock-dash/
npm run build   # typecheck + production build into dist/
npm run check   # headless asserts over the rules, the generator and the GPU tiers
```

Setup, architecture and all technical detail are in [CONTRIBUTING.md](CONTRIBUTING.md).

## License

Released under the [MIT License](LICENSE). _Boulder Dash_ is a trademark of its owners; this is an independent, non-commercial homage.
