/**
 * View — the three.js scene: a voxel cave diorama, the digger, creatures, gems, lights, post-FX.
 *
 * Purpose
 *   Draws a Game every frame. Reads game state, never writes it. The cave is a flat plane of
 *   chunky blocks (2.5D: one block deep) in front of a painted back wall, seen by a camera that
 *   follows the digger and scrolls the way the 8-bit original did, only smoothly.
 *
 * Operations
 *   - new View(host, tier): renderer (ACES, sRGB), perspective camera, hemisphere + key light
 *     (+ shadows on high tiers), the digger's lamp, and the composer (RenderPass → GTAO on high
 *     → UnrealBloomPass → OutputPass) on a HalfFloat multisampled target. Pattern and quality
 *     handling follow the sibling mayhem-miner project.
 *   - build(game): disposes the previous cave and builds this one: the back wall, then one
 *     InstancedMesh per look (steel, brick, magic wall, four dirt variants, amoeba, four boulder
 *     variants, two gem cuts and their glow halos, explosions), the inbox and exit blocks, and
 *     the creature pools (render/characters.ts), painted in the cave's own colours.
 *   - sync(game, dt): rebuilds on a new cave; re-lays the still layers (steel, brick, dirt,
 *     magic) only when the game has ticked or reloaded; poses every mover each frame, interpolated between
 *     ticks by game.alpha and each cell's dx / dy; animates gems (a slow tumble, a flicker, a
 *     glow), amoeba (wobble), explosions, the magic wall, inbox and exit; poses the digger and
 *     creatures; moves the camera; renders. The digger turns side-on and leans into a boulder
 *     it is pushing, which quivers, with boot dust; a gem pickup (game.gotAt) cues its cheer.
 *   - warmup(): compileAsync over the whole scene plus one composer render, at boot.
 *   - burst(c, r, color, n) / halo(c, r, color): sparks and the voxel pickup halo at a cell.
 *   - degrade(): one quality step down, for the Governor (render/tier.ts).
 *
 * Highlights
 *   - Cell (c, r) → world (c + 0.5, h − r − 0.5): rows count downward in the game.
 *   - Glowing things (gems, explosions, lenses, lanterns, the open exit) use toneMapped: false
 *     with HDR colours, so they alone cross the bloom threshold.
 *   - Boulders roll as they move: their spin is derived from their position, so it needs no state.
 *
 * See also: core/game.ts, core/palette.ts, render/paint.ts, render/models.ts; CONTRIBUTING.md "7. Rendering".
 */
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { BOOM_TICKS, INBOX_TICKS, TICK, type Game } from "../core/game";
import { COLORS, hdr, themeFor } from "../core/palette";
import { rng } from "../core/random";
import { T, type Cave } from "../world/caves";
import { Effects } from "../fx/effects";
import type { TierSettings } from "./tier";
import { backdropTextures, caveTiles, DIRT_VARIANTS, dirtTextures, seedOf } from "./paint";
import { BOULDER_VARIANTS, boulderGeometries, GEM_GLOW, gemGeometries, glowTexture } from "./models";
import { creatureModel, diggerModel, type Character, type CreatureKind, type Mode } from "./characters";

const DEPTH = 1;
const FOV = 32;
/** Rows in view on landscape screens, columns on portrait ones (the original showed about 20 × 12). */
const VIEW_ROWS = 12.5,
    VIEW_COLS = 11;
/** The digger is about 18 voxels tall (boots to hood): scaled into one cell, from the feet. */
const DIGGER_SCALE = 0.48;
const CREATURE_SCALE = 0.85;
/** Gems are drawn a little larger than their geometry, so they fill the cell like the boulders. */
const GEM_SIZE = 1.25;
const REDUCED_MOTION = matchMedia("(prefers-reduced-motion: reduce)").matches;
/** Facing angles: a turn eases from one to the other through facing the camera. */
const FACE_R = -0.45,
    FACE_L = -Math.PI + 0.45;
