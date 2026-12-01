/**
 * Save — localStorage progress: best score and the deepest cave reached.
 *
 * Purpose
 *   Lets the main menu offer Continue (from the deepest cave reached, with fresh lives and
 *   score), Cave select, and show the best score.
 *
 * Operations
 *   - save: the loaded state { best, reached, seenHelp, skill, caves }, merged over defaults so
 *     new fields never break an old save. caves holds each cleared cave's best points and stars.
 *   - recordCave(n, result) / setSkill(skill): per-cave bests; the difficulty setting.
 *   - record(score, n): raises best and reached; writes only when something changed.
 *   - markHelpSeen(): first-run How to play is shown once.
 *
 * Highlights
 *   - Every read and write is try / caught (private mode, quota): progress is nice to have,
 *     never a reason to crash.
 *
 * See also: main.ts (menu, game over); CONTRIBUTING.md "8. UI, menus and progress".
 */
import type { CaveResult, Skill } from "./game";

const KEY = "bd-save";

export interface Save {
    best: number;
    /** Deepest cave index reached (0-based). */
    reached: number;
    seenHelp: boolean;
    skill: Skill;
    /** Best result per cleared cave, keyed by cave index. */
    caves: Record<string, CaveResult>;
}

export const save: Save = load();

function load(): Save {
    const base: Save = { best: 0, reached: 0, seenHelp: false, skill: "normal", caves: {} };
    try {
        return { ...base, ...JSON.parse(localStorage.getItem(KEY) || "{}") };
    } catch {
        return base;
    }
}

function write() {
    try {
        localStorage.setItem(KEY, JSON.stringify(save));
    } catch {
        /* private mode or quota: play on */
    }
}

export function record(score: number, n: number) {
    if (score <= save.best && n <= save.reached) return;
    save.best = Math.max(save.best, score);
    save.reached = Math.max(save.reached, n);
    write();
}

/** Keep a cave's best points and most stars (each kept separately). Returns true for a new best. */
export function recordCave(n: number, res: CaveResult) {
    const old = save.caves[n];
    const better = !old || res.points > old.points;
    save.caves[n] = { points: Math.max(res.points, old?.points ?? 0), stars: Math.max(res.stars, old?.stars ?? 0) };
    write();
    return better;
}

export function setSkill(skill: Skill) {
    save.skill = skill;
    write();
}

export function markHelpSeen() {
    save.seenHelp = true;
    write();
}
