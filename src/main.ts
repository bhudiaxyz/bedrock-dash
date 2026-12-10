/**
 * Main — composition root: boot, menus and run flow, commands, the frame loop, event routing.
 *
 * Purpose
 *   Wires the pure Game to the View, HUD, menus, input and audio. Owns the flow:
 *   boot → main menu (over a live attract cave) → run → pause / game over → menu.
 *   Follows the sibling mayhem-miner project's main module.
 *
 * Operations
 *   - startup(): the boot sequence behind the splash, one STEPS stage at a time: detect the tier
 *     (or explain a missing WebGL2, or a View that can't start), set its micro-voxel detail and
 *     mesh the shared boulders, bring the voxel emblem to life (render/emblem.ts), build the
 *     View, build the attract cave, pre-compile the shaders (view.warmup), then show the main
 *     menu once the fonts (loading alongside, capped at FONT_WAIT_MS) are in. step() lights the
 *     splash's gem pips, names the stage, and yields two frames so it paints; long pieces are
 *     split by a frame more.
 *   - showMenu(): Play shared cave (for a #cave= link), Continue, New game, Daily cave, Gem rush,
 *     Cave select (stars, bests, and ▶ to watch a cave's best run), Cave editor, High scores,
 *     Hall of fame, Options (ui/options.ts: Sound, Difficulty, Graphics, the joypad's side on
 *     touch; also from the pause dialog), How to play.
 *   - High scores / Hall of fame (ui/scores.ts): menu sheets, and at a classic game over
 *     offerScore(), which signs whichever of the two tables the score makes.
 *   - Caves ahead (prefetch): the next classic cave, and the next attract cave and its solver run,
 *     are generated and proven in src/cave-worker.ts, off the main thread (idle time without one).
 *   - Runs (`Run`): classic (cave after cave), daily (today's cave), rush (gem rush), custom (an
 *     editor or shared cave) and replay (a recorded best run, fed tick by tick).
 *   - onEvent(g, e, c, r, strength): effects for any game (attract included); for the live run
 *     also sound, touch haptics (a gem, a nearby heavy landing, a death), HUD messages, the gem's flight to the counter, saves (results, replays), and the
 *     holds: the exit reveal (EXIT_SHOW_MS) and the death moment (DEATH_MS, a freeze and a flash).
 *   - Attract mode: behind the menu the solver's own run of each ATTRACT cave replays, silently.
 *   - frame(): rAF loop — update the run (unless paused or held) or the attract game, drive the
 *     HUD, the music tempo (from the clock) and the falling-rock warning, then view.sync().
 *   - Idle (wake() / asleep()): when nothing simulates (paused; a sheet or the editor open on the
 *     menu; reduced motion; on touch devices MENU_NAP s without input) the loop runs SETTLE s
 *     more, then stops, marks body.idle (the splash emblem stops too) and suspends audio. Input,
 *     resize, a visible tab or a gamepad press (polled slowly while idle) wakes it. On touch
 *     devices the menu's attract cave renders at MENU_FPS.
 *   - Commands: Esc / Start pause, M mute, R restart (paused), arrows / d-pad in menus.
 *
 * Highlights
 *   - A hidden tab or lost focus pauses a run and releases held keys.
 *   - window.__game exposes the live Game read-only for browser smoke tests.
 *
 * See also: core/game.ts, core/replay.ts, render/view.ts, ui/menu.ts, ui/editor.ts, ui/hud.ts,
 * player/input.ts, fx/audio.ts; CONTRIBUTING.md "3. Architecture", "8. UI, menus and progress" and "9. Frame loop and idle".
 */
