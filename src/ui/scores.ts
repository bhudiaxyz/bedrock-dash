/**
 * Scores — the two top-ten tables of classic runs as sheets, and the game-over name prompt.
 *
 * Purpose
 *   High scores (this device, store/local_scores.ts) and the Hall of fame (online, store/remote_scores.ts on the
 *   SCHEMA schema) look alike; a classic game over good enough for either signs each it makes.
 *
 * Operations
 *   - highScores(then?, mine?) / hallOfFame(then?, mine?): the tables as sheets; `then` runs on
 *     Back, `mine` is highlighted. The Hall of fame says so when the build has no Supabase
 *     settings or the board can't be reached.
 *   - offerScore(score, level, current, refocus): at a classic game over. If the score makes
 *     either table, one name prompt (the last name used, pre-filled) signs each it qualifies for,
 *     then shows the best table it made. Skip still keeps the run on this device, under the last
 *     name used (or DEFAULT_NAME). `current()` is false once the player has moved on (the board
 *     answers asynchronously); `refocus` puts the game-over panel back.
 *
 * Highlights
 *   - Names and levels go into the markup through esc(); the name field is capped at NAME_MAX.
 *   - Daily, rush and custom runs never come here: their scores don't compare.
 *
 * See also: store/local_scores.ts, store/remote_scores.ts, main.ts (menu, game over); CONTRIBUTING.md "8. UI, menus and progress".
 */
import { addLocalScore, localQualifies, save, setName } from "../store/local_scores";
import { NAME_MAX, scoreboard, type ScoreRow } from "../store/remote_scores";
import { closeSheet, esc, sheetOpen, showSheet } from "./menu";

/** The game's schema on the shared games Supabase project (db/high_scores.sql). */
const SCHEMA = "bedrock_dash";
/** The name a skipped run is kept under on this device when none was ever entered. */
const DEFAULT_NAME = "Digger";

const board = scoreboard(SCHEMA);

function scoresBody(rows: ScoreRow[], mine?: ScoreRow, empty = "No scores yet. Be the first on the board.") {
    if (!rows.length) return `<p class="cr-note">${empty}</p>`;
    const li = (r: ScoreRow) =>
        `<li${r === mine ? ` class="mine"` : ""}><span>${esc(r.username)}</span><em>${esc(r.level_reached ?? "")}</em><b>${r.score}</b></li>`;
    return `<ol class="scores">${rows.map(li).join("")}</ol>`;
}

function scoresSheet(title: string, body: string, then?: () => void) {
    const back = () => (closeSheet(), then?.());
    showSheet({ title, body, actions: [{ label: "Back", primary: true, kbd: "Esc", action: back }], onBack: back });
}

export function highScores(then?: () => void, mine?: ScoreRow) {
    const note = save.best
        ? `<p class="cr-note">On this device. Your best is ${save.best}.</p>`
        : `<p class="cr-note">On this device.</p>`;
    scoresSheet("High scores", note + scoresBody(save.scores, mine, "No scores yet. Finish a game to set one."), then);
}

export async function hallOfFame(then?: () => void, mine?: { username: string; score: number }) {
    const open = (body: string) => scoresSheet("Hall of fame", body, then);
    if (!board.enabled) return open(`<p class="cr-note">The Hall of Fame isn't available in this version.</p>`);
    open(`<p class="cr-note">Loading&hellip;</p>`);
    try {
        const rows = await board.top();
        const hit = mine && rows.find((r) => r.username === mine.username && r.score === mine.score);
        if (sheetOpen()) open(scoresBody(rows, hit));
    } catch (err) {
        console.warn(err);
        if (sheetOpen()) open(`<p class="cr-note">The Hall of Fame can't be reached right now.</p>`);
    }
}

export async function offerScore(score: number, level: string, current: () => boolean, refocus: () => void) {
    const local = localQualifies(score);
    let fame = false;
    if (board.enabled)
        try {
            fame = board.qualifies(score, await board.top());
        } catch (err) {
            console.warn(err);
        }
    if (!current() || (!local && !fame) || sheetOpen()) return;
    const form = document.createElement("form");
    form.className = "name-form";
    const made =
        fame && local ? "your High scores and the Hall of Fame" : fame ? "the Hall of Fame" : "your High scores";
    form.innerHTML = `<p class="cr-note">Score ${score} makes ${made}. Sign it, digger.</p>
<label for="hs-name">Your name</label>
<input id="hs-name" name="name" maxlength="${NAME_MAX}" autocomplete="nickname" spellcheck="false" required />`;
    const input = form.querySelector("input")!;
    input.value = save.name;
    const send = async () => {
        const name = input.value.trim().slice(0, NAME_MAX);
        if (!name) return input.focus();
        setName(name);
        const row = local ? addLocalScore(name, score, level) : undefined;
        if (fame)
            try {
                await board.submit(name, score, level);
            } catch (err) {
                console.warn(err);
            }
        if (!sheetOpen()) return;
        if (fame) hallOfFame(refocus, { username: name, score });
        else highScores(refocus, row);
    };
    const skip = () => {
        if (local) addLocalScore(save.name || DEFAULT_NAME, score, level);
        closeSheet();
        refocus();
    };
    form.addEventListener("submit", (e) => (e.preventDefault(), send()));
    showSheet({
        title: "New high score",
        body: form,
        actions: [
            { label: "Submit", kbd: "Enter", primary: true, action: send },
            { label: "Skip", kbd: "Esc", action: skip },
        ],
        onBack: skip,
    });
    input.focus({ preventScroll: true });
    input.select();
}
