/**
 * check — headless asserts over the pure core (npm run check).
 *
 * Purpose
 *   Proves the generated caves are fair and the rules behave, without a browser. Runs under
 *   Node's native TypeScript support with scripts/ts-resolve.mjs for extensionless imports.
 *
 * Operations
 *   1. Caves 1-200 (six authored, the rest generated): every one finished by the solver bot; right size, steel border, one inbox and one exit, the exit
 *      reachable, the quota under the reachable gems, no creature near the start, intermissions
 *      every fifth cave, the same cave from the same number, and each mechanic not before its cave.
 *   2. The difficulty curve never eases, saturates at cave 50 and steps up each band.
 *   3. Rules, on small ASCII labs: the inbox hatches, and a blast that catches it is a death; boulders fall, roll off round things and
 *      crush; walking under a resting boulder is safe; pushing; digging and snapping; hunters
 *      hug the left wall and explode next to the digger; gem bugs explode into nine gems;
 *      the quota opens the exit and the exit completes the cave with a time bonus; amoeba
 *      boxed in turns to gems; magic walls turn boulders to gems; the clock runs out; lives run
 *      out into game over; intermission deaths are free; extra life every 500; pace scales game time; landings report the drop; difficulty settings and
 *      stars; bombs, keys and doors, slime, conveyors, growing walls and the flood; trace packing
 *      and an exact replay of a solver run; Easy's rewind; gem rush and single-cave mode.
 *   3b. The touch joypad (player/joy.ts): throw and angle hysteresis, flick steps, walking from
 *      the second tick, instant turns, the lifting thumb ignored; Game.hurry starts a standing digger at once.
 *   4. Voxel characters: the face builder emits only air-facing faces (and at SUB 2 keeps glow
 *      exact, with deterministic relief); the creature roster has
 *      unique ids, every species builds, none appears early, and each is met soon after its debut.
 *   5. GPU tiers on real devices' renderer strings, and the governor.
 *
 * Usage
 *   npm run check (exits non-zero on the first failure).
 *
 * See also: core/game.ts, world/caves.ts; CONTRIBUTING.md "11. Checks and tooling".
 */
import assert from "node:assert/strict";
import { caveName, generate, MINI, parseCave, reachable, SIZE, START_SAFE, T } from "../src/world/caves";
import { AUTHORED, caveFor } from "../src/world/levels";
import { solve } from "../src/world/solver";
import {
    BOMB_FUSE,
    BOOM_TICKS,
    Game,
    RUSH_SECONDS,
    SKILLS,
    SOLVE_MARGIN,
    TICK,
    TIME_POINTS,
    type GameEvent,
    type Input,
} from "../src/core/game";
import { decode, pack, unpack } from "../src/core/replay";
import { addLocalScore, LOCAL_MAX, localQualifies, save } from "../src/store/local_scores";
import { joyDirection, JoyPad } from "../src/player/joy";
import { difficulty, isIntermission, MAX_DIFFICULTY_AT, MECHANICS, type Difficulty } from "../src/core/difficulty";
import { CREATURES, creatureFor } from "../src/render/characters";
import { setVoxelDetail, voxelFaces } from "../src/render/voxel";
import { classifyGpu, Governor, TIER_SETTINGS, type Tier } from "../src/render/tier";

const none: Input = { up: false, down: false, left: false, right: false, snap: false };
const go = (k: keyof Input, snap = false): Input => ({ ...none, [k]: true, snap });

