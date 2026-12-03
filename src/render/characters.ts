/**
 * Characters — the digger and the cave creatures, built from voxel cubes and rigged for animation.
 *
 * Purpose
 *   Every character is a small hierarchy of voxel parts (torso, head, legs, wings, tail, …), each
 *   hung from a joint so a pose only has to rotate or move joints. The voxel machinery follows the
 *   sibling mayhem-miner project; the cast is Bedrock Dash's own.
 *
 * Operations
 *   - voxelFaces(boxes): fills a voxel grid from boxes (later boxes paint over earlier ones) and
 *     returns only the faces exposed to air, split into lit and glowing sets. Each voxel gets a
 *     small brightness jitter so the cubes read individually. Pure, no DOM.
 *   - voxelGeometry(boxes): the same as one merged BufferGeometry (boulders, props).
 *   - micro(boxes, offset): half-size voxel detail on a part (lens glints, rivets, laces, buttons,
 *     the pick's worn edge, the lantern cage; creatures' antennae, fangs, stings and shimmer).
 *   - diggerModel(): Cobble, the digger: a hooded aviator cap with glowing goggles, a quilted
 *     teal coat, chunky boots and big mitts, a pickaxe in hand and a lantern swinging from the
 *     pack. Poses: idle (looks about), tap (pick on the shoulder, foot tapping), walk (a waddle),
 *     climb (pick swings overhead), push (a crouched heave, arms trembling, boots driving),
 *     snap (a pick jab); and on every gem, a hop with mitts thrown up and a toothy grin.
 *   - creatureModel(kind, n, colour): the creature for a hunter or gem bug in cave n, from a
 *     roster that grows as you go deeper (CREATURES). Hunters: firefly (cave 2), hornet (11),
 *     scorpion (21), cave spider (31), centipede (41). Gem bugs: butterfly (3), jewel beetle
 *     (13), ladybird (16), luna moth (23), dragonfly (33).
 *   - Character.pose(state): eases joints toward the state's target pose by dt, so poses blend
 *     instead of snapping. Freezes when dt is 0 (paused).
 *
 * Highlights
 *   - One voxel is 1/8 unit. Models stand on the origin and face +x; z runs across the body.
 *   - Each part is at most two meshes (lit + glow), however many voxels it has.
 *
 * See also: render/view.ts (placement, facing); CONTRIBUTING.md "7. Rendering".
 */
import * as THREE from "three";
import { MECHANICS } from "../core/difficulty";

export const VOX = 1 / 8;

/** [x, y, z, w, h, d, colour, glow?] in voxels. glow > 0 makes the voxels emit at that HDR strength. */
export type Box = [number, number, number, number, number, number, number, number?];

export type Mode = "idle" | "tap" | "walk" | "climb" | "push" | "snap";
export interface PoseState {
    /** Seconds since the last frame (0 while paused). */
    dt: number;
    /** Seconds, for idle motion. */
    t: number;
    /** Walk cycle in radians, driven by distance moved so feet match the ground. */
    phase: number;
    mode: Mode;
    /** Seconds since the digger last collected a gem: it hops, cheers and grins. */
    cheer?: number;
}
export interface Character {
    group: THREE.Group;
    pose(s: PoseState): void;
}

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

const key = (x: number, y: number, z: number) => `${x},${y},${z}`;

export function voxelFaces(boxes: Box[]): { solid: FaceSet; glow: FaceSet } {
    const grid = new Map<string, { x: number; y: number; z: number; c: number; g: number }>();
    for (const [x0, y0, z0, w, h, d, c, g = 0] of boxes)
        for (let x = x0; x < x0 + w; x++)
            for (let y = y0; y < y0 + h; y++)
                for (let z = z0; z < z0 + d; z++) grid.set(key(x, y, z), { x, y, z, c, g });
    const solid: FaceSet = { pos: [], nrm: [], col: [] };
    const glow: FaceSet = { pos: [], nrm: [], col: [] };
    const rgb = new THREE.Color();
    for (const { x, y, z, c, g } of grid.values()) {
        const j = 0.9 + 0.16 * hash(x, y, z);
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
    g.scale(VOX, VOX, VOX);
    return g;
}

/** All the boxes' air-facing faces as one geometry (vertex colours), centred on `centre` voxels. */
export function voxelGeometry(boxes: Box[], centre = [0, 0, 0]) {
    const { solid } = voxelFaces(boxes);
    return geometry(solid).translate(-centre[0] * VOX, -centre[1] * VOX, -centre[2] * VOX);
}

/**
 * A voxel part hung from a joint: the joint sits at `at` (voxels, parent space) and the boxes
 * are shifted by `offset` (voxels) so the joint lands where the part should pivot.
 */
function part(boxes: Box[], offset: number[], at: number[], extra: THREE.MeshStandardMaterialParameters = {}) {
    const joint = new THREE.Group();
    joint.position.set(at[0] * VOX, at[1] * VOX, at[2] * VOX);
    const { solid, glow } = voxelFaces(boxes);
    for (const [f, mat] of [
        [solid, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, ...extra })],
        [glow, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false })],
    ] as const) {
        if (!f.pos.length) continue;
        const m = new THREE.Mesh(geometry(f), mat);
        m.position.set(offset[0] * VOX, offset[1] * VOX, offset[2] * VOX);
        joint.add(m);
    }
    return joint;
}

/**
 * Micro-voxels: half-size detail (glints, rivets, antennae, laces) on a part. `boxes` are in
 * half-voxels in the part's own frame doubled (a part box at x = 3 is micro x = 6), and `offset`
 * is the part's offset (voxels), so the detail sits exactly on the macro voxels it decorates.
 * Added to the part's joint, it moves with it.
 */
function micro(boxes: Box[], offset: number[]) {
    const g = new THREE.Group();
    const { solid, glow } = voxelFaces(boxes);
    for (const [f, mat] of [
        [solid, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.2 })],
        [glow, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false })],
    ] as const) {
        if (!f.pos.length) continue;
        const m = new THREE.Mesh(geometry(f).scale(0.5, 0.5, 0.5), mat);
        m.position.set(offset[0] * VOX, offset[1] * VOX, offset[2] * VOX);
        g.add(m);
    }
    return g;
}

