/**
 * Game — the rules: one cave's live cells, the digger, falling rocks, creatures, clock and score.
 *
 * Purpose
 *   Owns all mutable gameplay state and advances it only through update(dt, input). Pure: no
 *   DOM, no three.js, so it runs headless in scripts/check.ts. Rendering reads it, never writes.
 *
 * Operations
 *   - new Game(n, { demo, skill, cave, mode, caves }): starts at cave n (0-based; `cave` overrides
 *     it, for the solver). `caves(n)` supplies caves when none is given and when a classic run
 *     moves on (main.ts passes world/levels.ts caveFor; injected, so core never imports the
 *     levels and their solver, which imports this). Demo games (the title screen's attract mode)
 *     run the cave with no digger and no clock. `skill` (SKILLS) sets the quota share (`need`),
 *     the clock and starting lives.
 *   - hurry(): a fresh press with the digger standing runs the next tick at once (no start lag).
 *   - update(dt, input): accumulates real time × pace and runs fixed ticks (TICK, 8 Hz at pace 1:
 *     one cell a tick).
 *   - tick: one scan of every cell, top row to bottom, left to right (the classic order). A cell
 *     moved into is marked scanned so nothing moves twice in a tick. By tile:
 *       boulder / gem  falls into space; rolls off anything round (boulder, gem, brick) when the
 *                      side and the cell below it are clear; a falling one crushes the digger
 *                      or a creature beneath it (explosion), and drops through an active magic
 *                      wall changed (boulder ⇄ gem).
 *       hunter         turns left when it can, else goes ahead, else turns right (it hugs the
 *                      wall on its left); explodes into space next to the digger or amoeba.
 *       gem bug        the mirror image (hugs the right wall); explodes into nine gems.
 *       amoeba         grows into dirt and space, slowly, then fast after cave.amoebaSlow; boxed in,
 *                      it turns to gems, grown too big (AMOEBA_MAX) it turns to boulders.
 *       explosion      a few ticks of fire, then space (or a gem). Steel and the exit survive;
 *                      catching the digger, or the inbox before it hatches, costs a life.
 *       inbox          flashes for INBOX_TICKS, then the digger appears.
 *       digger         moves, digs dirt, collects gems, pushes a boulder sideways into space
 *                      (one try in PUSH_ODDS a tick), and with snap held grabs or digs the cell
 *                      next to it without moving. Into the open exit completes the cave.
 *   - phases: play → dead (explodes; 2 s, then a restart or game over) / complete (`result` holds
 *     the cave's points and 1-3 stars; the clock is paid out as score, a TALLY share a tick, each
 *     a "bonus" event with the seconds paid as its strength, then the next cave) / over.
 *   - dx / dy: where each cell's contents moved from this tick, so the view can interpolate.
 *   - onEvent(e, c, r, strength): one callback for sounds and effects, with the cell it happened
 *     in; landings (thud / clink) carry how many cells the rock fell.
 *
 * Usage
 *   main.ts: game.update(dt, readInput()); view.sync(game) every frame.
 *
 * Highlights
 *   - Intermissions (every fifth cave): dying there costs no life, finishing earns one.
 *   - Extra life every 500 points.
 *   - Randomness (pushes, amoeba) is seeded from the cave and the attempt, so checks repeat.
 *
 * See also: world/caves.ts (generation, tiles), render/view.ts; CONTRIBUTING.md "6. Rules".
 */
import { rng } from "./random";
import { T, type Cave } from "../world/caves";
import { decode, encode } from "./replay";

export type GameEvent =
    | "born"
    | "dig"
    | "gem"
    | "open"
    | "push"
    | "thud"
    | "clink"
    | "boom"
    | "magic"
    | "amoeba"
    | "die"
    | "timeout"
    | "complete"
    | "bonus"
    | "extra"
    | "pickup"
    | "fuse"
    | "unlock"
    | "flood"
    | "rewind"
    | "over";
export type Phase = "play" | "dead" | "complete" | "over";

export interface Input {
    up: boolean;
    down: boolean;
    left: boolean;
    right: boolean;
    /** Grab / dig the cell in the held direction without moving. */
    snap: boolean;
    /** Arm a bomb (one tick's pulse): it is left burning in the cell the digger next steps out of. */
    bomb?: boolean;
}

