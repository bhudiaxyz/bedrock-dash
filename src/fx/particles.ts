/**
 * Particles — a pooled GPU particle layer: soft sprites with their own size, colour and fade.
 *
 * Purpose
 *   Dust, smoke, fire and sparkles need per-particle size and alpha that change over each
 *   particle's life, which three's PointsMaterial can't do. One small shader does, so a whole
 *   layer of any number of particles is a single draw call.
 *
 * Operations
 *   - new Particles(scene, cap, additive): a layer of `cap` particles. Additive layers glow (fire,
 *     sparks: HDR colours cross the bloom threshold); the others are alpha-blended (dust, smoke).
 *   - emit(p): one particle: position, velocity, life, size and colour from start to end, alpha
 *     peak, gravity (+ pulls down, − lifts, like hot smoke) and drag. A full pool overwrites the
 *     oldest slot.
 *   - update(dt): integrates and fades, keeping live particles packed at the front (the draw
 *     range is exactly the live set). No allocation per frame.
 *   - setScale(px): pixels per world unit at distance 1 (view.ts, on resize), so sprite sizes
 *     are in world units at any resolution.
 *   - clear(): drops every particle (a new cave or a restart: no leftovers).
 *
 * See also: fx/effects.ts (presets: dust, fire, smoke, sparkle), render/view.ts.
 */
import * as THREE from "three";

export interface Emit {
    x: number;
    y: number;
    z?: number;
    vx: number;
    vy: number;
    vz?: number;
    life: number;
    /** World-unit sizes at birth and death. */
    size0: number;
    size1: number;
    color0: THREE.Color;
    color1?: THREE.Color;
    /** Peak opacity (it fades in briefly, then out). */
    alpha?: number;
    /** Units / s² downward (negative rises). */
    gravity?: number;
    /** Velocity kept per second (0..1; 1 = no drag). */
    drag?: number;
}

const VERT = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
attribute vec3 aColor;
uniform float uScale;
varying float vAlpha;
varying vec3 vColor;
void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * uScale / -mv.z;
    vAlpha = aAlpha;
    vColor = aColor;
}`;
const FRAG = /* glsl */ `
varying float vAlpha;
varying vec3 vColor;
void main() {
    // A soft round sprite: full in the middle, gone at the rim. (smoothstep's edges must rise:
    // a reversed pair is undefined in GLSL and differs between GPUs.)
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float a = vAlpha * (1.0 - smoothstep(0.35, 1.0, d));
    if (a < 0.003) discard;
    gl_FragColor = vec4(vColor, a);
}`;

export class Particles {
    private n = 0;
    private next = 0;
    private pos: Float32Array;
    private size: Float32Array;
    private alpha: Float32Array;
    private color: Float32Array;
    /** Per particle: vx vy vz, age, life, size0 size1, alpha peak, gravity, drag, c0 rgb, c1 rgb. */
    private s: Float32Array;
    private geo = new THREE.BufferGeometry();
    private mat: THREE.ShaderMaterial;
    readonly points: THREE.Points;
    private static readonly F = 16;

    constructor(
        scene: THREE.Scene,
        private cap: number,
        additive: boolean
    ) {
        this.pos = new Float32Array(cap * 3);
        this.size = new Float32Array(cap);
        this.alpha = new Float32Array(cap);
        this.color = new Float32Array(cap * 3);
        this.s = new Float32Array(cap * Particles.F);
        this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
        this.geo.setAttribute("aSize", new THREE.BufferAttribute(this.size, 1));
        this.geo.setAttribute("aAlpha", new THREE.BufferAttribute(this.alpha, 1));
        this.geo.setAttribute("aColor", new THREE.BufferAttribute(this.color, 3));
        this.geo.setDrawRange(0, 0);
        this.mat = new THREE.ShaderMaterial({
            vertexShader: VERT,
            fragmentShader: FRAG,
            uniforms: { uScale: { value: 400 } },
            transparent: true,
            depthWrite: false,
            blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
            toneMapped: false,
        });
        this.points = new THREE.Points(this.geo, this.mat);
        this.points.frustumCulled = false;
        // Glow draws after smoke, so fire reads through its own smoke.
        this.points.renderOrder = additive ? 4 : 3;
        scene.add(this.points);
    }

    setScale(px: number) {
        this.mat.uniforms.uScale.value = px;
    }

    emit(p: Emit) {
        // A full pool overwrites the oldest slot (round-robin), so new effects always show.
        const i = this.n < this.cap ? this.n++ : (this.next = (this.next + 1) % this.cap);
        const s = this.s,
            o = i * Particles.F;
        this.pos[i * 3] = p.x;
        this.pos[i * 3 + 1] = p.y;
        this.pos[i * 3 + 2] = p.z ?? 0.6;
        s[o] = p.vx;
        s[o + 1] = p.vy;
        s[o + 2] = p.vz ?? 0;
        s[o + 3] = 0;
        s[o + 4] = p.life;
        s[o + 5] = p.size0;
        s[o + 6] = p.size1;
        s[o + 7] = p.alpha ?? 1;
        s[o + 8] = p.gravity ?? 0;
        s[o + 9] = p.drag ?? 1;
        const c1 = p.color1 ?? p.color0;
        s[o + 10] = p.color0.r;
        s[o + 11] = p.color0.g;
        s[o + 12] = p.color0.b;
        s[o + 13] = c1.r;
        s[o + 14] = c1.g;
        s[o + 15] = c1.b;
    }

    update(dt: number) {
        const F = Particles.F,
            s = this.s;
        let w = 0;
        for (let i = 0; i < this.n; i++) {
            const o = i * F;
            const age = s[o + 3] + dt;
            if (age >= s[o + 4]) continue;
            const k = age / s[o + 4];
            const drag = Math.pow(s[o + 9], dt);
            s[o] *= drag;
            s[o + 1] = s[o + 1] * drag - s[o + 8] * dt;
            s[o + 2] *= drag;
            // Move this particle into slot w (packing the live ones to the front).
            const ow = w * F;
            if (w !== i) for (let f = 0; f < F; f++) s[ow + f] = s[o + f];
            s[ow + 3] = age;
            this.pos[w * 3] = this.pos[i * 3] + s[ow] * dt;
            this.pos[w * 3 + 1] = this.pos[i * 3 + 1] + s[ow + 1] * dt;
            this.pos[w * 3 + 2] = this.pos[i * 3 + 2] + s[ow + 2] * dt;
            this.size[w] = s[ow + 5] + (s[ow + 6] - s[ow + 5]) * k;
            // Quick fade-in (first 10%), then a smooth fade-out.
            this.alpha[w] = s[ow + 7] * Math.min(1, k * 10) * (1 - k) * (1 - k);
            for (let c = 0; c < 3; c++) this.color[w * 3 + c] = s[ow + 10 + c] + (s[ow + 13 + c] - s[ow + 10 + c]) * k;
            w++;
        }
        this.n = w;
        if (this.next >= w) this.next = 0;
        this.geo.setDrawRange(0, w);
        for (const name of ["position", "aSize", "aAlpha", "aColor"])
            (this.geo.attributes[name] as THREE.BufferAttribute).needsUpdate = true;
    }

    clear() {
        this.n = this.next = 0;
        this.geo.setDrawRange(0, 0);
    }
}
