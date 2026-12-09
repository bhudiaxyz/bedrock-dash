/**
 * Effects — pooled sparks for gems, digging, explosions and the exit, plus voxel halos.
 *
 * Purpose
 *   Short-lived particles drawn as one additive Points layer, so any number of bursts cost a
 *   single draw call.
 *
 * Operations
 *   - new Effects(scene, max): allocates the pool (position, colour) and a soft dot texture.
 *   - burst(x, y, color, count, speed, gravity): adds sparks at a world point; a full pool
 *     overwrites random slots.
 *   - update(dt): integrates, fades by remaining life, and compacts live sparks to the front so
 *     the draw range is exactly the live set.
 *   - halo(x, y, color): a blocky gem-pickup halo: two rings of glowing cubes snapped to
 *     the 1/8 voxel grid (so they read as pixel-art circles) burst outward, shrinking and
 *     spinning as they fade, with a flash of coloured light. One InstancedMesh, HALOS at once.
 *   - motes(kind, color, count, w, h): the cave's ambient particles (dust drifting, spores and
 *     bubbles rising, embers flickering up, drips falling, glints twinkling), wrapped inside
 *     the cave. One more additive Points layer; count comes from the tier's particle budget.
 *   - debris(x, y, color, count, speed, size, floor): lit voxel chunks that fly, spin, bounce once
 *     and shrink away: dug dirt crumbling, rock landings, explosion wreckage. One InstancedMesh.
 *   - Soft particles (fx/particles.ts), two layers, spawned in front of the blocks' faces (z > 0.5,
 *     else the walls hide them): glow (additive) and smoke (alpha). Presets:
 *     dust (a puff: digging, pushing), dustRing (a rock landing, scaled by the drop), explosion
 *     (fireball, rolling smoke and sparks), sparks (also a burning fuse), sparkle (a gem),
 *     portal (motes drawn into the open exit).
 *     setScale(px) keeps their sizes in world units.
 *   - clear(): drops every spark, halo, chunk and particle (a new cave, a restart, a rewind).
 *
 * Highlights
 *   - No allocation per frame: buffers are written element-wise.
 *   - Colours are HDR (above 1), so sparks cross the bloom threshold.
 *
 * Follows the sibling mayhem-miner project's effects.
 *
 * See also: render/view.ts (owner), main.ts (event → burst); CONTRIBUTING.md "7. Rendering".
 */
import * as THREE from "three";
import { BOOM_GEM, EMBER, GRIT } from "../core/colors";
import { type MoteKind } from "../core/palette";
import { Particles } from "./particles";

/** Per mote kind: speed range (world units/s, + is up), sideways wobble, brightness. */
const MOTE: Record<MoteKind, { vy: [number, number]; vx: number; wobble: number; k: number }> = {
    dust: { vy: [-0.03, 0.03], vx: 0.18, wobble: 0.1, k: 0.35 },
    spores: { vy: [0.12, 0.3], vx: 0.03, wobble: 0.25, k: 0.8 },
    embers: { vy: [0.6, 1.2], vx: 0.1, wobble: 0.35, k: 1.1 },
    drips: { vy: [-4.5, -3], vx: 0, wobble: 0, k: 0.5 },
    bubbles: { vy: [0.35, 0.7], vx: 0.02, wobble: 0.2, k: 0.6 },
    glints: { vy: [-0.02, 0.02], vx: 0.02, wobble: 0.05, k: 0.9 },
};

/** Halos alive at once, cubes per halo (both rings), and seconds each lasts. */
const HALOS = 4;
const HALO_CUBES = 24;
const HALO_LIFE = 0.6;
const MOTE_CAP = 120;
/** Voxel debris chunks alive at once (dug dirt, landings, explosions). */
const DEBRIS = 240;
/** [cubes, start delay (s), reach (world units)] per ring. */
const RINGS: [number, number, number][] = [
    [16, 0, 1.5],
    [8, 0.08, 0.9],
];
const AXIS = new THREE.Vector3(0.3, 0.5, 1).normalize();
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const C0 = new THREE.Color(),
    C1 = new THREE.Color(),
    WHITE = new THREE.Color(0xffffff);
