/**
 * Caves — tile codes, the Cave record, the seeded cave generator, cave names and an ASCII parser.
 *
 * Purpose
 *   Every cave is procedurally generated from its number, so the same cave is the same on
 *   every visit and every device. Pure: no DOM, no three.js (runs headless in scripts/check.ts).
 *
 * Operations
 *   - T: the tile codes. Cells are one byte each in a Uint8Array, row-major.
 *   - generateAttempt(n, attempt) / generate(n): one seeded attempt at cave n (world/levels.ts
 *     picks the first the solver can finish; generate takes the first that passes step 5). In order:
 *       1. a steel border, then a seeded random fill of dirt, boulders, gems and pockets of space;
 *       2. brick wall runs, then creature pockets: hunters patrol a tunnel of space, gem bugs
 *          do too, with boulders lined up above them (drop one to cash the bug in);
 *       3. an amoeba pocket and a magic wall when the difficulty allows (core/difficulty.ts),
 *          always in the cave that introduces each;
 *       4. the inbox (start) on the left, the exit on the right, a dirt apron round the start,
 *          and no creature within START_SAFE cells of it;
 *       5. a flood fill from the start (through anything but steel, brick and magic wall): if
 *          the exit isn't reached a dirt tunnel is carved to it; the quota is a share of the
 *          gems reached, and too few reachable gems means a reseed.
 *     Every fifth cave is an intermission: 20 × 12, short clock, a bonus life for finishing.
 *   - reachable(cave): the flood fill above (also used by scripts/check.ts).
 *   - parseCave(rows, overrides): an ASCII cave, for the checks' labs.
 *
 * See also: core/game.ts (the rules), core/difficulty.ts; CONTRIBUTING.md "5. Generation and difficulty".
 */
import { rng } from "../core/random";
import { difficulty, isIntermission, MECHANICS } from "../core/difficulty";

export const T = {
    SPACE: 0,
    DIRT: 1,
    BRICK: 2,
    STEEL: 3,
    BOULDER: 4,
    GEM: 5,
    MAGIC: 6,
    AMOEBA: 7,
    EXIT: 8,
    HUNTER: 9,
    GEMBUG: 10,
    PLAYER: 11,
    BOOM: 12,
    BOOM_GEM: 13,
    INBOX: 14,
} as const;
export type Tile = (typeof T)[keyof typeof T];

export interface Cave {
    n: number;
    name: string;
    w: number;
    h: number;
    /** The initial cells (copied by Game.load, never written). */
    cells: Uint8Array;
    start: { c: number; r: number };
    exit: { c: number; r: number };
    /** Gems needed to open the exit. */
    need: number;
    /** Seconds on the clock. */
    time: number;
    gemValue: number;
    bonusValue: number;
    /** Seconds the amoeba grows slowly before it speeds up. */
    amoebaSlow: number;
    /** Seconds a magic wall stays active once something falls into it. */
    magicTime: number;
    intermission: boolean;
    /** Game seconds the solver needed to finish it (generated caves; floors the clock). */
    solved?: number;
    /** Seeds Game's randomness (boulder pushes, amoeba growth). */
    seed: number;
}

/** No creature starts within this many cells (Chebyshev) of the inbox. */
export const START_SAFE = 6;
/** Standard and intermission cave sizes. */
export const SIZE = { w: 40, h: 22 },
    MINI = { w: 20, h: 12 };

const ADJ = [
    "Rattling",
    "Crooked",
    "Hollow",
    "Grumbling",
    "Glittering",
    "Sunken",
    "Tumbling",
    "Gravel",
    "Rusty",
    "Whispering",
    "Lopsided",
    "Muddy",
    "Shivering",
    "Forgotten",
    "Clattering",
    "Silted",
    "Restless",
    "Crumbly",
    "Lantern",
    "Deep",
];
const NOUN = [
    "Seam",
    "Gulch",
    "Burrow",
    "Warren",
    "Drift",
    "Shaft",
    "Hollow",
    "Lode",
    "Pocket",
    "Grotto",
    "Tunnels",
    "Sump",
    "Vault",
    "Rift",
    "Chamber",
    "Workings",
    "Sett",
    "Pit",
    "Gallery",
    "Delve",
];
/** The first caves' names, then seeded adjective + noun pairs. */
const FIRST = ["First Dig", "Firefly Hollow", "Gem Bug Grotto", "The Ooze", "Bonus Pocket", "Magic Mile"];
const BONUS = ["Bonus Pocket", "Treasure Nook", "Quick Pickings", "Glint Box", "Magpie's Cache"];