import "./styles.css";
import { BOOM, BOOM_GEM, EXIT } from "./core/colors";
import { AMOEBA_MAX, Game, RUSH_SECONDS, type GameEvent, type Input, type Mode } from "./core/game";
import { applyUiColors, themeFor } from "./core/palette";
import { decode, pack, unpack } from "./core/replay";
import {
    loadReplay,
    markHelpSeen,
    record,
    recordCave,
    recordDaily,
    recordRush,
    save,
    saveReplay,
} from "./store/local_scores";
import { isMuted, setMusicIntensity, sfx, suspendAudio, toggleMute, unlock } from "./fx/audio";
import {
    clearInput,
    consumeTap,
    freshPress,
    HELP,
    isTouch,
    overview,
    pollPads,
    readInput,
    setPadHandler,
    setupInput,
} from "./player/input";
import { detectTier, Governor, TIER_SETTINGS, type Tier, type TierSettings } from "./render/tier";
import { setVoxelDetail } from "./render/voxel";
import { voxelEmblem } from "./render/emblem";
import { boulderGeometries } from "./render/models";
import { animatePreviews } from "./render/preview";
import { View } from "./render/view";
import { drawHud, message } from "./ui/hud";
import { caveFromCode, openEditor } from "./ui/editor";
import { hallOfFame, highScores, offerScore } from "./ui/scores";
import { applyJoypad, options, SKILL_NAME } from "./ui/options";
import {
    $,
    caveSelectBody,
    closeSheet,
    hideIntro,
    howToBody,
    menuBack,
    menuNav,
    menuSelect,
    renderButtons,
    renderMainMenu,
    sheetOpen,
    showIntro,
    showSheet,
    wireHowTo,
} from "./ui/menu";
import { T, type Cave } from "./world/caves";
import { caveFor, dailyCave, dayNumber, primeCave, rushCave, tipFor } from "./world/levels";
import { solve } from "./world/solver";
import type { CaveJob } from "./cave-worker";

const IDLE: Input = { up: false, down: false, left: false, right: false, snap: false };
/**
 * Touch play runs at this pace (game time per real second): a joypad steers less precisely than
 * keys, so the digger's 8 cells a second becomes 6. Rocks, creatures and the clock slow with it.
 */
const TOUCH_PACE = 0.75;
/** Real milliseconds the game holds still while the camera shows the newly opened exit. */
const EXIT_SHOW_MS = 1400;
/** Real milliseconds a death freezes on screen (with a white flash) before the blast plays out. */
const DEATH_MS = 380;
/**
 * Touch haptics (milliseconds; Android, as iOS Safari has no vibrate): a tick for a gem, a thump
 * for a rock landing within THUD_NEAR cells after falling at least THUD_DROP.
 */
const BUZZ_GEM = 8,
    BUZZ_THUD = 22,
    THUD_NEAR = 4,
    THUD_DROP = 3;
/**
 * Idle (after the sibling thrust-force project): when nothing simulates the loop runs SETTLE
 * seconds more, then stops and suspends audio until input wakes it. On touch devices the menu's
 * attract cave also renders at MENU_FPS, and sleeps after MENU_NAP seconds without a touch.
 */
const SETTLE = 0.6,
    MENU_FPS = 30,
    MENU_NAP = 45;
const STILL = matchMedia("(prefers-reduced-motion: reduce)").matches;
/** Longest an attract replay runs before the next cave (seconds of game time). */
const ATTRACT_MAX = 45;
/** Longest the boot waits for the web fonts, and for an idle moment before background work (ms). */
const FONT_WAIT_MS = 1500,
    IDLE_WAIT_MS = 2000;
const stars = (n: number) => "★".repeat(n) + "☆".repeat(3 - n);
/** Caves the attract mode shows (no intermissions). */
const ATTRACT = [0, 1, 2, 3, 5, 6, 7, 8, 10, 11];
const PAD_DIRS: Record<string, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const ARROWS: Record<string, [number, number]> = {
    ArrowUp: PAD_DIRS.up,
    ArrowDown: PAD_DIRS.down,
    ArrowLeft: PAD_DIRS.left,
    ArrowRight: PAD_DIRS.right,
};

/** What the current run is, and how to start it again. */
interface Run {
    kind: "classic" | "daily" | "rush" | "custom" | "replay";
    n: number;
    cave?: Cave;
    /** Recorded inputs for a replay, and how far through them it is. */
    trace?: number[];
    k?: number;
    /** A custom cave from the editor: Play again goes back to it. */
    fromEditor?: boolean;
}

