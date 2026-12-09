/**
 * Palette — every colour: a theme per cave, fixed object colours, and UI colours.
 *
 * Purpose
 *   Keeps colour out of rendering and UI code, so a cave's whole look (dirt, brick, steel, gems,
 *   back wall, light) can be retuned in one place.
 *
 * Operations
 *   - PALETTES / themeFor(n): twelve hand-picked looks, drawn from the 8-bit home-computer
 *     palette (ochre and brown, purple, olive, slate blue, …), each with its own dirt pattern
 *     (one of ten DIRT_STYLES), wall stone (BRICK_STYLES), steel plate (STEEL_STYLES), back wall
 *     and gem. Cave n takes PALETTES[n % 12], and from the second lap on a seeded hue and
 *     lightness shift and freshly picked styles, so no two caves are quite alike. Depth tells:
 *     each band darkens and enriches the earth, and the deepest bands mostly glow (glowworm
 *     walls, spores).
 *   - COLORS: fixed colours (explosions, exit, magic wall, sparks).
 *   - hdr(hex, k): a linear RGB triple scaled above 1, for materials that should bloom.
 *   - applyUiColors(): writes COLORS.ui into CSS custom properties at start-up.
 *
 * See also: render/view.ts, render/paint.ts, styles.css; CONTRIBUTING.md "7. Rendering".
 */
import * as THREE from "three";
import { rng } from "./random";

export type DirtStyle =
    "loam" | "pebbly" | "clay" | "gravel" | "rooty" | "sandy" | "mossy" | "crystalline" | "shale" | "cracked";
export const DIRT_STYLES: DirtStyle[] = [
    "loam",
    "pebbly",
    "clay",
    "gravel",
    "rooty",
    "sandy",
    "mossy",
    "crystalline",
    "shale",
    "cracked",
];
/** The wall's natural stone (render/paint.ts STONE). */
export type BrickStyle = "granite" | "marble" | "basalt" | "strata";
export const BRICK_STYLES: BrickStyle[] = ["granite", "marble", "basalt", "strata"];
export type SteelStyle = "riveted" | "tread" | "banded";
export const STEEL_STYLES: SteelStyle[] = ["riveted", "tread", "banded"];
export type BackStyle = "plain" | "strata" | "cave" | "stars" | "roots" | "veins";
export type MoteKind = "dust" | "spores" | "embers" | "drips" | "bubbles" | "glints";
export type WallStyle = "rock" | "stone" | "rubble" | "marble" | "mud" | "fissured";
export const WALL_STYLES: WallStyle[] = ["rock", "stone", "rubble", "marble", "mud", "fissured"];

export interface Theme {
    dirt: number;
    dirtStyle: DirtStyle;
    brick: number;
    brickStyle: BrickStyle;
    steel: number;
    steelStyle: SteelStyle;
    /** Gem body colour (they glow it). */
    gem: number;
    amoeba: number;
    /** Back wall gradient, top to bottom, and its rock / feature styles. */
    bars: string[];
    wall: WallStyle;
    back: BackStyle;
    motes: MoteKind;
    mote: number;
    /** Hemisphere light: sky (from above) and ground (from below) tints. */
    sky: number;
    ground: number;
}

type Row = [number, DirtStyle, number, number, number, number, string[], WallStyle, BackStyle, MoteKind, number];