// 1. Generated caves.
{
    const t0 = performance.now();
    for (let n = 0; n < 200; n++) {
        const cv = caveFor(n);
        const { w, h, cells } = cv;
        const size = isIntermission(n) ? MINI : SIZE;
        assert.equal(cv.intermission, isIntermission(n));
        assert.deepEqual([w, h], [size.w, size.h], `cave ${n + 1}: size`);
        for (let c = 0; c < w; c++) assert.ok(cells[c] === T.STEEL && cells[(h - 1) * w + c] === T.STEEL);
        for (let r = 0; r < h; r++) assert.ok(cells[r * w] === T.STEEL && cells[r * w + w - 1] === T.STEEL);
        assert.equal(cells.filter((t) => t === T.INBOX).length, 1, `cave ${n + 1}: one inbox`);
        assert.equal(cells.filter((t) => t === T.EXIT).length, 1, `cave ${n + 1}: one exit`);
        const seen = reachable(cv);
        assert.ok(seen[cv.exit.r * w + cv.exit.c], `cave ${n + 1}: exit unreachable`);
        let found = 0;
        for (let i = 0; i < cells.length; i++) if (seen[i] && cells[i] === T.GEM) found++;
        assert.ok(cv.need + 3 <= found, `cave ${n + 1}: quota ${cv.need} vs ${found} reachable gems`);
        for (let i = 0; i < cells.length; i++) {
            if (cells[i] !== T.HUNTER && cells[i] !== T.GEMBUG && cells[i] !== T.AMOEBA) continue;
            const d = Math.max(Math.abs((i % w) - cv.start.c), Math.abs(Math.floor(i / w) - cv.start.r));
            assert.ok(d >= START_SAFE, `cave ${n + 1}: a creature starts next to the inbox`);
        }
        assert.ok(cv.time > 0 && cv.need > 0 && cv.name.length > 0);
        assert.equal(cv.name, caveName(n), "cave select's name matches the cave");
        // Proven finishable: authored caves here, generated ones by world/levels.ts as they're made.
        const proof = n < AUTHORED.length ? solve(cv).ok : cv.solved !== undefined;
        assert.ok(proof, `cave ${n + 1}: the solver couldn't finish it`);
    }
    assert.deepEqual(generate(7).cells, generate(7).cells, "the same cave every time");
    const has = (n: number, t: number) => caveFor(n).cells.includes(t);
    for (let n = 0; n < MECHANICS.hunters; n++) assert.ok(!has(n, T.HUNTER), "no hunters before their cave");
    for (let n = 0; n < MECHANICS.gembugs; n++) assert.ok(!has(n, T.GEMBUG), "no gem bugs before their cave");
    for (let n = 0; n < MECHANICS.amoeba; n++) assert.ok(!has(n, T.AMOEBA), "no amoeba before its cave");
    for (let n = 0; n < MECHANICS.magic; n++) assert.ok(!has(n, T.MAGIC), "no magic wall before its cave");
    const LATER = [
        ["bombs", T.BOMB],
        ["keys", T.KEY],
        ["belts", T.BELT_L, T.BELT_R],
        ["slime", T.SLIME],
        ["grow", T.GROW],
    ] as const;
    for (const [k, ...ts] of LATER) {
        const any = (n: number) => ts.some((t) => has(n, t));
        for (let n = 0; n < MECHANICS[k]; n++) assert.ok(!any(n), `no ${k} before cave ${MECHANICS[k] + 1}`);
        assert.ok(any(MECHANICS[k]), `${k} arrive in their debut cave`);
    }
    for (let n = 0; n < MECHANICS.flood; n++) assert.equal(caveFor(n).floodAt, undefined, "no flood before its cave");
    assert.ok(caveFor(MECHANICS.flood).floodAt !== undefined, "the flood arrives in its debut cave");
    for (const [k, t] of [
        ["hunters", T.HUNTER],
        ["gembugs", T.GEMBUG],
        ["amoeba", T.AMOEBA],
        ["magic", T.MAGIC],
    ] as const)
        assert.ok(has(MECHANICS[k], t), `${k} arrive in their debut cave`);
    assert.ok(
        [10, 11, 12, 13, 15, 16, 17, 18].some((n) => has(n, T.AMOEBA)),
        "amoeba appears"
    );
    assert.ok(
        [10, 11, 12, 13, 15, 16, 17, 18].some((n) => has(n, T.MAGIC)),
        "magic walls appear"
    );
    console.log(`  generated caves 1-200 in ${(performance.now() - t0).toFixed(0)} ms`);
}