/**
 * How a run is played: classic (cave after cave), single (one cave: the daily cave, an editor or
 * shared cave; finishing it ends the run) or rush (gem rush: RUSH_SECONDS to collect all you can,
 * no exit; the score is the gems).
 */
export type Mode = "classic" | "single" | "rush";
export const RUSH_SECONDS = 60;

/** Seconds per tick. */
export const TICK = 0.125;
export const INBOX_TICKS = 16;
export const BOOM_TICKS = 5;
/** Ticks a dropped bomb burns before it goes off. */
export const BOMB_FUSE = 16;
/** Odds per tick that a rock resting on slime seeps through it, and that an expanding wall grows. */
export const SLIME_ODDS = 0.08,
    GROW_ODDS = 0.12;
/** Seconds of play Easy rewinds instead of losing a life (once per cave). */
export const REWIND_SECONDS = 3;
export const PUSH_ODDS = 4;
/** Amoeba growth odds per cell per tick: slow, then fast. */
export const AMOEBA_SLOW = 0.03,
    AMOEBA_FAST = 0.2;
/** Amoeba this big turns to boulders. */
export const AMOEBA_MAX = 200;
export const EXTRA_LIFE = 500;
export const START_LIVES = 3;
export const DEAD_PAUSE = 2.2;
export const TIME_POINTS = 2;
/**
 * The clock pays out 1 / TALLY of what's left each tick (at least 2 s), so even a full clock is
 * counted down in about two seconds, slowing as it nears zero. Whole seconds per tick, so the
 * total paid is exactly ceil(time) seconds, as `result.points` counts it.
 */
export const TALLY = 3;
/**
 * Boulder / gem aux bits: bit 0 falling; bits 2-4 a look variant that travels with the object;
 * bits 5-7 cells fallen so far (capped at 7), reported with the landing so impacts can scale.
 */
export const FALL = 1;
const DROP = 5;
/** Gems over the quota for a cave's third star, and the share of the clock left for its second. */
export const STAR_GEMS = 5,
    STAR_TIME = 0.3;

export type Skill = "easy" | "normal" | "hard";
/**
 * Difficulty settings: the share of the quota asked for, the clock (scaled, but on Hard never
 * under SOLVE_MARGIN × the time the solver needed), and starting lives.
 */
export const SKILLS: Record<Skill, { need: number; time: number; lives: number }> = {
    easy: { need: 0.75, time: 1.3, lives: 5 },
    normal: { need: 1, time: 1, lives: START_LIVES },
    hard: { need: 1, time: 0.75, lives: START_LIVES },
};
export const SOLVE_MARGIN = 1.25;

/** A cleared cave's result: points earned there (with the time bonus) and 1-3 stars. */
export interface CaveResult {
    points: number;
    stars: number;
}

/** Direction offsets, in aux order: 0 up, 1 right, 2 down, 3 left. */
const DC = [0, 1, 0, -1],
    DR = [-1, 0, 1, 0];
const round = (t: number) => t === T.BOULDER || t === T.GEM || t === T.BRICK;

