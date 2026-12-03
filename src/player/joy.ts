/**
 * Joy — the touch joypad's logic: stick vectors to one direction a tick, without wobble or lag.
 *
 * Purpose
 *   A thumb is imprecise. Raw "dominant axis" reading flickers between directions near the
 *   diagonals (each flicker a stray step), rolls sideways as it lifts (a stray turn), and a
 *   time-based hold delay makes walking stumble. This keeps what the thumb means. Pure (no DOM),
 *   so scripts/check.ts tests it.
 *
 * Operations
 *   - joyDirection(x, y, current): the direction for stick vector (x, y), y up. It engages past
 *     ENGAGE and lets go below RELEASE (hysteresis on the throw), and keeps the current direction
 *     until the other axis leads by TURN (hysteresis on the angle: about ±15° around each diagonal).
 *   - JoyPad: move(x, y, now) / release(now) as the stick reports; sample() the direction for the
 *     next tick; ticked() once that tick has run; fresh: a press no tick has seen yet (main.ts
 *     uses it to start a standing digger at once: Game.hurry).
 *       - A flick is one step: a new direction is held as `pending` until a tick takes it, however
 *         short the touch.
 *       - Walking is counted in ticks, not milliseconds: still held when the tick after the first
 *         step comes round, the digger walks, one cell every tick, with no stumble. Turning while
 *         walking takes effect at once.
 *       - Lifting the thumb: a turn made in the last LIFT_MS before release was the thumb rolling
 *         off, so it is dropped.
 *
 * See also: player/input.ts (nipplejs wiring), core/game.ts (one move per tick, hurry).
 */
export type Dir = "up" | "down" | "left" | "right";

/** Throw (0..1) to engage the stick, and to let it go. */
export const ENGAGE = 0.35,
    RELEASE = 0.25;
/** To turn, the new axis must exceed the current one by this factor (1.3 ≈ ±15° of a diagonal). */
export const TURN = 1.3;
/** A turn this close (ms) before the thumb lifts is the thumb rolling off, not a turn. */
export const LIFT_MS = 90;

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
    /** A press no tick has taken yet. */
    fresh = false;
    /** Ticks the stick has been held through (1 or more: walking). */
    private held = 0;
    /** When the last turn (a direction change while held) happened; a fresh press clears it. */
    private turnAt = -Infinity;

    move(x: number, y: number, now: number) {
        const d = joyDirection(x, y, this.dir);
        if (d && d !== this.dir) {
            if (this.dir) this.turnAt = now;
            else ((this.held = 0), (this.turnAt = -Infinity));
            this.pending = d;
            this.fresh = true;
        }
        if (!d) this.held = 0;
        this.dir = d;
    }

    release(now: number) {
        // The thumb rolled as it lifted: a turn it hasn't stepped yet is dropped.
        if (this.dir && now - this.turnAt < LIFT_MS && this.pending === this.dir) this.pending = null;
        this.dir = null;
        this.held = 0;
    }

    /** The direction the next tick should move: walking if held through a tick, else a pending flick. */
    sample(): Dir | null {
        if (this.dir && this.held > 0) return this.dir;
        return this.pending;
    }

    /** A tick has used the input. */
    ticked() {
        this.pending = null;
        this.fresh = false;
        if (this.dir) this.held++;
    }

    clear() {
        this.dir = this.pending = null;
        this.fresh = false;
        this.held = 0;
    }
}
