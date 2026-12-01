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
 *     (or explain a missing WebGL2), bring the voxel emblem to life (render/emblem.ts), build the
 *     View, build the attract cave, pre-compile the shaders (view.warmup), wait for fonts
 *     (capped at 1.5 s), then show the main menu. step()
 *     lights the splash's gem pips, names the stage, and yields two frames so it paints.
 *   - showMenu() / startRun(n): switch between the splash menu and a run. Continue starts at the
 *     deepest cave reached; Cave select lists every one reached so far, with stars and bests;
 *     Difficulty cycles Easy / Normal / Hard (saved, and applied to the next run).
 *   - onEvent(e, c, r, strength): Game events → sfx, effects at the cell (crumbling dirt, landing
 *     impacts, blasts), HUD messages, saves (per-cave results), game over. When the exit opens the
 *     run is held for EXIT_SHOW_MS while the camera shows it.
 *   - frame(): rAF loop — update the run (unless paused) or the attract game, drive the HUD and
 *     the music tempo (from the clock), and view.sync().
 *   - Commands: Esc / Start pause, M mute, R restart (paused), arrows / d-pad in menus.
 *
 * Highlights
 *   - The attract cave changes every ATTRACT_SECONDS behind the menu, the camera drifting over it.
 *   - A hidden tab or lost focus pauses a run and releases held keys.
 *   - window.__game exposes the live Game read-only for browser smoke tests.
 *
 * See also: core/game.ts, render/view.ts, ui/menu.ts, ui/hud.ts, player/input.ts, fx/audio.ts;
 * CONTRIBUTING.md "3. Architecture" and "8. UI, menus and progress".
 */
import "./styles.css";
import { AMOEBA_MAX, Game, type GameEvent, type Skill } from "./core/game";
import { applyUiColors, COLORS, themeFor } from "./core/palette";
import { markHelpSeen, record, recordCave, save, setSkill } from "./core/save";
import { isMuted, setMusicIntensity, sfx, toggleMute, unlock } from "./fx/audio";
import {
    clearInput,
    consumeTap,
    HELP,
    isTouch,
    overview,
    pollPads,
    readInput,
    setPadHandler,
    setupInput,
} from "./player/input";
import { detectTier, Governor, TIER_SETTINGS, type TierSettings } from "./render/tier";
import { voxelEmblem } from "./render/emblem";
import { animatePreviews } from "./render/preview";
import { View } from "./render/view";
import { drawHud, message } from "./ui/hud";
import {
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
import { T } from "./world/caves";
import { tipFor } from "./world/levels";

const IDLE = { up: false, down: false, left: false, right: false, snap: false };
const ATTRACT_SECONDS = 10;
/**
 * Touch play runs at this pace (game time per real second): a joypad steers less precisely than
 * keys, so the digger's 8 cells a second becomes 6. Rocks, creatures and the clock slow with it.
 */
const TOUCH_PACE = 0.75;
/** Real milliseconds the game holds still while the camera shows the newly opened exit. */
const EXIT_SHOW_MS = 1400;
const SKILL_ORDER: Skill[] = ["easy", "normal", "hard"];
const SKILL_NAME: Record<Skill, string> = { easy: "Easy", normal: "Normal", hard: "Hard" };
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

let view: View;
let settings: TierSettings;
let governor: Governor;
let owed = 0;
let lastRender = 0;
let attract: Game;
let attractK = 0;
let game: Game | null = null;
let paused = false;
let startN = 0;
let shownN = -1;
let lastSecond = -1;
/** performance.now() until which the run is held (the exit reveal). */
let holdUntil = 0;
let last = performance.now();

const $ = (sel: string) => document.querySelector<HTMLElement>(sel)!;
const body = document.body;

/** Boot stages, in order. The splash's gem pips light one stage at a time. */
const STEPS = [
    "Sharpening the pick",
    "Shoring up the tunnels",
    "Digging cave 1",
    "Polishing the gems",
    "Waking the fireflies",
];

async function step(i: number) {
    const lit = Math.round((i / STEPS.length) * 10);
    document.querySelectorAll(".ls-pips i").forEach((p, k) => p.classList.toggle("on", k < lit));
    $(".ls-tip").textContent = i < STEPS.length ? `${STEPS[i]}…` : "Ready";
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
}

function bootError(sub: string, tip: string) {
    $(".ls-sub").textContent = sub;
    $(".ls-sub").classList.add("error");
    $(".ls-tip").textContent = tip;
}

async function startup() {
    await step(0);
    const tier = detectTier();
    if (tier === "none")
        return bootError(
            "Bedrock Dash needs WebGL2, which this browser doesn't provide.",
            "Try a current Chrome, Edge, Firefox or Safari."
        );
    document.documentElement.dataset.tier = tier;
    voxelEmblem($(".ls-emblem"));
    await step(1);
    settings = TIER_SETTINGS[tier];
    view = new View($("#app"), settings);
    governor = new Governor(() => view.degrade());
    view.onContextLost = () => {
        if (game && !paused && game.phase !== "over") showPause("pause");
    };
    await step(2);
    attract = new Game(ATTRACT[0], { demo: true });
    await step(3);
    await view.warmup(attract);
    await step(4);
    await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))]);
    await step(STEPS.length);
    requestAnimationFrame(frame);
    showMenu();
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
    renderMainMenu([
        ...(save.reached > 0
            ? [{ label: "Continue", hint: `Cave ${save.reached + 1}`, action: () => startRun(save.reached) }]
            : []),
        { label: "New game", action: () => (save.seenHelp ? startRun(0) : howTo(() => startRun(0))) },
        { label: "Cave select", disabled: save.reached === 0, action: caveSelect },
        {
            label: `Difficulty: ${SKILL_NAME[save.skill]}`,
            action: () => (setSkill(SKILL_ORDER[(SKILL_ORDER.indexOf(save.skill) + 1) % 3]), showMenu()),
        },
        { label: "How to play", action: () => howTo() },
        { label: isMuted() ? "Sound: off" : "Sound: on", action: () => (toggleMute(), showMenu()) },
    ]);
}