export class Game {
    n = 0;
    cave!: Cave;
    w = 0;
    h = 0;
    cells!: Uint8Array;
    /** Per cell: creature direction, boulder / gem fall bit + variant, explosion / inbox stage. */
    aux!: Uint8Array;
    /** Cell offset each cell's contents moved by this tick (for interpolation). */
    dx!: Int8Array;
    dy!: Int8Array;
    private scanned!: Uint8Array;
    private mark = 0;
    /** The digger's cell, facing (1 right, -1 left), and what it did last tick. */
    pc = 0;
    pr = 0;
    face = 1;
    act: "idle" | "walk" | "dig" | "push" | "snap" = "idle";
    /** Ticks since the digger last did anything (idle fidgets). */
    idle = 0;
    alive = false;
    got = 0;
    /** `clock` when the last gem was collected (the view's cheer). */
    gotAt = -Infinity;
    exitOpen = false;
    magic: "dormant" | "active" | "spent" = "dormant";
    magicLeft = 0;
    amoebaCount = 0;
    score = 0;
    lives = START_LIVES;
    phase: Phase = "play";
    /** Seconds left on the clock; `clock` is seconds in this cave (animation time). */
    time = 0;
    clock = 0;
    timer = 0;
    ticks = 0;
    deaths = 0;
    readonly demo: boolean;
    /**
     * Game seconds per real second. Below 1 the whole cave runs slower (digger, rocks, creatures
     * and clock together), so the puzzle and the moves it allows are unchanged. main.ts slows
     * touch play (TOUCH_PACE).
     */
    pace = 1;
    readonly skill: Skill;
    readonly mode: Mode;
    /** Bombs carried; the cell a bomb is armed in (-1 none); a key carried. */
    bombs = 0;
    armed = -1;
    hasKey = false;
    /** Rows at and below this are under water (h: no flood yet). */
    floodRow = 0;
    /**
     * Every tick's input since the cave (re)loaded, encoded (core/replay.ts). With the cave and
     * `attemptDeaths` (which seeds the randomness) it replays the attempt exactly.
     */
    trace: number[] = [];
    attemptDeaths = 0;
    /** Easy's one rewind per cave: used, and pending (a death waiting to be undone). */
    private rewound = false;
    private rewindDue = false;
    private start = { score: 0, lives: 0, nextExtra: 0 };
    /** Gems the exit asks for in this cave, after the difficulty setting. */
    need = 0;
    /** Set when the cave is completed; main.ts records it. */
    result: CaveResult | null = null;
    /** `strength` is how far a rock fell (thud / clink), else 0. */
    onEvent: (e: GameEvent, c: number, r: number, strength?: number) => void = () => {};
    private caveStart = 0;
    private acc = 0;
    private nextExtra = EXTRA_LIFE;
    private rand: () => number = Math.random;

    /**
     * Where cave n comes from when a run moves on or starts without one (world/levels.ts caveFor,
     * passed in by the caller so this module needn't import the levels, whose solver imports it).
     */
    private caves?: (n: number) => Cave;

    constructor(
        n = 0,
        opts: { demo?: boolean; skill?: Skill; cave?: Cave; mode?: Mode; caves?: (n: number) => Cave } = {}
    ) {
        this.demo = !!opts.demo;
        this.skill = opts.skill ?? "normal";
        this.mode = opts.mode ?? "classic";
        this.lives = SKILLS[this.skill].lives;
        this.caves = opts.caves;
        this.load(n, opts.cave);
    }

    private caveAt(n: number): Cave {
        if (!this.caves) throw new Error(`Game: cave ${n} needed, but no cave source was given`);
        return this.caves(n);
    }

    /** 0..1 between the last tick and the next. */
    get alpha() {
        return this.acc / TICK;
    }
    get left() {
        return Math.max(0, this.need - this.got);
    }

    /** Load cave n; `cv` overrides the cave itself (a restart reuses the current one). */
    load(n: number, cv = this.caveAt(n), rewinding = false) {
        if (!rewinding) this.rewound = false;
        this.rewindDue = false;
        this.start = { score: this.score, lives: this.lives, nextExtra: this.nextExtra };
        this.attemptDeaths = this.deaths;
        this.trace = [];
        this.bombs = 0;
        this.armed = -1;
        this.hasKey = false;
        this.floodRow = cv.h;
        this.n = n;
        this.cave = cv;
        this.w = cv.w;
        this.h = cv.h;
        this.cells = cv.cells.slice();
        const size = this.cells.length;
        this.aux = new Uint8Array(size);
        this.dx = new Int8Array(size);
        this.dy = new Int8Array(size);
        this.scanned = new Uint8Array(size);
        this.rand = rng(cv.seed + this.deaths * 7 + 1);
        for (let i = 0; i < size; i++) {
            const t = this.cells[i];
            if (t === T.BOULDER || t === T.GEM) this.aux[i] = Math.floor(this.rand() * 8) << 2;
            if (t === T.HUNTER) this.aux[i] = 3;
            if (t === T.GEMBUG) this.aux[i] = 2;
        }
        const s = cv.start;
        if (this.demo) this.cells[s.r * cv.w + s.c] = T.DIRT;
        this.pc = s.c;
        this.pr = s.r;
        this.face = 1;
        this.act = "idle";
        this.idle = 0;
        this.alive = false;
        this.got = 0;
        this.gotAt = -Infinity;
        this.exitOpen = false;
        this.magic = "dormant";
        this.magicLeft = 0;
        this.amoebaCount = 0;
        const sk = SKILLS[this.skill];
        this.need = Math.max(1, Math.ceil(cv.need * sk.need));
        this.time = Math.max(Math.round(cv.time * sk.time), Math.ceil((cv.solved ?? 0) * SOLVE_MARGIN));
        if (this.mode === "rush") {
            this.need = Infinity; // the exit never opens: it's all about the gems
            this.time = RUSH_SECONDS;
        }
        this.result = null;
        this.caveStart = this.score;
        this.clock = 0;
        this.timer = 0;
        this.ticks = 0;
        this.phase = "play";
        this.acc = 0;
    }