let view: View;
let settings: TierSettings;
/** The tier this boot runs (Options shows it beside Auto). */
let tier: Tier;
let governor: Governor;
let owed = 0;
let lastRender = 0;
let attract: Game;
let attractTrace: number[] = [];
const attractRuns = new Map<number, number[]>();
let attractTick = 0;
let attractK = 0;
let game: Game | null = null;
let run: Run = { kind: "classic", n: 0 };
let paused = false;
let shownN = -1;
let shownCave: Cave | null = null;
let lastSecond = -1;
let warned = false;
/** performance.now() until which the run is held (the exit reveal, the death moment). */
let holdUntil = 0;
let last = performance.now();
// Idle: whether the loop is running, how long nothing has simulated, and the last input.
let running = false;
let idleFor = 0;
let lastInput = performance.now();
/** A cave shared by link (#cave=…). */
const shared = location.hash.startsWith("#cave=") ? caveFromCode(location.hash.slice(6)) : null;

const body = document.body;

/** Boot stages, in order. The splash's gem pips light one stage at a time. */
const STEPS = [
    "Sharpening the pick",
    "Cutting the micro-voxels",
    "Shoring up the tunnels",
    "Digging cave 1",
    "Polishing the gems",
    "Waking the fireflies",
];

async function step(i: number) {
    const lit = Math.round((i / STEPS.length) * 10);
    document.querySelectorAll(".ls-pips i").forEach((p, k) => p.classList.toggle("on", k < lit));
    $(".ls-tip").textContent = i < STEPS.length ? `${STEPS[i]}…` : "Ready";
    // Two frames: the first paints the new stage, the second starts after it, so the work that
    // follows never delays the paint.
    await nextFrame();
    await nextFrame();
}

/** The next frame (a timeout in a hidden tab, which gets no frames: the boot still finishes). */
const nextFrame = () =>
    new Promise<void>((r) => (document.hidden ? setTimeout(r, 0) : requestAnimationFrame(() => r())));
/** Work for when the browser is idle (Safari before 18 has no requestIdleCallback: a timeout). */
const whenIdle = (fn: () => void) =>
    "requestIdleCallback" in window ? requestIdleCallback(fn, { timeout: IDLE_WAIT_MS }) : setTimeout(fn, IDLE_WAIT_MS);

/**
 * Caves are generated and proven ahead of need in a worker (src/cave-worker.ts): the next classic
 * cave while this one is played, the next attract cave (and its solver run) behind the menu. With
 * no worker (or a failed one) caveFor still makes any cave on the spot.
 */
let caveWorker: Worker | undefined;
const asked = new Set<string>();
try {
    caveWorker = new Worker(new URL("./cave-worker.ts", import.meta.url), { type: "module" });
    caveWorker.onmessage = ({ data }: MessageEvent<{ n: number; cave: Cave; trace?: number[] }>) => {
        primeCave(data.n, data.cave);
        if (data.trace && !attractRuns.has(data.n)) attractRuns.set(data.n, data.trace);
    };
    caveWorker.onerror = () => (caveWorker = undefined);
} catch {
    caveWorker = undefined;
}

/** Asks the worker for cave n (and its solver run); false if there is no worker to ask. */
function prefetch(n: number, trace = false) {
    if (!caveWorker) return false;
    const job: CaveJob = { n, trace };
    const key = `${n} ${trace}`;
    if (!asked.has(key)) (asked.add(key), caveWorker.postMessage(job));
    return true;
}

function bootError(sub: string, tip: string) {
    $(".ls-sub").textContent = sub;
    $(".ls-sub").classList.add("error");
    $(".ls-tip").textContent = tip;
}

async function startup() {
    // Fonts load alongside the boot stages; the menu waits for them only at the end (capped).
    const fonts = Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, FONT_WAIT_MS))]);
    await step(0);
    const found = detectTier(save.quality);
    if (found === "none")
        return bootError(
            "Bedrock Dash needs WebGL2, which this browser doesn't provide.",
            "Try a current Chrome, Edge, Firefox or Safari."
        );
    tier = found;
    document.documentElement.dataset.tier = tier;
    settings = TIER_SETTINGS[tier];
    // Micro-voxel detail first: every model (the emblem included) is meshed once, at this level.
    setVoxelDetail(settings.voxelSub);
    await step(1);
    // The shared, cached meshes (boulders) at this tier's detail, before anything uses them.
    boulderGeometries();
    await nextFrame();
    voxelEmblem($(".ls-emblem"));
    await step(2);
    try {
        view = new View($("#app"), settings);
    } catch (err) {
        // The probe's context worked but the game's didn't (GPU memory, a blocklisted driver).
        console.error(err);
        return bootError("Bedrock Dash couldn't start the 3D view on this device.", "Close other tabs and reload.");
    }
    governor = new Governor(() => view.degrade());
    view.onContextLost = () => {
        if (game && !paused && game.phase !== "over") showPause("pause");
    };
    await step(3);
    nextAttract();
    await step(4);
    await view.warmup(attract);
    await step(5);
    await fonts;
    await step(STEPS.length);
    showMenu();
    wake();
}