/** Ease rotation / position channels toward a target; k is the frame's blend (0 = frozen, 1 = snap). */
const to = (v: THREE.Vector3 | THREE.Euler, axis: "x" | "y" | "z", target: number, k: number) =>
    (v[axis] += (target - v[axis]) * k);
/** Frame blend toward a target at `rate` per second (a negative dt counts as no time). */
const blend = (dt: number, rate: number) => 1 - Math.exp(-Math.max(0, dt) * rate);
const shade = (c: number, k: number) => new THREE.Color(c).multiplyScalar(k).getHex();

// ---- Cobble, the digger ------------------------------------------------------------------------------

/**
 * Cobble's colours. The look is deliberately unlike the sibling projects' overalled heroes: a
 * hooded aviator cap with ear flaps, big round goggles, a quilted teal coat, chunky boots, big
 * mitts, a pickaxe in hand and a lantern swinging from the pack, on a sturdy but slim build.
 */
export const DIGGER = {
    coat: 0x2a8a84,
    quilt: 0x1e6662,
    hood: 0x7a4a26,
    brass: 0xd0a040,
    lens: 0x7af0ff,
    skin: 0xf0b088,
    nose: 0xe07a5a,
    scarf: 0xf0b030,
    boots: 0x3a2618,
    mitts: 0xb85a2a,
    steel: 0xa8b0bc,
    haft: 0x8a5a2a,
    lantern: 0xffc860,
};

/** Seconds of a gem pickup's hop, cheer (mitts up) and grin. */
const HOP = 0.4,
    CHEER = 0.6,
    GRIN = 1.3;