const BACKDROP_BRIGHTNESS = 0.5;
const BACKDROP_GLOW = 0.35;
const BLOOM_STRENGTH = 0.5;
/** Walk cycle radians per cell moved. */
const STRIDE = 3.1;
/** Pushing: how far the digger leans into the boulder's cell, and how side-on it turns (1 = the usual 3/4 view). */
const PUSH_LEAN = 0.14,
    PUSH_TURN = 0.4;
/** Ticks of idling before the digger starts tapping its foot. */
const TAP_AFTER = 40;

type Pooled = Character & { dist: number; face: number };

export class View {
    readonly renderer: THREE.WebGLRenderer;
    private scene = new THREE.Scene();
    private camera = new THREE.PerspectiveCamera(FOV, 1, 1, 400);
    private composer: EffectComposer;
    private effects: Effects;
    private key = new THREE.DirectionalLight(0xffffff, 1.7);
    private hemi = new THREE.HemisphereLight(0xffffff, 0x302018, 1.6);
    private lamp = new THREE.PointLight(0xffd8a0, 4, 6, 1.4);
    private exitLight = new THREE.PointLight(COLORS.exit, 0, 6, 1.4);
    private level = new THREE.Group();
    private built: Cave | null = null;
    private builtTicks = -1;
    private builtCells: Uint8Array | null = null;
    private caveTex: THREE.Texture[] = [];
    private glowTex = glowTexture();
    // Per-cave handles, set by build().
    private steel!: THREE.InstancedMesh;
    private brick!: THREE.InstancedMesh;
    private magic!: THREE.InstancedMesh;
    private magicMat!: THREE.MeshStandardMaterial;
    private dirt: THREE.InstancedMesh[] = [];
    private amoeba!: THREE.InstancedMesh;
    private boulders: THREE.InstancedMesh[] = [];
    private gems: THREE.InstancedMesh[] = [];
    private gemGlow!: THREE.InstancedMesh;
    private booms!: THREE.InstancedMesh;
    private inbox!: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
    private exit!: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
    private pools: Record<CreatureKind, Pooled[]> = { hunter: [], gembug: [] };
    private creatureCol: Record<CreatureKind, THREE.Color> = { hunter: new THREE.Color(), gembug: new THREE.Color() };
    private digger: Character;
    private diggerDist = 0;
    /** Eased lean toward a boulder being pushed (world units), and seconds to the next boot-dust puff. */
    private lean = 0;
    private pushDust = 0;
    private camAt = new THREE.Vector2();
    private camDist = 20;
    private m4 = new THREE.Matrix4();
    private q = new THREE.Quaternion();
    private e = new THREE.Euler();
    private v3 = new THREE.Vector3();
    private s3 = new THREE.Vector3();
    private col = new THREE.Color();
    /** Instances laid this frame, per mesh (reused, so the frame loop doesn't allocate). */
    private counts = new Map<THREE.InstancedMesh, number>();
    private used: Record<CreatureKind, number> = { hunter: 0, gembug: 0 };
    /** Layers posed every frame, and the still ones re-laid only after a tick or a reload. */
    private movers: THREE.InstancedMesh[] = [];
    private stills: THREE.InstancedMesh[] = [];
    private ao?: GTAOPass;
    private bloom?: UnrealBloomPass;
    private dprScale = 1;
    private lost = false;
    onContextLost = () => {};

