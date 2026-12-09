/**
 * Models — shared object geometry (voxel boulders, cut gems), and Help's animated objects.
 *
 * Purpose
 *   One source for the shapes the caves use, so How to play's previews look exactly like play.
 *
 * Operations
 *   - boulderGeometries(): BOULDER_VARIANTS lumpy voxel boulders, each a seeded, noise-dented
 *     sphere of 1/8 voxels with lit tops and dark undersides (vertex colours, tinted per cave),
 *     studded with half-size micro-voxels: pebbles, pits, lichen, and crystal glints on one.
 *   - gemGeometries(): two cuts, a brilliant (a faceted lathe) and an octahedron, flat-shaded so
 *     the facets catch the light as they turn.
 *   - glowTexture(): a soft radial dot for the additive halo behind each gem.
 *   - rimGeometry() / stoneGeometry(v) / rivetGeometry(): earth detail view.ts instances: a
 *     broken-soil lip for tunnel faces, micro-voxel stones on dirt, and rivets on steel.
 *   - bombGeometry() / keyGeometry(): the voxel bomb and key.
 *   - propModel(id): a little turntable model for How to play, posed like a Character:
 *       boulder rolls, gem spins and glows, amoeba wobbles, magic wall shimmers, exit flashes,
 *       bomb and key turn, door / slime / growing wall show their tiles, the conveyor runs.
 *   - OBJECTS: Help's text for each (name, tag line, description).
 *
 * See also: render/view.ts (instancing), render/preview.ts; CONTRIBUTING.md "7. Rendering".
 */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { EXIT, GRIT, KEY_GOLD, ROCK } from "../core/colors";
import { hdr, PALETTES } from "../core/palette";
import { rng } from "../core/random";
import type { Character } from "./characters";
import { atDetail, cached, microGeometry, SUB, voxelGeometry, type Box } from "./voxel";
import { caveTiles } from "./paint";

export const BOULDER_VARIANTS = 4;

/** Gem glow strength (bloom picks up anything above 1). */
export const GEM_GLOW = 1.9;

/**
 * Boulders, meshed once and kept (marked userData.keep so cave rebuilds don't dispose them). A cave
 * holds a hundred or more, so they mesh one micro-voxel level below everything else (SUB − 1): their
 * half-voxel specks carry the texture, and the triangle count stays phone-friendly.
 */
export function boulderGeometries() {
    return cached(`boulderGeometries ${SUB}`, () => atDetail(SUB - 1, buildBoulders));
}

function buildBoulders() {
    return Array.from({ length: BOULDER_VARIANTS }, (_, v) => {
        const r = rng(7001 + v * 131);
        // A few random dents and bulges on a sphere of radius ~3.7 voxels.
        const bumps = Array.from({ length: 6 }, () => {
            const a = r() * Math.PI * 2,
                b = Math.acos(2 * r() - 1);
            return [Math.sin(b) * Math.cos(a), Math.cos(b), Math.sin(b) * Math.sin(a), (r() - 0.5) * 1.4];
        });
        const boxes: Box[] = [];
        for (let x = -4; x < 4; x++)
            for (let y = -4; y < 4; y++)
                for (let z = -4; z < 4; z++) {
                    const p = [x + 0.5, y + 0.5, z + 0.5];
                    const d = Math.hypot(p[0], p[1] * 1.08, p[2]);
                    if (!d) continue;
                    let rad = 3.75;
                    for (const [bx, by, bz, k] of bumps)
                        rad += k * Math.max(0, (p[0] * bx + p[1] * by + p[2] * bz) / d) ** 4;
                    if (d > rad) continue;
                    // Lit from above-left, darker below; a speckle so every voxel reads.
                    const lit = 0.72 + 0.22 * ((p[1] - p[0] * 0.4) / 4) + (r() - 0.5) * 0.16;
                    const c = new THREE.Color(ROCK).multiplyScalar(Math.max(0.35, lit));
                    boxes.push([x, y, z, 1, 1, 1, c.getHex()]);
                }
        // Micro-voxels: half-size specks set into the surface: pale pebbles, dark pits, greenish
        // lichen, and on one variant a few glinting crystals. Merged in, so instancing is unchanged.
        const specks: Box[] = [];
        for (let k = 0; k < 46; k++) {
            const a = r() * Math.PI * 2,
                b = Math.acos(2 * r() - 1),
                rad = 7.2; // half-voxels: just proud of the 3.75-voxel surface
            const x = Math.round(Math.sin(b) * Math.cos(a) * rad - 0.5),
                y = Math.round(Math.cos(b) * rad - 0.5),
                z = Math.round(Math.sin(b) * Math.sin(a) * rad - 0.5);
            const kind = r();
            const col =
                v === 3 && kind < 0.12
                    ? 0xc8f8ff
                    : kind < 0.35
                      ? 0xd8d0c0
                      : kind < 0.6
                        ? 0x4a443e
                        : kind < 0.75
                          ? 0x7a8a5a
                          : 0xa49a8a;
            specks.push([x, y, z, 1, 1, 1, col]);
        }
        const fine = microGeometry(specks);
        const merged = mergeGeometries([voxelGeometry(boxes, [0, 0, 0]), fine])!;
        fine.dispose();
        return merged;
    });
}