export function diggerModel(): Character {
    const { coat, quilt, hood, brass, lens, skin, nose, scarf, boots, mitts, steel, haft, lantern } = DIGGER;
    const root = new THREE.Group();
    // Legs: trousers over a chunky boot, long enough that Cobble is sturdy rather than squat.
    const legBoxes: Box[] = [
        [0, 0, 0, 3, 2, 2, boots],
        [0, 1, 0, 3, 1, 2, shade(boots, 1.5)],
        [0, 2, 0, 2, 3, 2, quilt],
    ];
    const legs = [-1.1, 1.1].map((z) => {
        const l = part(legBoxes, [-1, -5, -1], [0, 5, z]);
        // Micro: pale laces across the boot's front, and a welt along the sole.
        l.add(
            micro(
                [
                    [6, 2, 1, 1, 1, 2, 0xf0e0c0],
                    [5, 3, 1, 1, 1, 2, 0xf0e0c0],
                    [-2, 0, 0, 8, 1, 4, 0x1a120a],
                ],
                [-1, -5, -1]
            )
        );
        return l;
    });
    // A quilted coat with a belt, a pocket and a pack on the back.
    const torso = part(
        [
            [0, 0, 0, 5, 5, 4, coat],
            [0, 1, 0, 5, 1, 4, quilt],
            [0, 3, 0, 5, 1, 4, quilt],
            [0, 0, 0, 5, 1, 4, 0x4a2e18],
            [5, 0, 1, 1, 1, 2, brass],
            [5, 2, 0, 1, 2, 1, quilt],
            [-2, 1, 0, 2, 4, 4, 0x8a6a40],
            [-2, 4, 0, 2, 1, 4, 0x6a4e2c],
        ],
        [-2.5, 0, -2],
        [0, 5, 0]
    );
    // The head: face, round nose, a hood with ear flaps, and the goggles.
    const head = part(
        [
            [0, 0, 0, 5, 6, 5, skin],
            [5, 1, 2, 1, 1, 1, nose],
            [5, 2, 2, 1, 1, 1, shade(nose, 1.15)],
            // Hood over the top and back, ear flaps hanging down the sides.
            [-1, 3, -1, 6, 4, 7, hood],
            [-1, 0, -1, 3, 4, 7, hood],
            [2, -1, -1, 2, 4, 1, hood],
            [2, -1, 5, 2, 4, 1, hood],
            [1, 7, 1, 3, 1, 3, shade(hood, 1.2)],
            // Goggles: a brass strap round the hood, two rims and glowing lenses.
            [-1, 4, -1, 6, 1, 7, brass],
            [5, 3, 0, 1, 3, 2, brass],
            [5, 3, 3, 1, 3, 2, brass],
            [6, 4, 0, 1, 1, 2, lens, 1.8],
            [6, 4, 3, 1, 1, 2, lens, 1.8],
            // Scarf at the neck.
            [0, -1, -1, 5, 1, 7, scarf],
        ],
        [-2.5, 0, -2.5],
        [0.5, 5, 0],
        { metalness: 0.05 }
    );
    // Mouth: a small straight one, swapped for a toothy grin when a gem is collected.
    const mouth = part([[5, 0, 2, 1, 1, 1, 0x5a2a1a]], [-2.5, 0, -2.5], [0, 0, 0]);
    const grin = part(
        [
            [5, 0, 1, 1, 1, 3, 0xfff8f0],
            [5, 1, 0, 1, 1, 1, 0x5a2a1a],
            [5, 1, 4, 1, 1, 1, 0x5a2a1a],
            [5, -1, 1, 1, 1, 3, 0x7a2a2a],
        ],
        [-2.5, 0, -2.5],
        [0, 0, 0]
    );
    grin.visible = false;
    const tail = part(
        [
            [-3, 0, 0, 3, 1, 1, scarf],
            [-5, -1, 0, 2, 1, 1, shade(scarf, 0.85)],
        ],
        [0, 0, -0.5],
        [-3, -1, 2]
    );
    head.add(
        tail,
        mouth,
        grin,
        // Micro: a bright glint on each goggle lens, and rivets on the brass strap.
        micro(
            [
                [14, 9, 0, 1, 1, 1, 0xffffff, 2.6],
                [14, 9, 6, 1, 1, 1, 0xffffff, 2.6],
                [2, 9, -3, 1, 1, 1, 0xf0d080],
                [6, 9, -3, 1, 1, 1, 0xf0d080],
                [2, 9, 14, 1, 1, 1, 0xf0d080],
                [6, 9, 14, 1, 1, 1, 0xf0d080],
            ],
            [-2.5, 0, -2.5]
        )
    );
    // Arms ending in big mitts. The near arm carries the pickaxe.
    const armBoxes: Box[] = [
        [0, 1, 0, 2, 3, 1, coat],
        [0, -1, -0.5, 2, 2, 2, mitts],
    ];
    const arms = [-2.8, 2.8].map((z) => part(armBoxes, [-1, -4, -0.5], [0.5, 4.5, z]));
    const pick = part(
        [
            [0, -1, 0, 1, 9, 1, haft],
            [-3, 7, 0, 7, 1, 1, steel],
            [-4, 6, 0, 1, 1, 1, shade(steel, 0.8)],
            [4, 6, 0, 1, 1, 1, shade(steel, 0.8)],
            [0, 7, 0, 1, 1, 1, shade(steel, 1.3)],
        ],
        [-0.5, 0, -0.5],
        [0, -3, 0.5],
        { metalness: 0.6, roughness: 0.4 }
    );
    // Micro: a bright, freshly worn edge along the top of the pick head.
    pick.add(micro([[-6, 16, 0, 14, 1, 2, 0xe8eef8]], [-0.5, 0, -0.5]));
    arms[1].add(pick);
    // A lantern hanging off the pack, swinging as Cobble moves.
    const lamp = part(
        [
            [0, -3, 0, 2, 3, 2, 0x3a3a40],
            [0, -2, 0, 2, 1, 2, lantern, 2.6],
            [0.5, 0, 0.5, 1, 1, 1, 0x3a3a40],
        ],
        [-1, 0, -1],
        [-5, 4, 0]
    );
    // Micro: brass coat buttons down the front, and the lantern's cage bars over its glow.
    torso.add(
        micro(
            [
                [10, 5, 4, 1, 1, 1, brass],
                [10, 8, 4, 1, 1, 1, brass],
            ],
            [-2.5, 0, -2]
        )
    );
    lamp.add(
        micro(
            [
                [4, -4, 1, 1, 3, 1, 0x2a2a30],
                [4, -4, 3, 1, 3, 1, 0x2a2a30],
            ],
            [-1, 0, -1]
        )
    );
    torso.add(head, ...arms, lamp);
    root.add(torso, ...legs);
    const group = new THREE.Group();
    group.add(root);

    const pose = (s: PoseState) => {
        const k = blend(s.dt, 18);
        let l0 = 0,
            l1 = 0,
            a0 = 0.1,
            a1 = 0.3,
            p = -0.2,
            lean = 0,
            roll = 0,
            bob = 0,
            look = 0,
            tilt = 0,
            swing = Math.sin(s.t * 2) * 0.1,
            flap = Math.sin(s.t * 9) * 0.15;
        if (s.mode === "walk") {
            // A short-legged waddle: the body rocks side to side over each step.
            const w = Math.sin(s.phase);
            l0 = w * 0.7;
            l1 = -w * 0.7;
            a0 = -w * 0.6;
            a1 = 0.4 + w * 0.3;
            roll = w * 0.12;
            lean = -0.12;
            bob = Math.abs(Math.cos(s.phase)) * 0.7;
            swing = -w * 0.5;
            flap = 0.5 + Math.sin(s.t * 16) * 0.25;
        } else if (s.mode === "climb") {
            // Hacking through dirt above or below: the pick swings over the head.
            const w = Math.sin(s.phase * 1.5);
            a1 = 2.4 + w * 0.9;
            p = 0.2;
            a0 = 1.2 - w * 0.4;
            l0 = w * 0.4;
            l1 = -w * 0.4;
            tilt = 0.2;
            swing = w * 0.4;
        } else if (s.mode === "push") {
            // A heave: crouched and bent into the rock, mitts planted, arms trembling, boots
            // driving back in slow, effortful strides, head down; each shove nods the body.
            const stride = s.t * 6.5;
            const w = Math.sin(stride);
            const shove = Math.max(0, Math.sin(stride * 2));
            const tremble = Math.sin(s.t * 47) * 0.04;
            a0 = 1.5 + tremble;
            a1 = 1.45 - tremble;
            p = 0.1; // pick laid back along the arm, out of the way
            l0 = -0.45 + w * 0.45;
            l1 = -0.45 - w * 0.45;
            lean = -0.38 - shove * 0.07;
            bob = -0.7 + shove * 0.25;
            tilt = -0.18 + shove * 0.1;
            swing = 0.6 + w * 0.25;
            flap = 0.3 + Math.sin(s.t * 20) * 0.3;
        } else if (s.mode === "snap") {
            // A quick jab with the pick.
            a1 = 1.7;
            p = -1.2;
            lean = -0.2;
        } else if (s.mode === "tap") {
            // Kept waiting: pick on the shoulder, a foot tapping, looking out at you.
            l0 = Math.max(0, Math.sin(s.t * 14)) * -0.5;
            a1 = 2.6;
            p = 0.9;
            look = 0.9;
        } else {
            const b = Math.sin(s.t * 2.4);
            bob = b * 0.2;
            a0 += b * 0.06;
            look = Math.sin(s.t * 0.6) * 0.45;
            tilt = Math.sin(s.t * 0.9) * 0.08;
        }
        // A gem! A little hop with both mitts thrown up (not mid-heave), and a grin that lingers.
        const cheer = s.cheer ?? Infinity;
        const hop = cheer < HOP ? Math.sin((cheer / HOP) * Math.PI) : 0;
        if (cheer < CHEER && s.mode !== "push") {
            a0 = 2.7;
            a1 = 2.5;
            p = Math.PI - 0.3; // the pick held aloft, clear of the grin
            l0 = hop * 0.5;
            l1 = -hop * 0.3;
            look = 0.7;
            tilt = 0.15;
        }
        grin.visible = cheer < GRIN;
        mouth.visible = !grin.visible;
        root.position.y = hop * 5 * VOX;
        to(legs[0].rotation, "z", l0, k);
        to(legs[1].rotation, "z", l1, k);
        to(arms[0].rotation, "z", a0, k);
        to(arms[1].rotation, "z", a1, k);
        to(pick.rotation, "z", p, k);
        to(torso.rotation, "z", lean, k);
        to(torso.rotation, "x", roll, k);
        to(torso.position, "y", (5 + bob) * VOX, k);
        to(head.rotation, "y", look, blend(s.dt, 4));
        to(head.rotation, "z", tilt, k);
        to(tail.rotation, "z", flap, k);
        to(lamp.rotation, "z", swing, blend(s.dt, 6));
    };
    return { group, pose };
}

