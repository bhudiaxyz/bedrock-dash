/**
 * Menu — the main menu, dialog sheets (cave select, how to play) and the cave intro card.
 *
 * Purpose
 *   Screen-level UI that isn't the HUD or pause dialog, as small DOM builders over the hosts in
 *   index.html: .ls-menu (the splash doubles as the main menu), #sheet (a modal dialog styled
 *   like #pause) and #intro. main.ts owns the flow; this module only renders and reports choices.
 *   Follows the sibling mayhem-miner project's menu module.
 *
 * Operations
 *   - renderMainMenu(items): buttons into .ls-menu; the first enabled one takes focus. While the
 *     menu scrolls in its window, ▲ / ▼ chevrons (wireMore) show there's more above or below.
 *   - showSheet({ title, body, actions, onBack }): opens #sheet; Esc / gamepad B = onBack.
 *   - renderButtons(host, actions): the shared button row builder (sheets and pause).
 *   - menuNav(dx, dy) / menuSelect() / menuBack(): arrows and gamepad d-pad / stick / A / B
 *     move focus spatially through the top-most menu and press the focused control.
 *   - caveSelectBody(reached, results, onPick): a grid of caves 1 .. reached + 1 with names, and
 *     for cleared ones their stars and best points, and ▶ to watch the best recorded run.
 *   - howToBody(controls) / wireHowTo(): How to play as four pages with a pager: the rules
 *     (HOWTO), the controls, "Rocks, gems & walls" and "Who's down here". The last two are
 *     carousels: one animated preview (render/preview.ts) at a time, ◀ ▶ to step through.
 *   - showIntro(n, name, facts): the 2.4 s cave title card.
 *
 * Highlights
 *   - Everything is plain buttons, so mouse, touch, keyboard and gamepads all work, and focus
 *     moves into each dialog.
 *   - Names and labels go in through textContent or an escaper; nothing is injected raw.
 *
 * See also: main.ts (flow), index.html, styles.css; CONTRIBUTING.md "10. UI, menus and progress".
 */
import { bandName, isIntermission } from "../core/difficulty";
import type { CaveResult } from "../core/game";
import { CREATURES } from "../render/characters";
import { OBJECTS } from "../render/models";
import { caveName } from "../world/caves";

export interface MenuItem {
    label: string;
    hint?: string;
    disabled?: boolean;
    action: () => void;
}

export interface Action {
    label: string;
    kbd?: string;
    primary?: boolean;
    action: () => void;
}

let onSheetBack: (() => void) | null = null;
let introTimer = 0;

/** The first element matching `sel` (the page's fixed markup: it is always there). */
export const $ = (sel: string) => document.querySelector<HTMLElement>(sel)!;
export const esc = (s: string) =>
    s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export function renderMainMenu(items: MenuItem[]) {
    const nav = $(".ls-menu");
    nav.replaceChildren(
        ...items.map((it) => {
            const b = document.createElement("button");
            b.type = "button";
            b.className = "menu-btn";
            b.disabled = !!it.disabled;
            b.innerHTML = `<span>${esc(it.label)}</span>${it.hint ? `<small>${esc(it.hint)}</small>` : ""}`;
            b.addEventListener("click", (e) => {
                e.stopPropagation();
                it.action();
            });
            return b;
        })
    );
    nav.querySelector<HTMLButtonElement>("button:not([disabled])")?.focus({ preventScroll: true });
    (moreHints ??= wireMore(nav))();
}

let moreHints: (() => void) | undefined;

/**
 * ▲ / ▼ above and below the main menu while it scrolls in its window (short landscape screens)
 * and there's more that way; a tap scrolls most of a window. Returns the update (each render).
 */