    /**
     * A fresh press while the digger stands still: run the next tick at once instead of waiting
     * up to a whole tick, so the first step starts the moment you press. It only shifts when the
     * next tick happens; ticks stay the unit of play, so replays and the solver are unaffected.
     */
    hurry() {
        if (this.alive && this.phase === "play" && this.idle > 0) this.acc = Math.max(this.acc, TICK);
    }

    /** Run the ticks real time `dt` allows. `input` may be a function, asked once per tick (replays). */
    update(dt: number, input: Input | (() => Input)) {
        // A cleared cave's payout runs at full speed: the slower touch pace is for steering only.
        this.acc += Math.min(dt, 0.25) * (this.phase === "complete" ? 1 : this.pace);
        while (this.acc >= TICK) {
            this.acc -= TICK;
            this.tick(typeof input === "function" ? input() : input);
        }
    }

    tick(inp: Input) {
        if (!this.demo && this.phase === "play") this.trace.push(encode(inp));
        this.ticks++;
        this.clock += TICK;
        this.dx.fill(0);
        this.dy.fill(0);
        if (++this.mark > 255) {
            this.mark = 1;
            this.scanned.fill(0);
        }
        if (this.phase === "over") return;
        if (this.phase === "dead" && (this.timer -= TICK) <= 0) {
            if (this.rewindDue) return this.rewind();
            if (this.cave.intermission && this.mode === "classic") return this.load(this.n + 1);
            if (this.lives > 0) return this.load(this.n, this.cave);
            this.phase = "over";
            return this.onEvent("over", this.pc, this.pr);
        }
        if (this.phase === "complete") {
            if (this.time > 0) {
                const d = Math.min(this.time, Math.max(2, Math.ceil(this.time / TALLY)));
                this.time -= d;
                this.add(Math.ceil(d) * TIME_POINTS);
                this.onEvent("bonus", this.pc, this.pr, Math.ceil(d));
            } else if ((this.timer -= TICK) <= 0) {
                if (this.mode === "classic") return this.load(this.n + 1);
                this.phase = "over";
                this.onEvent("over", this.pc, this.pr);
            }
            return;
        }
        if (this.phase === "play" && !this.demo && this.alive) {
            this.time = Math.max(0, this.time - TICK);
            if (this.time <= 0 && this.mode === "rush") {
                // Gem rush ends on the bell, not in an explosion.
                this.alive = false;
                this.result = { points: this.got, stars: 0 };
                this.phase = "over";
                return this.onEvent("over", this.pc, this.pr);
            }
            if (this.time <= 0) {
                this.onEvent("timeout", this.pc, this.pr);
                this.explode(this.pr * this.w + this.pc, T.BOOM);
            }
        }
        // The flood: once it starts it rises a row every floodEvery seconds; under water, the digger drowns.
        const cv = this.cave;
        if (cv.floodAt !== undefined && cv.floodEvery && this.clock >= cv.floodAt && !this.demo) {
            const row = Math.max(1, this.h - 1 - Math.floor((this.clock - cv.floodAt) / cv.floodEvery));
            if (this.floodRow === this.h) this.onEvent("flood", this.pc, row);
            this.floodRow = row;
            if (this.alive && this.phase === "play" && this.pr >= row) this.explode(this.pr * this.w + this.pc, T.BOOM);
        }
        if (this.magic === "active" && (this.magicLeft -= TICK) <= 0) this.magic = "spent";

        const { w, h, cells } = this;
        let amoebas = 0,
            canGrow = false;
        for (let r = 0; r < h; r++)
            for (let c = 0; c < w; c++) {
                const i = r * w + c;
                if (this.scanned[i] === this.mark) continue;
                switch (cells[i]) {
                    case T.BOULDER:
                    case T.GEM:
                        this.rock(i);
                        break;
                    case T.HUNTER:
                    case T.GEMBUG:
                        this.creature(i);
                        break;
                    case T.LIT:
                        if (++this.aux[i] >= BOMB_FUSE) this.explode(i, T.BOOM);
                        break;
                    case T.GROW:
                        for (const s of [-1, 1])
                            if (cells[i + s] === T.SPACE && this.rand() < GROW_ODDS) {
                                cells[i + s] = T.GROW;
                                this.scanned[i + s] = this.mark;
                            }
                        break;
                    case T.AMOEBA: {
                        amoebas++;
                        const p = this.clock < this.cave.amoebaSlow ? AMOEBA_SLOW : AMOEBA_FAST;
                        for (let d = 0; d < 4; d++) {
                            const t = cells[i + DC[d] + DR[d] * w];
                            if (t === T.SPACE || t === T.DIRT) canGrow = true;
                        }
                        if (this.rand() < p) {
                            const d = Math.floor(this.rand() * 4);
                            const j = i + DC[d] + DR[d] * w;
                            if (cells[j] === T.SPACE || cells[j] === T.DIRT) {
                                cells[j] = T.AMOEBA;
                                this.scanned[j] = this.mark;
                            }
                        }
                        break;
                    }
                    case T.BOOM:
                    case T.BOOM_GEM:
                        if (++this.aux[i] >= BOOM_TICKS) {
                            cells[i] = cells[i] === T.BOOM_GEM ? T.GEM : T.SPACE;
                            this.aux[i] = cells[i] === T.GEM ? Math.floor(this.rand() * 8) << 2 : 0;
                        }
                        break;
                    case T.INBOX:
                        if (++this.aux[i] >= INBOX_TICKS) {
                            cells[i] = T.PLAYER;
                            this.aux[i] = 0;
                            this.alive = true;
                            this.onEvent("born", c, r);
                        }
                        break;
                    case T.PLAYER:
                        this.player(i, inp);
                        break;
                }
            }
        this.amoebaCount = amoebas;
        if (amoebas && (amoebas >= AMOEBA_MAX || !canGrow)) {
            const to = amoebas >= AMOEBA_MAX ? T.BOULDER : T.GEM;
            for (let i = 0; i < cells.length; i++) if (cells[i] === T.AMOEBA) cells[i] = to;
            this.onEvent("amoeba", this.pc, this.pr);
        }
    }

