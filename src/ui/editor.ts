/**
 * Editor — draw your own cave, check the solver can finish it, play it, and share it as a link.
 *
 * Purpose
 *   A small in-browser cave editor over the same tiles, rules and solver as the game.
 *
 * Operations
 *   - openEditor({ onPlay, onClose }): a full-screen editor: a tile palette, the 40 × 22 grid
 *     (drag to paint; the steel border stays put; one start and one exit, moved when placed
 *     again), quota and clock fields, and Test play / Check / Share / Clear / Close. Check runs the
 *     solver bot (world/solver.ts) and says whether it finished. The cave is kept between visits.
 *   - caveCode(cave) / caveFromCode(code): a cave as a short, URL-safe share code: "1.need.time."
 *     then the cells run-length packed like replays (core/replay.ts). Decoding checks the size,
 *     the border and that there is exactly one start and one exit, and returns null otherwise.
 *
 * Highlights
 *   - Share copies a link (…#cave=CODE); main.ts offers "Play shared cave" for such a link.
 *   - Number keys pick tiles, Esc closes; every control is a labelled button.
 *
 * See also: main.ts (play, shared links), world/caves.ts (tiles), world/solver.ts.
 */
import { cssHex, DIRT, EXIT, GEM, KEY_GOLD, MAGIC, UI } from "../core/colors";
import { pack, unpack } from "../core/replay";
import { CHAR_OF, SIZE, T, type Cave } from "../world/caves";
import { solve } from "../world/solver";

const KEY = "bd-editor";
/** Paintable tiles, in palette order: [tile, label, swatch colour]. */
const PALETTE: [number, string, string][] = [
    [T.DIRT, "Dirt", cssHex(DIRT)],
    [T.SPACE, "Space", "#14100c"],
    [T.BOULDER, "Boulder", "#9a9084"],
    [T.GEM, "Gem", cssHex(GEM)],
    [T.BRICK, "Brick", "#8a8a96"],
    [T.STEEL, "Steel", "#5a6a88"],
    [T.HUNTER, "Hunter", "#ff9a3a"],
    [T.GEMBUG, "Gem bug", "#4ab0ff"],
    [T.AMOEBA, "Amoeba", "#5ad04a"],
    [T.MAGIC, "Magic wall", cssHex(MAGIC)],
    [T.BOMB, "Bomb", "#3a3a40"],
    [T.KEY, "Key", cssHex(KEY_GOLD)],
    [T.DOOR, "Door", "#8a5a2a"],
    [T.SLIME, "Slime", "#6aa04a"],
    [T.BELT_L, "Conveyor ◀", "#6a6a7a"],
    [T.BELT_R, "Conveyor ▶", "#6a6a7a"],
    [T.GROW, "Growing wall", "#a07a6a"],
    [T.INBOX, "Start", UI.ink],
    [T.EXIT, "Exit", cssHex(EXIT)],
];
const COLOR = new Map(PALETTE.map(([t, , c]) => [t, c]));
const { w: W, h: H } = SIZE;

export function caveCode(cv: Cave) {
    return `1.${cv.need}.${cv.time}.${pack([...cv.cells])}`;
}