/** The solver's run of attract cave n, worked out once (the attract cycles round them). */
function attractRun(n: number) {
    let t = attractRuns.get(n);
    if (!t) attractRuns.set(n, (t = solve(caveFor(n)).trace));
    return t;
}

/**
 * The next attract cave, playing the solver's own run of it (silently: effects only). The one
 * after is generated and solved in the cave worker (or, without one, while the browser is idle),
 * so switching never hitches the menu.
 */
function nextAttract() {
    const n = ATTRACT[attractK++ % ATTRACT.length];
    attractTrace = attractRun(n);
    attractTick = 0;
    attract = new Game(n, { cave: caveFor(n), mode: "single" });
    attract.onEvent = (e, c, r, s) => onEvent(attract, e, c, r, s);
    const next = ATTRACT[attractK % ATTRACT.length];
    if (!prefetch(next, true)) whenIdle(() => attractRun(next));
}

function showMenu() {
    game = null;
    paused = false;
    body.classList.remove("playing");
    $("#pause").classList.remove("open");
    $("#hud").hidden = true;
    hideIntro();
    $("#boot").classList.add("ready");
    $(".ls-best").textContent = save.best ? `Best score ${save.best}` : "";
    const today = dayNumber();
    renderMainMenu([
        ...(shared
            ? [{ label: "Play shared cave", action: () => startRun({ kind: "custom", n: shared.n, cave: shared }) }]
            : []),
        ...(save.reached > 0
            ? [
                  {
                      label: "Continue",
                      hint: `Cave ${save.reached + 1}`,
                      action: () => startRun({ kind: "classic", n: save.reached }),
                  },
              ]
            : []),
        {
            label: "New game",
            action: () =>
                save.seenHelp ? startRun({ kind: "classic", n: 0 }) : howTo(() => startRun({ kind: "classic", n: 0 })),
        },
        {
            label: "Daily cave",
            hint: save.daily.day === today && save.daily.best ? `Best today ${save.daily.best}` : "New today",
            action: () => startRun({ kind: "daily", n: 0, cave: dailyCave(today) }),
        },
        {
            label: "Gem rush",
            hint: save.rushBest ? `Record ${save.rushBest} gems` : `${RUSH_SECONDS} seconds`,
            action: () => {
                const cv = rushCave((Math.random() * 2 ** 32) >>> 0);
                startRun({ kind: "rush", n: cv.n, cave: cv });
            },
        },
        { label: "Cave select", disabled: save.reached === 0, action: caveSelect },
        { label: "Cave editor", action: editor },
        { label: "High scores", action: () => highScores() },
        { label: "Hall of fame", action: () => hallOfFame() },
        { label: "How to play", action: () => howTo() },
        {
            label: "Options",
            hint: `${SKILL_NAME[save.skill]}${isMuted() ? " · sound off" : ""}`,
            action: () => options(showMenu, tier),
        },
    ]);
}

function editor() {
    openEditor({
        onPlay: (cave) => startRun({ kind: "custom", n: cave.n, cave, fromEditor: true }),
        onClose: showMenu,
    });
}

function caveSelect() {
    showSheet({
        title: "Cave select",
        body: caveSelectBody(
            save.reached,
            save.caves,
            (n) => (closeSheet(), startRun({ kind: "classic", n })),
            (n) => !!loadReplay(n),
            (n) => (closeSheet(), watch(n))
        ),
        actions: [{ label: "Back", kbd: "Esc", action: closeSheet }],
    });
}

/** Watch cave n's best recorded run. */
function watch(n: number) {
    const rep = loadReplay(n);
    if (!rep) return;
    startRun({ kind: "replay", n, trace: unpack(rep.trace), k: 0 }, rep.skill, rep.deaths);
}