// 2. The difficulty curve.
{
    const harder: (keyof Difficulty)[] = ["t", "boulders", "space", "walls", "hunters", "gembugs", "need"];
    const easier: (keyof Difficulty)[] = ["time"];
    for (let n = 1; n < MAX_DIFFICULTY_AT + 10; n++) {
        const a = difficulty(n - 1),
            b = difficulty(n);
        for (const k of harder) assert.ok(b[k] >= a[k], `${k} eased at cave ${n + 1}`);
        for (const k of easier) assert.ok(b[k] <= a[k], `${k} eased at cave ${n + 1}`);
    }
    assert.deepEqual(difficulty(MAX_DIFFICULTY_AT - 1), difficulty(MAX_DIFFICULTY_AT + 20), "saturates at 50");
    const step = difficulty(5).t - difficulty(4).t,
        creep = difficulty(4).t - difficulty(3).t;
    assert.ok(step > 2 * creep, "each band is a clear step up");
}

// 3. Rules.
function lab(rows: string[], o: Parameters<typeof parseCave>[1] = {}) {
    const g = new Game(0, { caves: caveFor });
    g.load(0, parseCave(rows, o));
    const events: GameEvent[] = [];
    g.onEvent = (e) => events.push(e);
    const run = (inp: Input, ticks: number) => {
        for (let i = 0; i < ticks; i++) g.tick(inp);
    };
    // Start with the digger already out of the inbox, so the labs' rocks move on cue.
    const s = g.cave.start;
    g.cells[s.r * g.w + s.c] = T.PLAYER;
    g.alive = true;
    return { g, events, run, at: (c: number, r: number) => g.cells[r * g.w + c] };
}
{
    const g = new Game(0, { caves: caveFor });
    g.load(0, parseCave(["WWWWW", "WP..W", "WWWWW"]));
    const events: GameEvent[] = [];
    g.onEvent = (e) => events.push(e);
    for (let i = 0; i < 16; i++) g.tick(none);
    assert.ok(g.alive && events.includes("born"), "the inbox hatches into the digger");
    assert.equal(g.cells[1 * g.w + 1], T.PLAYER);
}
{
    // A blast that catches the inbox before it hatches is a death, not a cave with no digger.
    const g = new Game(0, { caves: caveFor });
    g.load(0, parseCave(["WWWWWWW", "WP    W", "WWWWWWW"]));
    g.explode(1 * g.w + 2, T.BOOM); // a blast in the cell beside the inbox
    assert.equal(g.phase, "dead", "an exploded inbox costs a life");
    for (let i = 0; i < 20; i++) g.tick(none);
    assert.ok(g.cells.includes(T.INBOX), "and the cave restarts with a fresh inbox");
}
{
    // A boulder resting on the digger's head is safe...
    const { g, run } = lab(["WWWWW", "W o W", "W P W", "WWWWW"]);
    run(none, 3);
    assert.equal(g.phase, "play", "a resting boulder doesn't crush");
}
{
    // ...but one that is falling crushes: snap away the dirt holding it up.
    const { g, run } = lab(["WWWWW", "W o W", "W . W", "W P W", "WWWWW"]);
    run(go("up", true), 1);
    run(none, 2);
    assert.equal(g.phase, "dead", "a falling boulder crushes the digger");
}
{
    // Rolling: a boulder on a boulder rolls off into the clear side.
    const { run, at } = lab(["WWWWWW", "W.o  W", "W.o  W", "W.W.PW", "WWWWWW"]);
    run(none, 1);
    assert.equal(at(3, 1), T.BOULDER, "rolled right off the boulder below");
    run(none, 2);
    assert.equal(at(3, 2), T.BOULDER, "then fell");
}
{
    // Digging, collecting, pushing.
    const { g, events, run, at } = lab(["WWWWWWWW", "WP.do  W", "WWWWWWWW"], { need: 5 });
    run(go("right"), 1);
    assert.ok(events.includes("dig") && g.pc === 2, "digs and steps into dirt");
    run(go("right"), 1);
    assert.equal(g.got, 1, "collects a gem");
    assert.equal(g.score, 10);
    for (let i = 0; i < 80 && at(5, 1) !== T.BOULDER; i++) run(go("right"), 1);
    assert.equal(at(5, 1), T.BOULDER, "pushes a boulder into space");
    assert.equal(g.pc, 4);
}
{
    // Snap: grab a gem without moving.
    const { g, run, at } = lab(["WWWWW", "WPd.W", "WWWWW"], { need: 5 });
    run(go("right", true), 1);
    assert.ok(g.got === 1 && g.pc === 1 && at(2, 1) === T.SPACE, "snap takes the gem in place");
    assert.equal(g.gotAt, g.clock, "the pickup time is recorded (the view's cheer)");
}
{
    // A hunter in a clear loop follows the left-hand wall; meeting the digger, it explodes.
    const { g, run } = lab(["WWWWWWWWW", "W       W", "W WWWWW W", "Wf      W", "WWWWWWWWW", "WP.WWWWWW", "WWWWWWWWW"]);
    run(none, 30);
    assert.ok(g.cells.includes(T.HUNTER), "the hunter keeps patrolling");
    assert.equal(g.phase, "play");
}
{
    const { g, run } = lab(["WWWWWWW", "WP  f W", "WWWWWWW"]);
    run(none, 6);
    assert.equal(g.phase, "dead", "a hunter next to the digger explodes and takes it with it");
}
{
    // A gem bug crushed by a boulder bursts into nine gems.
    const { run, g } = lab(["WWWWW", "W o W", "W   W", "W   W", "W.b.W", "W...W", "WP..W", "WWWWW"]);
    g.aux[4 * g.w + 2] = 0; // facing up, toward the falling boulder
    run(none, 12);
    assert.ok(g.cells.filter((t) => t === T.GEM).length >= 6, "a gem bug blast leaves gems");
}
{
    // Collect the quota: the exit opens; walk in: complete, then the clock pays out.
    const { g, events, run } = lab(["WWWWWWW", "WPdd.XW", "WWWWWWW"], { need: 2 });
    run(go("right"), 2);
    assert.ok(g.exitOpen && events.includes("open"), "the quota opens the exit");
    run(go("right"), 2);
    assert.equal(g.phase, "complete", "the open exit completes the cave");
    // A full 999 s clock is the slowest payout; the whole finish (payout, then the hold) stays
    // under 3 s of game time (4 s at touch pace).
    g.time = 999;
    const before = g.score;
    let ticks = 0,
        paid = 0;
    for (; g.n === 0 && ticks < 100; ticks++) {
        run(none, 1);
        if (g.n === 0) paid = g.score - before;
    }
    assert.equal(paid, 999 * TIME_POINTS, "the payout is exactly the time bonus");
    assert.equal(g.n, 1, "the next cave loads");
    assert.ok(ticks * TICK <= 3, `a cleared cave moves on within 3 s (took ${ticks * TICK} s)`);
}
{
    // A closed exit is a wall.
    const { g, run } = lab(["WWWWWW", "WP.XdW", "WWWWWW"], { need: 1 });
    run(go("right"), 4);
    assert.equal(g.phase, "play");
    assert.equal(g.pc, 2, "the closed exit blocks");
}
{
    // Amoeba boxed in by brick turns into gems.
    const { g, events, run } = lab(["WWWWWW", "W#a#.W", "W###.W", "WP...W", "WWWWWW"]);
    run(none, 1);
    assert.ok(events.includes("amoeba") && !g.cells.includes(T.AMOEBA), "enclosed amoeba turns to gems");
    assert.ok(g.cells.includes(T.GEM));
}
{
    // A boulder through an active magic wall comes out as a gem.
    const { g, run, at } = lab(["WWWWW", "W o W", "W   W", "W M W", "W   W", "WWWWW", "WP..W", "WWWWW"]);
    run(none, 6);
    assert.equal(g.magic, "active", "the falling boulder wakes the wall");
    assert.equal(at(2, 4), T.GEM, "and drops out the bottom as a gem");
}
{
    // The clock runs out: the digger explodes. Lives run out: game over.
    const { g, events, run } = lab(["WWWWW", "WP..W", "WWWWW"]);
    g.time = 0.3;
    run(none, 4);
    assert.ok(events.includes("timeout") && g.phase === "dead", "out of time");
    assert.equal(g.lives, 2);
    g.lives = 0;
    run(none, Math.ceil(2.4 / TICK));
    assert.equal(g.phase, "over", "no lives left: game over");
}
{
    // Dying in an intermission costs nothing and moves on.
    const { g, run } = lab(["WWWWWWW", "WP  f W", "WWWWWWW"], { intermission: true });
    run(none, 6);
    assert.equal(g.phase, "dead");
    run(none, Math.ceil(2.4 / TICK));
    assert.ok(g.lives === 3 && g.n === 1, "intermission death is free and moves on");
}
{
    // A landing reports how far the rock fell.
    const g = new Game(0, { caves: caveFor });
    g.load(0, parseCave(["WWWWW", "W o W", "W   W", "W   W", "W   W", "W.P.W", "WWWWW"]));
    const s = g.cave.start;
    g.cells[s.r * g.w + s.c] = T.PLAYER;
    g.alive = true;
    g.cells[4 * g.w + 2] = T.DIRT; // something to land on, a cell above the digger
    const thuds: number[] = [];
    g.onEvent = (e, _c, _r, k) => e === "thud" && thuds.push(k ?? 0);
    for (let i = 0; i < 6; i++) g.tick(none);
    assert.deepEqual(thuds, [2], "a two-cell drop lands with strength 2");
}
{
    // Difficulty: Easy asks for fewer gems and gives more lives; Hard's clock never goes under
    // what the solver needed (with margin); a cleared cave scores stars.
    const cv = caveFor(10);
    const easy = new Game(10, { skill: "easy", caves: caveFor }),
        hard = new Game(10, { skill: "hard", caves: caveFor }),
        normal = new Game(10, { caves: caveFor });
    assert.ok(easy.need < normal.need && easy.lives === SKILLS.easy.lives, "Easy: smaller quota, more lives");
    assert.ok(
        hard.time < normal.time && hard.time >= (cv.solved ?? 0) * SOLVE_MARGIN,
        "Hard: less time, never too little"
    );
    const { g, run } = lab(["WWWWWWWWWWW", "WPdddddddXW", "WWWWWWWWWWW"], { need: 1 });
    run(go("right"), 9);
    assert.equal(g.phase, "complete");
    assert.deepEqual(g.result?.stars, 3, "fast and with five spare gems: three stars");
    assert.ok((g.result?.points ?? 0) > 0);
}
{
    // Bombs: pick one up, arm it, step away: it burns BOMB_FUSE ticks where you stood, then blows.
    const { g, events, run, at } = lab(["WWWWWWWWW", "WPB    .W", "WWWWWWWWW"], { need: 5 });
    run(go("right"), 1);
    assert.equal(g.bombs, 1, "picks up a bomb");
    run({ ...go("right"), bomb: true }, 1);
    assert.ok(at(2, 1) === T.LIT && g.bombs === 0 && events.includes("fuse"), "armed bomb is left burning");
    run(go("right"), 2);
    run(none, BOMB_FUSE + BOOM_TICKS); // the fuse, then the blast clearing
    assert.equal(at(2, 1), T.SPACE, "and goes off");
    assert.equal(g.phase, "play", "out of reach of the blast");
}
{
    // Keys open locked doors.
    const { g, events, run, at } = lab(["WWWWWWW", "WPD.kdW", "WWWWWWW"], { need: 5 });
    run(go("right"), 2);
    assert.equal(g.pc, 1, "a locked door blocks");
    const { g: g2, run: run2, at: at2 } = lab(["WWWWWWWW", "WPk.D.dW", "WWWWWWWW"], { need: 5 });
    run2(go("right"), 6);
    assert.ok(g2.hasKey && at2(4, 1) !== T.DOOR && g2.got === 1, "with the key, the door opens");
    void events;
    void at;
}
{
    // Slime lets a resting rock seep through; a conveyor carries one; expanding walls fill space.
    const sl = lab(["WWWWW", "W o W", "W s W", "W   W", "WP..W", "WWWWW"]);
    sl.run(none, 200);
    assert.equal(sl.at(2, 3), T.BOULDER, "the boulder seeped through the slime");
    const be = lab(["WWWWWWW", "W o   W", "W>>>>.W", "WP....W", "WWWWWWW"]);
    be.run(none, 6);
    assert.equal(be.at(5, 1), T.BOULDER, "the conveyor carried the boulder to its end");
    const gr = lab(["WWWWWWW", "W  g  W", "WP....W", "WWWWWWW"]);
    gr.run(none, 200);
    for (let c = 1; c <= 5; c++) assert.equal(gr.at(c, 1), T.GROW, "the expanding wall filled its row");
}
{
    // A rising flood drowns a digger caught under it.
    const { g, events, run } = lab(["WWWWW", "W...W", "W...W", "W...W", "WP..W", "WWWWW"], {
        floodAt: 0.5,
        floodEvery: 0.25,
    });
    run(none, 12);
    assert.ok(events.includes("flood") && g.phase === "dead", "the flood rises and drowns");
}
{
    // Replays: traces pack and unpack, and replaying the solver's inputs finishes the cave again.
    const t = [0, 0, 0, 0, 2, 2, 9, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 17];
    assert.deepEqual(unpack(pack(t)), t, "a trace survives packing");
    const cv = caveFor(9);
    const sol = solve(cv);
    const g = new Game(cv.n, { cave: cv });
    let k = 0;
    for (let i = 0; i < 20000 && g.phase !== "complete" && g.phase !== "over"; i++)
        g.tick(g.phase === "play" && k < sol.trace.length ? decode(sol.trace[k++]) : none);
    assert.equal(g.phase, "complete", "a recorded run replays to the same finish (the rules are deterministic)");
}
{
    // Easy rewinds a death once per cave: no life lost, play goes on.
    const g = new Game(0, { skill: "easy", caves: caveFor });
    g.load(0, parseCave(["WWWWWWWWWWWWW", "WP         fW", "WWWWWWWWWWWWW"], { need: 5 }));
    const events: GameEvent[] = [];
    g.onEvent = (e) => events.push(e);
    for (let i = 0; i < 200 && !events.includes("rewind"); i++) g.tick(none);
    assert.ok(events.includes("die") && events.includes("rewind"), "Easy rewinds a death");
    assert.equal(g.lives, SKILLS.easy.lives, "without losing a life");
    assert.equal(g.phase, "play");
}
{
    // Gem rush: the clock is RUSH_SECONDS and the bell ends the run with the gems as the score.
    const g = new Game(0, { mode: "rush", cave: parseCave(["WWWWW", "WPddW", "WWWWW"]) });
    assert.equal(g.time, RUSH_SECONDS);
    for (let i = 0; i < 16; i++) g.tick(none);
    g.tick(go("right"));
    for (let i = 0; i < RUSH_SECONDS / TICK + 4; i++) g.tick(none);
    assert.ok(g.phase === "over" && g.result?.points === 1, "rush ends on the bell, scoring the gems");
    // Single-cave mode ends the run when the cave is done, instead of loading the next.
    const one = new Game(0, { mode: "single", cave: parseCave(["WWWWW", "WPdXW", "WWWWW"], { need: 1 }) });
    for (let i = 0; i < 16; i++) one.tick(none);
    for (let i = 0; i < 80 && one.phase !== "over"; i++) one.tick(go("right"));
    assert.equal(one.phase, "over", "a single cave ends the run");
}
{
    // hurry(): a fresh press with the digger standing runs the next tick at once.
    const { g } = lab(["WWWWW", "WP..W", "WWWWW"]);
    g.tick(none); // standing: idle
    const t0 = g.ticks;
    g.hurry();
    g.update(0.001, go("right"));
    assert.ok(g.ticks === t0 + 1 && g.pc === 2, "the step starts the moment it's pressed");
    g.hurry();
    g.update(0.001, go("right"));
    assert.equal(g.ticks, t0 + 1, "but a walking digger keeps the tick rhythm");
}
{
    // Pace scales game time: at 0.75, one real second runs six ticks, not eight.
    const g = new Game(0, { caves: caveFor });
    g.load(0, parseCave(["WWWWW", "WP..W", "WWWWW"]));
    g.pace = 0.75;
    for (let i = 0; i < 20; i++) g.update(0.05, none);
    assert.equal(g.ticks, 6, "pace slows the ticks");
}
{
    // Extra life every 500 points.
    const { g, events, run } = lab(["WWWWW", "WPd.W", "WWWWW"], { need: 5 });
    g.score = 495;
    run(go("right"), 1);
    assert.ok(events.includes("extra") && g.lives === 4, "extra life at 500");
}