export function caveName(n: number) {
    if (n < FIRST.length) return FIRST[n];
    const r = rng(n * 3571 + 17);
    if (isIntermission(n)) return BONUS[Math.floor(r() * BONUS.length)];
    return `${ADJ[Math.floor(r() * ADJ.length)]} ${NOUN[Math.floor(r() * NOUN.length)]}`;
}

/** Cells a digger could reach from the start: anything but steel, brick and magic wall. */
export function reachable(cv: Pick<Cave, "w" | "h" | "cells" | "start">) {
    const { w, cells } = cv;
    const seen = new Uint8Array(cells.length);
    const q = [cv.start.r * w + cv.start.c];
    seen[q[0]] = 1;
    while (q.length) {
        const i = q.pop()!;
        for (const j of [i - 1, i + 1, i - w, i + w]) {
            const t = cells[j];
            if (seen[j] || t === undefined || t === T.STEEL || t === T.BRICK || t === T.MAGIC) continue;
            seen[j] = 1;
            q.push(j);
        }
    }
    return seen;
}

/** The first generator attempt for cave n that passes the reachability rules (unproven by the solver). */
export function generate(n: number): Cave {
    for (let attempt = 0; ; attempt++) {
        const cv = generateAttempt(n, attempt);
        if (cv) return cv;
    }
}

/** One seeded attempt at cave n, or null when too few gems are reachable. */
export function generateAttempt(n: number, attempt: number): Cave | null {
    const inter = isIntermission(n);
    const d = difficulty(n);
    const { w, h } = inter ? MINI : SIZE;
    const seed = (n * 7919 + 1337 + attempt * 104729) >>> 0;
    const r = rng(seed);
    const int = (a: number, b: number) => a + Math.floor(r() * (b - a + 1));
    const cells = new Uint8Array(w * h);
    const at = (c: number, rr: number) => rr * w + c;
    const inside = (c: number, rr: number) => c > 0 && rr > 0 && c < w - 1 && rr < h - 1;
    const set = (c: number, rr: number, t: Tile) => inside(c, rr) && (cells[at(c, rr)] = t);

    // 1. Border and fill.
    const boulders = inter ? 0.2 : d.boulders,
        gems = inter ? 0.12 : d.gems,
        space = d.space;
    for (let rr = 0; rr < h; rr++)
        for (let c = 0; c < w; c++) {
            if (!inside(c, rr)) {
                cells[at(c, rr)] = T.STEEL;
                continue;
            }
            const x = r();
            cells[at(c, rr)] =
                x < boulders ? T.BOULDER : x < boulders + gems ? T.GEM : x < boulders + gems + space ? T.SPACE : T.DIRT;
        }

    // 2. Brick runs (mostly horizontal, as in the classic caves), then creature tunnels.
    for (let k = 0; k < (inter ? 1 : d.walls); k++) {
        const vertical = r() < 0.25;
        const len = vertical ? int(3, h - 6) : int(5, Math.floor(w / 2));
        const c0 = int(2, w - 3 - (vertical ? 0 : len)),
            r0 = int(3, h - 3 - (vertical ? len : 0));
        for (let i = 0; i < len; i++) set(vertical ? c0 : c0 + i, vertical ? r0 + i : r0, T.BRICK);
    }
    const tunnel = (kind: Tile, boulderRoof: boolean) => {
        const len = int(3, 6);
        const c0 = int(2, w - 3 - len),
            r0 = int(3, h - 3);
        for (let i = 0; i < len; i++) {
            set(c0 + i, r0, T.SPACE);
            if (boulderRoof && r() < 0.6) set(c0 + i, r0 - 1, T.BOULDER);
        }
        set(c0 + int(0, len - 1), r0, kind);
    };
    for (let k = 0; k < d.hunters; k++) tunnel(T.HUNTER, false);
    for (let k = 0; k < (inter ? Math.max(2, d.gembugs) : d.gembugs); k++) tunnel(T.GEMBUG, true);

    // 3. Amoeba and magic wall, always in the cave that introduces them.
    if (!inter && (r() < d.amoeba || n === MECHANICS.amoeba)) {
        const c0 = int(w / 2, w - 6),
            r0 = int(3, h - 5);
        for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) set(c0 + i, r0 + j, T.AMOEBA);
    }
    if (!inter && (r() < d.magic || n === MECHANICS.magic)) {
        const len = int(6, 12);
        const c0 = int(3, w - 4 - len),
            r0 = int(Math.floor(h / 2), h - 4);
        for (let i = 0; i < len; i++) {
            set(c0 + i, r0, T.MAGIC);
            set(c0 + i, r0 + 1, T.SPACE);
            if (r() < 0.5) set(c0 + i, r0 - 1 - int(0, 2), T.BOULDER);
        }
    }

    // 4. Start and exit. The apron keeps the first steps calm (nothing falls on the inbox).
    const start = { c: int(2, Math.max(2, Math.floor(w / 4))), r: int(2, h - 3) };
    const exit = { c: int(Math.floor((w * 3) / 4), w - 2), r: int(1, h - 2) };
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) set(start.c + i, start.r + j, T.DIRT);
    for (let j = -3; j <= -2; j++) {
        const c = start.c,
            rr = start.r + j;
        if (inside(c, rr) && cells[at(c, rr)] === T.BOULDER) cells[at(c, rr)] = T.DIRT;
    }
    for (let rr = 1; rr < h - 1; rr++)
        for (let c = 1; c < w - 1; c++) {
            const t = cells[at(c, rr)];
            const near = Math.max(Math.abs(c - start.c), Math.abs(rr - start.r)) < START_SAFE;
            if (near && (t === T.HUNTER || t === T.GEMBUG || t === T.AMOEBA)) cells[at(c, rr)] = T.DIRT;
        }
    cells[at(start.c, start.r)] = T.INBOX;
    cells[at(exit.c, exit.r)] = T.EXIT;
    if (exit.c > 1) set(exit.c - 1, exit.r, T.DIRT);

    // 5. Reachability: carve to the exit if walls cut it off, then set the quota.
    const cv = { w, h, cells, start };
    let seen = reachable(cv);
    if (!seen[at(exit.c, exit.r)]) {
        let c = start.c,
            rr = start.r;
        const dig = () => {
            const t = cells[at(c, rr)];
            if (inside(c, rr) && (t === T.BRICK || t === T.MAGIC || t === T.STEEL)) cells[at(c, rr)] = T.DIRT;
        };
        while (c !== exit.c) ((c += Math.sign(exit.c - c)), dig());
        while (rr !== exit.r) ((rr += Math.sign(exit.r - rr)), dig());
        seen = reachable(cv);
    }
    let found = 0;
    for (let i = 0; i < cells.length; i++) if (seen[i] && cells[i] === T.GEM) found++;
    const need = Math.max(inter ? 6 : 8, Math.round(found * (inter ? 0.6 : d.need)));
    if (found < need + 3) return null;

    return {
        n,
        name: caveName(n),
        w,
        h,
        cells,
        start,
        exit,
        need,
        time: inter ? 50 : d.time,
        gemValue: d.gemValue,
        bonusValue: d.bonusValue,
        amoebaSlow: 30,
        magicTime: 20,
        intermission: inter,
        seed,
    };
}

