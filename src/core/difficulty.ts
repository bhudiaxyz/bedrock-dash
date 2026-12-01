/**
 * Difficulty — one curve for every cave: bands of five, from a gentle dig to full Bedrock.
 *
 * Purpose
 *   Every per-cave knob comes from difficulty(n), so the game starts easy and adds creatures,
 *   boulders and mechanics one band at a time.
 *
 * Operations
 *   - difficulty(n): the knobs for cave n (0-based). With band = ⌊n / 5⌋ and
 *     within = (n mod 5) / 4, progress is t = (band + 0.25·within) / 9.25, saturating at
 *     cave 50 (MAX_DIFFICULTY_AT).
 *   - New things arrive one at a time (MECHANICS): hunters (fireflies and kin) from cave 2, gem
 *     bugs from 3, amoeba from 4, magic walls from 6, bombs from 8, keys and locked vaults from 11,
 *     conveyors from 13, slime from 16, expanding walls from 19, a rising flood from 22. Every fifth cave is a
 *     small bonus intermission (isIntermission).
 *   - BAND_NAMES: the intro card's label for each band.
 *
 * Usage
 *   world/caves.ts (generation), render/characters.ts (which creatures appear), ui/menu.ts.
 *
 * See also: scripts/check.ts (the curve never eases); CONTRIBUTING.md "5. Generation and difficulty".
 */

export const BAND = 5;
/** Cave number (1-based) where the curve reaches full difficulty and holds. */
export const MAX_DIFFICULTY_AT = 50;
const WITHIN = 0.25;

export const BAND_NAMES = [
    "Topsoil",
    "Loam",
    "Clay",
    "Shale",
    "Slate",
    "Granite",
    "Basalt",
    "Obsidian",
    "Magma",
    "Bedrock",
];

/** Cave index (0-based) where each mechanic first appears. */
export const MECHANICS = {
    hunters: 1,
    gembugs: 2,
    amoeba: 3,
    magic: 5,
    bombs: 7,
    keys: 10,
    belts: 12,
    slime: 15,
    grow: 18,
    flood: 21,
};

export interface Difficulty {
    /** 0..1 progress along the curve. */
    t: number;
    /** 1-based band (1 = caves 1-5). */
    band: number;
    /** Fill odds per interior cell. */
    boulders: number;
    gems: number;
    space: number;
    /** Brick wall segments drawn across the cave. */
    walls: number;
    hunters: number;
    gembugs: number;
    /** Chance the cave has an amoeba pocket / a magic wall (0 before the mechanic arrives). */
    amoeba: number;
    magic: number;
    /** Bomb pickups, and the chances of a locked vault, a conveyor, a slime shelf, expanding walls and a flood. */
    bombs: number;
    keys: number;
    belts: number;
    slime: number;
    grow: number;
    flood: number;
    /** Share of the reachable gems the exit asks for. */
    need: number;
    /** Seconds on the clock. */
    time: number;
    /** Points per gem, before and after the quota is met. */
    gemValue: number;
    bonusValue: number;
}

export function difficulty(n: number): Difficulty {
    const bands = MAX_DIFFICULTY_AT / BAND;
    const k = Math.min(Math.max(n, 0), MAX_DIFFICULTY_AT - 1);
    const band = Math.floor(k / BAND),
        within = (k % BAND) / (BAND - 1);
    const t = (band + WITHIN * within) / (bands - 1 + WITHIN);
    const L = (a: number, b: number) => a + (b - a) * t;
    const R = (a: number, b: number) => Math.round(L(a, b));
    return {
        t,
        band: band + 1,
        boulders: L(0.07, 0.17),
        gems: L(0.05, 0.035),
        space: L(0.03, 0.08),
        walls: R(1, 6),
        hunters: n < MECHANICS.hunters ? 0 : R(1, 6),
        gembugs: n < MECHANICS.gembugs ? 0 : R(1, 4),
        amoeba: n < MECHANICS.amoeba ? 0 : L(0.35, 0.6),
        magic: n < MECHANICS.magic ? 0 : L(0.35, 0.5),
        bombs: n < MECHANICS.bombs ? 0 : R(1, 3),
        keys: n < MECHANICS.keys ? 0 : L(0.4, 0.6),
        belts: n < MECHANICS.belts ? 0 : L(0.3, 0.5),
        slime: n < MECHANICS.slime ? 0 : L(0.3, 0.5),
        grow: n < MECHANICS.grow ? 0 : L(0.25, 0.45),
        flood: n < MECHANICS.flood ? 0 : L(0.25, 0.4),
        need: L(0.4, 0.72),
        time: R(160, 100),
        gemValue: R(10, 25),
        bonusValue: R(15, 50),
    };
}

/** Every fifth cave is a small bonus intermission. */
export const isIntermission = (n: number) => n % BAND === BAND - 1;

export const bandName = (n: number) => BAND_NAMES[difficulty(n).band - 1];
