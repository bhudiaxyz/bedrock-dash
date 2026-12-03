/**
 * Input — keyboard, touch joypad and gamepads merged into one Input { up, down, left, right, snap }.
 *
 * Purpose
 *   The game never sees devices. This module keeps the held state of every source and hands
 *   main.ts one merged snapshot per frame, with at most one direction set (the digger moves
 *   one way at a time). Follows the sibling mayhem-miner project's input module.
 *
 * Operations
 *   - setupInput(): key listeners (KeyboardEvent.code, so layouts don't matter), the #t-stick
 *     nipplejs joypad (four-way: the dominant axis wins past a dead zone) and the #touch
 *     [data-k=snap] grab button, tracked per finger.
 *   - readInput(): the direction most recently pressed and still held (keys), else the stick,
 *     else a gamepad (left stick or d-pad); snap from Space / Shift, the grab button, or pad A.
 *     A tap shorter than a game tick still counts once (TAP_MS), so quick taps never get lost.
 *     The joypad (player/joy.ts) floats (its centre is where the thumb lands), steps once per
 *     flick, walks when held through a tick, turns at once, and ignores diagonal wobble and the
 *     roll of a lifting thumb.
 *   - freshPress(): a press no tick has used yet (main.ts: Game.hurry, so a standing digger
 *     starts at once).
 *   - Bombs: E / X, pad X or the touch ✹ button arm one; the press lasts until the next tick.
 *   - overview(): the whole-cave view is wanted (Tab or pad Y held, the touch ▦ button on).
 *   - pollPads(): edge-detected pad buttons (and the stick as a d-pad) for menus and pause.
 *   - consumeTap(): main.ts calls it once a tick has run, so one tap is one step.
 *   - clearInput(): releases everything (window blur, pause).
 *   - HELP: [key, action] rows for this device type, rendered by main.ts.
 *
 * Highlights
 *   - Mapped keys preventDefault, so Space and the arrows never scroll the page or press a
 *     focused button.
 *
 * See also: core/game.ts (Input), main.ts (pause / menu keys), index.html (#touch); CONTRIBUTING.md "8. Input".
 */
import nipplejs from "nipplejs";
import type { Input } from "../core/game";
import { JoyPad, type Dir } from "./joy";

export const isTouch = matchMedia("(pointer: coarse)").matches;

export const KEYS: Record<string, Dir | "snap"> = {
    ArrowUp: "up",
    KeyW: "up",
    ArrowDown: "down",
    KeyS: "down",
    ArrowLeft: "left",
    KeyA: "left",
    ArrowRight: "right",
    KeyD: "right",
    Space: "snap",
    ShiftLeft: "snap",
    ShiftRight: "snap",
};

/** Held direction keys, oldest first: the last one pressed wins. */
let keys: Dir[] = [];
let snapKey = false;
/** A bomb press waiting for the next tick (consumeTap clears it). */
let bombPress = false;
/** The touch joypad's logic (player/joy.ts): flick steps, hold to walk, no diagonal wobble. */
const joy = new JoyPad();
/** Overview (whole-cave view): Tab held, pad Y held, or the touch map button toggled. */
let overviewKey = false,
    overviewPad = false,
    overviewTouch = false;
/** Fingers holding the grab button (pointerId). */
const grabs = new Set<number>();
/** A key or pad direction tapped and released within a tick still moves once. */
const TAP_MS = 140;
let tap: Dir | null = null;
let tapAt = -Infinity;
/** A key or pad direction pressed that no tick has seen yet (see freshPress). */
let freshKey = false;

const KEY_HELP = [
    ["← ↑ → ↓ · W A S D", "Move and dig"],
    ["Space · Shift + direction", "Grab or dig without moving"],
    ["Esc", "Pause"],
    ["E · X", "Arm a bomb (it's left burning where you step from)"],
    ["Tab (hold)", "See the whole cave"],
    ["M", "Sound on / off"],
];
const TOUCH_HELP = [
    ["Joypad", "Move and dig (flick for one step)"],
    ["◆ + joypad", "Grab or dig without moving"],
    ["✹", "Arm a bomb, then step away"],
    ["▦", "See the whole cave (tap again to return)"],
    ["❚❚", "Pause"],
];
export const HELP = isTouch ? TOUCH_HELP : KEY_HELP;

export type PadButton = "pause" | "up" | "down" | "left" | "right" | "select" | "back";
const padPrev = new Map<number, boolean[]>();
let onPadButton: (b: PadButton) => void = () => {};

export function setPadHandler(fn: typeof onPadButton) {
    onPadButton = fn;
}

const press = (d: Dir) => ((tap = d), (tapAt = performance.now()), (freshKey = true));

function syncButtons() {
    document.querySelector("#touch [data-k=snap]")?.classList.toggle("on", grabs.size > 0);
}

