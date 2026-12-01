/**
 * Solver — a bot that plays a cave with the real rules, to prove it can be finished.
 *
 * Purpose
 *   The generator's flood fill only shows the gems and exit are reachable in principle. This
 *   plays the cave for real (core/game.ts, same seed), so a cave the bot finishes is one a player
 *   can finish. It is cautious rather than clever: what it can do, a person can.
 *
 * Operations
 *   - solve(cave, need): plays until the cave is complete, the digger dies, the clock runs out,
 *     or it has been stuck for STUCK_TICKS. Each tick it breadth-first searches from the digger
 *     to the nearest gem (or, with the quota met, the open exit) through safe cells and takes the
 *     first step. Safe means: not under a falling rock or one about to arrive, not within two
 *     cells of a creature, and never stepping down from under a resting rock (it would follow
 *     you down and crush you). Boulders count as passable sideways when there is space to push
 *     them into. It picks up bombs and keys on the way, goes for a key when no gem is reachable
 *     (so locked vaults open), keeps a row clear of a rising flood and away from burning bombs.
 *     Returns { ok, got, seconds, trace }: the trace replays the bot's run (the attract mode).
 *
 * Usage
 *   world/levels.ts (every generated cave is verified, and its quota trimmed to what the bot
 *   managed if need be); scripts/check.ts (the authored caves too).
 *
 * See also: core/game.ts, world/levels.ts; CONTRIBUTING.md "5. Generation and difficulty".
 */
import { Game, TICK, FALL, type Input } from "../core/game";
import { T, type Cave } from "./caves";

export interface Solution {
    ok: boolean;
    /** The bot's inputs, one encoded value per play tick (core/replay.ts): replays its run. */
    trace: number[];
    /** Gems collected. */
    got: number;
    /** Game seconds used (to the exit when ok). */
    seconds: number;
}

/** Give up after this long without a reachable target. */
const STUCK_TICKS = 64;
const DIRS: [keyof Input, number, number][] = [
    ["up", 0, -1],
    ["right", 1, 0],
    ["down", 0, 1],
    ["left", -1, 0],
];
const NONE: Input = { up: false, down: false, left: false, right: false, snap: false };

export function solve(cave: Cave, need = cave.need): Solution {
    const g = new Game(cave.n, { cave });
    g.need = need;
    const { w, h } = g;
    const size = w * h;
    const danger = new Uint8Array(size);
    const from = new Int16Array(size);
    let stuck = 0;
    const rock = (t: number) => t === T.BOULDER || t === T.GEM;
    for (let tick = 0; tick < Math.ceil(cave.time / TICK) + 64; tick++) {
        if (g.phase === "complete") return { ok: true, got: g.got, seconds: g.clock, trace: g.trace };
        if (g.phase !== "play") break;
        if (!g.alive) {
            g.tick(NONE);
            continue;
        }
        const { cells, aux } = g;
        // Danger map: near creatures, and under falling rocks (or the gap one is falling into).
        danger.fill(0);
        for (let i = 0; i < size; i++) {
            const t = cells[i];
            if (t === T.HUNTER || t === T.GEMBUG) {
                const c0 = i % w,
                    r0 = (i - c0) / w;
                for (let r = r0 - 2; r <= r0 + 2; r++)
                    for (let c = c0 - 2; c <= c0 + 2; c++)
                        if (r >= 0 && c >= 0 && r < h && c < w && Math.abs(r - r0) + Math.abs(c - c0) <= 2)
                            danger[r * w + c] = 1;
            } else if (t === T.LIT) {
                for (let r = -2; r <= 2; r++) for (let c = -2; c <= 2; c++) danger[i + r * w + c] = 1;
            } else if (rock(t) && aux[i] & FALL) {
                danger[i + w] = 1;
                if (i + 2 * w < size) danger[i + 2 * w] = 1;
            } else if (rock(t) && cells[i + w] === T.SPACE) {
                // A rock over a gap falls next tick: keep out of the gap and the cell under it.
                danger[i + w] = 1;
                if (i + 2 * w < size) danger[i + 2 * w] = 1;
            }
        }
        const start = g.pr * w + g.pc;
        // Gems (or the open exit) first; with none reachable, a key, so locked vaults open up.
        const goal = (i: number) =>
            g.got >= g.need
                ? cells[i] === T.EXIT && g.exitOpen
                : cells[i] === T.GEM || (!g.hasKey && cells[i] === T.KEY);
        from.fill(-1);
        from[start] = start;
        const q = [start];
        let found = -1;
        for (let k = 0; k < q.length && found < 0; k++) {
            const i = q[k];
            for (const [, dc, dr] of DIRS) {
                const j = i + dc + dr * w;
                if (from[j] >= 0 || danger[j]) continue;
                const t = cells[j];
                // Stepping down from under a resting rock lets it follow and crush.
                if (dr > 0 && rock(cells[i - w])) continue;
                const pushable = t === T.BOULDER && dr === 0 && cells[j + dc] === T.SPACE && !(aux[j] & FALL);
                const open =
                    t === T.SPACE ||
                    t === T.DIRT ||
                    t === T.GEM ||
                    t === T.BOMB ||
                    t === T.KEY ||
                    (t === T.DOOR && g.hasKey) ||
                    (t === T.EXIT && g.exitOpen);
                // Keep a row clear of a rising flood.
                if (j >= (g.floodRow - 1) * w) continue;
                if (!open && !pushable) continue;
                from[j] = i;
                if (goal(j)) {
                    found = j;
                    break;
                }
                // Through a pushable boulder too: the bot leans on it until it gives.
                q.push(j);
            }
        }
        if (found < 0) {
            if (++stuck > STUCK_TICKS) break;
            g.tick(NONE);
            continue;
        }
        stuck = 0;
        let step = found;
        while (from[step] !== start) step = from[step];
        const d = step - start;
        const dir = d === -w ? "up" : d === w ? "down" : d === 1 ? "right" : "left";
        g.tick({ ...NONE, [dir]: true });
    }
    return { ok: false, got: g.got, seconds: g.clock, trace: g.trace };
}