export function caveFromCode(code: string, name = "Shared cave"): Cave | null {
    const [v, need, time, body] = code.split(".");
    if (v !== "1" || !body) return null;
    const values = unpack(body);
    if (values.length !== W * H || values.some((t) => !(t in CHAR_OF))) return null;
    const cells = Uint8Array.from(values);
    for (let i = 0; i < cells.length; i++) {
        const c = i % W,
            r = Math.floor(i / W);
        if ((c === 0 || r === 0 || c === W - 1 || r === H - 1) && cells[i] !== T.STEEL) return null;
    }
    const starts = [...cells.keys()].filter((i) => cells[i] === T.INBOX),
        exits = [...cells.keys()].filter((i) => cells[i] === T.EXIT);
    if (starts.length !== 1 || exits.length !== 1) return null;
    const gems = cells.filter((t) => t === T.GEM).length;
    const at = (i: number) => ({ c: i % W, r: Math.floor(i / W) });
    let seed = 0x811c9dc5;
    for (let i = 0; i < code.length; i++) seed = Math.imul(seed ^ code.charCodeAt(i), 0x01000193);
    return {
        n: 30,
        name,
        w: W,
        h: H,
        cells,
        start: at(starts[0]),
        exit: at(exits[0]),
        need: Math.max(1, Math.min(gems, Number(need) || 1)),
        time: Math.max(10, Math.min(999, Number(time) || 120)),
        gemValue: 15,
        bonusValue: 25,
        amoebaSlow: 30,
        magicTime: 20,
        intermission: false,
        seed: seed >>> 0,
    };
}

function blank(): Cave {
    const cells = new Uint8Array(W * H).fill(T.DIRT);
    for (let i = 0; i < cells.length; i++) {
        const c = i % W,
            r = Math.floor(i / W);
        if (c === 0 || r === 0 || c === W - 1 || r === H - 1) cells[i] = T.STEEL;
    }
    cells[2 * W + 2] = T.INBOX;
    cells[(H - 3) * W + W - 3] = T.EXIT;
    return caveFromCode(`1.1.120.${pack([...cells])}`, "My cave")!;
}