function wireMore(nav: HTMLElement) {
    const chevron = (dir: -1 | 1) => {
        const el = document.createElement("div");
        el.className = "ls-more";
        el.textContent = dir < 0 ? "▲" : "▼";
        el.setAttribute("aria-hidden", "true"); // focus moves the menu for keyboard and pad users
        el.addEventListener("click", (e) => {
            e.stopPropagation();
            nav.scrollBy({ top: dir * nav.clientHeight * 0.75, behavior: "smooth" });
        });
        return el;
    };
    const up = chevron(-1),
        down = chevron(1);
    nav.before(up);
    nav.after(down);
    const update = () => {
        up.classList.toggle("on", nav.scrollTop > 2);
        down.classList.toggle("on", nav.scrollTop + nav.clientHeight < nav.scrollHeight - 2);
    };
    nav.addEventListener("scroll", update, { passive: true });
    new ResizeObserver(update).observe(nav);
    return update;
}

export function renderButtons(host: HTMLElement, actions: Action[]) {
    host.replaceChildren(
        ...actions.map((a) => {
            const b = document.createElement("button");
            b.type = "button";
            if (a.primary) b.className = "primary";
            b.innerHTML = `<span>${esc(a.label)}</span>${a.kbd ? `<kbd>${esc(a.kbd)}</kbd>` : ""}`;
            b.addEventListener("click", a.action);
            return b;
        })
    );
}

export const sheetOpen = () => $("#sheet").classList.contains("open");

export function showSheet(o: { title: string; body: string | Node; actions: Action[]; onBack?: () => void }) {
    const sheet = $("#sheet");
    $("#sheet-title").textContent = o.title;
    const body = $("#sheet .sheet-body");
    if (typeof o.body === "string") body.innerHTML = o.body;
    else body.replaceChildren(o.body);
    renderButtons($("#sheet .sheet-actions"), o.actions);
    onSheetBack = o.onBack ?? null;
    sheet.classList.add("open");
    (
        sheet.querySelector<HTMLElement>(".sheet-actions .primary") ??
        sheet.querySelector<HTMLElement>(".sheet-body button, .sheet-actions button")
    )?.focus({ preventScroll: true });
}

export function closeSheet() {
    $("#sheet").classList.remove("open");
    onSheetBack = null;
}

function focusables(): HTMLElement[] {
    const root = sheetOpen() ? $("#sheet") : $("#pause").classList.contains("open") ? $("#pause") : $(".ls-menu");
    return [...root.querySelectorAll<HTMLElement>("button:not([disabled])")].filter((e) => e.offsetParent !== null);
}

/**
 * Spatial focus move: the nearest control in direction (dx, dy), so grids and the main menu's
 * two- and three-column layouts work with all four arrows. Nothing that way: step through document order.
 */
export function menuNav(dx: number, dy: number) {
    const els = focusables();
    if (!els.length) return;
    const cur = document.activeElement as HTMLElement;
    const i = els.indexOf(cur);
    if (i < 0) return els[0].focus({ preventScroll: true });
    const a = cur.getBoundingClientRect();
    let best: HTMLElement | undefined,
        bestD = Infinity;
    for (const e of els) {
        const b = e.getBoundingClientRect();
        const ex = b.left + b.width / 2 - (a.left + a.width / 2),
            ey = b.top + b.height / 2 - (a.top + a.height / 2);
        const along = ex * dx + ey * dy;
        const d = along + 2 * Math.abs(dx ? ey : ex);
        if (along > 1 && d < bestD) ((bestD = d), (best = e));
    }
    const next = best ?? els[(i + dx + dy + els.length) % els.length];
    next.focus({ preventScroll: true });
    // On short landscape screens the menu scrolls in its own window: keep the focused tile in it.
    next.scrollIntoView({ block: "nearest" });
}

export function menuSelect() {
    const el = document.activeElement as HTMLElement | null;
    if (el && focusables().includes(el)) el.click();
}

/** Esc / B on a sheet: run its back action. Returns whether a sheet handled it. */
export function menuBack() {
    if (!sheetOpen()) return false;
    (onSheetBack ?? closeSheet)();
    return true;
}