/** [dirt, dirtStyle, brick, steel, gem, amoeba, bars, wall, back, motes, mote]. */
const ROWS: Row[] = [
    [
        0xa0622d,
        "loam",
        0x9a9aa6,
        0x7a8aa8,
        0x9af8ff,
        0x5ad04a,
        ["#120a04", "#2a1608", "#3a200c", "#1a0e06"],
        "rock",
        "strata",
        "dust",
        0xffd8a0,
    ],
    [
        0x8a3a8a,
        "pebbly",
        0xc07a4a,
        0x8a8aa0,
        0xfff07a,
        0x7aff6a,
        ["#0c0410", "#1e0a24", "#2c1036", "#100614"],
        "stone",
        "stars",
        "glints",
        0xf0b0ff,
    ],
    [
        0x5a7a2a,
        "rooty",
        0xd0c070,
        0x8a9a8a,
        0xff7ad0,
        0xc0ff40,
        ["#060a02", "#121c06", "#1c2a0a", "#080c04"],
        "mud",
        "roots",
        "spores",
        0xd0ff80,
    ],
    [
        0x3a4aa0,
        "shale",
        0xb0b0c0,
        0x9aa0c0,
        0x7affb0,
        0x6aff9a,
        ["#04060e", "#0a1028", "#141c3c", "#060814"],
        "fissured",
        "cave",
        "drips",
        0xa0d0ff,
    ],
    [
        0x8a2a20,
        "clay",
        0xe0a050,
        0x9a8a8a,
        0x8af0ff,
        0x9aff5a,
        ["#100402", "#240a06", "#36120a", "#120604"],
        "rubble",
        "veins",
        "embers",
        0xffa060,
    ],
    [
        0x2a7a7a,
        "sandy",
        0x9a6a4a,
        0x8aa0a8,
        0xffd04a,
        0x5aff8a,
        ["#020a0a", "#06201e", "#0c2e2c", "#041010"],
        "marble",
        "strata",
        "bubbles",
        0x9afff0,
    ],
    [
        0x7a7a2a,
        "mossy",
        0x8a4a9a,
        0x9a9a8a,
        0x6ad8ff,
        0x8aff4a,
        ["#0a0a02", "#1c1c06", "#2a2a0c", "#0c0c04"],
        "rock",
        "cave",
        "dust",
        0xfff0a0,
    ],
    [
        0x4a5a7a,
        "crystalline",
        0xc05a4a,
        0x8a94b0,
        0xffa0f0,
        0x5affb0,
        ["#04060a", "#0e1420", "#182232", "#06080e"],
        "stone",
        "veins",
        "glints",
        0xd0e0ff,
    ],
    [
        0x9a7a4a,
        "cracked",
        0x6a6a7a,
        0x8a8a9a,
        0x7affe0,
        0xb0ff4a,
        ["#0c0804", "#20160a", "#2e2010", "#0e0a06"],
        "mud",
        "roots",
        "drips",
        0xffe8c0,
    ],
    [
        0x6a2a5a,
        "rooty",
        0x5aa0a0,
        0x9a8aa0,
        0xfff0a0,
        0x7aff7a,
        ["#0a0208", "#1e0818", "#2c0e24", "#0e040c"],
        "fissured",
        "stars",
        "spores",
        0xff9ad8,
    ],
    [
        0x3a6a3a,
        "gravel",
        0xa08a6a,
        0x8a9a9a,
        0xff8a6a,
        0xd0ff5a,
        ["#020802", "#081a08", "#0e280e", "#040c04"],
        "rubble",
        "cave",
        "bubbles",
        0xa0ffa0,
    ],
    [
        0x7a4a2a,
        "clay",
        0x5a5a6a,
        0xa0a8b8,
        0xb0a0ff,
        0x6aff6a,
        ["#0a0402", "#1e0e06", "#2c160a", "#0e0604"],
        "marble",
        "veins",
        "embers",
        0xffc080,
    ],
];

export const PALETTES: Theme[] = ROWS.map(
    ([dirt, dirtStyle, brick, steel, gem, amoeba, bars, wall, back, motes, mote], i) => {
        const c = new THREE.Color(dirt);
        return {
            dirt,
            dirtStyle,
            brick,
            brickStyle: BRICK_STYLES[i % BRICK_STYLES.length],
            steel,
            steelStyle: STEEL_STYLES[Math.floor(i / 2) % STEEL_STYLES.length],
            gem,
            amoeba,
            bars,
            wall,
            back,
            motes,
            mote,
            sky: c.clone().lerp(new THREE.Color(0xffffff), 0.75).getHex(),
            ground: c.clone().multiplyScalar(0.35).getHex(),
        };
    }
);

/** Cave n's theme: a base palette, hue- and lightness-shifted per cave after the first lap. */
export function themeFor(n: number): Theme {
    const base = PALETTES[n % PALETTES.length];
    if (n < PALETTES.length) return base;
    const r = rng(n * 7919 + 13);
    // Deeper bands get darker, richer earth: -0.006 lightness and +0.015 saturation a band.
    const band = Math.min(9, Math.floor(n / 5));
    const dh = (r() - 0.5) * 0.16,
        dl = (r() - 0.5) * 0.12 - band * 0.006;
    const shift = (hex: number) => new THREE.Color(hex).offsetHSL(dh, band * 0.015, dl).getHex();
    const pick = <T>(a: T[]) => a[Math.floor(r() * a.length)];
    return {
        ...base,
        dirt: shift(base.dirt),
        brick: shift(base.brick),
        gem: new THREE.Color(base.gem).offsetHSL(r() - 0.5, 0, 0).getHex(),
        dirtStyle: pick(DIRT_STYLES),
        brickStyle: pick(BRICK_STYLES),
        steelStyle: pick(STEEL_STYLES),
        // The deepest bands (cave 31 on) glow: glowworm-starred walls and drifting spores, mostly.
        ...(band >= 6 && r() < 0.7 ? { back: "stars" as const, motes: "spores" as const } : {}),
    };
}

export const COLORS = {
    boom: 0xffa040,
    boomGem: 0x9af8ff,
    exit: 0xfff07a,
    magic: 0xc07aff,
    /** Hot orange: hunters' trailing embers, explosion sparks. */
    ember: 0xffb040,
    /** Boulder stone (models.ts boulders, the emblem's pebbles, stones in the dirt). */
    rock: 0xb8b0a4,
    /** Dig and landing dust (dim, so additive sparks stay under the bloom threshold). */
    dust: 0x5a4632,
    ui: {
        bg: "#100c08",
        ink: "#f4ecd8",
        dim: "#b8a888",
        accent: "#eeee77",
        accent2: "#dd8855",
        gem: "#aaffee",
        danger: "#ff7777",
    },
};

/** Linear-space colour scaled by k (k > 1 crosses the bloom threshold). */
export function hdr(hex: number, k: number) {
    return new THREE.Color(hex).multiplyScalar(k);
}

export function applyUiColors() {
    const s = document.documentElement.style;
    for (const [k, v] of Object.entries(COLORS.ui)) s.setProperty(`--${k}`, v);
}