// ---- Earth detail (view.ts lays these on dirt faces, tunnel edges and steel) ----------------------

/**
 * A broken-soil rim: a sparse row of half-height voxels along the front of a cell's top face.
 * view.rim() turns it to face any side.
 */
export function rimGeometry() {
    const r = rng(5150);
    const boxes: Box[] = [];
    // A thin, broken lip: one voxel at most, on about half the columns, across the front half of
    // the face only, so the tunnel stays open and the digger in it stays easy to see.
    for (let x = 0; x < 8; x++) {
        if (r() < 0.45) continue;
        for (let z = 0; z < 4; z++)
            if (r() < 0.7)
                boxes.push([x, 0, z, 1, 1, 1, new THREE.Color(0xffffff).multiplyScalar(0.7 + r() * 0.3).getHex()]);
    }
    // Half-height voxels: the lip stands an eighth of a voxel row proud, not a whole one.
    return voxelGeometry(boxes, [4, -4, 0]).scale(1, 0.5, 1).translate(0, 0.25, 0);
}

/**
 * Stones set into a dirt cell's front face: a few half-voxel pebbles (1/16 of a cell), some
 * doubled, standing a sixteenth proud of the face (dirt faces sit at z = 0.46).
 */
export function stoneGeometry(v: number) {
    const r = rng(6100 + v * 37);
    const COLS = [ROCK, GRIT, 0x6a625a, 0xd8ccb8, 0x9a7a5a];
    const boxes: Box[] = [];
    for (let k = 0; k < 6; k++) {
        const w = r() < 0.4 ? 2 : 1,
            h = r() < 0.3 ? 2 : 1;
        boxes.push([
            1 + Math.floor(r() * (14 - w)),
            1 + Math.floor(r() * (14 - h)),
            0,
            w,
            h,
            1,
            COLS[Math.floor(r() * COLS.length)],
        ]);
    }
    return microGeometry(boxes, [8, 8, 0]).translate(0, 0, 0.46);
}

/** Four raised rivets near a steel block's corners (steel faces sit at z = 0.5). */
export function rivetGeometry() {
    const boxes: Box[] = [
        [2, 2, 0, 2, 2, 1, 0xffffff],
        [12, 2, 0, 2, 2, 1, 0xffffff],
        [2, 12, 0, 2, 2, 1, 0xffffff],
        [12, 12, 0, 2, 2, 1, 0xffffff],
    ];
    return microGeometry(boxes, [8, 8, 0]).translate(0, 0, 0.5);
}

/** A round black voxel bomb with a brass band and a fuse stub on top (the fuse glow is view.ts's). */
export function bombGeometry() {
    return cached(`bombGeometry ${SUB}`, buildBomb);
}

