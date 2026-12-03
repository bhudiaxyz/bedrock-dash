/**
 * Save — localStorage progress: best score and the deepest cave reached.
 *
 * Purpose
 *   Lets the main menu offer Continue (from the deepest cave reached, with fresh lives and
 *   score), Cave select, and show the best score.
 *
 * Operations
 *   - save: the loaded state { best, reached, seenHelp, skill, caves, daily, rushBest, name }, merged over defaults so
 *     new fields never break an old save. caves holds each cleared cave's best points and stars.
 *   - recordCave(n, result) / setSkill(skill): per-cave bests; the difficulty setting.
 *   - recordDaily(day, score) / recordRush(gems): the daily cave's best today; the gem rush record.
 *   - saveReplay(n, replay) / loadReplay(n): each cave's best run, under "bd-replays" with a version.
 *   - record(score, n): raises best and reached; writes only when something changed.
 *   - setName(name): the name last signed on the online high-score board (db/scores.ts).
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
    /** Today's daily cave (UTC day number) and its best score; the gem rush record. */
    daily: { day: number; best: number };
    rushBest: number;
    /** The name last signed on the online high-score board. */
    name: string;
}

/** A recorded run of one cave (core/replay.ts). */
export interface Replay {
    skill: Skill;
    /** The attempt's death count, which seeds its randomness. */
    deaths: number;
    trace: string;
}
/**
 * Replays live under their own key, with a version: a change to the generator or rules makes old
 * recordings meaningless, so bump REPLAY_VERSION with any such change and they are dropped.
 */
const REPLAY_KEY = "bd-replays",
    REPLAY_VERSION = 1;

export const save: Save = load();

function load(): Save {
    const base: Save = {
        best: 0,
        reached: 0,
        seenHelp: false,
        skill: "normal",
        caves: {},
        daily: { day: 0, best: 0 },
        rushBest: 0,
        name: "",
    };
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

/** The daily cave's best for `day` (a new day starts from nothing). Returns true for a new best. */
export function recordDaily(day: number, score: number) {
    if (save.daily.day !== day) save.daily = { day, best: 0 };
    const better = score > save.daily.best;
    if (better) save.daily.best = score;
    write();
    return better;
}

export function recordRush(gems: number) {
    const better = gems > save.rushBest;
    if (better) ((save.rushBest = gems), write());
    return better;
}

function replays(): Record<string, Replay> {
    try {
        const all = JSON.parse(localStorage.getItem(REPLAY_KEY) || "{}");
        return all.v === REPLAY_VERSION ? all.runs : {};
    } catch {
        return {};
    }
}

export const loadReplay = (n: number): Replay | undefined => replays()[n];

export function saveReplay(n: number, rep: Replay) {
    const runs = { ...replays(), [n]: rep };
    try {
        localStorage.setItem(REPLAY_KEY, JSON.stringify({ v: REPLAY_VERSION, runs }));
    } catch {
        /* quota: the replay is a bonus */
    }
}

export function setSkill(skill: Skill) {
    save.skill = skill;
    write();
}

export function setName(name: string) {
    save.name = name;
    write();
}

export function markHelpSeen() {
    save.seenHelp = true;
    write();
}