// ---- Hunters: explode into nothing --------------------------------------------------------------------

function wingPair(boxes: (side: number) => Box[], at: (side: number) => number[]) {
    return [-1, 1].map((side) => part(boxes(side), [0, 0, 0], at(side), { transparent: true, opacity: 0.8 }));
}

function firefly(c: number): Character {
    const dk = shade(c, 0.45);
    const body = part(
        [
            [0, 0, 0, 4, 3, 4, dk],
            [1, 3, 1, 2, 1, 2, shade(c, 0.8)],
            [4, 0, 1, 2, 2, 2, shade(c, 0.6)],
            [5, 1, 1, 1, 1, 1, 0xffffff, 1.6],
            [5, 1, 2, 1, 1, 1, 0xffffff, 1.6],
            // The lantern: a glowing tail.
            [-3, 0, 0, 3, 3, 4, 0xf0ff6a, 2.6],
            [-4, 1, 1, 1, 1, 2, 0xf0ff6a, 2.2],
        ],
        [-1, 0, -2],
        [0, 3, 0],
        { roughness: 0.5 }
    );
    const wings = wingPair(
        (side) => [[-2, 0, side > 0 ? 0 : -4, 4, 1, 4, 0xd8f0ff]],
        (side) => [0, 6.5, side * 1]
    );
    // Micro: feelers with glowing tips.
    body.add(
        micro(
            [
                [10, 4, 2, 1, 3, 1, 0x2a2a20],
                [10, 4, 5, 1, 3, 1, 0x2a2a20],
                [11, 7, 2, 1, 1, 1, 0xf0ff6a, 2.2],
                [11, 7, 5, 1, 1, 1, 0xf0ff6a, 2.2],
            ],
            [-1, 0, -2]
        )
    );
    const group = new THREE.Group();
    group.add(body, ...wings);
    return {
        group,
        pose: (s) => {
            const f = 0.4 + Math.sin(s.t * 30) * 0.6;
            wings[0].rotation.x = -f;
            wings[1].rotation.x = f;
            const y = 3 + Math.sin(s.t * 5) * 0.8;
            body.position.y = y * VOX;
            for (const w of wings) w.position.y = (y + 3.5) * VOX;
            body.rotation.z = Math.sin(s.t * 3) * 0.1;
        },
    };
}

function hornet(c: number): Character {
    const black = 0x1a1410;
    const body = part(
        [
            // Striped abdomen.
            [-4, 0, 0, 1, 3, 3, c],
            [-3, 0, 0, 1, 3, 3, black],
            [-2, 0, 0, 1, 3, 3, c],
            [-1, 0, 0, 1, 3, 3, black],
            [-5, 1, 1, 1, 1, 1, black],
            [-6, 1, 1, 1, 1, 1, 0xffffff],
            // Thorax and head.
            [0, 0, 0, 2, 3, 3, shade(c, 0.6)],
            [2, 0, 0, 2, 3, 3, c],
            [3, 1, 0, 1, 1, 1, 0xff3030, 2.4],
            [3, 1, 2, 1, 1, 1, 0xff3030, 2.4],
            [4, 0, 1, 1, 1, 1, black],
            [3, 3, 0, 1, 1, 1, black],
            [3, 3, 2, 1, 1, 1, black],
        ],
        [0, 0, -1.5],
        [0, 3, 0],
        { roughness: 0.35 }
    );
    const wings = wingPair(
        (side) => [
            [-3, 0, side > 0 ? 0 : -3, 4, 1, 3, 0xe0f0ff],
            [-2, 0, side > 0 ? 3 : -4, 2, 1, 1, 0xe0f0ff],
        ],
        (side) => [0.5, 6, side * 1.5]
    );
    const legs = [-1, 1].map((side) =>
        part(
            [
                [0, -2, 0, 1, 2, 1, black],
                [2, -2, 0, 1, 2, 1, black],
            ],
            [-0.5, 0, -0.5],
            [0, 3, side * 1.2]
        )
    );
    // Micro: longer feelers, and a hot tip on the sting.
    body.add(
        micro(
            [
                [7, 8, 0, 1, 2, 1, 0x1a1410],
                [8, 10, 0, 1, 1, 1, 0x1a1410],
                [7, 8, 5, 1, 2, 1, 0x1a1410],
                [8, 10, 5, 1, 1, 1, 0x1a1410],
                [-13, 2, 2, 1, 1, 1, 0xff6a3a, 2.5],
            ],
            [0, 0, -1.5]
        )
    );
    const group = new THREE.Group();
    group.add(body, ...wings, ...legs);
    return {
        group,
        pose: (s) => {
            const f = Math.sin(s.t * 40) * 0.7;
            wings[0].rotation.x = -f;
            wings[1].rotation.x = f;
            const y = 3 + Math.sin(s.t * 7) * 0.6;
            body.position.y = y * VOX;
            for (const w of wings) w.position.y = (y + 3) * VOX;
            for (const l of legs) l.position.y = y * VOX;
            body.rotation.z = -0.1 + Math.sin(s.t * 4) * 0.08;
        },
    };
}

