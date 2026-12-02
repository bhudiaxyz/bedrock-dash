/**
 * Joy — the touch joypad's logic: stick vectors to one direction a tick, without wobble or lag.
 *
 * Purpose
 *   A thumb is imprecise. Raw "dominant axis" reading flickers between directions near the
 *   diagonals (each flicker a stray step), restarts the hold delay on every turn, and loses quick
 *   flicks between ticks. This keeps what the thumb means. Pure (no DOM), so scripts/check.ts
 *   tests it.
 *
 * Operations
 *   - joyDirection(x, y, current): the direction for stick vector (x, y), y up. It engages past
 *     ENGAGE and lets go below RELEASE (hysteresis on the throw), and keeps the current direction
 *     until the other axis leads by TURN (hysteresis on the angle: about ±15° around each diagonal).
 *   - JoyPad: move(x, y, now) / release() as the stick reports; sample(now) the direction for the
 *     next tick; ticked() once that tick has run.
 *       - A flick is one step: a new direction is held as `pending` until a tick takes it, however
 *         short the touch.
 *       - Holding walks once the stick has been held REPEAT_MS since it left the centre; turning
 *         while walking takes effect at once (no new delay).
 *
 * See also: player/input.ts (nipplejs wiring), core/game.ts (one move per tick).
 */
export type Dir = "up" | "down" | "left" | "right";

/** Throw (0..1) to engage the stick, and to let it go. */
export const ENGAGE = 0.35,
    RELEASE = 0.25;
/** To turn, the new axis must exceed the current one by this factor (1.3 ≈ ±15° of a diagonal). */
export const TURN = 1.3;
/** Hold this long from the centre before the digger walks; shorter is a single step. */
export const REPEAT_MS = 260;

const horizontal = (d: Dir) => d === "left" || d === "right";

export function joyDirection(x: number, y: number, current: Dir | null): Dir | null {
    const throw_ = Math.hypot(x, y);
    if (throw_ < (current ? RELEASE : ENGAGE)) return null;
    const ax = Math.abs(x),
        ay = Math.abs(y);
    const h: Dir = x < 0 ? "left" : "right",
        v: Dir = y > 0 ? "up" : "down";
    if (current) {
        // Keep the current axis (and follow a sign change on it) until the other clearly leads.
        if (horizontal(current) && ay < ax * TURN) return h;
        if (!horizontal(current) && ax < ay * TURN) return v;
    }
    return ax >= ay ? h : v;
}

export class JoyPad {
    dir: Dir | null = null;
    /** A direction pressed but not yet stepped (a flick). */
    pending: Dir | null = null;
    /** When the stick left the centre. */
    private since = 0;

    move(x: number, y: number, now: number) {
        const d = joyDirection(x, y, this.dir);
        if (d && d !== this.dir) {
            if (!this.dir) this.since = now;
            this.pending = d;
        }
        this.dir = d;
    }

    release() {
        this.dir = null;
    }

    /** The direction the next tick should move: walking if held long enough, else a pending flick. */
    sample(now: number): Dir | null {
        if (this.dir && now - this.since >= REPEAT_MS) return this.dir;
        return this.pending;
    }

    /** A tick has used the input. */
    ticked() {
        this.pending = null;
    }

    clear() {
        this.dir = this.pending = null;
    }
}
