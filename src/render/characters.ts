/**
 * Characters — the rig every character shares, and the digger, built from voxel cubes.
 *
 * Purpose
 *   Every character is a small hierarchy of voxel parts (torso, head, legs, wings, tail, …), each
 *   hung from a joint so a pose only has to rotate or move joints. The voxel machinery follows the
 *   sibling mayhem-miner project; the cast is Bedrock Dash's own.
 *
 * Operations
 *   - Built with the shared macro / micro voxel toolkit (render/voxel.ts): part() for rigged
 *     parts, micro() for half-size details (lens glints, rivets, laces, buttons, the pick's worn
 *     edge, the lantern cage; creatures' antennae, fangs, stings and shimmer).
 *   - diggerModel(): Cobble, the digger: a hooded aviator cap with glowing goggles, a quilted
 *     teal coat, chunky boots and big mitts, a pickaxe in hand and a lantern swinging from the
 *     pack. Poses: idle (looks about), tap (pick on the shoulder, foot tapping), walk (a waddle),
 *     climb (pick swings overhead), push (a crouched heave, arms trembling, boots driving),
 *     snap (a pick jab); and on every gem, a hop with mitts thrown up and a toothy grin.
 *   - Character / PoseState (every rig's interface) and shade(), a colour scaled by k (shared with
 *     render/creatures.ts, which builds the cave creatures).
 *   - Character.pose(state): eases joints toward the state's target pose by dt, so poses blend
 *     instead of snapping. Freezes when dt is 0 (paused).
 *
 * Highlights
 *   - One voxel is 1/8 unit. Models stand on the origin and face +x; z runs across the body.
 *   - Each part is at most two meshes (lit + glow), however many voxels it has.
 *
 * See also: render/creatures.ts (the cave creatures), render/voxel.ts (mesher, caches),
 * render/view.ts (placement, facing); CONTRIBUTING.md "7. Rendering".
 */
import * as THREE from "three";
import { micro, part, VOX, type Box } from "./voxel";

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

/** Ease rotation / position channels toward a target; k is the frame's blend (0 = frozen, 1 = snap). */
const to = (v: THREE.Vector3 | THREE.Euler, axis: "x" | "y" | "z", target: number, k: number) =>
    (v[axis] += (target - v[axis]) * k);
/** Frame blend toward a target at `rate` per second (a negative dt counts as no time). */
const blend = (dt: number, rate: number) => 1 - Math.exp(-Math.max(0, dt) * rate);
export const shade = (c: number, k: number) => new THREE.Color(c).multiplyScalar(k).getHex();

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
