/**
 * Creatures — the cave's hunters and gem bugs, built from voxel cubes and rigged for animation.
 *
 * Purpose
 *   A roster that grows as you go deeper, so later caves bring new creatures, each with its own
 *   look and motion. Built on the shared rig (render/characters.ts: Character, shade()).
 *
 * Operations
 *   - creatureModel(kind, n, colour): the creature for a hunter or gem bug in cave n, in the
 *     cave's colour. Hunters (explode into nothing): firefly (cave 2), hornet (11), scorpion (21),
 *     cave spider (31), centipede (41). Gem bugs (explode into gems): butterfly (3), jewel beetle
 *     (13), ladybird (16), luna moth (23), dragonfly (33).
 *   - CREATURES / creatureFor(kind, n): the roster, with How to play's names and descriptions.
 *
 * Highlights
 *   - One voxel is 1/8 unit. Models stand on the origin and face +x; z runs across the body.
 *   - Micro-voxels (micro()) carry the fine detail: antennae, fangs, stings and shimmer.
 *
 * See also: render/characters.ts (the rig, the digger), render/voxel.ts, render/view.ts (pools),
 * render/preview.ts, ui/menu.ts (Who's down here); CONTRIBUTING.md "7. Rendering".
 */
import * as THREE from "three";
import { MECHANICS } from "../core/difficulty";
import { shade, type Character } from "./characters";
import { micro, part, VOX, type Box } from "./voxel";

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