function caveSelect() {
    showSheet({
        title: "Cave select",
        body: caveSelectBody(save.reached, save.caves, (n) => (closeSheet(), startRun(n))),
        actions: [{ label: "Back", kbd: "Esc", action: closeSheet }],
    });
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

function startRun(n: number) {
    unlock();
    startN = n;
    game = new Game(n, { skill: save.skill });
    game.pace = isTouch ? TOUCH_PACE : 1;
    game.onEvent = onEvent;
    shownN = -1;
    holdUntil = 0;
    paused = false;
    clearInput();
    $("#boot").classList.remove("ready");
    $("#pause").classList.remove("open");
    $("#hud").hidden = false;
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

function onEvent(e: GameEvent, c: number, r: number, strength = 0) {
    const g = game!;
    sfx[e]?.();
    const gem = themeFor(g.n).gem;
    if (e === "gem") {
        view.burst(c, r, gem, 22);
        view.halo(c, r, gem);
    }
    if (e === "open") {
        view.burst(c, r, COLORS.exit, 60, 6);
        flash();
        message("The exit is open!");
        // Hold the run and show where the exit is, then come back.
        holdUntil = performance.now() + EXIT_SHOW_MS;
        view.showExit(EXIT_SHOW_MS / 1000);
    }
    if (e === "dig") view.crumble(c, r);
    if (e === "thud" || e === "clink") view.impact(c, r, strength, e === "clink");
    if (e === "boom") {
        const isGem = g.cells[r * g.w + c] === T.BOOM_GEM;
        view.burst(c, r, isGem ? COLORS.boomGem : COLORS.boom, 70, 7);
        view.halo(c, r, isGem ? COLORS.boomGem : COLORS.boom);
        view.blast(c, r, isGem);
    }
    if (e === "die") navigator.vibrate?.(140);
    if (e === "timeout") message("Out of time!");
    if (e === "magic") message("The magic wall hums…");
    if (e === "amoeba")
        message(g.amoebaCount >= AMOEBA_MAX ? "The amoeba hardened into boulders" : "The amoeba turned to gems!");
    if (e === "extra")
        message(g.cave.intermission && g.phase === "complete" ? "Bonus cleared: extra life!" : "Extra life!");
    if (e === "complete") {
        record(g.score, g.n + 1);
        if (g.result) {
            const best = recordCave(g.n, g.result);
            message(`Cave clear! ${stars(g.result.stars)}${best ? "  New best" : ""}`, 2600);
        }
    }
    if (e === "over") {
        record(g.score, g.n);
        showPause("over");
    }
}

function showPause(kind: "pause" | "over") {
    const g = game!;
    paused = true;
    clearInput();
    const el = $("#pause");
    el.dataset.kind = kind;
    $("#pause-title").textContent = kind === "over" ? "Game over" : "Paused";
    $("#pause .p-score").textContent =
        kind === "over"
            ? `Score ${g.score}. Best ${Math.max(save.best, g.score)}. You reached cave ${g.n + 1}.`
            : `Cave ${g.n + 1}, ${g.cave.name}. Score ${g.score}.`;
    renderButtons($("#pause nav"), [
        ...(kind === "over"
            ? [{ label: "Play again", kbd: "Enter", primary: true, action: () => startRun(startN) }]
            : [
                  { label: "Resume", kbd: "Esc", primary: true, action: resume },
                  { label: "Restart cave", kbd: "R", action: restart },
              ]),
        { label: isMuted() ? "Sound: off" : "Sound: on", kbd: "M", action: () => (toggleMute(), showPause(kind)) },
        { label: "Main menu", kbd: "Q", action: showMenu },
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
    if (!game) return;
    resume();
    game.restart();
}

function togglePause() {
    if (!game || game.phase === "over") return;
    if (paused) resume();
    else showPause("pause");
}

function frame(now: number) {
    requestAnimationFrame(frame);
    // Cap the render rate on phones and tablets (60 fps even on 90 / 120 Hz screens).
    if (settings.maxFps) {
        owed += now - lastRender;
        lastRender = now;
        const min = 1000 / settings.maxFps;
        if (owed < min - 1) return;
        owed = Math.min(owed - min, min);
    }
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
    if (game && !paused && game.phase === "play") governor.frame(now - last);
    last = now;
    if (game) {
        if (!paused) {
            const ticks = game.ticks;
            if (now >= holdUntil) game.update(dt, readInput());
            if (game.ticks !== ticks) consumeTap();
        } else pollPads();
        if (game.n !== shownN) {
            shownN = game.n;
            governor.reset();
            const c = game.cave;
            const cells = c.cells;
            const feats = [
                cells.includes(T.HUNTER) && "hunters",
                cells.includes(T.GEMBUG) && "gem bugs",
                cells.includes(T.AMOEBA) && "amoeba",
                cells.includes(T.MAGIC) && "a magic wall",
            ].filter(Boolean);
            const tip = tipFor(game.n);
            showIntro(
                game.n,
                c.name,
                `Find ${game.need} gems in ${Math.round(game.time)} seconds.${feats.length ? ` Watch for ${list(feats as string[])}.` : ""}${tip ? ` ${tip}` : ""}`
            );
            record(game.score, game.n);
        }
        drawHud(game, save.best);
        const left = game.time;
        if (game.phase === "play" && game.alive && left < 10 && Math.ceil(left) !== lastSecond) {
            lastSecond = Math.ceil(left);
            sfx.tickLow();
        }
        setMusicIntensity(game.phase === "play" ? (0.3 - left / game.cave.time) / 0.3 : 0);
    } else {
        pollPads();
        attract.update(dt, IDLE);
        if (attract.clock > ATTRACT_SECONDS) attract = new Game(ATTRACT[++attractK % ATTRACT.length], { demo: true });
    }
    view.overview = !!game && !paused && overview();
    view.sync(game ?? attract, game && (paused || now < holdUntil) ? 0 : dt);
}

const list = (a: string[]) => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`);

function inMenu() {
    return !game || paused || sheetOpen();
}

function wireEvents() {
    addEventListener("keydown", (e) => {
        if (e.repeat) return;
        if (e.code === "Escape") {
            if (menuBack()) return;
            if (game && game.phase !== "over") togglePause();
            return;
        }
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
        if (b === "pause") return togglePause();
        if (!inMenu()) return;
        if (b in PAD_DIRS) menuNav(...PAD_DIRS[b]);
        else if (b === "select") menuSelect();
        else if (b === "back" && !menuBack() && game && paused) resume();
    });
    $("#t-pause").addEventListener("pointerdown", (e) => (e.preventDefault(), togglePause()));
    addEventListener("blur", clearInput);
    document.addEventListener("visibilitychange", () => {
        governor?.reset();
        if (document.hidden && game && !paused && game.phase !== "over") showPause("pause");
    });
    $(".ls-controls").textContent = isTouch
        ? "Tap a menu item to begin"
        : HELP.map(([k, a]) => `${k}: ${a}`).join("   /   ");
    Object.defineProperty(window, "__game", { get: () => game });
}

applyUiColors();
setupInput();
wireEvents();
startup().catch((err) => {
    console.error(err);
    bootError(`Bedrock Dash couldn't start: ${err?.message ?? err}`, "Try adding ?tier=low to the address.");
});
