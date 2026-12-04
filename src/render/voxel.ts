/**
 * Voxel — the shared macro / micro voxel toolkit: the mesher, the detail level, and the caches.
 *
 * Purpose
 *   Every voxel model in the game (the digger, creatures, boulders, gems' props, bombs, keys, the
 *   splash emblem, tunnel rims, stones and rivets) is built with this. Shapes are designed in
 *   MACRO voxels (VOX world units each); each macro voxel is meshed as SUB × SUB × SUB MICRO voxels
 *   with its own shade plus a finer jitter and a little surface relief. After the sibling
 *   tribal-lands project's voxel module.
 *
 * Operations
 *   - SUB / setVoxelDetail(sub): micro voxels per macro voxel, set per tier at boot (main.ts,
 *     render/tier.ts voxelSub) before anything is meshed: models are built once and cached.
 *   - voxelFaces(boxes): fills a grid from macro boxes (later boxes paint over earlier ones) at SUB
 *     resolution and returns only air-facing faces, split into lit and glowing sets. Each macro
 *     voxel its own shade, each micro voxel a finer jitter; from SUB 2 some relief (NOTCH hewn
 *     edges from SUB 3, BUMP grain). Glowing voxels keep their exact shape. Pure, no DOM.
 *   - voxelGeometry(boxes, centre): the lit faces as one BufferGeometry (boulders, props, emblem).
 *   - part(boxes, offset, at, material): a rigged part, a joint with up to two meshes (lit, glow);
 *     micro(boxes, offset): half-size detail on a part, in its frame doubled.
 *   - Caches, all marked userData.keep so a cave rebuild or a closing Help preview never disposes
 *     what another model still uses: part meshes by detail level and boxes; lit materials by
 *     their settings, with one shared glow material; and cached(name, make) for any fixed
 *     geometry (view.ts block shapes, models.ts gems, bombs, keys, boulders).
 *
 * See also: render/characters.ts, render/models.ts, render/view.ts, render/emblem.ts;
 * CONTRIBUTING.md "7. Rendering".
 */
import * as THREE from "three";

export const VOX = 1 / 8;

/** [x, y, z, w, h, d, colour, glow?] in voxels. glow > 0 makes the voxels emit at that HDR strength. */
export type Box = [number, number, number, number, number, number, number, number?];

export interface FaceSet {
    pos: number[];
    nrm: number[];
    col: number[];
}

/** Unit-cube faces as [normal, 4 corners], wound counter-clockwise seen from outside. */
const FACES = [0, 1, 2].flatMap((ax) =>
    [1, -1].map((s) => {
        const u = (ax + 1) % 3,
            v = (ax + 2) % 3;
        const corner = (a: number, b: number) => {
            const p = [0, 0, 0];
            p[ax] = s > 0 ? 1 : 0;
            p[u] = a;
            p[v] = b;
            return p;
        };
        const quad = [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)];
        const n = [0, 0, 0];
        n[ax] = s;
        return { n, quad: s > 0 ? quad : quad.reverse() };
    })
);

/**
 * Micro voxels per macro voxel along each axis (after the sibling tribal-lands project): every
 * macro voxel is meshed as SUB × SUB × SUB micro voxels, each jittered on top of its macro
 * voxel's shade, with a little surface relief. Set per tier at boot (main.ts, render/tier.ts),
 * before anything is meshed, because models are built once and cached. 1 = plain macro voxels.
 */
export let SUB = 1;
export function setVoxelDetail(sub: number) {
    SUB = Math.max(1, Math.round(sub));
}
/**
 * Surface relief (from SUB 2 up): NOTCH, the share of micro voxels on an outside edge knocked off
 * (edges read as hewn, not machine-cut; only edges of something at least a block thick, so thin
 * legs and antennae stay whole; from SUB 3); BUMP, the share of upward faces with one micro voxel
 * standing proud (grain, grit). Glowing voxels (eyes, lenses, lanterns) keep their exact shape.
 */
const NOTCH = 0.22,
    BUMP = 0.05;

/** Grid key: a number, not a string (lookups dominate meshing). */
const key = (x: number, y: number, z: number) => ((x + 512) * 1024 + (y + 512)) * 1024 + (z + 512);

type Cell = { x: number; y: number; z: number; c: number; g: number };