// 3b. The touch joypad: hysteresis on throw and angle, one step per flick, hold to walk, quick turns.
{
    assert.equal(joyDirection(0.3, 0, null), null, "a light touch doesn't engage");
    assert.equal(joyDirection(0.3, 0, "right"), "right", "but once engaged, a light touch holds");
    assert.equal(joyDirection(0.2, 0, "right"), null, "and below RELEASE it lets go");
    assert.equal(joyDirection(0.6, 0.65, "right"), "right", "wobble across the diagonal keeps the direction");
    assert.equal(joyDirection(0.45, 0.85, "right"), "up", "a clear push up turns");
    assert.equal(joyDirection(-0.8, 0.1, "right"), "left", "reversing on the same axis is immediate");
    const j = new JoyPad();
    j.move(1, 0, 0);
    assert.ok(j.fresh, "a press is fresh until a tick takes it");
    j.release(80);
    assert.equal(j.sample(), "right", "a flick released before the tick still steps");
    j.ticked();
    assert.ok(!j.fresh && j.sample() === null, "exactly once");
    j.move(0, 1, 1000);
    assert.equal(j.sample(), "up", "a hold steps at once...");
    j.ticked();
    assert.equal(j.sample(), "up", "...and still held at the next tick, walks: no stumble");
    j.ticked();
    j.move(1, 0, 1400);
    assert.equal(j.sample(), "right", "turning while walking takes effect at once");
    j.ticked();
    j.move(0, -1, 1600);
    j.release(1650);
    assert.equal(j.sample(), null, "a turn just before the thumb lifts is the thumb rolling off: dropped");
}