export function caveSelectBody(
    reached: number,
    results: Record<string, CaveResult>,
    onPick: (n: number) => void,
    hasReplay: (n: number) => boolean,
    onWatch: (n: number) => void
) {
    const grid = document.createElement("div");
    grid.className = "cave-grid";
    for (let n = 0; n <= reached; n++) {
        const b = document.createElement("button");
        b.type = "button";
        // Names only: cave select must not generate (and solve) every cave it lists.
        const res = results[n];
        b.innerHTML =
            `<b>${n + 1}</b><span>${esc(caveName(n))}</span>` +
            (res
                ? `<i class="cg-stars" aria-label="${res.stars} of 3 stars, best ${res.points}">${"★".repeat(res.stars)}${"☆".repeat(3 - res.stars)}<small>${res.points}</small></i>`
                : "");
        if (isIntermission(n)) b.classList.add("bonus");
        b.addEventListener("click", () => onPick(n));
        const cell = document.createElement("div");
        cell.className = "cg-cell";
        cell.append(b);
        if (hasReplay(n)) {
            const w = document.createElement("button");
            w.type = "button";
            w.className = "cg-watch";
            w.textContent = "▶";
            w.setAttribute("aria-label", `Watch your best run of cave ${n + 1}`);
            w.addEventListener("click", () => onWatch(n));
            cell.append(w);
        }
        grid.append(cell);
    }
    return grid;
}

export const HOWTO = `
<ol class="howto">
  <li><b>Dig.</b> Tunnel through the dirt in any direction. Rocks and gems fall into the gaps you leave.</li>
  <li><b>Collect the quota.</b> The top bar shows how many gems the exit wants. Gems past the quota are worth more.</li>
  <li><b>Find the exit.</b> It looks like steel until the quota is met, then it flashes. Walk in before the clock runs out: the seconds left become points.</li>
  <li><b>Mind your head.</b> A boulder resting on you is harmless. One that falls onto you is not. Boulders and gems roll off each other and off brick.</li>
  <li><b>Push and grab.</b> Walk into a boulder with a gap behind it to push it. Hold grab (Space, or ◆ on touch) to dig or take a gem next to you without stepping in.</li>
  <li><b>Use the creatures.</b> Anything a creature touches goes up with it. Drop a boulder on a gem bug and it bursts into nine gems.</li>
  <li><b>Every fifth cave is a bonus.</b> Dying there costs nothing, and finishing it earns a life.</li>
  <li><b>Deeper caves add more.</b> Bombs to pick up and drop (E or ✹), keys for locked vaults, conveyors, slime, growing walls and rising floods. See "Rocks, gems &amp; walls".</li>
  <li><b>Look before you dig.</b> Each cave opens zoomed out. Hold Tab (Y on a gamepad, ▦ on touch) to see the whole cave again.</li>
  <li><b>Earn stars.</b> One for clearing a cave, one for 30% of the clock left, one for five gems over the quota. Choose your difficulty from the main menu. On Easy, your first death in a cave rewinds a few seconds instead.</li>
</ol>`;

interface Slide {
    id: string;
    name: string;
    meta: string;
    blurb: string;
}

const KIND = { hunter: "explodes into fire", gembug: "explodes into gems" };

/** Help's characters, in order: Cobble, then every creature in the order they arrive. */
const CAST: Slide[] = [
    {
        id: "digger",
        name: "Cobble (you)",
        meta: "digger",
        blurb: "Stubborn and sure-footed, in a hooded leather cap and brass goggles, with a pickaxe and a lantern on the pack. Every gem gets a hop and a grin; keep Cobble waiting and the foot starts tapping.",
    },
    ...[...CREATURES]
        .sort((a, b) => a.from - b.from)
        .map((c) => ({ id: c.id, name: c.name, meta: `${KIND[c.kind]}, from cave ${c.from + 1}`, blurb: c.blurb })),
];

const SETS: Record<string, Slide[]> = { cast: CAST, objects: OBJECTS };

