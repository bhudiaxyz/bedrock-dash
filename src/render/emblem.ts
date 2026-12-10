/**
 * Emblem — the splash screen's animated voxel emblem: a boulder teetering on a dirt seam over a gem.
 *
 * Purpose
 *   Brings index.html's pixel-art emblem to life in voxels, built from the same models the caves
 *   use (render/models.ts), so the first thing a player sees is the game's own look.
 *
 * Operations
 *   - voxelEmblem(host): adds a small WebGL canvas to host (.ls-emblem) and, once it has drawn,
 *     hides the SVG it replaces. The scene (macro voxels meshed with micro-voxel detail, plus
 *     half-size pebbles and crumbs on the seam): a 16-voxel dirt seam, a voxel boulder that teeters
 *     and every few seconds rolls off and back, dust shaken from the seam as it rocks, a cut gem
 *     below that spins and glows, sparkle voxels that blink round it, and a slow sway of the whole
 *     emblem so its depth shows. Returns false (SVG kept) when WebGL isn't available.
 *
 * Highlights
 *   - Renders only while the splash shows (not in play, not in a hidden tab, not while the main
 *     loop is idle).
 *   - Reduced motion: one still frame.
 *
 * See also: index.html (.ls-emblem), main.ts (startup), render/models.ts.
 */
import * as THREE from "three";
import { DIRT, GEM, GRIT, ROCK } from "../core/colors";
import { hdr } from "../core/palette";
import { rng } from "../core/random";
import { microGeometry, voxelGeometry, VOX, type Box } from "./voxel";
import { boulderGeometries, GEM_GLOW, gemGeometries, glowTexture } from "./models";

/** Drawing size (CSS px; the CSS sizes it 64-180 px with the screen, so it renders at the largest). */
const SIZE = 180;
/** Seconds per boulder cycle: teeter, then roll off and back. */
const CYCLE = 5;
/** Seam voxel scale: 16 voxels across is 3.4 units. */
const SEAM = 1.7;