    constructor(
        host: HTMLElement,
        private ts: TierSettings
    ) {
        this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.1;
        this.renderer.shadowMap.enabled = ts.shadowMap > 0;
        this.renderer.shadowMap.type = THREE.PCFShadowMap;
        host.append(this.renderer.domElement);
        // Mobile browsers drop the GPU context under memory pressure; preventDefault lets it be
        // restored (three.js re-uploads lazily). Until then nothing renders and main.ts pauses.
        const el = this.renderer.domElement;
        el.addEventListener("webglcontextlost", (e) => {
            e.preventDefault();
            this.lost = true;
            this.onContextLost();
        });
        el.addEventListener("webglcontextrestored", () => (this.lost = false));

        this.scene.background = new THREE.Color(COLORS.ui.bg);
        if (ts.shadowMap) {
            this.key.castShadow = true;
            this.key.shadow.mapSize.set(ts.shadowMap, ts.shadowMap);
            const c = this.key.shadow.camera;
            c.left = c.bottom = -16;
            c.right = c.top = 16;
            c.near = 5;
            c.far = 60;
            this.key.shadow.bias = -0.0005;
            this.key.shadow.normalBias = 0.03;
            if (ts.softShadows) this.key.shadow.radius = 3;
        }
        this.scene.add(this.hemi, this.key, this.key.target, this.lamp, this.exitLight, this.level);
        this.digger = diggerModel();
        this.digger.group.scale.setScalar(DIGGER_SCALE);
        this.scene.add(this.digger.group);
        this.effects = new Effects(this.scene, ts.particles);

        // HDR target where the GPU can render to it; some older Android GPUs can't (8-bit then).
        const ext = this.renderer.extensions;
        const hdrOk = ext.has("EXT_color_buffer_float") || ext.has("EXT_color_buffer_half_float");
        const target = new THREE.WebGLRenderTarget(1, 1, {
            type: hdrOk ? THREE.HalfFloatType : THREE.UnsignedByteType,
            samples: ts.msaa,
        });
        this.composer = new EffectComposer(this.renderer, target);
        this.composer.addPass(new RenderPass(this.scene, this.camera));
        if (ts.ao) {
            const ao = new GTAOPass(this.scene, this.camera, 1, 1);
            ao.updateGtaoMaterial({ radius: 0.5, thickness: 1 });
            ao.blendIntensity = 0.7;
            this.composer.addPass(ao);
            this.ao = ao;
        }
        if (ts.bloom) {
            this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), BLOOM_STRENGTH, 0.4, 0.85);
            this.composer.addPass(this.bloom);
        }
        this.composer.addPass(new OutputPass());
        this.resize();
        new ResizeObserver(() => this.resize()).observe(host);
    }

    resize() {
        const host = this.renderer.domElement.parentElement!;
        const w = Math.max(1, host.clientWidth),
            h = Math.max(1, host.clientHeight);
        const budget = Math.sqrt(this.ts.maxPixels / (w * h));
        this.renderer.setPixelRatio(Math.max(0.6, Math.min(devicePixelRatio, this.ts.dprCap, budget) * this.dprScale));
        this.renderer.setSize(w, h);
        this.composer.setPixelRatio(this.renderer.getPixelRatio());
        this.composer.setSize(w, h);
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        this.frame();
    }

    /** Camera distance: a fixed number of rows (landscape) or columns (portrait), never more than the whole cave. */
    private frame() {
        const aspect = this.camera.aspect;
        const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
        const want = aspect >= 1 ? VIEW_ROWS / 2 / tan : VIEW_COLS / 2 / (tan * aspect);
        const cv = this.built;
        const whole = cv ? Math.max((cv.h + 1.5) / 2 / tan, (cv.w + 1) / 2 / (tan * aspect)) : want;
        this.camDist = Math.min(want, whole);
    }

    degrade(): boolean {
        const step = (what: string) => (console.info(`[bedrock-dash] smoother frames: ${what}`), true);
        if (this.ao?.enabled) return ((this.ao.enabled = false), step("ambient occlusion off"));
        if (this.renderer.getPixelRatio() > 1.01) {
            this.dprScale *= 0.8;
            this.resize();
            return step(`resolution ×${this.renderer.getPixelRatio().toFixed(2)}`);
        }
        if (this.bloom?.enabled) return ((this.bloom.enabled = false), step("bloom off"));
        if (this.renderer.shadowMap.enabled) {
            this.renderer.shadowMap.enabled = this.key.castShadow = false;
            this.scene.traverse((o) => {
                const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
                if (m) for (const mm of Array.isArray(m) ? m : [m]) mm.needsUpdate = true;
            });
            return step("shadows off");
        }
        return false;
    }

    async warmup(g: Game) {
        this.sync(g, 0);
        this.effects.burst(g.w / 2, g.h / 2, new THREE.Color(0, 0, 0), 1, 0);
        await this.renderer.compileAsync(this.scene, this.camera);
        this.composer.render();
        this.effects.clear();
    }

    private wx(c: number) {
        return c + 0.5;
    }
    private wy(r: number) {
        return (this.built?.h ?? 0) - r - 0.5;
    }

    burst(c: number, r: number, color: number, n: number, speed = 4, gravity?: number) {
        this.effects.burst(this.wx(c), this.wy(r), hdr(color, 2.2), n, speed, gravity);
    }

    halo(c: number, r: number, color: number) {
        this.effects.halo(this.wx(c), this.wy(r), hdr(color, 2.4));
    }

    sync(g: Game, dt: number) {
        if (g.cave !== this.built) this.build(g);
        const t = g.clock;
        const a = Math.min(1, g.alpha);
        const { w, cells, aux, dx, dy } = g;
        // Still layers are re-laid when the game has ticked, or reloaded (a restart resets ticks).
        const still = g.ticks !== this.builtTicks || g.cells !== this.builtCells;
        this.builtTicks = g.ticks;
        this.builtCells = g.cells;
        const counts = this.counts;
        counts.clear();
        const put = (mesh: THREE.InstancedMesh, m4: THREE.Matrix4, col?: THREE.Color) => {
            const k = counts.get(mesh) ?? 0;
            mesh.setMatrixAt(k, m4);
            if (col) mesh.setColorAt(k, col);
            counts.set(mesh, k + 1);
        };
        const used = this.used;
        used.hunter = used.gembug = 0;
        let digger = false;
        // The boulder the digger is heaving at (it quivers until it gives).
        const pushing = g.act === "push" && g.alive;
        const strained = pushing ? g.pr * w + g.pc + g.face : -1;
        for (let i = 0; i < cells.length; i++) {
            const tile = cells[i];
            const c = i % w,
                r = (i - c) / w;
            // Where this cell's contents are drawn this frame: sliding in from where they were.
            const x = this.wx(c - dx[i] * (1 - a)),
                y = this.wy(r - dy[i] * (1 - a));
            const h = hash(c, r);
            switch (tile) {
                case T.STEEL:
                case T.BRICK:
                case T.MAGIC:
                case T.DIRT:
                    if (!still) break;
                    this.m4.makeTranslation(x, y, 0);
                    put(
                        tile === T.STEEL
                            ? this.steel
                            : tile === T.BRICK
                              ? this.brick
                              : tile === T.MAGIC
                                ? this.magic
                                : this.dirt[Math.floor(h * DIRT_VARIANTS)],
                        this.m4,
                        this.col.setScalar(0.88 + 0.24 * hash(r, c))
                    );
                    break;
                case T.BOULDER: {
                    const v = (aux[i] >> 2) % BOULDER_VARIANTS;
                    const q = i === strained && !REDUCED_MOTION ? Math.sin(t * 38) * 0.025 : 0;
                    this.e.set(0, v * 1.3, -x * 2 + v + q * 2);
                    this.m4.compose(this.v3.set(x + q, y, 0), this.q.setFromEuler(this.e), this.s3.setScalar(1));
                    put(this.boulders[v], this.m4);
                    break;
                }
                case T.GEM: {
                    const v = aux[i] >> 2;
                    const ph = v * 0.9 + h * 6;
                    this.e.set(
                        REDUCED_MOTION ? 0 : Math.sin(t * 1.1 + ph) * 0.3,
                        t * 1.4 + ph,
                        REDUCED_MOTION ? 0 : Math.sin(t * 0.8 + ph * 2) * 0.2
                    );
                    this.m4.compose(this.v3.set(x, y, 0.05), this.q.setFromEuler(this.e), this.s3.setScalar(GEM_SIZE));
                    // A gentle flicker, and now and then a bright glint.
                    const glint = Math.max(0, Math.sin(t * 2.3 + ph * 3)) ** 24;
                    put(this.gems[v & 1], this.m4, this.col.setScalar(0.85 + 0.15 * Math.sin(t * 4 + ph) + glint));
                    this.m4.compose(
                        this.v3.set(x, y, 0.42),
                        this.q.identity(),
                        this.s3.setScalar(0.8 + 0.08 * Math.sin(t * 3 + ph) + glint * 0.4)
                    );
                    put(this.gemGlow, this.m4);
                    break;
                }
                case T.AMOEBA: {
                    const k = REDUCED_MOTION ? 0 : 0.06;
                    this.m4.makeScale(
                        1 + Math.sin(t * 3 + h * 9) * k,
                        1 + Math.sin(t * 3.3 + h * 7) * k,
                        1 + Math.sin(t * 2.7 + h * 5) * k
                    );
                    this.m4.setPosition(x, y, 0);
                    put(this.amoeba, this.m4, this.col.setScalar(0.85 + 0.2 * Math.sin(t * 2 + h * 6)));
                    break;
                }
                case T.BOOM:
                case T.BOOM_GEM: {
                    const k = (aux[i] + a) / BOOM_TICKS;
                    const s = 0.35 + Math.sin(Math.min(1, k) * Math.PI) * 0.6;
                    this.e.set(t * 3 + h * 6, t * 4 + h, 0);
                    this.m4.compose(this.v3.set(x, y, 0.1), this.q.setFromEuler(this.e), this.s3.setScalar(s));
                    this.col
                        .setHex(tile === T.BOOM_GEM ? COLORS.boomGem : COLORS.boom)
                        .multiplyScalar(3 * (1 - k * 0.6));
                    put(this.booms, this.m4, this.col);
                    break;
                }
                case T.HUNTER:
                case T.GEMBUG: {
                    const kind: CreatureKind = tile === T.HUNTER ? "hunter" : "gembug";
                    const p = this.creature(kind, used[kind]++);
                    p.group.position.set(x, y - 0.42, 0.05);
                    const d = aux[i] & 3;
                    if (d === 1 || d === 3) p.face = d === 1 ? 1 : -1;
                    const turn = 1 - Math.exp(-dt * 12);
                    p.group.rotation.y += ((p.face > 0 ? FACE_R : FACE_L) - p.group.rotation.y) * turn;
                    p.group.rotation.z += ((d === 0 ? 0.35 : d === 2 ? -0.35 : 0) * p.face - p.group.rotation.z) * turn;
                    p.dist += dt * 1.6;
                    p.pose({ dt, t, phase: p.dist * STRIDE, mode: "walk" });
                    break;
                }
                case T.PLAYER: {
                    digger = true;
                    const dg = this.digger.group;
                    dg.visible = true;
                    // Heaving, Cobble turns side-on and leans into the boulder's cell, mitts on the rock.
                    this.lean += ((pushing ? PUSH_LEAN : 0) - this.lean) * (1 - Math.exp(-dt * 10));
                    dg.position.set(x + g.face * this.lean, y - 0.47, 0.05);
                    const turn = 1 - Math.exp(-dt * 14);
                    // FACE_L mirrors FACE_R (−π − FACE_R); pushing scales the 3/4 turn toward a profile.
                    const k = pushing ? PUSH_TURN : 1;
                    const face = g.face > 0 ? FACE_R * k : -Math.PI - FACE_R * k;
                    dg.rotation.y += (face - dg.rotation.y) * turn;
                    if (pushing && (this.pushDust -= dt) <= 0) {
                        this.pushDust = 0.22;
                        this.col.setHex(COLORS.dust).multiplyScalar(2.2);
                        this.effects.burst(x - g.face * 0.25, y - 0.45, this.col, 3, 1.2, 3);
                    }
                    const moving = dx[i] !== 0 || dy[i] !== 0;
                    if (moving) this.diggerDist += (dt * g.pace) / TICK;
                    const mode: Mode =
                        g.act === "push"
                            ? "push"
                            : g.act === "snap"
                              ? "snap"
                              : moving
                                ? dy[i] !== 0
                                    ? "climb"
                                    : "walk"
                                : g.idle > TAP_AFTER
                                  ? "tap"
                                  : "idle";
                    this.digger.pose({ dt, t, phase: this.diggerDist * STRIDE, mode, cheer: t - g.gotAt });
                    this.lamp.position.set(x + g.face * 0.3, y + 0.3, 1.2);
                    break;
                }
            }
        }
        for (const kind of ["hunter", "gembug"] as const)
            this.pools[kind].forEach((p, k) => (p.group.visible = k < used[kind]));
        this.digger.group.visible = digger;
        this.lamp.intensity += ((digger ? 4 : 0) - this.lamp.intensity) * Math.min(1, dt * 6);

        const flush = (mesh: THREE.InstancedMesh) => {
            mesh.count = counts.get(mesh) ?? 0;
            mesh.instanceMatrix.needsUpdate = true;
            if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        };
        this.movers.forEach(flush);
        if (still) this.stills.forEach(flush);

        // Inbox flashes until it hatches; the exit flashes once open.
        const s = g.cave.start;
        const inbox = cells[s.r * w + s.c] === T.INBOX;
        this.inbox.visible = inbox;
        if (inbox)
            this.inbox.material.emissiveIntensity =
                (aux[s.r * w + s.c] / INBOX_TICKS) * (Math.floor(t * 8) % 2 ? 1.2 : 0.2);
        const on = g.exitOpen && Math.floor(t * 4) % 2 === 0;
        this.exit.material.emissiveIntensity = on ? 1.2 : g.exitOpen ? 0.35 : 0;
        this.exitLight.intensity = g.exitOpen ? (on ? 5 : 2) : 0;
        this.magicMat.emissiveIntensity =
            g.magic === "active" ? 0.6 + 0.5 * Math.abs(Math.sin(t * 6)) : g.magic === "dormant" ? 0.18 : 0;
        if (g.magic === "active") this.magicMat.emissiveMap!.offset.y = (t * 0.5) % 1;

        this.moveCamera(g, dt);
        this.effects.update(dt);
        if (!this.lost) this.composer.render();
    }

    /** Follow the digger (or the inbox before it hatches; the attract demo drifts across the cave). */
    private moveCamera(g: Game, dt: number) {
        const cv = g.cave;
        let tx = this.wx(g.pc),
            ty = this.wy(g.pr);
        if (g.demo) {
            tx = this.wx(cv.w / 2 + Math.sin(g.clock * 0.25) * cv.w * 0.35);
            ty = this.wy(cv.h / 2 + Math.sin(g.clock * 0.17) * cv.h * 0.25);
        }
        const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
        const halfH = this.camDist * tan,
            halfW = halfH * this.camera.aspect;
        const clamp = (v: number, half: number, size: number) =>
            half * 2 >= size + 1 ? size / 2 : Math.min(size + 0.5 - half, Math.max(half - 0.5, v));
        tx = clamp(tx, halfW, cv.w);
        ty = clamp(ty, halfH, cv.h);
        const k = dt <= 0 ? 0 : REDUCED_MOTION ? 1 : 1 - Math.exp(-dt * 5);
        this.camAt.x += (tx - this.camAt.x) * k;
        this.camAt.y += (ty - this.camAt.y) * k;
        // A little above, looking slightly down: the tops of the blocks show (the 2.5D look).
        this.camera.position.set(this.camAt.x, this.camAt.y + this.camDist * 0.07, this.camDist);
        this.camera.lookAt(this.camAt.x, this.camAt.y, 0);
        this.key.position.set(this.camAt.x - 8, this.camAt.y + 14, 22);
        this.key.target.position.set(this.camAt.x, this.camAt.y, 0);
    }

    private creature(kind: CreatureKind, k: number) {
        const pool = this.pools[kind];
        if (!pool[k]) {
            const c = creatureModel(kind, this.built!.n, this.creatureCol[kind]);
            c.group.scale.setScalar(CREATURE_SCALE);
            c.group.traverse((o) => (o.castShadow = this.ts.shadowMap > 0));
            this.level.add(c.group);
            pool[k] = { ...c, dist: Math.random() * 10, face: -1 };
        }
        return pool[k];
    }

    private build(g: Game) {
        const cv = g.cave;
        this.built = cv;
        this.builtTicks = -1;
        this.builtCells = null;
        this.effects.clear();
        this.level.traverse((o) => {
            const mesh = o as THREE.Mesh;
            if (mesh.geometry) mesh.geometry.dispose();
            const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
            if (mat) for (const mm of Array.isArray(mat) ? mat : [mat]) mm.dispose();
        });
        this.level.clear();
        for (const t of this.caveTex) t.dispose();
        this.pools = { hunter: [], gembug: [] };
        const th = themeFor(cv.n);
        const seed = (seedOf(cv.name) ^ cv.n) >>> 0;
        const back = backdropTextures(th, seed);
        const tiles = caveTiles(th, seed);
        const dirt = dirtTextures(th, seed);
        this.caveTex = [back.map, back.glow, ...Object.values(tiles), ...dirt];
        this.hemi.color.setHex(th.sky);
        this.hemi.groundColor.setHex(th.ground);
        this.effects.motes(th.motes, th.mote, Math.round(this.ts.particles / 8), cv.w, cv.h);
        const size = cv.w * cv.h;
        const shadows = <O extends THREE.Object3D>(o: O, cast = true) => {
            o.castShadow = cast && this.ts.shadowMap > 0;
            o.receiveShadow = this.ts.shadowMap > 0;
            return o;
        };
        const layer = (geo: THREE.BufferGeometry, mat: THREE.Material, cap = size, cast = true) => {
            const m = new THREE.InstancedMesh(geo, mat, cap);
            m.count = 0;
            m.frustumCulled = false;
            m.setColorAt(0, this.col.setScalar(1)); // allocate instanceColor before the warm-up compile
            this.level.add(shadows(m, cast));
            return m;
        };

        const wall = new THREE.Mesh(
            new THREE.PlaneGeometry(cv.w, cv.h),
            new THREE.MeshStandardMaterial({
                map: back.map,
                color: new THREE.Color().setScalar(BACKDROP_BRIGHTNESS),
                emissive: 0xffffff,
                emissiveMap: back.glow,
                emissiveIntensity: BACKDROP_GLOW,
                roughness: 1,
            })
        );
        wall.position.set(cv.w / 2, cv.h / 2, -DEPTH / 2 - 0.02);
        this.level.add(shadows(wall, false));

        const cube = new RoundedBoxGeometry(1, 1, DEPTH, 2, 0.06);
        const std = (o: THREE.MeshStandardMaterialParameters) =>
            new THREE.MeshStandardMaterial({ roughness: 0.85, ...o });
        this.steel = layer(cube, std({ map: tiles.steel, bumpMap: tiles.steel, metalness: 0.45, roughness: 0.45 }));
        this.brick = layer(cube.clone(), std({ map: tiles.brick, bumpMap: tiles.brick, bumpScale: 2 }));
        this.magicMat = std({
            map: tiles.magic,
            bumpMap: tiles.magic,
            emissive: COLORS.magic,
            emissiveMap: tiles.magicGlow,
            emissiveIntensity: 0.18,
        });
        this.magic = layer(cube.clone(), this.magicMat);
        // Dirt is plain-edged and a touch shallower than walls, so the diggable stuff reads apart.
        const dirtGeo = new THREE.BoxGeometry(1, 1, DEPTH * 0.92);
        this.dirt = dirt.map((map) => layer(dirtGeo, std({ map, bumpMap: map, bumpScale: 1.5, roughness: 1 })));
        this.amoeba = layer(
            new RoundedBoxGeometry(0.98, 0.98, DEPTH * 0.95, 2, 0.18),
            std({ map: tiles.amoeba, emissive: th.amoeba, emissiveIntensity: 0.3, roughness: 0.3 })
        );
        const tint = new THREE.Color(0xffffff).lerp(new THREE.Color(th.dirt), 0.18);
        this.boulders = boulderGeometries().map((geo) => {
            const m = layer(geo, std({ vertexColors: true, roughness: 0.9 }));
            for (let k = 0; k < size; k++) m.setColorAt(k, tint);
            return m;
        });
        const gemMat = (cut: number) =>
            new THREE.MeshStandardMaterial({
                flatShading: true,
                roughness: 0.2,
                metalness: 0.1,
                toneMapped: false,
                color: hdr(th.gem, GEM_GLOW * (cut ? 0.9 : 1)),
                emissive: new THREE.Color(th.gem).multiplyScalar(0.45),
            });
        this.gems = gemGeometries().map((geo, cut) => layer(geo, gemMat(cut)));
        this.gemGlow = layer(
            new THREE.PlaneGeometry(1, 1),
            new THREE.MeshBasicMaterial({
                map: this.glowTex,
                color: hdr(th.gem, 0.35),
                blending: THREE.AdditiveBlending,
                transparent: true,
                depthWrite: false,
                toneMapped: false,
            }),
            size,
            false
        );
        this.booms = layer(
            new THREE.BoxGeometry(0.8, 0.8, 0.8),
            new THREE.MeshBasicMaterial({ toneMapped: false }),
            size,
            false
        );
        this.movers = [...this.boulders, ...this.gems, this.gemGlow, this.amoeba, this.booms];
        this.stills = [this.steel, this.brick, this.magic, ...this.dirt];
        const block = (map: THREE.Texture, emissive: number, at: { c: number; r: number }) => {
            const m = new THREE.Mesh(cube.clone(), std({ map, emissive, emissiveIntensity: 0, metalness: 0.4 }));
            m.position.set(this.wx(at.c), this.wy(at.r), 0);
            this.level.add(shadows(m));
            return m;
        };
        this.inbox = block(tiles.steel, 0xffffff, cv.start);
        this.exit = block(tiles.steel, COLORS.exit, cv.exit);
        this.exitLight.position.set(this.wx(cv.exit.c), this.wy(cv.exit.r), 1.2);

        // Creatures: one species per kind per cave, in the cave's own colours.
        const pal = rng(seed ^ 0x5bd1e995);
        this.creatureCol.hunter.setHSL(0.02 + pal() * 0.14, 0.75, 0.5, THREE.SRGBColorSpace);
        this.creatureCol.gembug.setHSL(0.45 + pal() * 0.45, 0.8, 0.55, THREE.SRGBColorSpace);
        this.digger.group.traverse((o) => (o.castShadow = this.ts.shadowMap > 0));

        this.frame();
        // Start the camera on its target, not gliding in from the last cave.
        this.camAt.set(this.wx(g.demo ? cv.w / 2 : g.pc), this.wy(g.demo ? cv.h / 2 : g.pr));
    }
}

function hash(x: number, y: number) {
    const h = Math.imul(x + 101, 73856093) ^ Math.imul(y + 211, 19349663);
    return ((h >>> 0) % 997) / 997;
}
