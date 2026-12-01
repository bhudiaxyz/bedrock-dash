/**
 * Audio — tiny WebAudio synth: chiptune effects and a procedural soundtrack. No audio files.
 *
 * Purpose
 *   Gives every game event a sound and the caves a tune, in the spirit of 8-bit
 *   home-computer music: square and triangle voices, a noise channel, short envelopes.
 *
 * Operations
 *   - unlock(): creates the AudioContext (master → sfx and music buses), the shared 1 s noise
 *     buffer, and starts the music scheduler; or resumes a suspended context.
 *   - tone() / noise(): an oscillator with pitch glide and exponential decay; a noise slice
 *     through a low-pass that sweeps down.
 *   - sfx: one entry per GameEvent, plus UI ticks.
 *   - Music: a look-ahead scheduler (every 25 ms, 0.12 s ahead on the audio clock) plays an
 *     original 8-bar loop in E minor: a staccato pulse lead from MELODY (scale degrees,
 *     0 = rest), an oom-pah triangle bass (Em Em C D Em Em G F#), and noise hats.
 *     setMusicIntensity(0..1) raises the tempo from 132 to 176 BPM; main.ts drives it from
 *     how little time is left.
 *   - suspendAudio(): main.ts's idle loop stops all audio work; unlock() resumes it.
 *   - toggleMute() / isMuted(): master on / off, persisted in localStorage 'bd-muted'.
 *
 * Usage
 *   Structure follows the sibling mayhem-miner project; every sound and the tune are new.
 *   main.ts: unlock() from a user gesture, sfx[event]() from Game.onEvent.
 *
 * Highlights
 *   - Before unlock() every call is a silent no-op (browsers block audio until a gesture).
 *   - Timing uses the audio clock, so the beat stays steady when frames hitch.
 *
 * See also: main.ts (event routing), core/game.ts (GameEvent); CONTRIBUTING.md "8. Audio".
 */
export const sfx = {
    born: () => [262, 392, 523].forEach((f, i) => tone(f, 0.12, "square", 0.05, f * 1.5, now() + i * 0.06)),
    dig: () => noise(0.05, 0.05, 1400),
    gem: () => [1568, 2093].forEach((f, i) => tone(f, 0.08, "square", 0.045, f, now() + i * 0.045)),
    open: () => [784, 988, 1175, 1568, 1976].forEach((f, i) => tone(f, 0.14, "square", 0.06, f, now() + i * 0.06)),
    push: () => noise(0.12, 0.08, 500),
    thud: () => (noise(0.16, 0.14, 420), tone(90, 0.12, "triangle", 0.12, 45)),
    clink: () => tone(2400 + Math.random() * 600, 0.07, "triangle", 0.05, 1800),
    boom: () => (noise(0.6, 0.3, 2200), tone(120, 0.5, "sawtooth", 0.1, 30)),
    magic: () => [1046, 1318, 1568, 2093].forEach((f, i) => tone(f, 0.25, "sine", 0.04, f * 1.02, now() + i * 0.03)),
    amoeba: () => [330, 392, 494, 659].forEach((f, i) => tone(f, 0.12, "triangle", 0.06, f, now() + i * 0.07)),
    die: () => tone(660, 0.8, "sawtooth", 0.08, 50),
    timeout: () => [880, 660, 440].forEach((f, i) => tone(f, 0.12, "square", 0.06, f, now() + i * 0.12)),
    complete: () => [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, 0.16, "triangle", 0.12, f, now() + i * 0.09)),
    bonus: () => tone(1600 + Math.random() * 300, 0.03, "square", 0.025),
    extra: () => [784, 1046, 1318, 1568].forEach((f, i) => tone(f, 0.1, "square", 0.06, f, now() + i * 0.08)),
    over: () => [392, 330, 262, 196].forEach((f, i) => tone(f, 0.4, "triangle", 0.12, f, now() + i * 0.3)),
    pickup: () => [660, 990].forEach((f, i) => tone(f, 0.07, "triangle", 0.06, f * 1.2, now() + i * 0.05)),
    fuse: () => noise(0.5, 0.05, 6000),
    unlock: () => [440, 554, 659].forEach((f, i) => tone(f, 0.1, "square", 0.05, f, now() + i * 0.06)),
    flood: () => (noise(1.2, 0.1, 500), tone(70, 1.2, "triangle", 0.1, 50)),
    rewind: () => tone(1400, 0.5, "sine", 0.06, 200),
    /** A rock is about to come down on the digger. */
    warn: () => tone(1000, 0.05, "square", 0.04, 700),
    /** One per second over the last ten seconds of the clock. */
    tickLow: () => tone(1200, 0.04, "square", 0.04, 1200),
    uiMove: () => tone(1320, 0.035, "sine", 0.035, 1500),
    uiSelect: () => tone(660, 0.09, "triangle", 0.07, 1320),
};