function howTo(then?: () => void) {
    let stopPreviews = () => {};
    const done = () => {
        stopPreviews();
        closeSheet();
        markHelpSeen();
        then?.();
    };
    showSheet({
        title: "How to play",
        body: howToBody(bindings()),
        actions: [{ label: then ? "Start digging" : "Back", primary: true, action: done }],
        onBack: done,
    });
    wireHowTo($("#sheet .sheet-body"));
    stopPreviews = animatePreviews($("#sheet .sheet-body"));
}

function bindings() {
    return `<dl class="bindings">${HELP.map(([k, a]) => `<dt>${k}</dt><dd>${a}</dd>`).join("")}</dl>`;
}

const MODE: Record<Run["kind"], Mode> = {
    classic: "classic",
    daily: "single",
    rush: "rush",
    custom: "single",
    replay: "single",
};

function startRun(r: Run, skill = save.skill, deaths = 0) {
    unlock();
    run = r;
    // Daily caves and gem rush play at Normal, so everyone's scores compare.
    const sk = r.kind === "daily" || r.kind === "rush" ? "normal" : skill;
    game = new Game(r.n, { skill: sk, cave: r.cave, mode: MODE[r.kind], caves: caveFor });
    if (deaths) {
        // A replay reseeds the attempt it recorded (its death count seeds the randomness).
        game.deaths = deaths;
        game.load(r.n, r.cave);
    }
    game.pace = isTouch && r.kind !== "replay" ? TOUCH_PACE : 1;
    const g = game;
    g.onEvent = (e, c, row, s) => onEvent(g, e, c, row, s);
    shownN = -1;
    shownCave = null;
    holdUntil = 0;
    warned = false;
    paused = false;
    clearInput();
    $("#boot").classList.remove("ready");
    $("#pause").classList.remove("open");
    $("#hud").hidden = false;
    $("#hud").dataset.mode = r.kind;
    body.classList.add("playing");
    if (isTouch) document.documentElement.requestFullscreen?.({ navigationUI: "hide" }).catch(() => {});
}

/** The whole screen flashes once, as the 1984 original did when the exit opened. */
function flash() {
    const el = $("#flash");
    el.classList.remove("on");
    void el.offsetWidth; // restart the animation
    el.classList.add("on");
}

/** A collected gem flies from where it was to the HUD's gem counter (or a time-bonus coin to the score). */
function flyGem(c: number, r: number, to = $(".h-need").getBoundingClientRect(), cls = "gem-fly") {
    const from = view.screenOf(c, r);
    const el = document.createElement("i");
    el.className = cls;
    el.style.left = `${from.x}px`;
    el.style.top = `${from.y}px`;
    body.append(el);
    requestAnimationFrame(() => {
        el.style.transform = `translate(${to.left + 10 - from.x}px, ${to.top + to.height / 2 - from.y}px) scale(0.5) rotate(45deg)`;
        el.style.opacity = "0.2";
    });
    setTimeout(() => el.remove(), 650);
}

