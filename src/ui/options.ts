/**
 * Options — the Options sheet: Sound, Difficulty, Graphics quality and, on touch screens, which
 * side the joypad is on (after the sibling clucky-egg project).
 *
 * Purpose
 *   Settings that aren't part of starting a game, out of the main menu so it stays short enough
 *   for a portrait phone. Opened from the main menu and the pause dialog.
 *
 * Operations
 *   - options(then, tier, runSkill?): opens the sheet; every press redraws it with the new state,
 *     and Back (or Esc) runs `then`. `tier` is the tier this boot is running, shown beside Auto;
 *     from a paused run, `runSkill` is the run's own difficulty, so a change says it's for the next game.
 *   - applyJoypad(): mirrors the touch controls from save.joypad (boot and on change).
 *   - SKILL_NAME: the difficulty names (the main menu's Options hint uses them too).
 *
 * Highlights
 *   - Graphics is read once at boot (render/tier.ts detectTier), so a change offers Reload now.
 *   - Options live in bd-save (store/local_scores.ts); Sound keeps its own bd-muted key (fx/audio.ts).
 *   - Daily caves and gem rush always play at Normal, whatever the difficulty.
 *
 * See also: main.ts (menu, pause), store/local_scores.ts, render/tier.ts, styles.css #touch.lefty;
 * CONTRIBUTING.md "8. UI, menus and progress".
 */
import type { Skill } from "../core/game";
import { isMuted, toggleMute } from "../fx/audio";
import { isTouch } from "../player/input";
import type { Tier } from "../render/tier";
import { QUALITIES, type Quality, save, setJoypad, setQuality, setSkill } from "../store/local_scores";
import { $, closeSheet, showSheet } from "./menu";

const SKILL_ORDER: Skill[] = ["easy", "normal", "hard"];
export const SKILL_NAME: Record<Skill, string> = { easy: "Easy", normal: "Normal", hard: "Hard" };
const QUALITY_NAME: Record<Quality, string> = { auto: "Auto", high: "High", mid: "Medium", low: "Low" };
const TIER_NAME: Record<Tier, string> = { high: "high", "mobile-high": "high", mid: "medium", low: "low" };
/** The quality this page booted with: a different choice needs a reload. */
const BOOT_QUALITY = save.quality;

/** Mirrors the touch controls for a joypad on the right (styles.css #touch.lefty). */
export function applyJoypad() {
    $("#touch").classList.toggle("lefty", save.joypad === "right");
}

export function options(then: () => void, tier: Tier, runSkill?: Skill) {
    const done = () => (closeSheet(), then());
    const draw = () => {
        // A redraw keeps focus on the button just pressed (keyboard and gamepad users).
        const buttons = () => [...document.querySelectorAll<HTMLElement>("#sheet .sheet-actions button")];
        const at = buttons().indexOf(document.activeElement as HTMLElement);
        const changed = save.quality !== BOOT_QUALITY;
        const graphics = save.quality === "auto" && !changed ? `Auto (${TIER_NAME[tier]})` : QUALITY_NAME[save.quality];
        const next = runSkill !== undefined && runSkill !== save.skill ? " (next game)" : "";
        showSheet({
            title: "Options",
            body: `<p class="cr-note">Easy asks for fewer gems, gives more time and lives, and rewinds the first death in each cave; Hard gives less time. Daily caves and gem rush always play at Normal. Graphics picks a level for this device on Auto; lower it if play stutters.</p>`,
            actions: [
                { label: `Sound: ${isMuted() ? "off" : "on"}`, kbd: "M", action: () => (toggleMute(), draw()) },
                {
                    // A run keeps the difficulty it started with; a change from the pause dialog is for the next game.
                    label: `Difficulty: ${SKILL_NAME[save.skill]}${next}`,
                    action: () => (setSkill(SKILL_ORDER[(SKILL_ORDER.indexOf(save.skill) + 1) % 3]), draw()),
                },
                {
                    label: `Graphics: ${graphics}${changed ? " (reload to apply)" : ""}`,
                    action: () => (
                        setQuality(QUALITIES[(QUALITIES.indexOf(save.quality) + 1) % QUALITIES.length]),
                        draw()
                    ),
                },
                ...(isTouch
                    ? [
                          {
                              label: `Joypad: ${save.joypad === "left" ? "left · buttons right" : "right · buttons left"}`,
                              action: () => (
                                  setJoypad(save.joypad === "left" ? "right" : "left"),
                                  applyJoypad(),
                                  draw()
                              ),
                          },
                      ]
                    : []),
                ...(changed ? [{ label: "Reload now", action: () => location.reload() }] : []),
                { label: "Back", primary: true, kbd: "Esc", action: done },
            ],
            onBack: done,
        });
        if (at >= 0) buttons()[Math.min(at, buttons().length - 1)]?.focus({ preventScroll: true });
    };
    draw();
}