export function setupInput() {
    addEventListener("keydown", (e) => {
        // A text field (the high-score name) gets its keys untouched.
        if (e.target instanceof HTMLInputElement) return;
        if (e.code === "Tab" && document.body.classList.contains("playing")) {
            e.preventDefault();
            overviewKey = true;
            return;
        }
        if ((e.code === "KeyE" || e.code === "KeyX") && document.body.classList.contains("playing")) {
            if (!e.repeat) bombPress = true;
            return;
        }
        const k = KEYS[e.code];
        if (!k || (e.target instanceof HTMLButtonElement && !document.body.classList.contains("playing"))) return;
        e.preventDefault();
        if (k === "snap") return void (snapKey = true);
        if (!keys.includes(k)) keys.push(k);
        if (!e.repeat) press(k);
    });
    addEventListener("keyup", (e) => {
        if (e.code === "Tab") overviewKey = false;
        const k = KEYS[e.code];
        if (k === "snap") snapKey = false;
        else if (k) keys = keys.filter((d) => d !== k);
    });
    document.querySelector("#touch [data-k=snap]")!.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        grabs.add((e as PointerEvent).pointerId);
        syncButtons();
    });
    document.querySelector("#touch [data-k=bomb]")!.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        bombPress = true;
    });
    const map = document.querySelector<HTMLElement>("#t-map")!;
    map.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        overviewTouch = !overviewTouch;
        map.classList.toggle("on", overviewTouch);
    });
    const end = (e: PointerEvent) => grabs.delete(e.pointerId) && syncButtons();
    addEventListener("pointerup", end);
    addEventListener("pointercancel", end);
    setupStick(document.querySelector<HTMLElement>("#t-stick")!);
}

/** The joypad fills #t-stick. It is rebuilt whenever the zone resizes (shown, rotated). */
function setupStick(zone: HTMLElement) {
    let pad: ReturnType<typeof nipplejs.create> | undefined;
    new ResizeObserver(() => {
        pad?.destroy();
        pad = undefined;
        joy.clear();
        if (!zone.clientHeight) return;
        // Dynamic: the stick's centre is wherever the thumb lands in the zone. A fixed centre read
        // an off-centre touch as an instant push toward it (a stray first step on real phones).
        pad = nipplejs.create({
            zone,
            mode: "dynamic",
            size: Math.min(zone.clientWidth, zone.clientHeight) * 0.8,
            color: { front: "var(--accent)", back: "color-mix(in srgb, var(--ink) 30%, transparent)" },
        });
        // nipplejs's vector has y up (it negates screen y), as joyDirection expects.
        pad.on("move", (e) => joy.move(e.data.vector.x, e.data.vector.y, performance.now()));
        pad.on("end", () => joy.release(performance.now()));
    }).observe(zone);
}

export function clearInput() {
    keys = [];
    snapKey = false;
    grabs.clear();
    joy.clear();
    tap = null;
    bombPress = false;
    overviewKey = overviewPad = overviewTouch = false;
    document.querySelector("#t-map")?.classList.remove("on");
    syncButtons();
}

/** Edge-detected gamepad buttons; the pad's direction and snap are returned for play. */
export function pollPads(): { dir: Dir | null; snap: boolean } {
    let dir: Dir | null = null,
        snap = false;
    for (const pad of navigator.getGamepads?.() ?? []) {
        if (!pad) continue;
        const b = pad.buttons.map((x) => x.pressed || x.value > 0.5);
        const x = pad.axes[0] ?? 0,
            y = pad.axes[1] ?? 0;
        // Virtual buttons past the standard 17: the left stick as a d-pad.
        b[20] = y < -0.6 && Math.abs(y) > Math.abs(x);
        b[21] = y > 0.6 && Math.abs(y) > Math.abs(x);
        b[22] = x < -0.6 && Math.abs(x) >= Math.abs(y);
        b[23] = x > 0.6 && Math.abs(x) >= Math.abs(y);
        const prev = padPrev.get(pad.index) ?? [];
        const edge = (i: number) => b[i] && !prev[i];
        if (edge(9)) onPadButton("pause");
        const map: [number, number, Dir][] = [
            [12, 20, "up"],
            [13, 21, "down"],
            [14, 22, "left"],
            [15, 23, "right"],
        ];
        for (const [btn, axis, d] of map) {
            if (edge(btn) || edge(axis)) (onPadButton(d), press(d));
            if (b[btn] || b[axis]) dir = d;
        }
        if (edge(0)) onPadButton("select");
        if (edge(1)) onPadButton("back");
        snap ||= !!b[0];
        if (edge(2)) bombPress = true;
        overviewPad = !!b[3];
        padPrev.set(pad.index, b);
    }
    return { dir, snap };
}

export function readInput(): Input {
    const pad = pollPads();
    const now = performance.now();
    const dir = keys[keys.length - 1] ?? joy.sample() ?? pad.dir ?? (now - tapAt < TAP_MS ? tap : null);
    const out: Input = {
        up: false,
        down: false,
        left: false,
        right: false,
        snap: snapKey || grabs.size > 0 || pad.snap,
        bomb: bombPress,
    };
    if (dir) out[dir] = true;
    return out;
}

/** A direction pressed (joypad, key or pad) that no tick has used yet: main.ts starts a standing digger at once. */
export const freshPress = () => joy.fresh || freshKey;

/** Whether the player is asking to see the whole cave. */
export const overview = () => overviewKey || overviewPad || overviewTouch;

/** The game consumed a tick: a buffered tap has been used. */
export function consumeTap() {
    tapAt = -Infinity;
    freshKey = false;
    joy.ticked();
    bombPress = false;
}