function onEvent(g: Game, e: GameEvent, c: number, r: number, strength = 0) {
    const live = g === game;
    const gem = themeFor(g.n).gem;
    // Effects, for any game (the attract mode too).
    if (e === "gem" || e === "pickup") {
        view.burst(c, r, gem, 22);
        view.halo(c, r, gem);
    }
    if (e === "open") view.burst(c, r, EXIT, 60, 6);
    if (e === "bonus") {
        // The clock pays out at the exit: sparks with every payment, a bigger burst for the last.
        const k = Math.min(strength, 30);
        view.burst(c, r, EXIT, 8 + k, 3 + k / 15, -2);
        if (g.time <= 0) (view.burst(c, r, gem, 50, 6), view.halo(c, r, EXIT));
    }
    if (e === "dig") view.crumble(c, r);
    if (e === "thud" || e === "clink") view.impact(c, r, strength, e === "clink");
    if (e === "boom") {
        const isGem = g.cells[r * g.w + c] === T.BOOM_GEM;
        view.burst(c, r, isGem ? BOOM_GEM : BOOM, 30, 7);
        view.halo(c, r, isGem ? BOOM_GEM : BOOM);
        view.blast(c, r, isGem);
    }
    if (!live) return;

    sfx[e as keyof typeof sfx]?.();
    if (isTouch && e === "gem") navigator.vibrate?.(BUZZ_GEM);
    if (isTouch && e === "thud" && strength >= THUD_DROP && Math.abs(c - g.pc) + Math.abs(r - g.pr) <= THUD_NEAR)
        navigator.vibrate?.(BUZZ_THUD);
    if (e === "gem" || e === "open") flyGem(c, r);
    if (e === "bonus") flyGem(c, r, $("#h-score").getBoundingClientRect(), "gem-fly coin");
    if (e === "open") {
        flash();
        message(run.kind === "rush" ? "" : "The exit is open!");
        // Hold the run and show where the exit is, then come back.
        holdUntil = performance.now() + EXIT_SHOW_MS;
        view.showExit(EXIT_SHOW_MS / 1000);
    }
    if (e === "die") {
        // The death moment: a freeze and a white flash, so you can see what got you.
        navigator.vibrate?.(140);
        flash();
        holdUntil = performance.now() + DEATH_MS;
    }
    if (e === "pickup")
        message(g.cells.includes(T.DOOR) && g.hasKey ? "You have the key" : "A bomb! Press E to arm it");
    if (e === "unlock") message("Unlocked!");
    if (e === "flood") message("The water's rising!");
    if (e === "rewind") message("Rewound: a second chance", 2200);
    if (e === "timeout") message("Out of time!");
    if (e === "magic") message("The magic wall hums…");
    if (e === "amoeba")
        message(g.amoebaCount >= AMOEBA_MAX ? "The amoeba hardened into boulders" : "The amoeba turned to gems!");
    if (e === "extra")
        message(g.cave.intermission && g.phase === "complete" ? "Bonus cleared: extra life!" : "Extra life!");
    if (e === "complete" && g.result) {
        if (run.kind === "classic") {
            record(g.score, g.n + 1);
            const best = recordCave(g.n, g.result);
            if (best) saveReplay(g.n, { skill: g.skill, deaths: g.attemptDeaths, trace: pack(g.trace) });
            message(`Cave clear! ${stars(g.result.stars)}${best ? "  New best" : ""}`, 2600);
        } else if (run.kind === "daily") {
            const best = recordDaily(dayNumber(), g.result.points);
            message(`Daily cave clear! ${stars(g.result.stars)}${best ? "  Best today" : ""}`, 2600);
        } else if (run.kind !== "replay") message(`Cave clear! ${stars(g.result.stars)}`, 2600);
    }
    if (e === "over") {
        if (run.kind === "classic") record(g.score, g.n);
        if (run.kind === "rush") recordRush(g.got);
        showPause("over");
        if (run.kind === "classic")
            offerScore(
                g.score,
                `Cave ${g.n + 1} · ${g.cave.name}`,
                () => game === g,
                () => showPause("over")
            );
    }
}

function overText(g: Game) {
    const res = g.result;
    switch (run.kind) {
        case "rush":
            return `Time! ${g.got} gems. Record ${Math.max(save.rushBest, g.got)}.`;
        case "daily":
            return res
                ? `Cleared, ${stars(res.stars)}, ${res.points} points. Best today ${save.daily.best}.`
                : "Out of lives. Try again?";
        case "custom":
            return res ? `Cleared, ${stars(res.stars)}, ${res.points} points.` : "Out of lives.";
        case "replay":
            return "That's the best run so far.";
        default:
            return `Score ${g.score}. Best ${Math.max(save.best, g.score)}. You reached cave ${g.n + 1}.`;
    }
}

function showPause(kind: "pause" | "over") {
    const g = game!;
    paused = true;
    clearInput();
    const el = $("#pause");
    el.dataset.kind = kind;
    const done = g.result && run.kind !== "classic";
    $("#pause-title").textContent =
        kind === "pause"
            ? "Paused"
            : run.kind === "rush"
              ? "Gem rush"
              : run.kind === "replay"
                ? "Replay"
                : done
                  ? "Cave clear"
                  : "Game over";
    $("#pause .p-score").textContent = kind === "over" ? overText(g) : `${g.cave.name}. Score ${g.score}.`;
    const again = run.kind === "replay" ? "Watch again" : run.kind === "rush" ? "New rush" : "Play again";
    const restartRun = () => {
        if (run.kind === "replay") return watch(run.n);
        if (run.kind === "rush") {
            const cv = rushCave((Math.random() * 2 ** 32) >>> 0);
            return startRun({ kind: "rush", n: cv.n, cave: cv });
        }
        startRun({ ...run, k: 0 });
    };
    renderButtons($("#pause nav"), [
        ...(kind === "over"
            ? [
                  { label: again, kbd: "Enter", primary: true, action: restartRun },
                  ...(run.fromEditor ? [{ label: "Back to the editor", action: () => (showMenu(), editor()) }] : []),
              ]
            : [
                  { label: "Resume", kbd: "Esc", primary: true, action: resume },
                  ...(run.kind === "replay" ? [] : [{ label: "Restart cave", kbd: "R", action: restart }]),
              ]),
        { label: "Main menu", kbd: "Q", action: showMenu },
        { label: "Options", action: () => options(() => showPause(kind), tier, g.skill) },
    ]);
    $("#pause .bindings").innerHTML = bindings();
    el.classList.add("open");
    el.querySelector<HTMLElement>("nav button")?.focus({ preventScroll: true });
}