    private move(from: number, to: number) {
        const { w } = this;
        this.cells[to] = this.cells[from];
        this.aux[to] = this.aux[from];
        this.cells[from] = T.SPACE;
        this.aux[from] = 0;
        this.scanned[to] = this.mark;
        this.dx[to] = (to % w) - (from % w);
        this.dy[to] = Math.floor(to / w) - Math.floor(from / w);
    }

    private rock(i: number) {
        const { w, cells, aux } = this;
        const below = i + w,
            b = cells[below];
        const falling = aux[i] & FALL;
        if (b === T.SPACE) {
            this.move(i, below);
            const d = Math.min(7, ((aux[below] >> DROP) & 7) + 1);
            aux[below] = (aux[below] & 0x1f) | FALL | (d << DROP);
            return;
        }
        if (falling) {
            if (b === T.PLAYER || b === T.HUNTER || b === T.GEMBUG) {
                this.explode(below, b === T.GEMBUG ? T.BOOM_GEM : T.BOOM);
                return;
            }
            if (b === T.MAGIC && this.magic !== "spent") {
                if (this.magic === "dormant") {
                    this.magic = "active";
                    this.magicLeft = this.cave.magicTime;
                    this.onEvent("magic", i % w, Math.floor(i / w));
                }
                const two = below + w;
                const t = cells[i];
                cells[i] = T.SPACE;
                if (cells[two] === T.SPACE) {
                    cells[two] = t === T.BOULDER ? T.GEM : T.BOULDER;
                    aux[two] = (aux[i] & ~FALL) | FALL;
                    this.scanned[two] = this.mark;
                    this.dy[two] = 2;
                }
                aux[i] = 0;
                return;
            }
            const d = (aux[i] >> DROP) & 7;
            aux[i] &= 0x1f & ~FALL;
            this.onEvent(cells[i] === T.GEM ? "clink" : "thud", i % w, Math.floor(i / w), d);
            return;
        }
        // Slime lets a resting rock seep through to the space beneath it, now and then.
        if (b === T.SLIME) {
            if (cells[below + w] === T.SPACE && this.rand() < SLIME_ODDS) {
                this.move(i, below + w);
                aux[below + w] = (aux[below + w] & 0x1f) | FALL;
                this.dy[below + w] = 2;
            }
            return;
        }
        // A conveyor carries a resting rock along it.
        if (b === T.BELT_L || b === T.BELT_R) {
            const s = b === T.BELT_L ? -1 : 1;
            if (cells[i + s] === T.SPACE) this.move(i, i + s);
            return;
        }
        if (round(b))
            for (const s of [-1, 1])
                if (cells[i + s] === T.SPACE && cells[below + s] === T.SPACE) {
                    this.move(i, i + s);
                    aux[i + s] |= FALL;
                    return;
                }
    }

