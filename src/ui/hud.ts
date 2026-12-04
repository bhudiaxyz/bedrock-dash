/**
 * HUD — the status strip across the top: gems needed and their value, gems collected, the clock,
 * score, lives, bombs carried, the key, and the cave name; plus a fading message line.
 *
 * Purpose
 *   Shows the game state over the canvas as plain DOM, laid out like the classic one-line
 *   status bar of the 1984 game it pays homage to.
 *
 * Operations
 *   - drawHud(game, best): writes each field only when its text actually changed, since identical
 *     DOM writes still cost a style recalculation every frame on phones.
 *   - message(text, ms): a fading status line (exit open, extra life, out of time).
 *
 *   - The touch bomb button is shown only while a bomb is carried, with the count as a badge.
 *
 * Highlights
 *   - The gem counter turns to a flashing "exit open" once the quota is met; the clock turns red
 *     and blinks under ten seconds; while a cleared cave's clock is paid out (#hud.tally) the
 *     clock and score glow and pulse.
 *
 * See also: main.ts, index.html (#hud), styles.css; CONTRIBUTING.md "8. UI, menus and progress".
 */
import type { Game } from "../core/game";

const $ = (id: string) => document.getElementById(id)!;
const last = new Map<string, string>();
let msgTimer = 0;

function put(id: string, text: string) {
    if (last.get(id) === text) return;
    last.set(id, text);
    $(id).textContent = text;
}

function flag(name: string, on: boolean) {
    const v = on ? "1" : "";
    if (last.get(name) === v) return;
    last.set(name, v);
    $("hud").classList.toggle(name, on);
}

export function drawHud(g: Game, best: number, kind = "classic") {
    put(
        "h-name",
        kind === "classic" ? `${g.n + 1}. ${g.cave.name}` : kind === "replay" ? `Replay: ${g.cave.name}` : g.cave.name
    );
    // Gem rush has no quota: the counter shows gems collected instead.
    put(
        "h-need",
        kind === "rush" ? String(g.got).padStart(2, "0") : g.exitOpen ? "Exit open" : String(g.left).padStart(2, "0")
    );
    put("h-bombs", g.bombs ? `✹ ${g.bombs}${g.armed >= 0 ? " armed" : ""}` : "");
    put("h-key", g.hasKey ? "⚿" : "");
    put("h-value", String(g.exitOpen ? g.cave.bonusValue : g.cave.gemValue));
    put("h-got", String(g.got).padStart(2, "0"));
    put("h-time", String(Math.ceil(g.time)).padStart(3, "0"));
    put("h-score", String(g.score).padStart(6, "0"));
    put("h-best", String(Math.max(best, g.score)).padStart(6, "0"));
    put("h-lives", String(Math.max(0, g.lives)));
    // The touch bomb button: shown only while a bomb is carried, its count as a badge; pulsing when armed.
    const bombs = `${g.bombs}${g.armed >= 0 ? "a" : ""}`;
    if (last.get("touch-bomb") !== bombs) {
        last.set("touch-bomb", bombs);
        const btn = document.querySelector<HTMLElement>("#touch [data-k=bomb]")!;
        btn.hidden = g.bombs === 0;
        btn.dataset.count = String(g.bombs);
        btn.classList.toggle("armed", g.armed >= 0);
    }
    flag("open", g.exitOpen);
    flag("low-time", g.phase === "play" && g.alive && g.time < 10);
    flag("tally", g.phase === "complete" && g.time > 0);
}

export function message(text: string, ms = 1800) {
    const el = $("h-msg");
    el.textContent = text;
    el.classList.add("show");
    clearTimeout(msgTimer);
    msgTimer = window.setTimeout(() => el.classList.remove("show"), ms);
}