export function openEditor(o: { onPlay: (cave: Cave) => void; onClose: () => void }) {
    let cv = caveFromCode(localStorage.getItem(KEY) ?? "", "My cave") ?? blank();
    let tool = T.GEM as number;
    const root = document.createElement("div");
    root.id = "editor";
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-label", "Cave editor");
    root.innerHTML = `
<div class="ed-top">
  <h2>Cave editor</h2>
  <label>Gems needed <input class="ed-need" type="number" min="1" max="200"></label>
  <label>Seconds <input class="ed-time" type="number" min="10" max="999"></label>
  <span class="ed-status" role="status" aria-live="polite"></span>
</div>
<div class="ed-palette" role="toolbar" aria-label="Tiles"></div>
<canvas class="ed-grid" width="${W * 16}" height="${H * 16}" aria-label="Cave grid: drag to paint"></canvas>
<nav class="ed-actions"></nav>`;
    document.body.append(root);
    const $ = <E extends HTMLElement>(s: string) => root.querySelector<E>(s)!;
    const canvas = $<HTMLCanvasElement>(".ed-grid");
    const g = canvas.getContext("2d")!;
    const need = $<HTMLInputElement>(".ed-need"),
        time = $<HTMLInputElement>(".ed-time");
    const status = (t: string) => ($(".ed-status").textContent = t);

    const keep = () => {
        cv.need = Math.max(1, Number(need.value) || 1);
        cv.time = Math.max(10, Number(time.value) || 120);
        localStorage.setItem(KEY, caveCode(cv));
    };
    const draw = () => {
        for (let i = 0; i < cv.cells.length; i++) {
            const t = cv.cells[i];
            g.fillStyle = COLOR.get(t) ?? "#000";
            g.fillRect((i % W) * 16, Math.floor(i / W) * 16, 16, 16);
            g.fillStyle = t === T.SPACE ? "#2a221a" : "rgba(0,0,0,0.35)";
            g.font = "bold 11px monospace";
            g.textAlign = "center";
            g.fillText(t === T.DIRT || t === T.SPACE ? "" : CHAR_OF[t], (i % W) * 16 + 8, Math.floor(i / W) * 16 + 12);
        }
        const gems = cv.cells.filter((t) => t === T.GEM).length;
        need.max = String(Math.max(1, gems));
    };
    const paint = (e: PointerEvent) => {
        // The grid is letterboxed (object-fit: contain), so map through the drawn area, not the box.
        const rect = canvas.getBoundingClientRect();
        const k = Math.min(rect.width / canvas.width, rect.height / canvas.height);
        const ox = rect.left + (rect.width - canvas.width * k) / 2,
            oy = rect.top + (rect.height - canvas.height * k) / 2;
        const c = Math.floor(((e.clientX - ox) / (canvas.width * k)) * W),
            r = Math.floor(((e.clientY - oy) / (canvas.height * k)) * H);
        if (c < 1 || r < 1 || c >= W - 1 || r >= H - 1) return;
        const i = r * W + c;
        if (tool === T.INBOX || tool === T.EXIT) cv.cells.forEach((t, k) => t === tool && (cv.cells[k] = T.DIRT));
        if ((cv.cells[i] === T.INBOX || cv.cells[i] === T.EXIT) && tool !== cv.cells[i]) return; // move them, don't erase
        cv.cells[i] = tool;
        if (tool === T.INBOX) cv.start = { c, r };
        if (tool === T.EXIT) cv.exit = { c, r };
        draw();
    };
    canvas.addEventListener("pointerdown", (e) => (canvas.setPointerCapture(e.pointerId), paint(e)));
    canvas.addEventListener("pointermove", (e) => e.buttons && paint(e));
    canvas.addEventListener("pointerup", keep);

    const pal = $(".ed-palette");
    PALETTE.forEach(([t, label, col], k) => {
        const b = document.createElement("button");
        b.type = "button";
        b.title = `${label}${k < 9 ? ` (${k + 1})` : ""}`;
        b.setAttribute("aria-label", label);
        b.innerHTML = `<i style="background:${col}"></i><span></span>`;
        b.querySelector("span")!.textContent = label;
        b.addEventListener("click", () => select(t));
        pal.append(b);
    });
    const select = (t: number) => {
        tool = t;
        pal.querySelectorAll("button").forEach((b, k) => b.setAttribute("aria-pressed", String(PALETTE[k][0] === t)));
    };
    select(tool);

    const close = () => {
        keep();
        removeEventListener("keydown", onKey, true);
        root.remove();
    };
    const onKey = (e: KeyboardEvent) => {
        if (!document.body.contains(root)) return;
        if (e.code === "Escape") return (e.stopPropagation(), close(), o.onClose());
        const k = Number(e.key);
        if (k >= 1 && k <= 9 && !(e.target instanceof HTMLInputElement)) select(PALETTE[k - 1][0]);
    };
    addEventListener("keydown", onKey, true);

    const actions: [string, () => void][] = [
        ["Test play", () => (close(), o.onPlay(caveFromCode(caveCode(cv), "My cave")!))],
        [
            "Check",
            () => {
                keep();
                const s = solve(caveFromCode(caveCode(cv), "My cave")!);
                status(
                    s.ok
                        ? `The bot finished it in ${Math.round(s.seconds)} s.`
                        : `The bot couldn't finish it (it collected ${s.got} of ${cv.need} gems). It may still be possible.`
                );
            },
        ],
        [
            "Share",
            () => {
                keep();
                const url = `${location.origin}${location.pathname}#cave=${caveCode(cv)}`;
                navigator.clipboard?.writeText(url).then(
                    () => status("Link copied. Anyone who opens it can play your cave."),
                    () => status(url)
                ) ?? status(url);
            },
        ],
        ["Clear", () => ((cv = blank()), (need.value = "1"), (time.value = "120"), draw(), keep(), status("Cleared."))],
        ["Close", () => (close(), o.onClose())],
    ];
    const nav = $(".ed-actions");
    for (const [label, fn] of actions) {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = label;
        b.addEventListener("click", fn);
        nav.append(b);
    }
    need.value = String(cv.need);
    time.value = String(cv.time);
    need.addEventListener("change", keep);
    time.addEventListener("change", keep);
    draw();
    status("Pick a tile, then drag on the grid. One start, one exit.");
    nav.querySelector("button")?.focus({ preventScroll: true });
}