// 4. Voxel characters: only faces exposed to air are emitted, glow voxels go to their own set.
{
    const one = voxelFaces([[0, 0, 0, 1, 1, 1, 0xffffff]]);
    assert.equal(one.solid.pos.length, 6 * 6 * 3, "a lone voxel has 6 faces");
    const two = voxelFaces([
        [0, 0, 0, 2, 1, 1, 0xffffff],
        [1, 0, 0, 1, 1, 1, 0xff0000, 2],
    ]);
    assert.equal(two.solid.pos.length / 18, 5, "shared face hidden, painted voxel replaced");
    assert.equal(two.glow.pos.length / 18, 5, "glow voxel has its own faces");
    assert.equal(voxelFaces([[0, 0, 0, 3, 3, 3, 0xffffff]]).solid.pos.length / 18, 54, "3³ cube: surface only");
    // Micro voxels (SUB 2, the most any tier uses): a glowing voxel keeps its exact shape (4 micro
    // faces a side); relief only ever touches solid voxels, and is the same every time (models are
    // cached and compared).
    setVoxelDetail(2);
    assert.equal(voxelFaces([[0, 0, 0, 1, 1, 1, 0xffffff, 2]]).glow.pos.length / 18, 24, "glow gets no relief");
    const rough = voxelFaces([[0, 0, 0, 4, 4, 4, 0xffffff]]).solid.pos.length;
    assert.equal(voxelFaces([[0, 0, 0, 4, 4, 4, 0xffffff]]).solid.pos.length, rough, "relief is deterministic");
    assert.notEqual(rough, 6 * 64 * 18, "and it does grain a block's top");
    setVoxelDetail(1);
}