function scorpion(c: number): Character {
    const dk = shade(c, 0.6);
    const body = part(
        [
            [-2, 0, 0, 6, 2, 5, c],
            [-1, 2, 1, 4, 1, 3, shade(c, 1.2)],
            [4, 0, 1, 1, 2, 3, dk],
            [4, 2, 1, 1, 1, 1, 0xff4a2a, 2.2],
            [4, 2, 3, 1, 1, 1, 0xff4a2a, 2.2],
        ],
        [0, 0, -2.5],
        [0, 1, 0],
        { roughness: 0.4, metalness: 0.2 }
    );
    // Tail: three segments arching over the back, the last with a glowing sting.
    const segs: THREE.Group[] = [];
    let parent: THREE.Object3D = body;
    for (let i = 0; i < 4; i++) {
        const last = i === 3;
        const seg = part(
            last
                ? [
                      [-1, 0, 0, 2, 2, 2, dk],
                      [0, -1, 0.5, 1, 1, 1, 0xff6a3a, 2.8],
                  ]
                : [[-2, 0, 0, 2, 2, 2, i % 2 ? dk : c]],
            [0, 0, -1],
            i === 0 ? [-2, 1, 0] : [-2, 0, 0],
            { roughness: 0.4 }
        );
        parent.add(seg);
        segs.push(seg);
        parent = seg;
    }
    const claws = [-1, 1].map((side) =>
        part(
            [
                [0, 0, 0, 3, 1, 1, dk],
                [3, 0, side > 0 ? 0 : -1, 2, 2, 2, c],
            ],
            [0, 0, -0.5],
            [4, 1, side * 2.5]
        )
    );
    const legs = [-1, 0, 1, 2].flatMap((x) =>
        [-1, 1].map((side) => {
            const l = part([[0, -1, side > 0 ? 0 : -2, 1, 1, 2, dk]], [-0.5, 0, 0], [x, 1, side * 2.5]);
            l.userData.k = x + (side > 0 ? 0.5 : 0);
            return l;
        })
    );
    body.add(...claws);
    // Micro: glints on the armoured back.
    body.add(
        micro(
            [
                [0, 6, 2, 1, 1, 1, shade(c, 1.6)],
                [3, 6, 6, 1, 1, 1, shade(c, 1.6)],
                [6, 6, 3, 1, 1, 1, shade(c, 1.6)],
            ],
            [0, 0, -2.5]
        )
    );
    const group = new THREE.Group();
    group.add(body, ...legs);
    return {
        group,
        pose: (s) => {
            const sway = Math.sin(s.t * 3);
            segs.forEach((g, i) => (g.rotation.z = -(i === 0 ? 1.1 : 0.75) + sway * 0.08 * (i + 1)));
            claws[0].rotation.y = Math.sin(s.t * 6) * 0.3;
            claws[1].rotation.y = -Math.sin(s.t * 6) * 0.3;
            for (const l of legs) l.rotation.z = Math.sin(s.phase * 2 + l.userData.k * 2) * 0.4;
            body.position.y = (1 + Math.abs(Math.sin(s.phase * 2)) * 0.3) * VOX;
        },
    };
}

// ---- Gem bugs: explode into gems ----------------------------------------------------------------------

function butterfly(c: number): Character {
    const hi = shade(c, 1.4),
        dk = shade(c, 0.5),
        body = 0x2a1a30;
    const torso = part(
        [
            [-3, 0, 0, 6, 1, 1, body],
            [3, 0, 0, 1, 1, 1, shade(body, 1.4)],
            [3, 1, 0, 1, 2, 1, body],
        ],
        [0, 0, -0.5],
        [0, 4, 0]
    );
    const wing = (side: number): Box[] => {
        const z = (a: number, w: number) => (side > 0 ? a : -a - w);
        return [
            [-1, 0, z(0, 4), 5, 1, 4, c],
            [0, 0, z(4, 2), 4, 1, 2, c],
            [-4, 0, z(0, 3), 3, 1, 3, dk],
            [1, 0, z(2, 2), 2, 1, 2, hi, 1.3],
            [-3, 0, z(1, 1), 1, 1, 1, 0xffffff, 1.2],
        ];
    };
    const wings = [-1, 1].map((side) => part(wing(side), [0, 0, 0], [0, 4.5, side * 0.5]));
    // Micro: club-tipped antennae.
    torso.add(
        micro(
            [
                [7, 6, 0, 1, 3, 1, 0x2a1a30],
                [8, 9, 0, 2, 1, 1, 0x2a1a30],
                [7, 6, 1, 1, 3, 1, 0x2a1a30],
                [8, 9, 1, 2, 1, 1, 0x2a1a30],
            ],
            [0, 0, -0.5]
        )
    );
    const group = new THREE.Group();
    group.add(torso, ...wings);
    return {
        group,
        pose: (s) => {
            const f = 0.6 + Math.sin(s.t * 9) * 0.8;
            wings[0].rotation.x = -f;
            wings[1].rotation.x = f;
            const y = 4 + Math.sin(s.t * 4.5) * 1.1;
            torso.position.y = y * VOX;
            for (const w of wings) w.position.y = (y + 0.5) * VOX;
        },
    };
}