    private creature(i: number) {
        const { w, cells, aux } = this;
        const hunter = cells[i] === T.HUNTER;
        for (let d = 0; d < 4; d++) {
            const t = cells[i + DC[d] + DR[d] * w];
            if (t === T.PLAYER || t === T.AMOEBA) return this.explode(i, hunter ? T.BOOM : T.BOOM_GEM);
        }
        const dir = aux[i] & 3;
        const turn = hunter ? (dir + 3) & 3 : (dir + 1) & 3;
        const ahead = i + DC[dir] + DR[dir] * w,
            side = i + DC[turn] + DR[turn] * w;
        if (cells[side] === T.SPACE) {
            aux[i] = turn;
            this.move(i, side);
        } else if (cells[ahead] === T.SPACE) this.move(i, ahead);
        else aux[i] = hunter ? (dir + 1) & 3 : (dir + 3) & 3;
    }

    private player(i: number, inp: Input) {
        const { w, cells } = this;
        if (this.phase !== "play") return;
        const d = inp.up ? 0 : inp.right ? 1 : inp.down ? 2 : inp.left ? 3 : -1;
        this.act = "idle";
        if (d < 0) return void this.idle++;
        this.idle = 0;
        if (d === 1 || d === 3) this.face = d === 1 ? 1 : -1;
        const j = i + DC[d] + DR[d] * w;
        const c = j % w,
            r = Math.floor(j / w);
        const t = cells[j];
        const step = () => {
            this.move(i, j);
            this.pc = c;
            this.pr = r;
            // An armed bomb is left burning in the cell just stepped out of.
            if (this.armed === i) {
                cells[i] = T.LIT;
                this.aux[i] = 0;
                this.armed = -1;
                this.bombs--;
                this.onEvent("fuse", i % w, Math.floor(i / w));
            }
        };
        if (inp.bomb && this.bombs > 0 && this.armed < 0) this.armed = i;
        if (t === T.SPACE || t === T.DIRT) {
            if (t === T.DIRT) this.onEvent("dig", c, r);
            if (inp.snap) {
                cells[j] = T.SPACE;
                this.act = "snap";
            } else {
                step();
                this.act = t === T.DIRT ? "dig" : "walk";
            }
        } else if (t === T.GEM) {
            cells[j] = T.SPACE;
            this.collect(c, r);
            if (inp.snap) this.act = "snap";
            else (step(), (this.act = "walk"));
        } else if (t === T.BOMB || t === T.KEY) {
            if (t === T.BOMB) this.bombs++;
            else this.hasKey = true;
            cells[j] = T.SPACE;
            this.onEvent("pickup", c, r);
            if (inp.snap) this.act = "snap";
            else (step(), (this.act = "walk"));
        } else if (t === T.DOOR && this.hasKey && !inp.snap) {
            cells[j] = T.SPACE;
            this.onEvent("unlock", c, r);
            step();
            this.act = "walk";
        } else if (t === T.EXIT && this.exitOpen && !inp.snap) {
            step();
            cells[j] = T.EXIT;
            this.phase = "complete";
            this.timer = 0.8;
            this.alive = false;
            const full = Math.max(Math.round(this.cave.time * SKILLS[this.skill].time), 1);
            this.result = {
                points: this.score - this.caveStart + Math.ceil(this.time) * TIME_POINTS,
                stars: 1 + (this.time >= full * STAR_TIME ? 1 : 0) + (this.got >= this.need + STAR_GEMS ? 1 : 0),
            };
            if (this.cave.intermission) {
                this.lives++;
                this.onEvent("extra", c, r);
            }
            this.onEvent("complete", c, r);
        } else if (t === T.BOULDER && (d === 1 || d === 3) && !inp.snap) {
            this.act = "push";
            const k = j + DC[d];
            if (cells[k] === T.SPACE && !(this.aux[j] & FALL) && this.rand() * PUSH_ODDS < 1) {
                this.move(j, k);
                step();
                this.onEvent("push", c, r);
            }
        }
    }