export function voxelFaces(boxes: Box[]): { solid: FaceSet; glow: FaceSet } {
    const grid = new Map<number, Cell>();
    for (const [bx, by, bz, bw, bh, bd, c, g = 0] of boxes) {
        const x0 = Math.round(bx * SUB),
            y0 = Math.round(by * SUB),
            z0 = Math.round(bz * SUB);
        for (let x = x0; x < x0 + bw * SUB; x++)
            for (let y = y0; y < y0 + bh * SUB; y++)
                for (let z = z0; z < z0 + bd * SUB; z++) grid.set(key(x, y, z), { x, y, z, c, g });
    }
    if (SUB >= 2) {
        const has = (x: number, y: number, z: number) => grid.has(key(x, y, z));
        const notch: number[] = [];
        const bumps: Cell[] = [];
        for (const v of grid.values()) {
            if (v.g > 0) continue;
            const { x, y, z } = v;
            const ex = !has(x + 1, y, z) || !has(x - 1, y, z),
                ey = !has(x, y + 1, z) || !has(x, y - 1, z),
                ez = !has(x, y, z + 1) || !has(x, y, z - 1);
            const solid =
                +has(x + 1, y, z) +
                +has(x - 1, y, z) +
                +has(x, y + 1, z) +
                +has(x, y - 1, z) +
                +has(x, y, z + 1) +
                +has(x, y, z - 1);
            if (SUB >= 3 && +ex + +ey + +ez >= 2 && solid >= 3 && hash(x * 3 + 1, y * 5 + 2, z * 7 + 3) < NOTCH)
                notch.push(key(x, y, z));
            else if (!has(x, y + 1, z) && hash(x * 5 + 4, y * 3 + 1, z * 11 + 2) < BUMP) bumps.push({ ...v, y: y + 1 });
        }
        for (const k of notch) grid.delete(k);
        for (const b of bumps) if (grid.has(key(b.x, b.y - 1, b.z))) grid.set(key(b.x, b.y, b.z), b);
    }
    const solid: FaceSet = { pos: [], nrm: [], col: [] };
    const glow: FaceSet = { pos: [], nrm: [], col: [] };
    const rgb = new THREE.Color();
    for (const { x, y, z, c, g } of grid.values()) {
        // Each macro voxel its own shade; each micro voxel a finer jitter on top.
        const macro = hash(Math.floor(x / SUB), Math.floor(y / SUB), Math.floor(z / SUB));
        const j = SUB > 1 ? (0.9 + 0.16 * macro) * (0.94 + 0.1 * hash(x, y, z)) : 0.9 + 0.16 * macro;
        rgb.setHex(c).multiplyScalar(g > 0 ? g : j);
        const set = g > 0 ? glow : solid;
        for (const { n, quad } of FACES) {
            if (grid.has(key(x + n[0], y + n[1], z + n[2]))) continue;
            for (const i of [0, 1, 2, 0, 2, 3]) {
                const q = quad[i];
                set.pos.push(x + q[0], y + q[1], z + q[2]);
                set.nrm.push(n[0], n[1], n[2]);
                set.col.push(rgb.r, rgb.g, rgb.b);
            }
        }
    }
    return { solid, glow };
}

function hash(x: number, y: number, z: number) {
    const h = Math.imul(x + 101, 73856093) ^ Math.imul(y + 211, 19349663) ^ Math.imul(z + 307, 83492791);
    return ((h >>> 0) % 997) / 997;
}

function geometry(f: FaceSet) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(f.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(f.nrm, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(f.col, 3));
    // Faces are in micro-voxel units: back to world units at VOX per macro voxel.
    g.scale(VOX / SUB, VOX / SUB, VOX / SUB);
    return g;
}

/** All the boxes' air-facing faces as one geometry (vertex colours), centred on `centre` voxels. */
export function voxelGeometry(boxes: Box[], centre = [0, 0, 0]) {
    const { solid } = voxelFaces(boxes);
    return geometry(solid).translate(-centre[0] * VOX, -centre[1] * VOX, -centre[2] * VOX);
}

/** A micro-voxel's size, in macro voxels: the half-size detail layer. */
export const MICRO = 0.5;

/**
 * Half-size detail as one geometry: `boxes` and `centre` in micro voxels (twice the macro grid),
 * so the result lines up with a macro model built on the same origin.
 */