function jewelBeetle(c: number): Character {
    const hi = shade(c, 1.45),
        dk = shade(c, 0.45),
        leg = 0x1a1a20;
    const shell = part(
        [
            [-3, 0, 0, 7, 2, 6, c],
            [-2, 2, 1, 5, 1, 4, hi],
            [0, 0, 0, 1, 3, 6, dk],
            [4, 0, 1, 2, 2, 4, dk],
            [5, 1, 1, 1, 1, 1, 0xfff0a0, 2],
            [5, 1, 4, 1, 1, 1, 0xfff0a0, 2],
            [-1, 3, 2, 2, 1, 2, 0xffffff, 1.4],
        ],
        [0, 0, -3],
        [0, 2, 0],
        { roughness: 0.15, metalness: 0.75 }
    );
    const legs = [-2, 0, 2].flatMap((x, i) =>
        [-1, 1].map((side) => {
            const l = part(
                [
                    [0, 1, side > 0 ? 0 : -2, 1, 1, 2, leg],
                    [0, 0, side > 0 ? 2 : -3, 1, 2, 1, leg],
                ],
                [-0.5, -2, 0],
                [x, 2, side * 3]
            );
            l.userData.gait = (i + (side > 0 ? 1 : 0)) % 2;
            return l;
        })
    );
    // Micro: bright specks of shimmer on the polished shell.
    shell.add(
        micro(
            [
                [-2, 6, 3, 1, 1, 1, 0xffffff, 1.5],
                [2, 6, 7, 1, 1, 1, 0xffffff, 1.3],
                [4, 6, 4, 1, 1, 1, shade(c, 1.9)],
                [6, 6, 8, 1, 1, 1, shade(c, 1.9)],
                [0, 6, 9, 1, 1, 1, shade(c, 1.9)],
            ],
            [0, 0, -3]
        )
    );
    const group = new THREE.Group();
    group.add(shell, ...legs);
    return {
        group,
        pose: (s) => {
            for (const l of legs) l.rotation.z = Math.sin(s.phase * 2 + l.userData.gait * Math.PI) * 0.5;
            shell.position.y = (2 + Math.abs(Math.sin(s.phase * 2)) * 0.4) * VOX;
            shell.rotation.x = Math.sin(s.t * 2) * 0.05;
        },
    };
}

function lunaMoth(c: number): Character {
    const pale = shade(c, 1.3),
        dk = shade(c, 0.6);
    const torso = part(
        [
            [-3, 0, 0, 6, 2, 2, 0xf0f0e0],
            [3, 1, 0, 1, 2, 1, 0xd0a060],
            [3, 1, 1, 1, 2, 1, 0xd0a060],
            [2, 0, 0, 1, 1, 1, 0x302020],
            [2, 0, 1, 1, 1, 1, 0x302020],
        ],
        [0, 0, -1],
        [0, 4, 0]
    );
    const wing = (side: number): Box[] => {
        const z = (a: number, w: number) => (side > 0 ? a : -a - w);
        return [
            [-2, 0, z(0, 4), 5, 1, 4, pale],
            [-4, 0, z(1, 2), 2, 1, 2, pale],
            // Long trailing tails.
            [-7, 0, z(2, 1), 3, 1, 1, dk],
            [-8, 0, z(3, 1), 1, 1, 1, dk],
            // Glowing eye spots.
            [0, 0, z(2, 1), 1, 1, 1, 0xffd060, 2.2],
            [3, 0, z(3, 1), 1, 1, 1, dk],
        ];
    };
    const wings = [-1, 1].map((side) => part(wing(side), [0, 0, 0], [0, 5, side]));
    // Micro: feathery antennae.
    torso.add(
        micro(
            [
                [7, 6, 0, 1, 3, 1, 0xd0a060],
                [8, 7, 0, 1, 1, 1, 0xd0a060],
                [7, 6, 3, 1, 3, 1, 0xd0a060],
                [8, 7, 3, 1, 1, 1, 0xd0a060],
            ],
            [0, 0, -1]
        )
    );
    const group = new THREE.Group();
    group.add(torso, ...wings);
    return {
        group,
        pose: (s) => {
            const f = 0.7 + Math.sin(s.t * 6) * 0.65;
            wings[0].rotation.x = -f;
            wings[1].rotation.x = f;
            const y = 4 + Math.sin(s.t * 3) * 1.2;
            torso.position.y = y * VOX;
            for (const w of wings) w.position.y = (y + 1) * VOX;
        },
    };
}

// ---- Deeper newcomers --------------------------------------------------------------------------------

function caveSpider(c: number): Character {
    const dk = shade(c, 0.45);
    const body = part(
        [
            // Abdomen with a pale marking, then the head with a cluster of glowing eyes.
            [-4, 0, 0, 4, 4, 5, c],
            [-3, 4, 1, 2, 1, 3, shade(c, 1.2)],
            [-3, 2, 2, 2, 2, 1, 0xf0e0c0],
            [0, 0, 1, 3, 3, 3, dk],
            [3, 1, 1, 1, 1, 1, 0x9aff6a, 2.6],
            [3, 1, 3, 1, 1, 1, 0x9aff6a, 2.6],
            [3, 2, 2, 1, 1, 1, 0x9aff6a, 2.2],
            [3, 0, 1, 1, 1, 1, dk],
            [3, 0, 3, 1, 1, 1, dk],
        ],
        [0, 0, -2.5],
        [0, 2, 0],
        { roughness: 0.55 }
    );
    // Eight jointed legs: up from the body, then down to the ground.
    const legs = [-1.5, -0.5, 0.5, 1.5].flatMap((x, i) =>
        [-1, 1].map((side) => {
            const l = part(
                side > 0
                    ? [
                          [0, 0, 0, 1, 2, 2, dk],
                          [0, -2, 2, 1, 3, 1, dk],
                      ]
                    : [
                          [0, 0, -2, 1, 2, 2, dk],
                          [0, -2, -3, 1, 3, 1, dk],
                      ],
                [-0.5, 0, 0],
                [x * 1.4, 3, side * 2]
            );
            l.userData.k = i * 1.3 + (side > 0 ? 0.6 : 0);
            l.userData.side = side;
            return l;
        })
    );
    // Micro: pale fangs, and a glint on the eyes.
    body.add(
        micro(
            [
                [6, -1, 3, 1, 2, 1, 0xe0d8c0],
                [6, -1, 5, 1, 2, 1, 0xe0d8c0],
                [7, 3, 2, 1, 1, 1, 0xffffff, 2],
                [7, 3, 6, 1, 1, 1, 0xffffff, 2],
            ],
            [0, 0, -2.5]
        )
    );
    const group = new THREE.Group();
    group.add(body, ...legs);
    return {
        group,
        pose: (s) => {
            for (const l of legs) {
                l.rotation.x = l.userData.side * -0.25;
                l.rotation.z = Math.sin(s.phase * 2.2 + l.userData.k) * 0.45;
            }
            body.position.y = (2 + Math.abs(Math.sin(s.phase * 2.2)) * 0.3) * VOX;
            body.rotation.z = Math.sin(s.t * 1.7) * 0.06;
        },
    };
}