function resume() {
    if (!game || game.phase === "over") return;
    paused = false;
    $("#pause").classList.remove("open");
    unlock();
}

function restart() {
    if (!game || run.kind === "replay") return;
    resume();
    game.restart();
}

function togglePause() {
    if (!game || game.phase === "over") return;
    if (paused) resume();
    else showPause("pause");
}

/** What the live run plays with this tick: the player's input, or a replay's next recorded one. */
function liveInput(): Input | (() => Input) {
    if (run.kind !== "replay") return readInput();
    pollPads();
    const g = game!;
    return () => (g.phase === "play" && run.trace && run.k! < run.trace.length ? decode(run.trace[run.k!++]) : IDLE);
}

/** The intro card's line: the quota and clock, what to watch for, and an authored cave's tip. */
function introFacts(g: Game) {
    const cells = g.cave.cells;
    const feats = [
        cells.includes(T.HUNTER) && "hunters",
        cells.includes(T.GEMBUG) && "gem bugs",
        cells.includes(T.AMOEBA) && "amoeba",
        cells.includes(T.MAGIC) && "a magic wall",
        cells.includes(T.BOMB) && "bombs to pick up",
        cells.includes(T.DOOR) && "a locked vault (find the key)",
        (cells.includes(T.BELT_L) || cells.includes(T.BELT_R)) && "conveyors",
        cells.includes(T.SLIME) && "slime",
        cells.includes(T.GROW) && "growing walls",
        g.cave.floodAt !== undefined && "a rising flood",
    ].filter(Boolean) as string[];
    const goal =
        run.kind === "rush"
            ? `Grab as many gems as you can in ${RUSH_SECONDS} seconds.`
            : `Find ${g.need} gems in ${Math.round(g.time)} seconds.`;
    const tip = run.kind === "classic" ? tipFor(g.n) : "";
    return `${goal}${feats.length ? ` Watch for ${list(feats)}.` : ""}${tip ? ` ${tip}` : ""}`;
}

/** Restart a sleeping loop (any input, a resize, a menu change, a visible tab). */
function wake() {
    lastInput = performance.now();
    idleFor = 0;
    if (running || !view) return;
    running = true;
    body.classList.remove("idle");
    last = lastRender = performance.now();
    requestAnimationFrame(frame);
}

/**
 * Nothing simulates: a paused run; or the menu with a sheet or the editor open, reduced motion
 * (the attract cave stays still), or on touch devices MENU_NAP seconds without input.
 */
function asleep(now: number) {
    if (game) return paused;
    return (
        sheetOpen() || !!document.getElementById("editor") || STILL || (isTouch && now - lastInput > MENU_NAP * 1000)
    );
}