export function microGeometry(boxes: Box[], centre = [0, 0, 0]) {
    return voxelGeometry(boxes, centre).scale(MICRO, MICRO, MICRO);
}

/**
 * Builds something at another detail level (`sub` micro voxels per macro voxel), then restores
 * SUB: for models drawn so often that they mesh coarser than the rest (models.ts boulders).
 */
export function atDetail<T>(sub: number, make: () => T): T {
    const keep = SUB;
    setVoxelDetail(Math.max(1, sub));
    try {
        return make();
    } finally {
        setVoxelDetail(keep);
    }
}

// ---- Caches: meshes and materials are built once and shared ----------------------------------------

/**
 * Meshed parts by detail level and boxes: the same creature part (same colours) in the next cave,
 * a Help preview or the attract mode is meshed once. Marked userData.keep, so a cave rebuild or a
 * closing preview never disposes what another model still uses.
 */
const meshes = new Map<string, { solid?: THREE.BufferGeometry; glow?: THREE.BufferGeometry }>();
function meshed(boxes: Box[], half: boolean) {
    const k = `${SUB}|${half ? 1 : 0}|${JSON.stringify(boxes)}`;
    let m = meshes.get(k);
    if (!m) {
        const { solid, glow } = voxelFaces(boxes);
        const make = (f: FaceSet) => {
            if (!f.pos.length) return undefined;
            const g = geometry(f);
            if (half) g.scale(MICRO, MICRO, MICRO);
            g.userData.keep = true;
            return g;
        };
        meshes.set(k, (m = { solid: make(solid), glow: make(glow) }));
    }
    return m;
}

/** Lit materials by their settings, and the one glow material: a handful of shaders in all. */
const mats = new Map<string, THREE.MeshStandardMaterial>();
function solidMat(extra: THREE.MeshStandardMaterialParameters) {
    const k = JSON.stringify(extra);
    let m = mats.get(k);
    if (!m) {
        m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, ...extra });
        m.userData.keep = true;
        mats.set(k, m);
    }
    return m;
}
const GLOW_MAT = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
GLOW_MAT.userData.keep = true;

function attach(
    joint: THREE.Object3D,
    boxes: Box[],
    offset: number[],
    extra: THREE.MeshStandardMaterialParameters,
    half: boolean
) {
    const { solid, glow } = meshed(boxes, half);
    for (const [g, mat] of [
        [solid, solidMat(extra)],
        [glow, GLOW_MAT],
    ] as const) {
        if (!g) continue;
        const m = new THREE.Mesh(g, mat);
        m.position.set(offset[0] * VOX, offset[1] * VOX, offset[2] * VOX);
        joint.add(m);
    }
}

/**
 * A voxel part hung from a joint: the joint sits at `at` (voxels, parent space) and the boxes
 * are shifted by `offset` (voxels) so the joint lands where the part should pivot.
 */
export function part(boxes: Box[], offset: number[], at: number[], extra: THREE.MeshStandardMaterialParameters = {}) {
    const joint = new THREE.Group();
    joint.position.set(at[0] * VOX, at[1] * VOX, at[2] * VOX);
    attach(joint, boxes, offset, extra, false);
    return joint;
}

/**
 * Micro-voxels: half-size detail (glints, rivets, antennae, laces) on a part. `boxes` are in
 * half-voxels in the part's own frame doubled (a part box at x = 3 is micro x = 6), and `offset`
 * is the part's offset (voxels), so the detail sits exactly on the macro voxels it decorates.
 * Added to the part's joint, it moves with it.
 */
export function micro(boxes: Box[], offset: number[]) {
    const g = new THREE.Group();
    attach(g, boxes, offset, { roughness: 0.5, metalness: 0.2 }, true);
    return g;
}

/**
 * Fixed geometry (or a set of it) built once by name and marked userData.keep, so cave rebuilds
 * don't dispose it. Include SUB in the name for anything meshed from voxels.
 */
const fixed = new Map<string, THREE.BufferGeometry | THREE.BufferGeometry[]>();
export function cached<T extends THREE.BufferGeometry | THREE.BufferGeometry[]>(name: string, make: () => T): T {
    let v = fixed.get(name) as T | undefined;
    if (!v) {
        v = make();
        for (const g of Array.isArray(v) ? v : [v]) g.userData.keep = true;
        fixed.set(name, v);
    }
    return v;
}