    private collect(c: number, r: number) {
        this.got++;
        this.gotAt = this.clock;
        this.add(this.got > this.need ? this.cave.bonusValue : this.cave.gemValue);
        if (!this.exitOpen && this.got >= this.need) {
            this.exitOpen = true;
            this.onEvent("open", this.cave.exit.c, this.cave.exit.r);
        } else this.onEvent("gem", c, r);
    }

    /** A 3 × 3 blast (steel and the exit survive). Catching the digger or its inbox loses a life. */
    explode(center: number, to: typeof T.BOOM | typeof T.BOOM_GEM) {
        const { w, cells } = this;
        const c0 = center % w,
            r0 = Math.floor(center / w);
        for (let r = r0 - 1; r <= r0 + 1; r++)
            for (let c = c0 - 1; c <= c0 + 1; c++) {
                if (c < 0 || r < 0 || c >= w || r >= this.h) continue;
                const j = r * w + c;
                if (cells[j] === T.STEEL || cells[j] === T.EXIT) continue;
                // Catching the digger, or the inbox before it hatches (else it never would), is a death.
                if (cells[j] === T.PLAYER || cells[j] === T.INBOX) this.die();
                cells[j] = to;
                this.aux[j] = 0;
                this.scanned[j] = this.mark;
                this.dx[j] = this.dy[j] = 0;
            }
        this.onEvent("boom", c0, r0);
    }

    private die() {
        if (this.phase !== "play") return;
        this.phase = "dead";
        this.alive = false;
        this.timer = DEAD_PAUSE;
        // Easy forgives one death per cave: the run rewinds a few seconds instead.
        if (this.skill === "easy" && !this.rewound && this.trace.length > REWIND_SECONDS / TICK) {
            this.rewindDue = true;
            return this.onEvent("die", this.pc, this.pr);
        }
        this.deaths++;
        if (!this.cave.intermission) this.lives--;
        this.onEvent("die", this.pc, this.pr);
    }

    /**
     * Rebuild this attempt as it was REWIND_SECONDS before the death: reload the cave with the
     * attempt's seed and score, and re-run its recorded inputs silently (the rules are deterministic).
     */
    private rewind() {
        const keep = this.trace.slice(0, this.trace.length - REWIND_SECONDS / TICK);
        const quiet = this.onEvent;
        this.onEvent = () => {};
        this.deaths = this.attemptDeaths;
        this.score = this.start.score;
        this.lives = this.start.lives;
        this.nextExtra = this.start.nextExtra;
        this.load(this.n, this.cave, true);
        this.rewound = true;
        for (const v of keep) this.tick(decode(v));
        this.onEvent = quiet;
        this.onEvent("rewind", this.pc, this.pr);
    }

    /** Give up the current attempt (pause menu Restart): the digger explodes where it stands. */
    restart() {
        if (this.phase !== "play") return;
        if (this.alive) this.explode(this.pr * this.w + this.pc, T.BOOM);
        else this.die();
    }

    private add(points: number) {
        this.score += points;
        while (this.score >= this.nextExtra) {
            this.nextExtra += EXTRA_LIFE;
            this.lives++;
            this.onEvent("extra", this.pc, this.pr);
        }
    }
}