/** One carousel: an animated preview (render/preview.ts) with ◀ ▶ to step through a set. */
function carousel(set: string, title: string, note: string) {
    const label = set === "cast" ? "character" : "object";
    return `<h3 class="cr-title">${title}</h3>
<div class="cr-card" data-set="${set}">
  <button class="cr-nav" data-step="-1" aria-label="Previous ${label}">◀</button>
  <canvas data-preview="${SETS[set][0].id}" width="192" height="192" aria-hidden="true"></canvas>
  <button class="cr-nav" data-step="1" aria-label="Next ${label}">▶</button>
  <div class="cr-text" aria-live="polite"><b></b><span class="cr-meta"></span><p></p><span class="cr-count"></span></div>
</div>
<p class="cr-note">${note}</p>`;
}

/** How to play's four pages, in order: the rules, the controls, objects, creatures. */
const PAGES = ["How to play", "Controls", "Rocks, gems & walls", "Who's down here"];

export function howToBody(controls: string) {
    const pages = [
        HOWTO,
        controls,
        carousel(
            "objects",
            "Rocks, gems &amp; walls",
            "Steel can't be broken, not even by explosions. Brick can be blown up. Rocks only fall straight down or roll sideways."
        ),
        carousel(
            "cast",
            "Who's down here",
            "Hunters hug the wall on their left, gem bugs the wall on their right. Learn their loops, then trap them with a boulder."
        ),
    ];
    return (
        pages
            .map((html, i) => `<section class="ht-page" data-page="${i}"${i ? " hidden" : ""}>${html}</section>`)
            .join("") +
        `<div class="ht-pager"><button class="cr-nav ht-prev" aria-label="Previous page">◀</button>` +
        `<span class="ht-step" aria-live="polite"></span>` +
        `<button class="cr-nav ht-next" aria-label="Next page">▶</button></div>`
    );
}

export function wireHowTo(root: HTMLElement) {
    wireCarousels(root);
    const pages = [...root.querySelectorAll<HTMLElement>(".ht-page")];
    const step = root.querySelector<HTMLElement>(".ht-step")!;
    let i = 0;
    const show = () => {
        pages.forEach((p, k) => (p.hidden = k !== i));
        step.textContent = `${i + 1} of ${pages.length}: ${PAGES[i]}`;
    };
    root.querySelector(".ht-prev")!.addEventListener(
        "click",
        () => ((i = (i + pages.length - 1) % pages.length), show())
    );
    root.querySelector(".ht-next")!.addEventListener("click", () => ((i = (i + 1) % pages.length), show()));
    show();
}

function wireCarousels(root: HTMLElement) {
    for (const card of root.querySelectorAll<HTMLElement>(".cr-card")) {
        const slides = SETS[card.dataset.set!];
        let i = 0;
        const show = () => {
            const c = slides[i];
            card.querySelector("canvas")!.dataset.preview = c.id;
            card.querySelector(".cr-text b")!.textContent = c.name;
            card.querySelector(".cr-meta")!.textContent = c.meta;
            card.querySelector(".cr-text p")!.textContent = c.blurb;
            card.querySelector(".cr-count")!.textContent = `${i + 1} of ${slides.length}`;
        };
        card.querySelectorAll<HTMLButtonElement>(".cr-nav").forEach((b) =>
            b.addEventListener("click", () => {
                i = (i + Number(b.dataset.step) + slides.length) % slides.length;
                show();
            })
        );
        show();
    }
}

export function showIntro(n: number, name: string, facts: string, kind = "classic") {
    $("#intro-num").textContent =
        kind === "replay"
            ? `Replay: cave ${n + 1}`
            : kind !== "classic"
              ? kind === "rush"
                  ? "Gem rush"
                  : kind === "daily"
                    ? "Today's cave"
                    : "Custom cave"
              : isIntermission(n)
                ? `Cave ${n + 1}, a bonus round`
                : `Cave ${n + 1}, ${bandName(n)}`;
    $("#intro-name").textContent = name;
    $("#intro-facts").textContent = facts;
    const el = $("#intro");
    el.classList.add("show");
    clearTimeout(introTimer);
    introTimer = window.setTimeout(() => el.classList.remove("show"), 2400);
}

export function hideIntro() {
    clearTimeout(introTimer);
    $("#intro").classList.remove("show");
}