function buildBomb() {
    const boxes: Box[] = [];
    for (let x = -3; x < 3; x++)
        for (let y = -3; y < 3; y++)
            for (let z = -3; z < 3; z++) {
                const d = Math.hypot(x + 0.5, y + 0.5, z + 0.5);
                if (d > 3.1) continue;
                const shine = x < -1 && y > 0 ? 0x5a5a66 : 0x26262e;
                boxes.push([x, y, z, 1, 1, 1, y === -1 ? 0xb08a3a : shine]);
            }
    boxes.push([-1, 3, -1, 2, 1, 2, 0x8a7a5a], [0, 4, 0, 1, 1, 1, 0xc0a070]);
    return voxelGeometry(boxes, [0, 0.5, 0]);
}

/** A chunky gold voxel key: a ring bow, a shaft and two teeth. */
export function keyGeometry() {
    return cached(`keyGeometry ${SUB}`, buildKey);
}

function buildKey() {
    const gold = KEY_GOLD,
        dark = 0xb08820;
    const boxes: Box[] = [
        [-4, -1, 0, 1, 3, 1, gold],
        [-1, -1, 0, 1, 3, 1, gold],
        [-3, 2, 0, 2, 1, 1, gold],
        [-3, -2, 0, 2, 1, 1, gold],
        [0, 0, 0, 5, 1, 1, gold],
        [3, -2, 0, 1, 2, 1, dark],
        [1, -2, 0, 1, 2, 1, dark],
    ];
    return voxelGeometry(boxes, [0, 0, 0.5]);
}

export function gemGeometries() {
    return cached(`gemGeometries ${SUB}`, buildGems);
}

function buildGems() {
    const brilliant = new THREE.LatheGeometry(
        [
            new THREE.Vector2(0, -0.36),
            new THREE.Vector2(0.3, 0.04),
            new THREE.Vector2(0.21, 0.17),
            new THREE.Vector2(0, 0.17),
        ],
        8
    ).toNonIndexed();
    brilliant.computeVertexNormals();
    const octa = new THREE.OctahedronGeometry(0.26).scale(1, 1.35, 1);
    return [brilliant, octa];
}

export function glowTexture() {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const g = c.getContext("2d")!;
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, "rgba(255,255,255,0.9)");
    grad.addColorStop(0.35, "rgba(255,255,255,0.3)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
}

export type PropId =
    "boulder" | "gem" | "amoeba" | "magic" | "exit" | "bomb" | "key" | "door" | "belt" | "slime" | "grow";

export const OBJECTS: { id: PropId; name: string; meta: string; blurb: string }[] = [
    {
        id: "boulder",
        name: "Boulder",
        meta: "falls and rolls",
        blurb: "Falls when nothing holds it up, and rolls off anything round. One resting on your head is fine; one landing on you is not. Push it sideways into a gap.",
    },
    {
        id: "gem",
        name: "Gem",
        meta: "collect the quota",
        blurb: "Falls and rolls like a boulder, and hurts just as much. Collect the number the top bar asks for; extras score more.",
    },
    {
        id: "exit",
        name: "Exit",
        meta: "the way out",
        blurb: "Looks like the steel border until the quota is met, then it flashes. Walk in: every second left on the clock is paid as points.",
    },
    {
        id: "amoeba",
        name: "Amoeba",
        meta: "from cave 4",
        blurb: "Spreads through dirt and space, slowly, then fast. Box it in and it turns to gems; let it grow too big and it turns to boulders. Creatures explode on touching it.",
    },
    {
        id: "magic",
        name: "Magic wall",
        meta: "from cave 6",
        blurb: "Wakes up when something falls on it. For a while, boulders dropping through come out as gems, and gems as boulders. Then it goes dead for good.",
    },
    {
        id: "bomb",
        name: "Bomb",
        meta: "from cave 8",
        blurb: "Pick one up, press E (or ✹) to arm it, and step away: it's left burning where you stood and blows a 3 × 3 hole after two seconds. Brick, creatures and you included.",
    },
    {
        id: "key",
        name: "Key and door",
        meta: "from cave 11",
        blurb: "Gems locked in a brick vault behind a door. Find the key somewhere in the cave and the door opens for you.",
    },
    {
        id: "belt",
        name: "Conveyor",
        meta: "from cave 13",
        blurb: "Carries any rock resting on it to the end of the line, where it drops off. You can't stand on it.",
    },
    {
        id: "slime",
        name: "Slime",
        meta: "from cave 16",
        blurb: "A shelf that holds rocks, but not for long: now and then one seeps through to the space beneath.",
    },
    {
        id: "grow",
        name: "Growing wall",
        meta: "from cave 19",
        blurb: "Brick that spreads sideways into any open space beside it. Get through the gap before it closes.",
    },
];

