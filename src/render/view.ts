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
 *     the creature pools (render/creatures.ts), painted in the cave's own colours.
 *   - sync(game, dt): rebuilds on a new cave; re-lays the still layers (steel, brick, dirt,
 *     magic) only when the game has ticked or reloaded; poses every mover each frame, interpolated between
 *     ticks by game.alpha and each cell's dx / dy; animates gems (a slow tumble, a flicker, a
 *     glow), amoeba (wobble), explosions, the magic wall, inbox and exit; poses the digger and
 *     creatures; moves the camera; renders. The digger turns side-on and leans into a boulder
 *     it is pushing, which quivers, with boot dust; a gem pickup (game.gotAt) cues its cheer.
 *   - warmup(): compileAsync over the whole scene (hidden objects shown for it) plus one composer
 *     render, at boot.
 *   - Tier extras: image-based light per material (SHEEN), the shadow cadence (shadowEvery),
 *     gem star sparkles and falling-rock grit (extraFx).
 *   - burst(c, r, color, n) / halo(c, r, color): sparks and the voxel pickup halo at a cell.
 *   - crumble / impact / blast: dug dirt breaking into voxel chunks; a rock landing (grit, dust
 *     and a camera shake scaled by the drop); an explosion's wreckage and a bigger shake.
 *   - showExit(seconds) / overview: swing the camera to the exit; hold the whole-cave view.
 *   - degrade(): one quality step down, for the Governor (render/tier.ts).
 *
 * Highlights
 *   - Cell (c, r) → world (c + 0.5, h − r − 0.5): rows count downward in the game.
 *   - Glowing things (gems, explosions, lenses, lanterns, the open exit) use toneMapped: false
 *     with HDR colours, so they alone cross the bloom threshold.
 *   - Boulders roll as they move: their spin is derived from their position, so it needs no state.
 *   - Camera: follows the digger, leading a little the way it moves sideways (LEAD); the whole cave while the inbox flashes and while an overview
 *     is held; the exit while it's shown. It runs on real time, so it moves while main.ts holds
 *     the run. The back wall slides against it (parallax).
 *   - Earth: dirt darkens away from tunnels (depthField), tunnel faces get broken-soil rims, the
 *     lantern flickers, creatures leave trails and amoeba bubbles.
 *   - Later tiles: doors, slime, conveyors (scrolling), growing walls, bombs (swelling as they
 *     burn), spinning keys, cracked brick after blasts, and the flood's water line.
 *   - Readability: a red "!" over the digger while a rock falls onto it (doomed); creatures
 *     flinch near the digger or a falling rock; glow-worms; the open exit's chasing voxel frame and the motes drawn into it.
 *   - screenOf(c, r): a cell's screen position (main.ts flies collected gems to the HUD from it).
 *
 * See also: core/game.ts, core/palette.ts, render/paint.ts, render/backdrop.ts, render/models.ts,
 * render/characters.ts, render/creatures.ts; CONTRIBUTING.md "7. Rendering".
 */
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { BOOM, BOOM_GEM, EMBER, EXIT, GRIT, KEY_GOLD, MAGIC, UI } from "../core/colors";
import { BOMB_FUSE, BOOM_TICKS, FALL, INBOX_TICKS, TICK, type Game } from "../core/game";
import { hdr, themeFor } from "../core/palette";
import { rng } from "../core/random";
import { T, type Cave } from "../world/caves";
import { Effects } from "../fx/effects";
import type { TierSettings } from "./tier";
import { backdropTextures } from "./backdrop";
import { caveTiles, DIRT_VARIANTS, dirtTextures, seedOf } from "./paint";
import {
    bombGeometry,
    BOULDER_VARIANTS,
    boulderGeometries,
    GEM_GLOW,
    gemGeometries,
    glowTexture,
    keyGeometry,
    rimGeometry,
    rivetGeometry,
    stoneGeometry,
} from "./models";
import { diggerModel, type Character, type Mode } from "./characters";
import { creatureModel, type CreatureKind } from "./creatures";
import { cached, SUB, VOX, voxelGeometry } from "./voxel";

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
/**
 * Image-based light (tiers with envLight), per material: a sheen on steel, a brighter one on the
 * small metal parts and gems, none on earth (a scene-wide fill washes the dirt and steel out).
 */
const SHEEN = { steel: 0.06, metal: 0.25, gem: 0.2 };
/** Walk cycle radians per cell moved. */
const STRIDE = 3.1;
/** Pushing: how far the digger leans into the boulder's cell, and how side-on it turns (1 = the usual 3/4 view). */
const PUSH_LEAN = 0.14,
    PUSH_TURN = 0.4;
/** Camera shake: world units per cell a boulder fell (gems half), the cap, and an explosion's. */
const SHAKE_PER_DROP = 0.025,
    SHAKE_MAX = 0.14,
    SHAKE_BLAST = 0.3;
/** Dirt this many cells from a tunnel is drawn darkest (DEEP_DIM); the tunnel's own walls full bright. */
const DEEP = 4,
    DEEP_DIM = 0.2;
/** Back-wall parallax: how far (in texture widths) the wall slides against the camera. */
const PARALLAX = 0.1;
/** Stone layouts for dirt faces, and how far from a tunnel (cells) dirt still shows its stones. */
const STONE_VARIANTS = 3,
    STONE_DEPTH = 2;
/** Glow-worms on the back wall (seen only where tunnels open onto it). */
const GLOW_WORMS = 40;
/** Cells beyond the camera's view at which creatures are still posed (it moves between frames). */
const SEE_MARGIN = 2;
/** The share of the tier's particle budget the cave's ambient motes may hold. */
const MOTE_SHARE = 1 / 8;
/** The open exit's frame: 16 voxels round the cell's edge, in order round it (for the chase). */
const FRAME = Array.from({ length: 16 }, (_, k) => {
    const side = Math.floor(k / 4),
        s = -0.5 + (k % 4) * 0.25;
    return [
        [s, 0.5],
        [0.5, -s],
        [-s, -0.5],
        [-0.5, s],
    ][side];
});
/** Motes drawn into the open exit per second. */
const PORTAL_RATE = 18;
const PORTAL_COLOR = hdr(EXIT, 1.8);
/** Gem star sparkles a second, at most, from each on-screen gem at its glint's peak (tiers with extraFx). */
const GLINT_RATE = 1.5;
/** Grit puffs a second shed by each falling rock on screen (extraFx). */
const FALL_GRIT_RATE = 7;
/** Camera look-ahead: cells it leads the way the digger moves sideways, and how fast it eases. */
const LEAD = 1.2,
    LEAD_RATE = 1.6;