export function voxelEmblem(host: HTMLElement): boolean {
    let renderer: THREE.WebGLRenderer;
    try {
        renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
        return false;
    }
    renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    renderer.setSize(SIZE, SIZE, false);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const canvas = renderer.domElement;
    canvas.className = "ls-voxel";
    canvas.setAttribute("aria-hidden", "true");

    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xfff0d8, 0x3a2412, 2));
    const key = new THREE.DirectionalLight(0xffffff, 2.4);
    key.position.set(-3, 5, 6);
    scene.add(key);
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    camera.position.set(0, 0.3, 7.4);
    camera.lookAt(0, 0.1, 0);

    const emblem = new THREE.Group();
    scene.add(emblem);
    const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ roughness: 0.85, ...o });

    // The dirt seam: 16 × 2 × 3 voxels of ochre, speckled like the splash's pixel art.
    const r = rng(1984);
    const SOILS = [DIRT, DIRT, DIRT, 0x6a3e1a, 0xd08a4a];
    const seam: Box[] = [];
    for (let x = 0; x < 16; x++)
        for (let y = 0; y < 2; y++)
            for (let z = 0; z < 3; z++) seam.push([x, y, z, 1, 1, 1, SOILS[Math.floor(r() * SOILS.length)]]);
    const dirt = new THREE.Mesh(voxelGeometry(seam, [8, 1, 1.5]), std({ vertexColors: true }));
    dirt.scale.setScalar(SEAM);
    emblem.add(dirt);
    // Micro-voxels on the seam (half-size, in half-voxel units: the seam is 32 × 4 × 6 of them):
    // pebbles and crumbs along the top, stones set into the front, crumbs hanging underneath.
    const fine: Box[] = [];
    const PEBBLE = [ROCK, GRIT, 0xd08a4a, 0x6a3e1a];
    for (let k = 0; k < 18; k++) fine.push([Math.floor(r() * 32), 4, Math.floor(r() * 6), 1, 1, 1, PEBBLE[k % 4]]);
    for (let k = 0; k < 8; k++) fine.push([Math.floor(r() * 32), 1 + Math.floor(r() * 2), 6, 1, 1, 1, PEBBLE[k % 2]]);
    for (let k = 0; k < 8; k++) fine.push([Math.floor(r() * 32), -1, Math.floor(r() * 6), 1, 1, 1, 0x6a3e1a]);
    const specks = new THREE.Mesh(microGeometry(fine, [16, 2, 3]), std({ vertexColors: true }));
    specks.scale.setScalar(SEAM);
    emblem.add(specks);

    // The boulder, pivoting on its contact point with the seam so a teeter rocks it in place.
    const pivot = new THREE.Group();
    pivot.position.y = VOX * SEAM; // the seam's top
    const boulder = new THREE.Mesh(boulderGeometries()[1], std({ vertexColors: true, roughness: 0.9 }));
    boulder.position.y = 0.47;
    pivot.add(boulder);
    pivot.scale.setScalar(1.7);
    emblem.add(pivot);

    // The gem below, with a soft halo and sparkle voxels.
    const gemMat = new THREE.MeshStandardMaterial({
        flatShading: true,
        roughness: 0.2,
        toneMapped: false,
        color: hdr(GEM, GEM_GLOW),
        emissive: new THREE.Color(GEM).multiplyScalar(0.5),
    });
    const gem = new THREE.Mesh(gemGeometries()[0], gemMat);
    gem.position.y = -1.05;
    gem.scale.setScalar(1.8);
    const halo = new THREE.Mesh(
        new THREE.PlaneGeometry(1.8, 1.8),
        new THREE.MeshBasicMaterial({
            map: glowTexture(),
            color: hdr(GEM, 0.8),
            blending: THREE.AdditiveBlending,
            transparent: true,
            depthWrite: false,
        })
    );
    halo.position.set(0, -1.05, -0.3);
    const voxel = new THREE.BoxGeometry(VOX * 1.4, VOX * 1.4, VOX * 1.4);
    const sparkles = [
        [-0.65, -0.6],
        [0.7, -1.3],
        [0.5, -0.55],
        [-0.55, -1.45],
    ].map(([x, y], i) => {
        const m = new THREE.Mesh(
            voxel,
            new THREE.MeshBasicMaterial({ color: 0xffffff, blending: THREE.AdditiveBlending, transparent: true })
        );
        m.position.set(x, y, 0.4);
        m.userData.phase = i * 1.7;
        return m;
    });
    emblem.add(gem, halo, ...sparkles);

    // Dust shaken off the seam when the boulder rocks: a few voxels that fall and fade.
    const dust = Array.from({ length: 6 }, (_, i) => {
        const m = new THREE.Mesh(voxel, std({ color: SOILS[i % 3 === 2 ? 4 : 0], transparent: true }));
        m.userData.x = (i - 2.5) * 0.18;
        m.userData.phase = i / 6;
        emblem.add(m);
        return m;
    });

    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let shown = false;
    const draw = (t: number) => {
        // Teeter for most of the cycle; then roll off to one side and back up.
        const c = (t % CYCLE) / CYCLE;
        const roll = c > 0.72 ? Math.sin(((c - 0.72) / 0.28) * Math.PI) : 0;
        const side = Math.floor(t / CYCLE) % 2 ? 1 : -1;
        pivot.rotation.z = Math.sin(t * 5) * 0.08 * (1 - roll) + side * roll * 0.5;
        pivot.position.x = -side * roll * 0.35;
        boulder.rotation.z = -side * roll * 2.4 - pivot.position.x;
        const shake = Math.abs(Math.sin(t * 5)) * (1 - roll) + roll;
        for (const d of dust) {
            const k = (t * 0.9 + d.userData.phase) % 1;
            d.position.set(d.userData.x, -0.25 - k * 0.9, 0.3);
            (d.material as THREE.MeshStandardMaterial).opacity = (1 - k) * Math.min(1, shake * 1.4);
        }
        gem.rotation.y = t * 1.6;
        gem.rotation.x = Math.sin(t * 1.1) * 0.25;
        gemMat.color.copy(hdr(GEM, GEM_GLOW * (0.85 + 0.15 * Math.sin(t * 4))));
        for (const s of sparkles) {
            const k = Math.max(0, Math.sin(t * 2.2 + s.userData.phase)) ** 6;
            s.scale.setScalar(0.2 + k);
            (s.material as THREE.MeshBasicMaterial).opacity = k;
        }
        halo.scale.setScalar(1 + 0.1 * Math.sin(t * 3));
        emblem.rotation.y = Math.sin(t * 0.5) * 0.45;
        emblem.rotation.x = 0.12 + Math.sin(t * 0.37) * 0.06;
        renderer.render(scene, camera);
        if (!shown) {
            shown = true;
            host.append(canvas);
            host.classList.add("live");
        }
    };

    if (still) {
        draw(1.2);
        return true;
    }
    const t0 = performance.now();
    const frame = (now: number) => {
        requestAnimationFrame(frame);
        // Not while playing, nor while main.ts's loop sleeps (body.idle): no drawing, no GPU work.
        const b = document.body.classList;
        if (document.hidden || b.contains("playing") || b.contains("idle")) return;
        draw((now - t0) / 1000);
    };
    requestAnimationFrame(frame);
    return true;
}