function frame(now: number) {
    // Idle time is real time (uncapped): slow devices must still settle after SETTLE seconds.
    const elapsed = Math.max(0, (now - last) / 1000);
    const raw = Math.min(0.05, elapsed);
    idleFor = asleep(now) ? idleFor + elapsed : 0;
    if (idleFor > SETTLE) {
        running = false;
        body.classList.add("idle");
        suspendAudio();
        return;
    }
    requestAnimationFrame(frame);
    // Cap the render rate on phones and tablets (60 fps even on 90 / 120 Hz screens; the menu's
    // attract cave at MENU_FPS).
    const cap = !game && isTouch ? MENU_FPS : settings.maxFps;
    if (cap) {
        owed += now - lastRender;
        lastRender = now;
        const min = 1000 / cap;
        if (owed < min - 1) return;
        owed = Math.min(owed - min, min);
    }
    const dt = raw;
    if (game && !paused && game.phase === "play") governor.frame(now - last);
    last = now;
    const held = now < holdUntil;
    if (game) {
        if (!paused) {
            const ticks = game.ticks;
            const inp = liveInput();
            if (!held && run.kind !== "replay" && freshPress()) game.hurry();
            if (!held) game.update(dt, inp);
            if (game.ticks !== ticks) consumeTap();
        } else pollPads();
        if (game.n !== shownN || game.cave !== shownCave) {
            shownN = game.n;
            shownCave = game.cave;
            governor.reset();
            showIntro(game.n, game.cave.name, introFacts(game), run.kind);
            if (run.kind === "classic") (record(game.score, game.n), prefetch(game.n + 1));
        }
        drawHud(game, save.best, run.kind);
        const left = game.time;
        if (game.phase === "play" && game.alive && left < 10 && Math.ceil(left) !== lastSecond) {
            lastSecond = Math.ceil(left);
            sfx.tickLow();
        }
        setMusicIntensity(game.phase === "play" ? (0.3 - left / game.cave.time) / 0.3 : 0);
    } else {
        pollPads();
        const a = attract;
        attract.update(dt, () =>
            a.phase === "play" && attractTick < attractTrace.length ? decode(attractTrace[attractTick++]) : IDLE
        );
        if (attract.phase === "over" || attract.clock > ATTRACT_MAX) nextAttract();
    }
    view.overview = !!game && !paused && overview();
    view.sync(game ?? attract, game && (paused || held) ? 0 : dt);
    // A rock about to come down on the digger: one warning beep as the danger starts.
    if (game && view.doomed && !warned) sfx.warn();
    warned = view.doomed;
}

const list = (a: string[]) => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`);

function inMenu() {
    return (!game || paused || sheetOpen()) && !document.getElementById("editor");
}

function wireEvents() {
    addEventListener("keydown", (e) => {
        if (e.repeat || document.getElementById("editor")) return;
        if (e.code === "Escape") {
            if (menuBack()) return;
            if (game && game.phase !== "over") togglePause();
            return;
        }
        // Typing a name on the high-score board: letters and arrows are text, not commands.
        if (e.target instanceof HTMLInputElement) return;
        if (e.code === "KeyM") {
            toggleMute();
            if (game && paused) showPause($("#pause").dataset.kind as "pause" | "over");
            else if (!game) showMenu();
        }
        if (game && paused && e.code === "KeyR" && game.phase !== "over") restart();
        if (game && paused && e.code === "KeyQ") showMenu();
        const arrow = ARROWS[e.code];
        if (inMenu() && arrow) {
            e.preventDefault();
            menuNav(...arrow);
        }
    });
    setPadHandler((b) => {
        wake();
        if (b === "pause") return togglePause();
        if (!inMenu()) return;
        if (b in PAD_DIRS) menuNav(...PAD_DIRS[b]);
        else if (b === "select") menuSelect();
        else if (b === "back" && !menuBack() && game && paused) resume();
    });
    $("#t-pause").addEventListener("pointerdown", (e) => (e.preventDefault(), togglePause()));
    // Gamepads can't wake a sleeping loop by events, so poll their buttons slowly while idle.
    setInterval(() => !running && pollPads(), 120);
    // Any input or resize wakes a sleeping loop (and resets the menu's nap timer).
    for (const ev of ["keydown", "pointerdown", "pointermove", "wheel", "resize"] as const)
        addEventListener(ev, wake, { passive: true });
    addEventListener("blur", clearInput);
    document.addEventListener("visibilitychange", () => {
        governor?.reset();
        if (document.hidden && game && !paused && game.phase !== "over") showPause("pause");
        if (!document.hidden) wake();
    });
    $(".ls-controls").textContent = isTouch
        ? "Tap a menu item to begin"
        : HELP.map(([k, a]) => `${k}: ${a}`).join("   /   ");
    Object.defineProperty(window, "__game", { get: () => game });
}

applyUiColors();
applyJoypad();
setupInput();
wireEvents();
startup().catch((err) => {
    console.error(err);
    bootError(`Bedrock Dash couldn't start: ${err?.message ?? err}`, "Try adding ?tier=low to the address.");
});