/** Creatures within this many cells of the digger, or with a rock falling on them, flinch. */
const ALARM_CELLS = 2;
/** Seconds between creature trail motes. */
const TRAIL_EVERY = 0.09;
/** How much faster than a tick the digger's slide between cells plays (2 = done by mid-tick). */
const DIGGER_SLIDE = 2;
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
    private exitLight = new THREE.PointLight(EXIT, 0, 6, 1.4);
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
    private wholeDist = 20;
    private m4 = new THREE.Matrix4();
    private q = new THREE.Quaternion();
    private e = new THREE.Euler();
    private v3 = new THREE.Vector3();
    private s3 = new THREE.Vector3();
    private col = new THREE.Color();
    /** Instances laid this frame, per mesh (reused, so the frame loop doesn't allocate). */
    private counts = new Map<THREE.InstancedMesh, number>();
    /** Whole-cave view requested (main.ts: Tab, pad Y, the touch map button). */
    overview = false;
    /** performance.now() until which the camera shows the exit (main.ts holds the run meanwhile). */
    private exitUntil = 0;
    private realLast = performance.now();
    private zoom = 20;
    private shake = 0;
    /** The camera's eased look-ahead (world units, x). */
    private lead = 0;
    private trailT = 0;
    private theme = themeFor(0);
    private backMaps: THREE.Texture[] = [];
    private rims!: THREE.InstancedMesh;
    /** Micro-voxel stones on dirt faces near tunnels (STONE_VARIANTS layouts), and rivets on steel. */
    private stones: THREE.InstancedMesh[] = [];
    private rivets!: THREE.InstancedMesh;
    // Later mechanics: still layers (door, slime, conveyors, growing wall, cracked brick) and movers.
    private doorM!: THREE.InstancedMesh;
    private slimeM!: THREE.InstancedMesh;
    private slimeMat!: THREE.MeshStandardMaterial;
    private beltL!: THREE.InstancedMesh;
    private beltR!: THREE.InstancedMesh;
    private beltMaps: THREE.Texture[] = [];
    private growM!: THREE.InstancedMesh;
    private cracked!: THREE.InstancedMesh;
    private crackedCells = new Set<number>();
    private bombM!: THREE.InstancedMesh;
    private fuseM!: THREE.InstancedMesh;
    private keyM!: THREE.InstancedMesh;
    private water!: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
    private worms!: THREE.InstancedMesh;
    private wormMat!: THREE.MeshBasicMaterial;
    private exitFrame!: THREE.InstancedMesh;
    /** Motes owed to the open exit (PORTAL_RATE a second). */
    private portalOwed = 0;
    private warn!: THREE.Mesh;
    /** A rock is falling, or about to fall, onto the digger (main.ts beeps; a "!" shows). */
    doomed = false;
    /** Distance (cells) from each dirt cell to the nearest open cell, for the tunnel shading. */
    private deep = new Uint8Array(0);
    private used: Record<CreatureKind, number> = { hunter: 0, gembug: 0 };
    /** Layers posed every frame, and the still ones re-laid only after a tick or a reload. */
    private movers: THREE.InstancedMesh[] = [];
    private stills: THREE.InstancedMesh[] = [];
    private ao?: GTAOPass;
    private bloom?: UnrealBloomPass;
    private dprScale = 1;
    private lost = false;
    /** The prefiltered room for SHEEN (null on tiers without envLight). */
    private env: THREE.Texture | null = null;
    /** Frames rendered, for the tier's shadow cadence (shadowEvery). */
    private frames = 0;
    onContextLost = () => {};

    constructor(
        host: HTMLElement,
        private ts: TierSettings
    ) {
        // No stencil (nothing uses it) and no canvas MSAA (the composer's target has its own).
        this.renderer = new THREE.WebGLRenderer({
            antialias: false,
            stencil: false,
            powerPreference: "high-performance",
        });
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.1;
        this.renderer.shadowMap.enabled = ts.shadowMap > 0;
        this.renderer.shadowMap.type = THREE.PCFShadowMap;
        // Redrawn by hand every shadowEvery frames on the tiers that thin it out (sync()).
        this.renderer.shadowMap.autoUpdate = ts.shadowEvery <= 1;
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

        this.scene.background = new THREE.Color(UI.bg);
        this.envLight();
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

    /** A small prefiltered room as image-based light (tiers with envLight; low skips the cost). */
    private envLight() {
        if (!this.ts.envLight) return;
        const pmrem = new THREE.PMREMGenerator(this.renderer);
        const room = new RoomEnvironment();
        // After a context loss the room's render target comes back empty: no sheen, nothing worse.
        this.env = pmrem.fromScene(room, 0.04).texture;
        room.dispose();
        pmrem.dispose();
    }

    /** Material parameters for a SHEEN strength (nothing without the room). */
    private sheen(k: number): THREE.MeshStandardMaterialParameters {
        return this.env ? { envMap: this.env, envMapIntensity: k } : {};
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
        // Particle sprites are sized in world units: pixels per unit at distance 1 for this canvas.
        this.effects.setScale((h * this.renderer.getPixelRatio()) / (2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2))));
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
        this.wholeDist = whole;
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
        // The cave build (textures, meshes) and the shader compile are each long: a frame between
        // them lets the splash paint and input run (a timeout in a hidden tab, which gets no frames).
        await new Promise((r) => (document.hidden ? setTimeout(r, 0) : requestAnimationFrame(r)));
        this.effects.burst(g.w / 2, g.h / 2, new THREE.Color(0, 0, 0), 1, 0);
        // compileAsync skips hidden objects, so show everything that starts hidden (the open exit's
        // frame, the "!" warning, the flood, spare creatures) or its first appearance compiles mid-play.
        const hidden: THREE.Object3D[] = [];
        this.scene.traverse((o) => !o.visible && (hidden.push(o), (o.visible = true)));
        // three.js's promise never settles once the context is lost: don't let the boot hang on it.
        const el = this.renderer.domElement;
        await Promise.race([
            this.renderer.compileAsync(this.scene, this.camera),
            new Promise((r) => el.addEventListener("webglcontextlost", r, { once: true })),
        ]);
        for (const o of hidden) o.visible = false;
        if (!this.lost) this.composer.render();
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

    /** The gem pickup: the voxel halo, and a twinkle of star-points. */
    halo(c: number, r: number, color: number) {
        this.effects.halo(this.wx(c), this.wy(r), hdr(color, 2.4));
        this.effects.sparkle(this.wx(c), this.wy(r), hdr(color, 2.2));
    }

    /** Swing the camera to the exit for `seconds` (real time). */
    showExit(seconds: number) {
        this.exitUntil = performance.now() + seconds * 1000;
    }

    /** Dug dirt: a puff of dust in the earth's colour and a spray of fine grit. */
    crumble(c: number, r: number) {
        const x = this.wx(c),
            y = this.wy(r);
        this.effects.dust(x, y - 0.1, this.col.setHex(this.theme.dirt).multiplyScalar(0.8), 3, 0.5);
        this.effects.debris(x, y, this.col.setHex(this.theme.dirt), 6, 1.6, 0.06);
    }

    /** A rock landing: dust and grit, and a camera shake that grows with the drop. */
    impact(c: number, r: number, drop: number, gem: boolean) {
        if (drop < 1) return;
        const k = gem ? 0.5 : 1;
        this.shake = Math.min(SHAKE_MAX, this.shake + drop * SHAKE_PER_DROP * k);
        const x = this.wx(c),
            y = this.wy(r) - 0.45;
        this.effects.dustRing(x, y, this.col.setHex(this.theme.dirt).multiplyScalar(0.7), drop * k);
        this.effects.debris(
            x,
            y + 0.1,
            this.col.setHex(gem ? this.theme.gem : GRIT),
            Math.min(8, drop * 2),
            1.5,
            0.08,
            y
        );
    }

    /** Where cell (c, r) is on screen, in CSS pixels (the gem's flight to the HUD starts there). */
    screenOf(c: number, r: number) {
        const v = this.v3.set(this.wx(c), this.wy(r), 0).project(this.camera);
        const rect = this.renderer.domElement.getBoundingClientRect();
        return { x: rect.left + ((v.x + 1) / 2) * rect.width, y: rect.top + ((1 - v.y) / 2) * rect.height };
    }

    /** An explosion's wreckage: chunks of what was there (dirt, rock, and the creature's fire or gems). */
    blast(c: number, r: number, gem: boolean) {
        // Brick within two cells of a blast is left cracked.
        const w = this.built?.w ?? 0;
        for (let rr = r - 2; rr <= r + 2; rr++)
            for (let cc = c - 2; cc <= c + 2; cc++) this.crackedCells.add(rr * w + cc);
        this.shake = Math.max(this.shake, SHAKE_BLAST);
        const x = this.wx(c),
            y = this.wy(r);
        this.effects.explosion(x, y, gem);
        this.effects.debris(x, y, this.col.setHex(this.theme.dirt), 12, 6, 0.1, y - 1.5);
        this.effects.debris(x, y, this.col.setHex(GRIT), 8, 5, 0.08, y - 1.5);
        this.effects.debris(x, y, hdr(gem ? BOOM_GEM : BOOM, 2), 8, 7, 0.06, y - 1.5);
    }

    sync(g: Game, dt: number) {
        if (g.cave !== this.built) this.build(g);
        const t = g.clock;
        const a = Math.min(1, g.alpha);
        const { w, cells, aux, dx, dy } = g;
        // Still layers are re-laid when the game has ticked, or reloaded (a restart resets ticks).
        // A reload (a restart or Easy's rewind; a new cave clears in build) drops every effect still
        // in flight, so nothing from the last attempt lingers on screen.
        if (g.cells !== this.builtCells && this.builtCells) this.effects.clear();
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
        let doomed = false;
        // The boulder the digger is heaving at (it quivers until it gives).
        if (still) this.depthField(g);
        const emit = (this.trailT += dt) > TRAIL_EVERY;
        const pushing = g.act === "push" && g.alive;
        const strained = pushing ? g.pr * w + g.pc + g.face : -1;
        // What the camera sees (last frame's view, plus a margin): creatures outside it aren't
        // posed, the costliest per-frame CPU work on phones.
        const seeH = this.camera.position.z * Math.tan(THREE.MathUtils.degToRad(FOV / 2)) + SEE_MARGIN,
            seeW = (seeH - SEE_MARGIN) * this.camera.aspect + SEE_MARGIN,
            camX = this.camera.position.x,
            camY = this.camera.position.y;
        const extra = this.ts.extraFx && dt > 0 && !REDUCED_MOTION;
        for (let i = 0; i < cells.length; i++) {
            const tile = cells[i];
            const c = i % w,
                r = (i - c) / w;
            // Where this cell's contents are drawn this frame: sliding in from where they were.
            const x = this.wx(c - dx[i] * (1 - a)),
                y = this.wy(r - dy[i] * (1 - a));
            const h = hash(c, r);
            switch (tile) {
                case T.DOOR:
                case T.SLIME:
                case T.BELT_L:
                case T.BELT_R:
                case T.GROW:
                    if (!still) break;
                    this.m4.makeTranslation(x, y, 0);
                    put(
                        tile === T.DOOR
                            ? this.doorM
                            : tile === T.SLIME
                              ? this.slimeM
                              : tile === T.GROW
                                ? this.growM
                                : tile === T.BELT_L
                                  ? this.beltL
                                  : this.beltR,
                        this.m4
                    );
                    break;
                case T.STEEL:
                case T.BRICK:
                case T.MAGIC:
                case T.DIRT:
                    if (!still) break;
                    this.m4.makeTranslation(x, y, 0);
                    // Dirt darkens with depth from the nearest tunnel, so dug-out areas read as lit.
                    const dim = tile === T.DIRT ? 1 - (DEEP_DIM * (Math.min(DEEP, this.deep[i]) - 1)) / (DEEP - 1) : 1;
                    put(
                        tile === T.STEEL
                            ? this.steel
                            : tile === T.BRICK
                              ? this.crackedCells.has(i)
                                  ? this.cracked
                                  : this.brick
                              : tile === T.MAGIC
                                ? this.magic
                                : this.dirt[Math.floor(h * DIRT_VARIANTS)],
                        this.m4,
                        this.col.setScalar((0.88 + 0.24 * hash(r, c)) * dim)
                    );
                    if (tile === T.DIRT && this.deep[i] === 1) this.rim(g, i, c, r, h);
                    // Micro-voxel stones set into the dirt's face near tunnels (where the eye is),
                    // one of STONE_VARIANTS layouts turned a quarter at a time, so nothing repeats.
                    if (tile === T.DIRT && this.deep[i] <= STONE_DEPTH) {
                        this.e.set(0, 0, Math.floor(hash(c * 7, r * 3) * 4) * (Math.PI / 2));
                        this.m4.compose(this.v3.set(x, y, 0), this.q.setFromEuler(this.e), this.s3.setScalar(1));
                        put(
                            this.stones[Math.floor(hash(r * 5, c * 11) * STONE_VARIANTS)],
                            this.m4,
                            this.col.setScalar(dim)
                        );
                    }
                    if (tile === T.STEEL) {
                        this.m4.makeTranslation(x, y, 0);
                        put(this.rivets, this.m4);
                    }
                    break;
                case T.BOMB:
                case T.LIT: {
                    // A burning bomb swells faster as its fuse runs down; its fuse spark flickers.
                    const lit = tile === T.LIT;
                    const k = lit ? aux[i] / BOMB_FUSE : 0;
                    const sw = lit ? 1 + Math.max(0, Math.sin(t * (10 + 30 * k))) * 0.12 * (1 + k) : 1;
                    this.e.set(0, h * 6 + (lit ? 0 : Math.sin(t + h * 9) * 0.3), 0);
                    this.m4.compose(
                        this.v3.set(x, y - 0.05, 0),
                        this.q.setFromEuler(this.e),
                        this.s3.setScalar(sw * 1.25)
                    );
                    put(this.bombM, this.m4);
                    if (lit) {
                        this.m4.compose(
                            this.v3.set(x, y + 0.42 * sw, 0.05),
                            this.q.identity(),
                            this.s3.setScalar(0.12 + Math.random() * 0.06)
                        );
                        put(this.fuseM, this.m4, this.col.setRGB(3, 1.6 + Math.random(), 0.4));
                        // The fuse spits sparks, faster as it burns down.
                        if (dt > 0 && Math.random() < dt * (12 + 30 * k))
                            this.effects.sparks(x, y + 0.42 * sw, this.col.setRGB(3, 1.8, 0.5), 1, 1.5, 1.5);
                    }
                    break;
                }
                case T.KEY: {
                    this.e.set(0, t * 2 + h * 6, Math.sin(t * 1.4) * 0.15);
                    this.m4.compose(
                        this.v3.set(x, y + Math.sin(t * 2.5 + h * 6) * 0.06, 0.1),
                        this.q.setFromEuler(this.e),
                        this.s3.setScalar(1.4)
                    );
                    put(this.keyM, this.m4);
                    break;
                }
                case T.BOULDER: {
                    const v = (aux[i] >> 2) % BOULDER_VARIANTS;
                    const q = i === strained && !REDUCED_MOTION ? Math.sin(t * 38) * 0.025 : 0;
                    this.e.set(0, v * 1.3, -x * 2 + v + q * 2);
                    this.m4.compose(this.v3.set(x + q, y, 0), this.q.setFromEuler(this.e), this.s3.setScalar(1));
                    put(this.boulders[v], this.m4);
                    if (extra) this.fallGrit(aux[i], x, y, dt, camX, camY, seeW, seeH);
                    break;
                }
                case T.GEM: {
                    const v = (aux[i] >> 2) & 7;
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
                    if (extra) {
                        this.fallGrit(aux[i], x, y, dt, camX, camY, seeW, seeH);
                        // At the glint's peak, now and then a few star-points fly off the facets.
                        if (
                            glint > 0.6 &&
                            Math.random() < dt * GLINT_RATE * 4 &&
                            Math.abs(x - camX) < seeW &&
                            Math.abs(y - camY) < seeH
                        )
                            this.effects.sparkle(x, y + 0.1, hdr(this.theme.gem, 2.4), 2);
                    }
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
                    if (emit && !REDUCED_MOTION && Math.random() < 0.06)
                        this.effects.burst(
                            x,
                            y + 0.3,
                            this.col.setHex(this.theme.amoeba).multiplyScalar(1.4),
                            1,
                            0.3,
                            -0.6
                        );
                    break;
                }
                case T.BOOM:
                case T.BOOM_GEM: {
                    const k = (aux[i] + a) / BOOM_TICKS;
                    const s = 0.35 + Math.sin(Math.min(1, k) * Math.PI) * 0.6;
                    this.e.set(t * 3 + h * 6, t * 4 + h, 0);
                    this.m4.compose(this.v3.set(x, y, 0.1), this.q.setFromEuler(this.e), this.s3.setScalar(s));
                    this.col.setHex(tile === T.BOOM_GEM ? BOOM_GEM : BOOM).multiplyScalar(3 * (1 - k * 0.6));
                    put(this.booms, this.m4, this.col);
                    break;
                }
                case T.HUNTER:
                case T.GEMBUG: {
                    const kind: CreatureKind = tile === T.HUNTER ? "hunter" : "gembug";
                    const p = this.creature(kind, used[kind]++);
                    p.group.visible = Math.abs(x - camX) < seeW && Math.abs(y - camY) < seeH;
                    if (!p.group.visible) break;
                    // Alarm: the digger close by, or a rock coming down on it: it flinches and flaps faster.
                    const above = cells[i - w];
                    const alarm =
                        (g.alive && Math.max(Math.abs(c - g.pc), Math.abs(r - g.pr)) <= ALARM_CELLS) ||
                        ((above === T.BOULDER || above === T.GEM) && (aux[i - w] & FALL) !== 0);
                    const jx = alarm && !REDUCED_MOTION ? (Math.random() - 0.5) * 0.05 : 0;
                    if (alarm) p.dist += dt * 3;
                    p.group.position.set(x + jx, y - 0.42, 0.05);
                    const d = aux[i] & 3;
                    if (d === 1 || d === 3) p.face = d === 1 ? 1 : -1;
                    const turn = 1 - Math.exp(-dt * 12);
                    p.group.rotation.y += ((p.face > 0 ? FACE_R : FACE_L) - p.group.rotation.y) * turn;
                    p.group.rotation.z += ((d === 0 ? 0.35 : d === 2 ? -0.35 : 0) * p.face - p.group.rotation.z) * turn;
                    p.dist += dt * 1.6;
                    p.pose({ dt, t, phase: p.dist * STRIDE, mode: "walk" });
                    // Trails: hunters shed rising embers, gem bugs a twinkle of their gems.
                    if (emit && !REDUCED_MOTION)
                        this.effects.burst(
                            x - p.face * 0.3,
                            y + 0.05,
                            this.col.setHex(tile === T.HUNTER ? EMBER : this.theme.gem).multiplyScalar(1.6),
                            1,
                            0.4,
                            tile === T.HUNTER ? -0.8 : 0.3
                        );
                    break;
                }
                case T.PLAYER: {
                    // The digger finishes each step early in the tick (DIGGER_SLIDE), so what you see is
                    // where it is when the next move is decided: let go on arrival and it stops there.
                    const pa = Math.min(1, a * DIGGER_SLIDE);
                    const px = this.wx(c - dx[i] * (1 - pa)),
                        py = this.wy(r - dy[i] * (1 - pa));
                    digger = true;
                    const dg = this.digger.group;
                    dg.visible = true;
                    // Heaving, Cobble turns side-on and leans into the boulder's cell, mitts on the rock.
                    this.lean += ((pushing ? PUSH_LEAN : 0) - this.lean) * (1 - Math.exp(-dt * 10));
                    dg.position.set(px + g.face * this.lean, py - 0.47, 0.05);
                    const turn = 1 - Math.exp(-dt * 14);
                    // FACE_L mirrors FACE_R (−π − FACE_R); pushing scales the 3/4 turn toward a profile.
                    const k = pushing ? PUSH_TURN : 1;
                    const face = g.face > 0 ? FACE_R * k : -Math.PI - FACE_R * k;
                    dg.rotation.y += (face - dg.rotation.y) * turn;
                    if (pushing && (this.pushDust -= dt) <= 0) {
                        this.pushDust = 0.22;
                        this.effects.dust(
                            px - g.face * 0.25,
                            py - 0.4,
                            this.col.setHex(this.theme.dirt).multiplyScalar(0.75),
                            1,
                            0.3
                        );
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
                    this.lamp.position.set(px + g.face * 0.3, py + 0.3, 1.2);
                    const rockAt = (j: number) =>
                        (cells[j] === T.BOULDER || cells[j] === T.GEM) && (aux[j] & FALL) !== 0;
                    doomed = rockAt(i - w) || (cells[i - w] === T.SPACE && rockAt(i - 2 * w));
                    this.warn.position.set(px, py + 0.85, 0.3);
                    break;
                }
            }
        }
        for (const kind of ["hunter", "gembug"] as const)
            this.pools[kind].forEach((p, k) => k >= used[kind] && (p.group.visible = false));
        this.digger.group.visible = digger;
        // The lantern: warm, with a candle flicker (steady under reduced motion).
        const flicker = REDUCED_MOTION ? 1 : 0.9 + 0.06 * Math.sin(t * 17) + 0.04 * Math.sin(t * 41);
        this.lamp.intensity += ((digger ? 5 * flicker : 0) - this.lamp.intensity) * Math.min(1, dt * 6);

        if (emit) this.trailT = 0;
        const flush = (mesh: THREE.InstancedMesh) => {
            mesh.count = counts.get(mesh) ?? 0;
            mesh.instanceMatrix.needsUpdate = true;
            if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        };
        this.movers.forEach(flush);
        if (still) this.stills.forEach(flush);

        this.doomed = doomed && g.phase === "play";
        this.warn.visible = this.doomed && Math.floor(t * 10) % 2 === 0;
        for (const [m, dir] of [
            [this.beltMaps[0], 1],
            [this.beltMaps[1], -1],
        ] as const)
            m.offset.x += dir * dt * 1.6;
        this.slimeMat.emissiveIntensity = 0.25 + 0.1 * Math.sin(t * 2);
        // The flood: a translucent block from the floor up to the water line, with a gentle swell.
        this.water.visible = g.floodRow < g.h;
        if (this.water.visible) {
            const top = g.h - g.floodRow + Math.sin(t * 2) * 0.04;
            this.water.scale.set(g.w, Math.max(0.01, top), 1.1);
            this.water.position.set(g.w / 2, top / 2, 0.15);
        }
        this.wormMat.color.setScalar(1.2 + 0.6 * Math.sin(t * 1.3));
        // The open exit: its voxel frame chases round the doorway, and motes drift into it.
        this.exitFrame.visible = g.exitOpen;
        if (g.exitOpen) {
            for (let k = 0; k < FRAME.length; k++) {
                const chase = (((k / FRAME.length - t * 0.8) % 1) + 1) % 1;
                const lit = REDUCED_MOTION ? 0.4 : Math.pow(1 - chase, 3);
                this.exitFrame.setColorAt(k, this.col.setHex(EXIT).multiplyScalar(0.5 + 2.5 * lit));
            }
            this.exitFrame.instanceColor!.needsUpdate = true;
            const ex = this.wx(g.cave.exit.c),
                ey = this.wy(g.cave.exit.r);
            if (!REDUCED_MOTION)
                for (this.portalOwed += dt * PORTAL_RATE; this.portalOwed >= 1; this.portalOwed--)
                    this.effects.portal(ex, ey, PORTAL_COLOR);
        }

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

        // The camera runs on real time, so it can show the exit while main.ts holds the run.
        const now = performance.now();
        const real = Math.min(0.1, (now - this.realLast) / 1000);
        this.realLast = now;
        this.moveCamera(g, real, now);
        this.effects.update(dt);
        if (this.ts.shadowEvery > 1 && this.frames++ % this.ts.shadowEvery === 0)
            this.renderer.shadowMap.needsUpdate = true;
        if (!this.lost) this.composer.render();
    }

    /**
     * Follow the digger; the attract demo drifts across the cave. Pulled back to the whole cave
     * while the inbox flashes (a look before you play) and while an overview is held; swung to
     * the exit while it is being shown. Shakes after landings and explosions.
     */
    private moveCamera(g: Game, dt: number, now: number) {
        const cv = g.cave;
        // Look-ahead: lead a little the way the digger is moving sideways, so more of what's coming
        // shows; back to centre once it stops. (Vertical moves don't lead: the view is wider than tall.)
        const moved = !g.demo && g.alive ? g.dx[g.pr * cv.w + g.pc] : 0;
        const leadTo = moved * LEAD;
        this.lead += (leadTo - this.lead) * (REDUCED_MOTION ? 0 : 1 - Math.exp(-dt * LEAD_RATE));
        let tx = this.wx(g.pc) + this.lead,
            ty = this.wy(g.pr);
        if (g.demo) {
            tx = this.wx(cv.w / 2 + Math.sin(g.clock * 0.25) * cv.w * 0.35);
            ty = this.wy(cv.h / 2 + Math.sin(g.clock * 0.17) * cv.h * 0.25);
        } else if (now < this.exitUntil) {
            tx = this.wx(cv.exit.c);
            ty = this.wy(cv.exit.r);
        }
        const reveal = !g.demo && g.phase === "play" && !g.alive && g.cells[cv.start.r * cv.w + cv.start.c] === T.INBOX;
        const wantDist = reveal || this.overview ? this.wholeDist : this.camDist;
        this.zoom += (wantDist - this.zoom) * (REDUCED_MOTION ? 1 : 1 - Math.exp(-dt * 4));
        const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
        const halfH = this.zoom * tan,
            halfW = halfH * this.camera.aspect;
        const clamp = (v: number, half: number, size: number) =>
            half * 2 >= size + 1 ? size / 2 : Math.min(size + 0.5 - half, Math.max(half - 0.5, v));
        tx = clamp(tx, halfW, cv.w);
        ty = clamp(ty, halfH, cv.h);
        const k = dt <= 0 ? 0 : REDUCED_MOTION ? 1 : 1 - Math.exp(-dt * 5);
        this.camAt.x += (tx - this.camAt.x) * k;
        this.camAt.y += (ty - this.camAt.y) * k;
        // A little above, looking slightly down: the tops of the blocks show (the 2.5D look).
        const sx = REDUCED_MOTION ? 0 : (Math.random() - 0.5) * this.shake,
            sy = REDUCED_MOTION ? 0 : (Math.random() - 0.5) * this.shake;
        this.shake *= Math.exp(-dt * 9);
        this.camera.position.set(this.camAt.x + sx, this.camAt.y + sy + this.zoom * 0.07, this.zoom);
        this.camera.lookAt(this.camAt.x + sx, this.camAt.y + sy, 0);
        // Parallax: the back wall slides a little against the camera, so it reads as further away.
        const ox = (0.5 - this.camAt.x / cv.w) * PARALLAX,
            oy = (this.camAt.y / cv.h - 0.5) * PARALLAX;
        for (const m of this.backMaps) m.offset.set(PARALLAX / 2 + ox, PARALLAX / 2 + oy);
        this.key.position.set(this.camAt.x - 8, this.camAt.y + 14, 22);
        this.key.target.position.set(this.camAt.x, this.camAt.y, 0);
    }

    /** A falling rock on screen sheds a little grit behind it (tiers with extraFx). */
    private fallGrit(aux: number, x: number, y: number, dt: number, cx: number, cy: number, sw: number, sh: number) {
        if ((aux & FALL) === 0 || Math.random() >= dt * FALL_GRIT_RATE) return;
        if (Math.abs(x - cx) >= sw || Math.abs(y - cy) >= sh) return;
        this.effects.dust(x, y + 0.45, this.col.setHex(this.theme.dirt).multiplyScalar(0.7), 1, 0.4);
    }

    /**
     * Distance from each dirt cell to the nearest open cell (anything not dirt, steel, brick or
     * magic wall), by breadth-first search; 1 for the tunnel's own walls, capped at DEEP.
     */
    private depthField(g: Game) {
        const { w, cells } = g;
        const d = this.deep;
        const q: number[] = [];
        for (let i = 0; i < cells.length; i++) {
            const t = cells[i];
            const solid = t === T.DIRT || t === T.STEEL || t === T.BRICK || t === T.MAGIC;
            d[i] = solid ? DEEP : 0;
            if (!solid) q.push(i);
        }
        for (let k = 0; k < q.length; k++) {
            const i = q[k];
            if (d[i] >= DEEP - 1) continue;
            for (const j of [i - 1, i + 1, i - w, i + w])
                if (j >= 0 && j < cells.length && cells[j] === T.DIRT && d[j] > d[i] + 1) {
                    d[j] = d[i] + 1;
                    q.push(j);
                }
        }
    }

    /** Lay a broken-soil rim on each face of dirt cell i that opens onto a tunnel. */
    private rim(g: Game, i: number, c: number, r: number, h: number) {
        const { w, cells } = g;
        // [neighbour offset, rotation]: the rim geometry sits on a cell's top face; turn it to each side.
        const sides: [number, number][] = [
            [-w, 0],
            [w, Math.PI],
            [-1, Math.PI / 2],
            [1, -Math.PI / 2],
        ];
        for (const [o, rot] of sides) {
            const t = cells[i + o];
            if (t !== T.SPACE && t !== T.PLAYER && t !== T.HUNTER && t !== T.GEMBUG) continue;
            // Instanced meshes can't mirror (the faces would turn inside out), so vary by a nudge.
            this.e.set(0, 0, rot);
            this.m4.compose(
                this.v3.set(this.wx(c) + (h - 0.5) * 0.06, this.wy(r), 0),
                this.q.setFromEuler(this.e),
                this.s3.setScalar(1)
            );
            const k = this.counts.get(this.rims) ?? 0;
            this.rims.setMatrixAt(k, this.m4);
            this.counts.set(this.rims, k + 1);
        }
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
            // Shared, cached geometry and materials (shapes, boulders, creature parts) outlive a cave.
            if (mesh.geometry && !mesh.geometry.userData.keep) mesh.geometry.dispose();
            const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
            if (mat) for (const mm of Array.isArray(mat) ? mat : [mat]) if (!mm.userData.keep) mm.dispose();
        });
        this.level.clear();
        for (const t of this.caveTex) t.dispose();
        this.pools = { hunter: [], gembug: [] };
        const th = (this.theme = themeFor(cv.n));
        const seed = (seedOf(cv.name) ^ cv.n) >>> 0;
        const back = backdropTextures(th, seed);
        const tiles = caveTiles(th, seed);
        const dirt = dirtTextures(th, seed);
        this.caveTex = [back.map, back.glow, ...Object.values(tiles), ...dirt];
        // Anisotropic filtering keeps the block faces' textures crisp where the camera sees them at
        // an angle (the tops and sides round tunnels); capped by the tier and by what the GPU offers.
        const aniso = Math.min(this.ts.anisotropy, this.renderer.capabilities.getMaxAnisotropy());
        for (const t of this.caveTex) t.anisotropy = aniso;
        this.hemi.color.setHex(th.sky);
        this.hemi.groundColor.setHex(th.ground);
        this.effects.motes(th.motes, th.mote, Math.round(this.ts.particles * MOTE_SHARE), cv.w, cv.h);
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
            cached(`wall ${cv.w}x${cv.h}`, () => new THREE.PlaneGeometry(cv.w, cv.h)),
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
        // Show a little less than the whole painted wall, so parallax can slide it without an edge.
        this.backMaps = [back.map, back.glow];
        for (const m of this.backMaps) m.repeat.set(1 - PARALLAX, 1 - PARALLAX);
        this.level.add(shadows(wall, false));

        const cube = cached("cube", () => new RoundedBoxGeometry(1, 1, DEPTH, 2, 0.06));
        const std = (o: THREE.MeshStandardMaterialParameters) =>
            new THREE.MeshStandardMaterial({ roughness: 0.85, ...o });
        this.steel = layer(
            cube,
            std({
                map: tiles.steel,
                bumpMap: tiles.steel,
                metalness: 0.45,
                roughness: 0.45,
                ...this.sheen(SHEEN.steel),
            })
        );
        this.brick = layer(cube, std({ map: tiles.brick, bumpMap: tiles.brick, bumpScale: 2 }));
        this.magicMat = std({
            map: tiles.magic,
            bumpMap: tiles.magic,
            emissive: MAGIC,
            emissiveMap: tiles.magicGlow,
            emissiveIntensity: 0.18,
        });
        this.magic = layer(cube, this.magicMat);
        // Dirt is plain-edged and a touch shallower than walls, so the diggable stuff reads apart.
        const dirtGeo = cached("dirt", () => new THREE.BoxGeometry(1, 1, DEPTH * 0.92));
        this.dirt = dirt.map((map) => layer(dirtGeo, std({ map, bumpMap: map, bumpScale: 1.5, roughness: 1 })));
        // Broken soil along every dirt face that opens onto a tunnel (up to four per cell).
        this.rims = layer(
            cached(`rim ${SUB}`, rimGeometry),
            std({ vertexColors: true, roughness: 1 }),
            size * 4,
            false
        );
        const soil = new THREE.Color(th.dirt).multiplyScalar(0.75);
        for (let k = 0; k < size * 4; k++) this.rims.setColorAt(k, soil);
        this.deep = new Uint8Array(size);
        this.amoeba = layer(
            cached("amoeba", () => new RoundedBoxGeometry(0.98, 0.98, DEPTH * 0.95, 2, 0.18)),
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
                ...this.sheen(SHEEN.gem),
            });
        this.gems = gemGeometries().map((geo, cut) => layer(geo, gemMat(cut)));
        this.gemGlow = layer(
            cached("quad", () => new THREE.PlaneGeometry(1, 1)),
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
            cached("boom", () => new THREE.BoxGeometry(0.8, 0.8, 0.8)),
            new THREE.MeshBasicMaterial({ toneMapped: false }),
            size,
            false
        );
        // Later mechanics.
        this.crackedCells.clear();
        this.cracked = layer(cube, std({ map: tiles.brickCracked, bumpMap: tiles.brickCracked, bumpScale: 2 }));
        this.doorM = layer(cube, std({ map: tiles.door, bumpMap: tiles.door, metalness: 0.2 }));
        this.slimeMat = std({
            map: tiles.slime,
            emissive: 0x4a8a3a,
            emissiveIntensity: 0.25,
            roughness: 0.2,
            transparent: true,
            opacity: 0.85,
        });
        this.slimeM = layer(cube, this.slimeMat);
        this.beltMaps = [tiles.belt.clone(), tiles.belt.clone()];
        for (const m of this.beltMaps) m.needsUpdate = true;
        this.caveTex.push(...this.beltMaps);
        this.beltR = layer(cube, std({ map: this.beltMaps[0], roughness: 0.5, metalness: 0.3 }));
        this.beltL = layer(cube, std({ map: this.beltMaps[1], roughness: 0.5, metalness: 0.3 }));
        this.growM = layer(cube, std({ map: tiles.grow, bumpMap: tiles.grow, bumpScale: 2 }));
        this.bombM = layer(
            bombGeometry(),
            std({ vertexColors: true, roughness: 0.4, metalness: 0.2, ...this.sheen(SHEEN.metal) })
        );
        this.fuseM = layer(
            cached("unit", () => new THREE.BoxGeometry(1, 1, 1)),
            new THREE.MeshBasicMaterial({ toneMapped: false }),
            size,
            false
        );
        this.keyM = layer(
            keyGeometry(),
            std({
                vertexColors: true,
                roughness: 0.3,
                metalness: 0.7,
                emissive: KEY_GOLD,
                emissiveIntensity: 0.35,
                ...this.sheen(SHEEN.metal),
            })
        );
        this.water = new THREE.Mesh(
            cached("unit", () => new THREE.BoxGeometry(1, 1, 1)),
            new THREE.MeshStandardMaterial({
                color: 0x2a6aa8,
                emissive: 0x1a4a88,
                emissiveIntensity: 0.4,
                transparent: true,
                opacity: 0.55,
                roughness: 0.1,
                depthWrite: false,
            })
        );
        this.water.renderOrder = 2;
        this.level.add(this.water);
        // Glow-worms: short glowing voxel threads on the back wall, scattered at random.
        this.wormMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
        this.worms = layer(
            cached("worm", () => new THREE.BoxGeometry(0.06, 0.18, 0.02)),
            this.wormMat,
            GLOW_WORMS,
            false
        );
        const wr = rng(seed ^ 0x2545f491);
        for (let k = 0; k < GLOW_WORMS; k++) {
            this.m4.makeTranslation(1 + wr() * (cv.w - 2), 1 + wr() * (cv.h - 2), -DEPTH / 2 + 0.02);
            this.worms.setMatrixAt(k, this.m4);
            this.worms.setColorAt(k, this.col.setHex(th.mote).multiplyScalar(0.7 + wr() * 0.6));
        }
        this.worms.count = GLOW_WORMS;
        // The open exit's frame: glowing voxels round the doorway's edge (lit in a chasing marquee
        // in sync), kept to the exit's own cell so no light spills over the earth around it.
        this.exitFrame = new THREE.InstancedMesh(
            cached("exitFrame", () => new THREE.BoxGeometry(VOX * 1.2, VOX * 1.2, VOX * 1.2)),
            new THREE.MeshBasicMaterial({ toneMapped: false }),
            FRAME.length
        );
        FRAME.forEach(([x, y], k) => {
            this.m4.makeTranslation(this.wx(cv.exit.c) + x, this.wy(cv.exit.r) + y, 0.56);
            this.exitFrame.setMatrixAt(k, this.m4);
            this.exitFrame.setColorAt(k, this.col.setScalar(0));
        });
        this.exitFrame.frustumCulled = false;
        this.level.add(this.exitFrame);
        // The falling-rock warning: a red voxel "!" over the digger's head.
        this.warn = new THREE.Mesh(
            cached(`warn ${SUB}`, () =>
                voxelGeometry(
                    [
                        [0, 2, 0, 1, 3, 1, 0xffffff],
                        [0, 0, 0, 1, 1, 1, 0xffffff],
                    ],
                    [0.5, 2.5, 0.5]
                )
            ),
            new THREE.MeshBasicMaterial({ color: hdr(0xff3a2a, 2.5), toneMapped: false })
        );
        this.warn.visible = false;
        this.level.add(this.warn);

        this.movers = [
            ...this.boulders,
            ...this.gems,
            this.gemGlow,
            this.amoeba,
            this.booms,
            this.bombM,
            this.fuseM,
            this.keyM,
        ];
        // Micro-voxel earth detail (cached per detail level).
        this.stones = Array.from({ length: STONE_VARIANTS }, (_, v) =>
            layer(
                cached(`stones ${v} ${SUB}`, () => stoneGeometry(v)),
                std({ vertexColors: true, roughness: 0.9 }),
                size,
                false
            )
        );
        this.rivets = layer(
            cached(`rivets ${SUB}`, rivetGeometry),
            std({ vertexColors: true, roughness: 0.35, metalness: 0.6, ...this.sheen(SHEEN.metal) }),
            size,
            false
        );
        const rivetTint = new THREE.Color(th.steel).lerp(new THREE.Color(0xffffff), 0.35);
        for (let k = 0; k < size; k++) this.rivets.setColorAt(k, rivetTint);
        this.stills = [
            ...this.stones,
            this.rivets,
            this.steel,
            this.brick,
            this.cracked,
            this.magic,
            ...this.dirt,
            this.rims,
            this.doorM,
            this.slimeM,
            this.beltL,
            this.beltR,
            this.growM,
        ];
        const block = (map: THREE.Texture, emissive: number, at: { c: number; r: number }) => {
            const m = new THREE.Mesh(
                cube,
                std({ map, emissive, emissiveIntensity: 0, metalness: 0.4, ...this.sheen(SHEEN.steel) })
            );
            m.position.set(this.wx(at.c), this.wy(at.r), 0);
            this.level.add(shadows(m));
            return m;
        };
        this.inbox = block(tiles.steel, 0xffffff, cv.start);
        this.exit = block(tiles.steel, EXIT, cv.exit);
        this.exitLight.position.set(this.wx(cv.exit.c), this.wy(cv.exit.r), 1.2);

        // Creatures: one species per kind per cave, in the cave's own colours.
        const pal = rng(seed ^ 0x5bd1e995);
        this.creatureCol.hunter.setHSL(0.02 + pal() * 0.14, 0.75, 0.5, THREE.SRGBColorSpace);
        this.creatureCol.gembug.setHSL(0.45 + pal() * 0.45, 0.8, 0.55, THREE.SRGBColorSpace);
        this.digger.group.traverse((o) => (o.castShadow = this.ts.shadowMap > 0));
        // Mesh this cave's creatures now (behind the intro card), not the first time one appears.
        for (const [kind, tile] of [
            ["hunter", T.HUNTER],
            ["gembug", T.GEMBUG],
        ] as const) {
            const n = cv.cells.filter((t) => t === tile).length;
            for (let k = 0; k < n; k++) this.creature(kind, k).group.visible = false;
        }

        this.frame();
        // Start the camera on its target, not gliding in from the last cave.
        this.camAt.set(this.wx(g.demo ? cv.w / 2 : g.pc), this.wy(g.demo ? cv.h / 2 : g.pr));
        this.zoom = g.demo ? this.camDist : this.wholeDist;
        this.shake = 0;
    }
}

function hash(x: number, y: number) {
    const h = Math.imul(x + 101, 73856093) ^ Math.imul(y + 211, 19349663);
    return ((h >>> 0) % 997) / 997;
}