const CHARS: Record<string, Tile> = {
    W: T.STEEL,
    "#": T.BRICK,
    ".": T.DIRT,
    " ": T.SPACE,
    o: T.BOULDER,
    d: T.GEM,
    M: T.MAGIC,
    a: T.AMOEBA,
    X: T.EXIT,
    f: T.HUNTER,
    b: T.GEMBUG,
    P: T.INBOX,
};

/** An ASCII cave (W steel, # brick, . dirt, space, o boulder, d gem, M magic, a amoeba, X exit, f hunter, b gem bug, P start). */
export function parseCave(rows: string[], o: Partial<Cave> = {}): Cave {
    const h = rows.length,
        w = rows[0].length;
    const cells = new Uint8Array(w * h);
    let start = { c: 1, r: 1 },
        exit = { c: w - 2, r: h - 2 },
        gems = 0;
    rows.forEach((row, r) =>
        [...row].forEach((ch, c) => {
            const t = CHARS[ch] ?? T.DIRT;
            cells[r * w + c] = t;
            if (t === T.INBOX) start = { c, r };
            if (t === T.EXIT) exit = { c, r };
            if (t === T.GEM) gems++;
        })
    );
    return {
        n: 0,
        name: "Lab",
        w,
        h,
        cells,
        start,
        exit,
        need: gems,
        time: 100,
        gemValue: 10,
        bonusValue: 15,
        amoebaSlow: 30,
        magicTime: 20,
        intermission: false,
        seed: 1,
        ...o,
    };
}
