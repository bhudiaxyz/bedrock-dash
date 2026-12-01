/**
 * Replay — compact recordings of play: one small number per tick, run-length packed into a string.
 *
 * Purpose
 *   The rules are deterministic (core/game.ts: same cave, same seed, same inputs, same result), so
 *   a run is just its inputs. Recordings drive Easy's rewind, best-run replays in Cave select, and
 *   the attract mode (the solver's own playthroughs).
 *
 * Operations
 *   - encode(input) / decode(v): an Input as 0..31 (direction 0-4 in bits 0-2, snap bit 3, bomb bit 4).
 *   - pack(trace) / unpack(text): a trace as text: one character per value, a run of more than two
 *     followed by its length in base 36 between "~" marks ("A~1z~" is A × 71).
 *
 * See also: core/game.ts (trace), main.ts (replays, attract), world/solver.ts.
 */
import type { Input } from "./game";

const DIRS = ["up", "right", "down", "left"] as const;

export function encode(inp: Input) {
    const d = inp.up ? 1 : inp.right ? 2 : inp.down ? 3 : inp.left ? 4 : 0;
    return d | (inp.snap ? 8 : 0) | (inp.bomb ? 16 : 0);
}

export function decode(v: number): Input {
    const out: Input = { up: false, down: false, left: false, right: false, snap: !!(v & 8), bomb: !!(v & 16) };
    const d = v & 7;
    if (d) out[DIRS[d - 1]] = true;
    return out;
}

const CH = (v: number) => String.fromCharCode(65 + v);

export function pack(trace: number[]) {
    let out = "";
    for (let i = 0; i < trace.length;) {
        let j = i;
        while (j < trace.length && trace[j] === trace[i]) j++;
        const run = j - i;
        out += run > 2 ? `${CH(trace[i])}~${run.toString(36)}~` : CH(trace[i]).repeat(run);
        i = j;
    }
    return out;
}

export function unpack(text: string) {
    const out: number[] = [];
    for (let i = 0; i < text.length; i++) {
        const v = text.charCodeAt(i) - 65;
        if (text[i + 1] === "~") {
            const end = text.indexOf("~", i + 2);
            const run = parseInt(text.slice(i + 2, end), 36);
            for (let k = 0; k < run; k++) out.push(v);
            i = end;
        } else out.push(v);
    }
    return out;
}