/** A Help preview model, centred on the origin's cell like a 1 × 1 character. */
export function propModel(id: PropId): Character {
    const group = new THREE.Group();
    const th = PALETTES[0];
    const holder = new THREE.Group();
    holder.position.y = 0.5;
    group.add(holder);
    group.scale.setScalar(1.6);
    if (id === "boulder") {
        const m = new THREE.Mesh(
            boulderGeometries()[0],
            new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 })
        );
        holder.add(m);
        return { group, pose: (s) => void (m.rotation.z = -s.t * 1.5) };
    }
    if (id === "gem") {
        const mat = new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.2, toneMapped: false });
        const m = new THREE.Mesh(gemGeometries()[0], mat);
        holder.add(m);
        return {
            group,
            pose: (s) => {
                m.rotation.y = s.t * 1.6;
                m.rotation.x = Math.sin(s.t * 1.1) * 0.25;
                const k = 0.85 + 0.15 * Math.sin(s.t * 5);
                mat.color.copy(hdr(th.gem, GEM_GLOW * k));
                mat.emissive.copy(mat.color).multiplyScalar(0.4);
            },
        };
    }
    if (id === "bomb" || id === "key") {
        const m = new THREE.Mesh(
            id === "bomb" ? bombGeometry() : keyGeometry(),
            new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: id === "key" ? 0.6 : 0.2 })
        );
        holder.add(m);
        return { group, pose: (s) => void (m.rotation.y = s.t * 1.4) };
    }
    const tiles = caveTiles(th, 1);
    const cube = new RoundedBoxGeometry(0.96, 0.96, 0.96, 2, 0.05);
    if (id === "door" || id === "slime" || id === "grow" || id === "belt") {
        const mat = new THREE.MeshStandardMaterial({ map: tiles[id], transparent: id === "slime", opacity: 0.9 });
        holder.add(new THREE.Mesh(cube, mat));
        return { group, pose: (s) => void (id === "belt" && (tiles.belt.offset.x = -s.t)) };
    }
    if (id === "amoeba") {
        const m = new THREE.Mesh(
            cube,
            new THREE.MeshStandardMaterial({ map: tiles.amoeba, emissive: th.amoeba, emissiveIntensity: 0.25 })
        );
        holder.add(m);
        return {
            group,
            pose: (s) => m.scale.set(1 + Math.sin(s.t * 3) * 0.06, 1 + Math.sin(s.t * 3 + 2) * 0.06, 1),
        };
    }
    if (id === "magic") {
        const mat = new THREE.MeshStandardMaterial({
            map: tiles.magic,
            emissive: 0xffffff,
            emissiveMap: tiles.magicGlow,
        });
        holder.add(new THREE.Mesh(cube, mat));
        return { group, pose: (s) => (mat.emissiveIntensity = 0.4 + 0.6 * Math.abs(Math.sin(s.t * 3))) };
    }
    const mat = new THREE.MeshStandardMaterial({ map: tiles.steel, emissive: EXIT, emissiveIntensity: 0 });
    holder.add(new THREE.Mesh(cube, mat));
    return { group, pose: (s) => (mat.emissiveIntensity = Math.floor(s.t * 4) % 2 ? 0.9 : 0.1) };
}
