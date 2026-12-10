# AGENTS

Instructions for coding agents working in this repository. Explicit user instructions take priority.

## Project facts

- Grid digging game (a Boulder Dash homage): TypeScript, Vite, three.js, nipplejs; package manager npm. `CONTRIBUTING.md` is the design document; source file headers cite its sections (`CONTRIBUTING.md "6. Rules"`).
- Commands:
    - `npm run dev`: dev server on port 5211 (`/bedrock-dash/`).
    - `npm run typecheck`.
    - `npm run check`: headless asserts in `scripts/check.ts` (generated-cave invariants, rules on ASCII labs, GPU tiers). This is the test suite; there is no test framework.
    - `npm run build`.
    - `python scripts/smoke.py`: Playwright browser smoke test; needs `npm run preview` running.
    - `npm run format`: Prettier (run it on the files you touch only).
- `src/core/` and `src/world/` are pure (no DOM, no three.js, no `enum` or constructor parameter properties: Node strips types) so they run headless in `scripts/check.ts`. `src/render/` reads game state and never writes it.
- Caves come from `world/levels.ts` `caveFor(n)`: six authored ASCII caves, then generated ones (`world/caves.ts`), each proven finishable by the solver bot (`world/solver.ts`). The same number must always give the same cave. `npm run check` asserts every cave 1-200 is solved, so a rule or generator change that breaks the bot shows up there. Labs for checks use `parseCave` ASCII.
- The rules must stay deterministic (same cave, seed and inputs give the same run): replays, Easy's rewind and the attract mode depend on it. Gameplay randomness goes through `Game.rand`, never `Math.random`. Bump `REPLAY_VERSION` (`store/local_scores.ts`) when the rules or generator change.
- Keep the menu and Cave select cheap: they use `caveName(n)` and `isIntermission(n)`, never `caveFor`, which generates and solves.
- Shared voxel code lives in `render/voxel.ts` (mesher, `SUB` detail, `microGeometry` half-size detail, `atDetail`, caches). Build voxel shapes with it and cache fixed geometry with `cached()` (marked `userData.keep`: never dispose it per cave).
- Keep imports acyclic: `core/game.ts` gets caves through its `caves` option (main.ts passes `caveFor`), never by importing `world/levels.ts`. Colours used in more than one file belong in `core/colors.ts` (pure, named constants; per-cave themes stay in `core/palette.ts`).
- Rendering quality is tiered (`render/tier.ts`); test with `?tier=high|mobile-high|mid|low`. The touch layout comes from `pointer: coarse` CSS in `src/styles.css`.
- Keep the `bd-save` localStorage format backward-compatible (`store/local_scores.ts`).
- All caves, names, characters, art, sound and music are original. Don't copy layouts, names or assets from existing games.

## Working

- Read the files the user names first, then expand only as far as needed (callers, consumers, the related check). Use `rg` and targeted globs; skip `node_modules`, `dist` and lockfiles.
- Make the smallest change that fully solves the task. No unrelated refactors, cleanup, dependency changes or formatting.
- Follow existing conventions and reuse existing helpers before adding new ones. Avoid abstractions for a single use.
- No `any`, `@ts-ignore` or loosened compiler settings to make code compile. Use assertions only where the invariant is real.
- Browser code: no Node-only APIs. Clean up listeners, observers, timers and GPU resources when their lifecycle ends. Avoid allocation and DOM queries in the frame loop.
- Keep accessibility: focus indicators, labels, keyboard and gamepad navigation (menus are plain buttons, `ui/menu.ts`).
- Options is always the last item in a menu (main menu, pause dialog), at the bottom; new items go above it.
- Insert names and labels with `textContent` or the existing escaper, never raw HTML.
- Don't add, remove or upgrade dependencies unless the task needs it.

## Comments and docs

- Substantive source files start with a structured header: Purpose, Operations, Usage, Highlights, See also. Keep it accurate when the file changes; don't add one to config or trivial files.
- Inline comments explain non-obvious constraints, invariants and browser or GPU quirks, never what the code plainly does. No diary notes or instructions to agents in source.
- When a change invalidates documentation, update it in the same change. Technical detail goes in `CONTRIBUTING.md` (including the §18 tuning table). `README.md` stays player-facing.

## Testing and verification

- New rules or generator changes get an assert in `scripts/check.ts`. Keep checks deterministic. Never weaken an assert to make it pass.
- After a change, run the narrowest relevant check: usually `npm run typecheck` and `npm run check`. Add `npm run build` and the smoke test for UI, entry-point or build changes.
- Visual changes: look at the running app (Playwright screenshots work with `--use-angle=swiftshader`) on a desktop viewport and a touch phone in both orientations.
- If something can't be verified, say exactly what and why. Don't claim it works.

## Safety

- Preserve user changes unrelated to the task. Don't revert code because it differs from what you expected.
- Never commit, push, change branches, rewrite history or delete files unless asked.
- Don't bypass hooks or checks (`--no-verify`, disabled asserts).
- Never expose secrets. Browser-exposed env values are public.

## Reporting

- Be concise. Give the root cause first on failures, and state what was verified and what wasn't.
- Keep post-change summaries short (about five bullets). Reviews, plans and explanations the user asks for can be as long as they need.