function centipede(c: number): Character {
    const dk = shade(c, 0.5),
        leg = shade(c, 0.35);
    // A chain of armoured segments, each with a pair of legs, rippling as it goes (about a cell long).
    const SEGS = 4;
    const segs = Array.from({ length: SEGS }, (_, i) => {
        const seg = part(
            [
                [0, 0, 0, 2, 2, 4, i % 2 ? c : shade(c, 1.15)],
                [0, 2, 1, 2, 1, 2, dk],
                [0, -1, -1, 1, 1, 1, leg],
                [0, -1, 4, 1, 1, 1, leg],
            ],
            [-1, 0, -2],
            [2 - i * 2, 0.5, 0],
            { roughness: 0.4, metalness: 0.2 }
        );
        return seg;
    });
    const head = part(
        [
            [0, 0, 0, 3, 3, 4, shade(c, 1.3)],
            [3, 1, 0, 1, 1, 1, 0xffd04a, 2.4],
            [3, 1, 3, 1, 1, 1, 0xffd04a, 2.4],
            [3, 0, 1, 1, 1, 2, dk],
            [2, 3, 0, 1, 2, 1, dk],
            [2, 3, 3, 1, 2, 1, dk],
            [3, 4, -1, 1, 1, 1, dk],
            [3, 4, 4, 1, 1, 1, dk],
        ],
        [-1.5, 0, -2],
        [4, 0.5, 0],
        { roughness: 0.4 }
    );
    // Micro: long feelers off the head.
    head.add(
        micro(
            [
                [7, 10, -2, 1, 2, 1, shade(c, 0.5)],
                [8, 12, -3, 1, 1, 1, shade(c, 0.5)],
                [7, 10, 8, 1, 2, 1, shade(c, 0.5)],
                [8, 12, 9, 1, 1, 1, shade(c, 0.5)],
            ],
            [-1.5, 0, -2]
        )
    );
    const group = new THREE.Group();
    group.add(...segs, head);
    return {
        group,
        pose: (s) => {
            segs.forEach((g, i) => {
                const w = Math.sin(s.phase * 2 - i * 0.9);
                g.position.y = (0.5 + Math.max(0, w) * 0.7) * VOX;
                g.position.z = w * 0.6 * VOX;
            });
            head.position.y = (0.5 + Math.max(0, Math.sin(s.phase * 2 + 0.9)) * 0.6) * VOX;
            head.rotation.y = Math.sin(s.t * 3) * 0.2;
        },
    };
}

function ladybird(c: number): Character {
    const black = 0x141010;
    // A red dome with black spots; the wing cases flick open now and then for a buzz.
    const spot = (x: number, z: number): Box => [x, 3, z, 1, 1, 1, black];
    const cases = [-1, 1].map((side) =>
        part(
            [
                [-3, 0, side > 0 ? 0 : -3, 6, 3, 3, c],
                [-2, 3, side > 0 ? 0 : -2, 4, 1, 2, shade(c, 1.2)],
                spot(-1, side > 0 ? 1 : -2),
                spot(1, side > 0 ? 0 : -1),
                [-2, 2, side > 0 ? 2 : -3, 1, 1, 1, black],
            ],
            [0, 0, 0],
            [0, 1, 0],
            { roughness: 0.25 }
        )
    );
    const body = part(
        [
            [-3, 0, -2, 6, 1, 4, black],
            [3, 0, -2, 2, 2, 4, black],
            [3, 2, -2, 2, 1, 4, 0xf0f0e8],
            [5, 1, -1, 1, 1, 1, 0xffffff, 1.8],
            [5, 1, 0, 1, 1, 1, 0xffffff, 1.8],
        ],
        [0, 0, 0],
        [0, 1, 0]
    );
    const wings = [-1, 1].map((side) =>
        part([[-4, 0, side > 0 ? 0 : -3, 5, 1, 3, 0xd8e0f0]], [0, 0, 0], [0, 3.5, 0], {
            transparent: true,
            opacity: 0.7,
        })
    );
    // Micro: little feelers in front of the head.
    body.add(
        micro(
            [
                [10, 4, -2, 2, 1, 1, black],
                [10, 4, 1, 2, 1, 1, black],
            ],
            [0, 0, 0]
        )
    );
    const group = new THREE.Group();
    group.add(body, ...cases, ...wings);
    return {
        group,
        pose: (s) => {
            // Every few seconds: cases lift, wings blur, a little hover; otherwise it scuttles.
            const cyc = s.t % 3.2;
            const open = cyc < 0.8 ? Math.sin((cyc / 0.8) * Math.PI) : 0;
            cases[0].rotation.x = -open * 0.9;
            cases[1].rotation.x = open * 0.9;
            for (const [i, w] of wings.entries()) {
                w.visible = open > 0.1;
                w.rotation.x = (i ? 1 : -1) * (0.3 + Math.sin(s.t * 45) * 0.5);
            }
            const y = 1 + open * 2 + Math.abs(Math.sin(s.phase * 2.5)) * 0.25;
            for (const p of [body, ...cases]) p.position.y = y * VOX;
            for (const w of wings) w.position.y = (y + 2.5) * VOX;
        },
    };
}