// 4b. The creature roster: unique ids, every species builds, none turns up before its cave,
// and each is met within ten caves of its debut.
{
    assert.equal(new Set(CREATURES.map((c) => c.id)).size, CREATURES.length, "creature ids are unique");
    for (const c of CREATURES) {
        assert.ok(c.make(c.preview).group.children.length > 0, `${c.id} builds`);
        // Caves before the kind's own debut hold none of it, so only later ones count.
        for (let n = MECHANICS[`${c.kind}s`]; n < c.from; n++)
            assert.notEqual(creatureFor(c.kind, n), c, `${c.id} before cave ${c.from + 1}`);
        const met = Array.from({ length: 10 }, (_, k) => creatureFor(c.kind, c.from + k)).includes(c);
        assert.ok(met, `${c.id} is met within ten caves of its debut`);
    }
}

// 5. GPU tiers, on the renderer strings real devices report (WebGL UNMASKED_RENDERER_WEBGL).
{
    const tier = (renderer: string, mobile: boolean, cores = 8, memGB?: number) =>
        classifyGpu({ renderer, mobile, cores, memGB });
    const cases: [string, Tier][] = [
        [tier("Adreno (TM) 730", true), "mobile-high"],
        [tier("Samsung Xclipse 920", true), "mobile-high"],
        [tier("Apple GPU", true, 6), "mobile-high"],
        [tier("Adreno (TM) 640", true), "mid"],
        [tier("Mali-G76 MP12", true), "mid"],
        [tier("Adreno (TM) 618", true), "low"],
        [tier("PowerVR Rogue GE8320", true, 8), "low"],
        [tier("ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)", false), "high"],
        [tier("ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)", false), "mid"],
        [tier("ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)", false), "low"],
        [tier("Apple GPU", false, 8), "high"],
        [tier("ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)", false), "low"],
        [tier("Adreno (TM) 730", true, 8, 2), "low"],
        // Devices up to about seven years old, and the ones named in the brief.
        [tier("Apple GPU", true, 6, undefined), "mobile-high"], // any WebGL2 iPad / iPhone
        [tier("Adreno (TM) 830", true), "mobile-high"],
        [tier("Adreno (TM) 710", true), "mid"], // mid-range 7-series Snapdragon
        [tier("Adreno (TM) 650", true), "mid"], // 2020 flagship
        [tier("Adreno (TM) 616", true), "low"], // 2019 mid-range
        [tier("Mali-G78 MP14", true), "mid"],
        [tier("Mali-G57 MC2", true), "low"],
        [tier("Mali-G72 MP3", true), "low"],
        [tier("Mali-G715 Immortalis MC11", true), "mobile-high"],
        [tier("ANGLE (Intel, Intel(R) Arc(TM) Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)", false), "mid"],
        [tier("ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)", false), "mid"],
        [tier("ANGLE (NVIDIA, NVIDIA GeForce GTX 1050 Ti Direct3D11 vs_5_0 ps_5_0, D3D11)", false), "mid"],
        [tier("Apple M2", false, 8), "high"],
        [tier("Apple GPU", false, 4), "mid"], // an Intel Mac in Safari
        [tier("", false, 4), "low"], // renderer hidden (privacy settings), few cores
    ];
    for (const t of Object.values(TIER_SETTINGS))
        assert.ok(
            t.voxelSub >= 1 && t.voxelSub <= 2,
            "micro-voxel detail stays at 1-2 (finer is invisible at play distance)"
        );
    cases.forEach(([got, want], i) => assert.equal(got, want, `tier case ${i}`));
    let steps = 0;
    const gov = new Governor(() => ++steps < 3);
    for (let i = 0; i < 200; i++) gov.frame(16.7);
    for (let i = 0; i < 90; i++) gov.frame(33.4);
    assert.equal(steps, 0, "smooth or 30 fps-capped frames never degrade");
    for (let i = 0; i < 200; i++) gov.frame(50);
    assert.equal(steps, 3, "slow frames step down, then stop when nothing is left");
}

// 6. The local High scores table: best first, ties to the earlier run, the top LOCAL_MAX kept.
{
    save.scores = [];
    assert.ok(!localQualifies(0), "a zero score never makes the table");
    for (let i = 0; i < LOCAL_MAX + 2; i++) addLocalScore(`p${i}`, (i % 5) * 100 + 100, "Cave 1", `2026-01-${10 + i}`);
    assert.equal(save.scores.length, LOCAL_MAX, "the table keeps the top ten");
    const sc = save.scores.map((r) => r.score);
    assert.deepEqual(
        sc,
        [...sc].sort((a, b) => b - a),
        "best first"
    );
    assert.equal(save.scores[0].username, "p4", "a tie goes to whoever got there first");
    assert.ok(!localQualifies(sc[sc.length - 1]), "equalling the lowest score doesn't knock it off");
    assert.equal(addLocalScore("x", 50, "Cave 1"), undefined, "too low a score isn't added");
    assert.equal(
        addLocalScore("top", 9999, "Cave 9")?.username,
        "top",
        "a new best goes in (and is returned to highlight)"
    );
    assert.equal(save.scores[0].username, "top");
}

console.log("check: all passed");
