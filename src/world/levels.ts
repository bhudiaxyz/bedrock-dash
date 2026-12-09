/**
 * Levels — which cave you get for each number: six authored opening caves, then generated ones,
 * every one proven finishable by the solver.
 *
 * Purpose
 *   The first caves teach one idea each, so they are drawn by hand. After them the generator
 *   (world/caves.ts) takes over, and each generated cave is played through by the bot
 *   (world/solver.ts) before anyone sees it.
 *
 * Operations
 *   - AUTHORED: the opening caves as ASCII (parseCave's legend), each with its quota, clock and
 *     a one-line tip for the intro card: dig and collect; fireflies circling brick; pushing
 *     boulders and crushing a gem bug; boxing in the amoeba; a bonus intermission; a magic wall.
 *   - caveFor(n): cached. Authored caves as drawn; otherwise generator attempts until the bot
 *     finishes one. If the bot falls short of the quota but collected at least MIN_NEED gems, the
 *     quota is trimmed to what it managed and the cave is re-proven. `solved` records the bot's
 *     time, which floors the clock (core/game.ts SOLVE_MARGIN).
 *
 *   - primeCave(n, cave): hands caveFor a cave the cave worker (src/cave-worker.ts) made.
 *   - dailyCave(day) / rushCave(seed): the daily cave (one seeded, proven cave per UTC day, built at
 *     DAILY_LEVEL) and a gem rush cave (random each time, built at RUSH_LEVEL).
 *
 * Highlights
 *   - No import cycle: this module imports the solver, which imports Game; Game gets caveFor
 *     passed in (its `caves` option) rather than importing it.
 *
 * See also: world/caves.ts, world/solver.ts; CONTRIBUTING.md "5. Generation and difficulty".
 */
import { difficulty, isIntermission } from "../core/difficulty";
import { caveName, generateAttempt, parseCave, type Cave } from "./caves";
import { solve } from "./solver";

/** A generated cave whose quota the bot can't reach with at least this many gems is reseeded. */
const MIN_NEED = 6;
/** Generator attempts before accepting an unproven cave (scripts/check.ts asserts it never happens). */
const MAX_ATTEMPTS = 40;

export const AUTHORED: { name: string; need: number; time: number; tip: string; rows: string[] }[] = [
    {
        name: "First Dig",
        need: 10,
        time: 180,
        tip: "Dig anywhere. Gems and boulders fall into the gaps you leave.",
        rows: [
            "WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW",
            "W.............. ...d.d......d......d...W",
            "W......................................W",
            "W..P.................... ..............W",
            "W..................o..................dW",
            "W......................................W",
            "W......o.................. o...........W",
            "W........................d.............W",
            "W.................d....d..........d.d..W",
            "W....d.................................W",
            "W.. .........o.........................W",
            "W......................................W",
            "W......................................W",
            "W.d.............o................. ....W",
            "W......................................W",
            "Wd.............d.......................W",
            "W. o...dd............... ....d.........W",
            "W.......... ..........o.....o ..o......W",
            "W.......................o..d........X..W",
            "W........d.........o......o........... W",
            "W...........................d..........W",
            "WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW",
        ],
    },
    {
        name: "Firefly Hollow",
        need: 12,
        time: 170,
        tip: "Two fireflies circle their brick blocks. Keep clear and they keep circling.",
        rows: [
            "WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW",
            "W......................................W",
            "W......o......o...d.........o........o.W",
            "W...d.........f          ...........X..W",
            "W............. ######### ..............W",
            "W............. ######### .........o....W",
            "W.d........... ######### ....d....d.d..W",
            "Wo............ ######### ..............W",
            "W.............           .......o.d....W",
            "W...............................d......W",
            "W..P.......d........o..................W",
            "W.............................d........W",
            "W.....d................d.........d.....W",
            "W.......................f          ....W",
            "W..........d............ ######### ...oW",
            "W...........d........... ######### .d..W",
            "W.................o..... ######### ....W",
            "W........d.............. ######### ....W",
            "W.......................           ....W",
            "W..d..............o....dd..............W",
            "W.............d..d......o..............W",
            "WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW",
        ],
    },
    {
        name: "Gem Bug Grotto",
        need: 12,
        time: 170,
        tip: "Push the gallery boulders aside. Under the far boulders a gem bug circles: drop one on it.",
        rows: [
            "WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW",
            "W......................................W",
            "W......................................W",
            "W......................................W",
            "W..P....................d............o.W",
            "W..............d..........d..d.....d...W",
            "W......................................W",
            "W..............d................d......W",
            "W.....   o    o    o    o      ........W",
            "W.d....................................W",
            "W..d...................................W",
            "W..........o...o.....o.o.o.o...........W",
            "W...................b        ........o.W",
            "W................... ####### ....od....W",
            "W................d.. ####### ..........W",
            "W................... ####### ..........W",
            "Wd.................. ####### .......d..W",
            "W...................         ........X.W",
            "W................d.............d.......W",
            "W..........d..o.d.........do...d...o...W",
            "W....d..................d......d.......W",
            "WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW",
        ],
    },
    {
        name: "The Ooze",
        need: 14,
        time: 160,
        tip: "The amoeba spreads from its pen. Wall it in and it turns to gems.",
        rows: [
            "WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW",
            "W...................d..................W",
            "W.....o..........o.....................W",
            "W.....d..............................X.W",
            "W...........d...o....o.................W",
            "W..............................d.......W",
            "W.................#########..d.........W",
            "W.........o......d#       #.........o..W",
            "W...d.......d.....#       #......d.....W",
            "W.d...............#  aa   #...od.......W",
            "W..........d...dd.#  aa    .........d..W",
            "W.................#       #....o......oW",
            "W.................#       #............W",
            "W.d....d..........#       #............W",
            "W....o.......d....#########............W",
            "W............o.........................W",
            "W......................................W",
            "W..P................d..................W",
            "W.....d...........................d....W",
            "W.................od...................W",
            "W.....d.....................d..........W",
            "WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW",
        ],
    },
    {
        name: "Bonus Pocket",
        need: 8,
        time: 50,
        tip: "A bonus round: nothing to lose, a life to win.",
        rows: [
            "WWWWWWWWWWWWWWWWWWWW",
            "W....do.do.......d.W",
            "W.P........o.o.o...W",
            "W......d.db      ..W",
            "W.....d... ##### .dW",
            "W....dd... ##### ..W",
            "Wd.dd....d ##### ..W",
            "W......d..       ..W",
            "W.........o.....o..W",
            "Wo...........d...X.W",
            "Wd..d.....d..o.....W",
            "WWWWWWWWWWWWWWWWWWWW",
        ],
    },
    {
        name: "Magic Mile",
        need: 10,
        time: 170,
        tip: "Drop boulders through the magic wall and they come out as gems.",
        rows: [
            "WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW",
            "W..........o.........d...........d.....W",
            "W......................................W",
            "W..P....o.............d..............d.W",
            "W............o.....d...................W",
            "W......................................W",
            "W......................................W",
            "Wo.....d........................d......W",
            "W.......................d......o.......W",
            "W...............................d......W",
            "W........o..o..o..o..o..o..oo.o........W",
            "W......................................W",
            "W.......MMMMMMMMMMMMMMMMMMMMMMMM.......W",
            "W.......                        .......W",
            "W.....d......d..........d..............W",
            "W................d.....................W",
            "W.................d....................W",
            "W.............o..................o.....W",
            "W..................................d.d.W",
            "W..d......d............o.........d..X..W",
            "W........o.......d.....................W",
            "WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW",
        ],
    },
];