function dragonfly(c: number): Character {
    const hi = shade(c, 1.35),
        dk = shade(c, 0.5);
    // A long, thin, segmented body with huge glowing eyes and two pairs of glassy wings.
    const body = part(
        [
            [-7, 0, 0, 6, 1, 1, c],
            [-7, 0, 0, 1, 1, 1, dk],
            [-5, 0, 0, 1, 1, 1, dk],
            [-3, 0, 0, 1, 1, 1, dk],
            [-1, 0, -1, 3, 2, 3, hi],
            [2, 0, -1, 2, 2, 3, 0x7affe0, 2.2],
        ],
        [0, 0, -0.5],
        [0, 4, 0],
        { roughness: 0.3, metalness: 0.4 }
    );
    const wing = (side: number, x: number): THREE.Group =>
        part([[x - 1, 0, side > 0 ? 0 : -5, 2, 1, 5, 0xe8f8ff]], [0, 0, 0], [0, 5, side * 0.5], {
            transparent: true,
            opacity: 0.55,
            roughness: 0.1,
        });
    const wings = [wing(-1, 0.5), wing(1, 0.5), wing(-1, -1.5), wing(1, -1.5)];
    // Micro: glints on the big compound eyes.
    body.add(
        micro(
            [
                [8, 3, -2, 1, 1, 1, 0xffffff, 2.5],
                [8, 3, 3, 1, 1, 1, 0xffffff, 2.5],
            ],
            [0, 0, -0.5]
        )
    );
    const group = new THREE.Group();
    group.add(body, ...wings);
    return {
        group,
        pose: (s) => {
            wings.forEach((w, i) => {
                const f = Math.sin(s.t * 50 + (i > 1 ? 1.4 : 0)) * 0.6;
                w.rotation.x = i % 2 ? f : -f;
            });
            // Darting: hovers still, then flicks forward and up a little.
            const dart = Math.max(0, Math.sin(s.t * 2.3)) ** 8;
            const y = 4 + Math.sin(s.t * 3.1) * 0.6 + dart;
            body.position.y = y * VOX;
            body.rotation.z = 0.1 - dart * 0.2;
            for (const w of wings) w.position.y = (y + 1) * VOX;
        },
    };
}

// ---- Roster -------------------------------------------------------------------------------------------

export type CreatureKind = "hunter" | "gembug";

/** The creature roster (also How to play's "Who's down here"): newcomers arrive as you go deeper. */
export interface Creature {
    id: string;
    name: string;
    kind: CreatureKind;
    /** First cave (0-based) it can appear in. */
    from: number;
    blurb: string;
    /** Help preview colour (in play, each cave picks its own palette). */
    preview: number;
    make: (c: number) => Character;
}

export const CREATURES: Creature[] = [
    {
        id: "firefly",
        name: "Firefly",
        kind: "hunter",
        from: MECHANICS.hunters,
        blurb: "Drifts through open tunnels hugging the wall on its left. Touch it and it goes up in flames, taking everything around with it, you included.",
        preview: 0x6a8a3a,
        make: firefly,
    },
    {
        id: "butterfly",
        name: "Butterfly",
        kind: "gembug",
        from: MECHANICS.gembugs,
        blurb: "Flutters along the wall on its right. Deadly to touch, but drop a boulder on it and it bursts into nine gems.",
        preview: 0x4ab0ff,
        make: butterfly,
    },
    {
        id: "hornet",
        name: "Hornet",
        kind: "hunter",
        from: 10,
        blurb: "Buzzes the same left-wall route as the firefly, only angrier. Seal its tunnel with a boulder or blow it up with one.",
        preview: 0xf0c030,
        make: hornet,
    },
    {
        id: "jewel-beetle",
        name: "Jewel beetle",
        kind: "gembug",
        from: 12,
        blurb: "A gem bug with a polished shell. Scuttles the right-hand wall; crush it for a handful of gems.",
        preview: 0x3ad08a,
        make: jewelBeetle,
    },
    {
        id: "scorpion",
        name: "Scorpion",
        kind: "hunter",
        from: 20,
        blurb: "Creeps the left wall with its sting raised. Like every hunter, it explodes when it meets you or the amoeba.",
        preview: 0xd0602a,
        make: scorpion,
    },
    {
        id: "luna-moth",
        name: "Luna moth",
        kind: "gembug",
        from: 22,
        blurb: "Pale and glowing, the deepest gem bug. Lure it under a boulder and cash it in.",
        preview: 0x9af0b0,
        make: lunaMoth,
    },
    {
        id: "ladybird",
        name: "Ladybird",
        kind: "gembug",
        from: 15,
        blurb: "Scuttles the right-hand wall and every few seconds pops its wing cases for a buzzing hover. Spotted shell, gem-filled insides: drop a boulder on it.",
        preview: 0xe03a2a,
        make: ladybird,
    },
    {
        id: "cave-spider",
        name: "Cave spider",
        kind: "hunter",
        from: 30,
        blurb: "Eight legs and a cluster of green eyes, picking its way along the left-hand wall. Never let it corner you in a dead end.",
        preview: 0x5a4a6a,
        make: caveSpider,
    },
    {
        id: "dragonfly",
        name: "Dragonfly",
        kind: "gembug",
        from: 32,
        blurb: "Hovers, then darts, always along the right-hand wall, its four glassy wings a blur. The gem bug of the deep caves.",
        preview: 0x3a8ad0,
        make: dragonfly,
    },
    {
        id: "centipede",
        name: "Centipede",
        kind: "hunter",
        from: 40,
        blurb: "A rippling chain of armoured segments with glowing eyes, the deepest hunter of all. Same left-hand route, no mercy.",
        preview: 0xb07a2a,
        make: centipede,
    },
];

/** The species of `kind` met in cave n: the newest the cave allows, rotating with n. */
export function creatureFor(kind: CreatureKind, n: number): Creature {
    const pool = CREATURES.filter((e) => e.kind === kind && e.from <= Math.max(n, MECHANICS[`${kind}s`]));
    return pool[pool.length - 1 - (n % pool.length)];
}

/** The model for a creature of `kind` in cave n, in the cave's colour. */
export function creatureModel(kind: CreatureKind, n: number, col: THREE.Color): Character {
    return creatureFor(kind, n).make(col.getHex());
}