// E minor pentatonic-ish from E3 (MIDI 52). Degrees 1..14 index SCALE; 0 is a rest.
const SCALE = [0, 52, 55, 57, 59, 62, 64, 67, 69, 71, 74, 76, 79, 81, 83];
const BASS = [40, 40, 36, 38, 40, 40, 43, 42]; // Em Em C D Em Em G F#
// 8 bars × 8 eighth notes, written for this project: a jaunty dig-along.
const MELODY = [
    6, 0, 6, 8, 9, 8, 6, 0, 5, 0, 5, 6, 8, 6, 5, 0, 4, 0, 4, 5, 6, 5, 4, 3, 5, 0, 5, 6, 8, 0, 0, 0, 6, 0, 6, 8, 9, 8, 6,
    8, 11, 0, 10, 9, 8, 6, 8, 0, 9, 0, 8, 6, 5, 6, 8, 9, 8, 6, 5, 4, 5, 0, 0, 0,
];

let ctx: AudioContext | null = null;
let master: GainNode;
let sfxBus: GainNode;
let musicBus: GainNode;
let noiseBuf: AudioBuffer;
let muted = localStorage.getItem("bd-muted") === "1";
let intensity = 0;
let nextNote = 0;
let step = 0;

export function unlock() {
    if (ctx) return void ctx.resume();
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.6;
    master.connect(ctx.destination);
    sfxBus = ctx.createGain();
    musicBus = ctx.createGain();
    musicBus.gain.value = 0.35;
    sfxBus.connect(master);
    musicBus.connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    nextNote = ctx.currentTime + 0.1;
    setInterval(schedule, 25);
}

export function toggleMute() {
    muted = !muted;
    localStorage.setItem("bd-muted", muted ? "1" : "0");
    if (ctx) master.gain.value = muted ? 0 : 0.6;
    return muted;
}

export const isMuted = () => muted;

/** Idle: suspend the AudioContext (stops all audio work); unlock() resumes it. */
export function suspendAudio() {
    if (ctx?.state === "running") void ctx.suspend();
}

/** 0 = calm, 1 = nearly out of time. */
export function setMusicIntensity(v: number) {
    intensity += (Math.min(1, Math.max(0, v)) - intensity) * 0.05;
}

const now = () => ctx?.currentTime ?? 0;
const midi = (m: number) => 440 * 2 ** ((m - 69) / 12);

function tone(freq: number, dur: number, type: OscillatorType, vol: number, to = freq, at = 0, bus = sfxBus) {
    if (!ctx) return;
    const t = at || ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(bus);
    o.start(t);
    o.stop(t + dur);
}

function noise(dur: number, vol: number, cutoff: number, at = 0, bus = sfxBus) {
    if (!ctx) return;
    const t = at || ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(cutoff, t);
    lp.frequency.exponentialRampToValueAtTime(60, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(lp).connect(g).connect(bus);
    src.start(t, Math.random() * 0.8);
    src.stop(t + dur);
}

function schedule() {
    if (!ctx || ctx.state !== "running" || muted) return;
    const eighth = 60 / (132 + 44 * intensity) / 2;
    while (nextNote < ctx.currentTime + 0.12) {
        const i = step % MELODY.length;
        const bar = Math.floor(i / 8);
        const deg = MELODY[i];
        if (deg) tone(midi(SCALE[deg] + 12), eighth * 0.7, "square", 0.045, midi(SCALE[deg] + 12), nextNote, musicBus);
        // An oom-pah bass: root on the beat, the fifth on the off-beat.
        const b = BASS[bar] + (i % 2 ? 7 : 0);
        tone(midi(b), eighth * 0.9, "triangle", 0.11, midi(b), nextNote, musicBus);
        if (i % 4 === 2) noise(0.03, 0.04 + 0.04 * intensity, 8000, nextNote, musicBus);
        nextNote += eighth;
        step++;
    }
}