const V = new THREE.Vector3(),
    S = new THREE.Vector3();

export class Effects {
    private pos: Float32Array;
    private col: Float32Array;
    private vel: Float32Array;
    private life: Float32Array;
    private max: Float32Array;
    private grav: Float32Array;
    private base: Float32Array;
    private n = 0;
    private geo = new THREE.BufferGeometry();
    readonly points: THREE.Points;
    private halos: { x: number; y: number; color: THREE.Color; age: number }[] = [];
    private cubes = new THREE.InstancedMesh(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshBasicMaterial({ blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
        HALOS * HALO_CUBES
    );
    /** Lights the walls around a pickup; always in the scene so shaders never recompile. */
    private flash = new THREE.PointLight(0xffffff, 0, 6, 1.5);
    private m4 = new THREE.Matrix4();
    private moteKind: MoteKind = "dust";
    /** Cave interior bounds for wrapping motes (inside the steel border). */
    private bx = [1, 39, 1, 21];
    private moteN = 0;
    private moteBase = new THREE.Color();
    private motePos = new Float32Array(MOTE_CAP * 3);
    private moteCol = new Float32Array(MOTE_CAP * 3);
    /** Per mote: vx, vy, phase. */
    private moteVel = new Float32Array(MOTE_CAP * 3);
    private moteGeo = new THREE.BufferGeometry();
    private time = 0;
    /** Debris: lit voxel chunks that fly, spin, bounce once off the floor they started on, and shrink away. */
    private chunks = new THREE.InstancedMesh(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshStandardMaterial({ roughness: 0.9 }),
        DEBRIS
    );
    private chunkN = 0;
    private chunk = Array.from({ length: DEBRIS }, () => ({
        p: new THREE.Vector3(),
        v: new THREE.Vector3(),
        spin: new THREE.Vector3(),
        rot: new THREE.Euler(),
        size: 0,
        life: 0,
        max: 1,
        floor: 0,
        color: new THREE.Color(),
    }));
    /** Soft particles: a glowing layer (fire, sparks, sparkles) and a solid one (dust, smoke). */
    private glow: Particles;
    private smokeL: Particles;
    private q = new THREE.Quaternion();
    private c = new THREE.Color();

    constructor(
        scene: THREE.Scene,
        private cap: number
    ) {
        this.pos = new Float32Array(cap * 3);
        this.col = new Float32Array(cap * 3);
        this.base = new Float32Array(cap * 3);
        this.vel = new Float32Array(cap * 2);
        this.life = new Float32Array(cap);
        this.max = new Float32Array(cap);
        this.grav = new Float32Array(cap);
        this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
        this.geo.setAttribute("color", new THREE.BufferAttribute(this.col, 3));
        this.geo.setDrawRange(0, 0);
        this.points = new THREE.Points(
            this.geo,
            new THREE.PointsMaterial({
                size: 0.28,
                map: dotTexture(),
                vertexColors: true,
                transparent: true,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
                toneMapped: false,
            })
        );
        this.points.frustumCulled = false;
        this.cubes.frustumCulled = false;
        this.cubes.count = 0;
        this.cubes.setColorAt(0, this.c.set(0)); // allocate instanceColor before the warm-up compile
        this.moteGeo.setAttribute("position", new THREE.BufferAttribute(this.motePos, 3));
        this.moteGeo.setAttribute("color", new THREE.BufferAttribute(this.moteCol, 3));
        this.moteGeo.setDrawRange(0, 0);
        const moteLayer = new THREE.Points(this.moteGeo, (this.points.material as THREE.PointsMaterial).clone());
        (moteLayer.material as THREE.PointsMaterial).size = 0.12;
        moteLayer.frustumCulled = false;
        this.glow = new Particles(scene, cap, true);
        this.smokeL = new Particles(scene, Math.round(cap / 2), false);
        this.chunks.count = 0;
        this.chunks.frustumCulled = false;
        this.chunks.castShadow = false;
        this.chunks.setColorAt(0, this.c.set(0xffffff)); // allocate instanceColor before the warm-up compile
        scene.add(this.points, this.cubes, this.flash, moteLayer, this.chunks);
    }

    motes(kind: MoteKind, color: number, count: number, w: number, h: number) {
        const m = MOTE[kind];
        this.bx = [1, w - 1, 1, h - 1];
        const [MX0, MX1, MY0, MY1] = this.bx;
        this.moteKind = kind;
        this.moteN = Math.min(MOTE_CAP, count);
        this.moteBase.setHex(color).multiplyScalar(m.k);
        for (let i = 0; i < this.moteN; i++) {
            this.motePos.set(
                [MX0 + Math.random() * (MX1 - MX0), MY0 + Math.random() * (MY1 - MY0), -0.5 + Math.random() * 1.2],
                i * 3
            );
            this.moteVel.set(
                [(Math.random() - 0.5) * 2 * m.vx, m.vy[0] + Math.random() * (m.vy[1] - m.vy[0]), Math.random() * 6.3],
                i * 3
            );
        }
        this.moteGeo.setDrawRange(0, this.moteN);
    }

    halo(x: number, y: number, color: THREE.Color) {
        if (this.halos.length >= HALOS) this.halos.shift();
        this.halos.push({ x, y, color: color.clone(), age: 0 });
    }

    burst(x: number, y: number, color: THREE.Color, count: number, speed = 4, gravity = 6) {
        for (let k = 0; k < count; k++) {
            const i = this.n < this.cap ? this.n++ : Math.floor(Math.random() * this.cap);
            const a = Math.random() * Math.PI * 2;
            const s = speed * (0.3 + Math.random() * 0.7);
            this.pos.set([x, y, 0.7], i * 3);
            this.vel[i * 2] = Math.cos(a) * s;
            this.vel[i * 2 + 1] = Math.sin(a) * s + speed * 0.3;
            this.life[i] = this.max[i] = 0.4 + Math.random() * 0.6;
            this.grav[i] = gravity;
            this.base.set([color.r, color.g, color.b], i * 3);
        }
    }

    /**
     * `count` voxel chunks of `color` from a world point: thrown up and out at up to `speed`, each
     * `size` across (± a third), falling to `floor` (world y) where they bounce once and settle.
     */
    debris(x: number, y: number, color: THREE.Color, count: number, speed = 2.5, size = 0.12, floor = y - 0.5) {
        for (let k = 0; k < count; k++) {
            const d = this.chunk[this.chunkN < DEBRIS ? this.chunkN++ : Math.floor(Math.random() * DEBRIS)];
            const a = Math.random() * Math.PI * 2;
            const s = speed * (0.35 + Math.random() * 0.65);
            d.p.set(x + (Math.random() - 0.5) * 0.4, y + (Math.random() - 0.5) * 0.4, 0.2 + Math.random() * 0.4);
            d.v.set(Math.cos(a) * s, Math.abs(Math.sin(a)) * s + speed * 0.4, (Math.random() - 0.2) * s * 0.5);
            d.spin.set(Math.random() * 12 - 6, Math.random() * 12 - 6, Math.random() * 12 - 6);
            d.size = size * (0.67 + Math.random() * 0.66);
            d.life = d.max = 0.6 + Math.random() * 0.5;
            d.floor = floor;
            d.color.copy(color).multiplyScalar(0.8 + Math.random() * 0.4);
        }
    }

    private updateDebris(dt: number) {
        let w = 0;
        for (let i = 0; i < this.chunkN; i++) {
            const d = this.chunk[i];
            if ((d.life -= dt) <= 0) continue;
            d.v.y -= 14 * dt;
            d.p.addScaledVector(d.v, dt);
            if (d.p.y < d.floor + d.size / 2 && d.v.y < 0) {
                d.p.y = d.floor + d.size / 2;
                d.v.set(d.v.x * 0.4, -d.v.y * 0.3, d.v.z * 0.4);
                d.spin.multiplyScalar(0.5);
            }
            d.rot.set(d.rot.x + d.spin.x * dt, d.rot.y + d.spin.y * dt, d.rot.z + d.spin.z * dt);
            const s = d.size * Math.min(1, (d.life / d.max) * 3);
            this.m4.compose(d.p, this.q.setFromEuler(d.rot), S.setScalar(s));
            this.chunks.setMatrixAt(w, this.m4);
            this.chunks.setColorAt(w, d.color);
            // Keep the live chunks packed at the front (swap the record into slot w).
            if (w !== i) [this.chunk[w], this.chunk[i]] = [this.chunk[i], this.chunk[w]];
            w++;
        }
        this.chunkN = w;
        this.chunks.count = w;
        this.chunks.instanceMatrix.needsUpdate = true;
        if (this.chunks.instanceColor) this.chunks.instanceColor.needsUpdate = true;
    }

    /** Pixels per world unit at distance 1 (view.ts, on resize): particle sizes stay in world units. */
    setScale(px: number) {
        this.glow.setScale(px);
        this.smokeL.setScale(px);
    }

    /** A puff of dust in `color`: soft clouds that swell, drift up a little and fade (digging, pushing). */
    dust(x: number, y: number, color: THREE.Color, n = 4, spread = 0.6) {
        for (let k = 0; k < n; k++)
            this.smokeL.emit({
                x: x + rand(-0.25, 0.25),
                y: y + rand(-0.25, 0.2),
                z: rand(0.6, 0.85),
                vx: rand(-spread, spread),
                vy: rand(0.1, 0.5),
                life: rand(0.45, 0.8),
                size0: rand(0.2, 0.35),
                size1: rand(0.6, 0.9),
                // Dry dust is paler than the earth it comes from, or it vanishes against it.
                color0: C0.copy(color).lerp(WHITE, rand(0.4, 0.55)),
                alpha: 0.7,
                gravity: -0.15,
                drag: 0.15,
            });
    }

    /** A ring of dust thrown out along the floor (a rock landing); `k` scales it with the drop. */
    dustRing(x: number, y: number, color: THREE.Color, k: number) {
        const n = Math.min(12, 3 + Math.round(k * 2));
        for (let i = 0; i < n; i++) {
            const side = i % 2 ? 1 : -1;
            this.smokeL.emit({
                x: x + side * rand(0.05, 0.3),
                y: y + rand(0, 0.08),
                z: rand(0.6, 0.8),
                vx: side * rand(0.8, 1.6 + k * 0.25),
                vy: rand(0.05, 0.35),
                life: rand(0.4, 0.7),
                size0: rand(0.12, 0.22),
                size1: rand(0.45, 0.75),
                color0: C0.copy(color).lerp(WHITE, 0.45),
                alpha: 0.65,
                gravity: -0.1,
                drag: 0.05,
            });
        }
    }

    /** An explosion: a fireball (white-hot to red), rolling smoke, and sparks. `gem` tints it cool. */
    explosion(x: number, y: number, gem: boolean) {
        const hot = gem ? 0xc8ffff : 0xfff0b0,
            cool = gem ? 0x2a6aff : 0xc02a08;
        for (let k = 0; k < 26; k++) {
            const a = Math.random() * Math.PI * 2,
                sp = rand(0.4, 2.6);
            this.glow.emit({
                x: x + rand(-0.3, 0.3),
                y: y + rand(-0.3, 0.3),
                z: rand(0.75, 1.05),
                vx: Math.cos(a) * sp,
                vy: Math.sin(a) * sp,
                life: rand(0.3, 0.6),
                size0: rand(0.3, 0.6),
                size1: rand(0.9, 1.5),
                color0: C0.setHex(hot).multiplyScalar(3),
                color1: C1.setHex(cool).multiplyScalar(0.6),
                gravity: -1.5,
                drag: 0.03,
            });
        }
        for (let k = 0; k < 14; k++)
            this.smokeL.emit({
                x: x + rand(-0.6, 0.6),
                y: y + rand(-0.5, 0.5),
                z: rand(0.65, 0.95),
                vx: rand(-0.5, 0.5),
                vy: rand(0.3, 0.9),
                life: rand(1.2, 2),
                size0: rand(0.5, 0.8),
                size1: rand(1.5, 2.3),
                color0: C0.setHex(gem ? 0x9ab8d8 : GRIT),
                color1: C1.setHex(gem ? 0xd0e0f0 : 0xc4bab0),
                alpha: 0.75,
                gravity: -0.35,
                drag: 0.3,
            });
        this.sparks(x, y, C0.setHex(gem ? BOOM_GEM : EMBER).multiplyScalar(2.5), 18, 6);
    }

    /** Small hot sparks flung out under gravity (explosions, a burning fuse). */
    sparks(x: number, y: number, color: THREE.Color, n: number, speed: number, up = 0) {
        for (let k = 0; k < n; k++) {
            const a = Math.random() * Math.PI * 2,
                sp = speed * rand(0.3, 1);
            this.glow.emit({
                x,
                y,
                z: 0.85,
                vx: Math.cos(a) * sp,
                vy: Math.sin(a) * sp + up,
                life: rand(0.25, 0.6),
                size0: rand(0.07, 0.12),
                size1: 0.02,
                color0: color,
                gravity: 6,
                drag: 0.5,
            });
        }
    }

    /** One mote drawn into an open exit: it starts on a ring round the cell and drifts into the doorway. */
    portal(x: number, y: number, color: THREE.Color) {
        const a = Math.random() * Math.PI * 2,
            r = rand(0.8, 1.15),
            life = rand(0.6, 0.9);
        this.glow.emit({
            x: x + Math.cos(a) * r,
            y: y + Math.sin(a) * r,
            z: 0.9,
            vx: (-Math.cos(a) * r) / life,
            vy: (-Math.sin(a) * r) / life,
            life,
            size0: rand(0.1, 0.16),
            size1: 0.03,
            color0: color,
        });
    }

    /** Twinkling star-points that hang and fade (a gem collected). */
    sparkle(x: number, y: number, color: THREE.Color, n = 10) {
        for (let k = 0; k < n; k++)
            this.glow.emit({
                x: x + rand(-0.5, 0.5),
                y: y + rand(-0.5, 0.5),
                z: 0.9,
                vx: rand(-0.3, 0.3),
                vy: rand(0, 0.6),
                life: rand(0.4, 0.8),
                size0: rand(0.12, 0.2),
                size1: 0,
                color0: color,
                gravity: -0.2,
                drag: 0.4,
            });
    }

    update(dt: number) {
        this.updateDebris(dt);
        this.glow.update(dt);
        this.smokeL.update(dt);
        let w = 0;
        for (let i = 0; i < this.n; i++) {
            const l = this.life[i] - dt;
            if (l <= 0) continue;
            this.vel[i * 2 + 1] -= this.grav[i] * dt;
            const k = l / this.max[i];
            this.pos[w * 3] = this.pos[i * 3] + this.vel[i * 2] * dt;
            this.pos[w * 3 + 1] = this.pos[i * 3 + 1] + this.vel[i * 2 + 1] * dt;
            this.pos[w * 3 + 2] = this.pos[i * 3 + 2];
            this.vel[w * 2] = this.vel[i * 2];
            this.vel[w * 2 + 1] = this.vel[i * 2 + 1];
            for (let c = 0; c < 3; c++) {
                this.base[w * 3 + c] = this.base[i * 3 + c];
                this.col[w * 3 + c] = this.base[i * 3 + c] * k;
            }
            this.life[w] = l;
            this.max[w] = this.max[i];
            this.grav[w] = this.grav[i];
            w++;
        }
        this.n = w;
        this.geo.setDrawRange(0, w);
        (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
        (this.geo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
        this.updateHalos(dt);
        this.updateMotes(dt);
    }

    private updateMotes(dt: number) {
        this.time += dt;
        const [MX0, MX1, MY0, MY1] = this.bx;
        const m = MOTE[this.moteKind],
            t = this.time,
            p = this.motePos,
            v = this.moteVel,
            c = this.moteCol,
            b = this.moteBase;
        for (let i = 0; i < this.moteN; i++) {
            const ph = v[i * 3 + 2];
            p[i * 3] += (v[i * 3] + Math.sin(t * 1.3 + ph) * m.wobble) * dt;
            p[i * 3 + 1] += v[i * 3 + 1] * dt;
            if (p[i * 3] < MX0) p[i * 3] += MX1 - MX0;
            if (p[i * 3] > MX1) p[i * 3] -= MX1 - MX0;
            if (p[i * 3 + 1] < MY0) p[i * 3 + 1] = MY1;
            if (p[i * 3 + 1] > MY1) p[i * 3 + 1] = MY0;
            // Glints twinkle and embers flicker; the rest hold a gentle shimmer.
            const f =
                this.moteKind === "glints"
                    ? Math.max(0, Math.sin(t * 2.5 + ph * 3)) ** 3
                    : this.moteKind === "embers"
                      ? 0.6 + 0.4 * Math.sin(t * 13 + ph * 5)
                      : 0.8 + 0.2 * Math.sin(t * 2 + ph);
            c[i * 3] = b.r * f;
            c[i * 3 + 1] = b.g * f;
            c[i * 3 + 2] = b.b * f;
        }
        (this.moteGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
        (this.moteGeo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    }

    private updateHalos(dt: number) {
        this.halos = this.halos.filter((h) => (h.age += dt) < HALO_LIFE);
        const snap = (v: number) => Math.round(v * 8) / 8;
        let n = 0;
        for (const h of this.halos) {
            // Outer ring of 16, then an inner ring of 8 a beat later.
            for (const [count, delay, reach] of RINGS) {
                const k = (h.age - delay) / (HALO_LIFE - delay);
                if (k <= 0) continue;
                const ease = 1 - (1 - k) ** 3;
                const r = 0.65 + reach * ease;
                const size = 0.2 * (1 - k * 0.6);
                this.q.setFromAxisAngle(AXIS, k * 4);
                const fade = (1 - k) ** 1.5;
                for (let i = 0; i < count; i++) {
                    const a = (i / count) * Math.PI * 2 + delay * 3;
                    this.m4.compose(
                        V.set(snap(h.x + Math.cos(a) * r), snap(h.y + Math.sin(a) * r), 0.7),
                        this.q,
                        S.setScalar(size)
                    );
                    this.cubes.setMatrixAt(n, this.m4);
                    this.cubes.setColorAt(n++, this.c.copy(h.color).multiplyScalar(fade));
                }
            }
        }
        this.cubes.count = n;
        this.cubes.instanceMatrix.needsUpdate = true;
        if (this.cubes.instanceColor) this.cubes.instanceColor.needsUpdate = true;
        // The newest halo drives the flash.
        const h = this.halos[this.halos.length - 1];
        this.flash.intensity = h ? 6 * (1 - h.age / HALO_LIFE) ** 2 : 0;
        if (h) (this.flash.position.set(h.x, h.y, 1.2), this.flash.color.copy(h.color).multiplyScalar(0.5));
    }

    clear() {
        this.n = 0;
        this.geo.setDrawRange(0, 0);
        this.halos = [];
        this.cubes.count = 0;
        this.flash.intensity = 0;
        this.chunkN = this.chunks.count = 0;
        this.glow.clear();
        this.smokeL.clear();
    }
}

function dotTexture() {
    const c = document.createElement("canvas");
    c.width = c.height = 32;
    const g = c.getContext("2d")!;
    const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.4, "rgba(255,255,255,0.6)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 32, 32);
    return new THREE.CanvasTexture(c);
}