const cache = new Map<number, Cave>();

export function caveFor(n: number): Cave {
    let cv = cache.get(n);
    if (!cv) cache.set(n, (cv = n < AUTHORED.length ? authored(n) : proven(n)));
    return cv;
}

/**
 * Keeps a cave worked out elsewhere (main.ts's cave worker runs this same, deterministic code, so
 * it is the cave caveFor(n) would make), so caveFor needn't generate and solve it on the spot.
 */
export function primeCave(n: number, cv: Cave) {
    if (!cache.has(n)) cache.set(n, cv);
}

/** Difficulty level (cave index) the daily cave and gem rush are built at. */
export const DAILY_LEVEL = 22,
    RUSH_LEVEL = 12;

/** Today's day number (UTC), the daily cave's seed: the same cave for everyone, all day. */
export const dayNumber = (d = new Date()) =>
    Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 864e5);

/** The daily cave for day number `day`: generated at DAILY_LEVEL from the day, and proven. */
const daily = new Map<number, Cave>();
export function dailyCave(day: number): Cave {
    let cv = daily.get(day);
    if (!cv) {
        const date = new Date(day * 864e5).toISOString().slice(0, 10);
        daily.set(day, (cv = { ...proven(DAILY_LEVEL, Math.imul(day, 2654435761) >>> 0), name: `Daily cave ${date}` }));
    }
    return cv;
}

/** A fresh gem rush cave (a random seed each time; no exit, so nothing to prove). */
export function rushCave(seed: number): Cave {
    for (let attempt = 0; ; attempt++) {
        const cv = generateAttempt(RUSH_LEVEL, attempt, seed);
        if (cv) return { ...cv, name: "Gem rush" };
    }
}

/** The intro card's tip for cave n (authored caves only). */
export const tipFor = (n: number) => AUTHORED[n]?.tip ?? "";

function authored(n: number): Cave {
    const a = AUTHORED[n];
    const d = difficulty(n);
    return parseCave(a.rows, {
        n,
        name: a.name,
        need: a.need,
        time: a.time,
        gemValue: d.gemValue,
        bonusValue: d.bonusValue,
        intermission: isIntermission(n),
        seed: (n * 7919 + 1337) >>> 0,
    });
}

function proven(n: number, base?: number): Cave {
    let last: Cave | null = null;
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        const cv = generateAttempt(n, attempt, base);
        if (!cv) continue;
        last = cv;
        let s = solve(cv);
        if (!s.ok && s.got >= MIN_NEED) {
            cv.need = Math.min(cv.need, s.got);
            s = solve(cv);
        }
        if (s.ok) {
            cv.solved = s.seconds;
            return cv;
        }
    }
    return last ?? { ...authored(0), n, name: caveName(n) };
}
