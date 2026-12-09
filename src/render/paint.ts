/**
 * Paint — procedural pixel-art canvas textures: dirt, wall stone, steel, magic wall, amoeba, and more.
 *
 * Purpose
 *   Gives every cave its own surfaces without image files. Everything is painted at runtime
 *   from a seed, so a cave always looks the same, in the chunky 16 × 16 pixel style of the era.
 *
 * Operations
 *   - seedOf(name): FNV-1a hash of a cave name, the seed for everything below.
 *   - canvasTex(size, paint, seed): a nearest-filtered, repeating canvas texture; px(g, x, y, w, h)
 *     fills a rect wrapped onto the 16 × 16 tile (both also used by render/backdrop.ts).
 *   - dirtTextures(theme, seed): DIRT_VARIANTS 16 × 16 dirt tiles in the cave's colour, in one
 *     of ten styles: loam, pebbly, clay, gravel, rooty, sandy (ripples), mossy (tufts from the
 *     top), crystalline (glinting flecks), shale (diagonal plates) or cracked (dried earth). Two
 *     variants use theme.dirtStyle and two use seeded second and third styles, all seeded
 *     differently, so a dirt field never repeats visibly.
 *   - caveTiles(theme, seed): the wall (theme.brickStyle: granite, marble, columnar basalt or
 *     strata, natural stone in the cave's colour, seamless from block to block), steel (theme.steelStyle: riveted, diamond tread or banded, all
 *     with the same bevelled rim), magic wall (brick with rune grooves, plus a glow map), amoeba,
 *     cracked wall (after a nearby blast), a locked door, slime, a conveyor and a growing wall
 *     (laid brick, so it stands out from the stone it grows from).
 *
 * Usage
 *   render/view.ts build() paints a cave's set and disposes it when the cave changes.
 *
 * Highlights
 *   - The back wall seen through tunnels is painted in render/backdrop.ts, with canvasTex and px.
 *
 * See also: core/palette.ts (Theme), render/backdrop.ts, render/view.ts; CONTRIBUTING.md "7. Rendering".
 */
import * as THREE from "three";
import { MAGIC } from "../core/colors";
import { rng } from "../core/random";
import {
    DIRT_STYLES,
    type BrickStyle,
    type DirtStyle,
    type SteelStyle,
    type Theme,
} from "../core/palette";

export type Ctx = CanvasRenderingContext2D;

export function seedOf(name: string) {
    let h = 0x811c9dc5;
    for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 0x01000193);
    return h >>> 0;
}

export function canvasTex(size: number | [number, number], paint: (g: Ctx, r: () => number) => void, seed: number) {
    const [w, h] = typeof size === "number" ? [size, size] : size;
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    paint(c.getContext("2d")!, rng(seed));
    const t = new THREE.CanvasTexture(c);
    t.magFilter = THREE.NearestFilter;
    t.minFilter = THREE.NearestFilter;
    t.generateMipmaps = false;
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
}

// ---- Cave tiles (16 × 16, painted in the cave's colours) ---------------------------------------------

/** Dirt tiles per cave; view.ts picks one per cell by hash. */
export const DIRT_VARIANTS = 4;

/** A CSS colour: hex scaled by k (k > 1 lightens, toward white past full). */
function css(hex: number, k = 1) {
    const c = new THREE.Color(hex);
    if (k > 1) c.lerp(new THREE.Color(0xffffff), Math.min(1, k - 1));
    else c.multiplyScalar(k);
    return `#${c.getHexString()}`;
}

export function px(g: Ctx, x: number, y: number, w = 1, h = 1) {
    g.fillRect(((x % 16) + 16) % 16, ((y % 16) + 16) % 16, w, h);
}

const DIRT: Record<DirtStyle, (g: Ctx, r: () => number, c: number) => void> = {
    loam: (g, r, c) => {
        for (let i = 0; i < 70; i++) {
            g.fillStyle = css(c, [0.55, 0.75, 1.18][Math.floor(r() * 3)]);
            px(g, Math.floor(r() * 16), Math.floor(r() * 16), r() < 0.3 ? 2 : 1, 1);
        }
    },
    pebbly: (g, r, c) => {
        DIRT.loam(g, r, c);
        for (let i = 0; i < 5; i++) {
            const x = Math.floor(r() * 14),
                y = Math.floor(r() * 14),
                w = 2 + Math.floor(r() * 2);
            g.fillStyle = css(0x9a9088, 0.8 + r() * 0.5);
            px(g, x, y, w, 2);
            g.fillStyle = "rgba(255,255,255,0.35)";
            px(g, x, y, 1, 1);
            g.fillStyle = "rgba(0,0,0,0.45)";
            px(g, x, y + 2, w, 1);
        }
    },
    clay: (g, r, c) => {
        for (let y = 0; y < 16; y++) {
            g.fillStyle = css(c, 0.9 + Math.sin(y * 0.9 + r() * 0.6) * 0.05);
            g.fillRect(0, y, 16, 1);
        }
        for (let i = 0; i < 10; i++) {
            g.fillStyle = css(c, r() < 0.5 ? 0.6 : 1.15);
            px(g, Math.floor(r() * 16), Math.floor(r() * 16), 3 + Math.floor(r() * 4), 1);
        }
    },
    gravel: (g, r, c) => {
        for (let i = 0; i < 46; i++) {
            const k = r();
            g.fillStyle = k < 0.15 ? css(0xb0a898, 0.9 + r() * 0.3) : css(c, 0.5 + k * 0.8);
            px(g, Math.floor(r() * 16), Math.floor(r() * 16), 2, r() < 0.5 ? 2 : 1);
        }
    },
    rooty: (g, r, c) => {
        DIRT.loam(g, r, c);
        for (let k = 0; k < 2; k++) {
            let x = Math.floor(r() * 16);
            g.fillStyle = css(c, 0.42);
            for (let y = 0; y < 16; y++) {
                px(g, x, y);
                if (r() < 0.45) x += r() < 0.5 ? -1 : 1;
            }
        }
    },
    sandy: (g, r, c) => {
        // Fine, low-contrast grain with a couple of wind-ripple lines.
        for (let i = 0; i < 90; i++) {
            g.fillStyle = css(c, 0.85 + r() * 0.3);
            px(g, Math.floor(r() * 16), Math.floor(r() * 16));
        }
        for (let k = 0; k < 2; k++) {
            const y0 = 3 + Math.floor(r() * 10);
            g.fillStyle = css(c, 1.2);
            for (let x = 0; x < 16; x++) px(g, x, y0 + Math.round(Math.sin(x * 0.8 + k * 2) * 1));
        }
    },
    mossy: (g, r, c) => {
        DIRT.loam(g, r, c);
        // Tufts of moss creeping down from the top edge.
        for (let i = 0; i < 4; i++) {
            const x = Math.floor(r() * 15),
                len = 1 + Math.floor(r() * 4);
            for (let y = 0; y < len; y++) {
                g.fillStyle = y === 0 ? "#8ac04a" : r() < 0.5 ? "#5a8a3a" : "#6aa040";
                px(g, x + (r() < 0.3 ? 1 : 0), y + 1, 2, 1);
            }
        }
    },
    crystalline: (g, r, c) => {
        DIRT.loam(g, r, c);
        // Tiny mineral flecks that catch the light, each with a shadow pixel.
        for (let i = 0; i < 6; i++) {
            const x = Math.floor(r() * 15),
                y = Math.floor(r() * 15);
            g.fillStyle = r() < 0.5 ? "#e8fcff" : "#a8f0ff";
            px(g, x, y);
            g.fillStyle = css(c, 0.45);
            px(g, x + 1, y + 1);
        }
    },
    shale: (g, r, c) => {
        // Thin diagonal plates: a dark seam with a lit edge above it.
        for (let d = -16; d < 32; d += 3 + Math.floor(r() * 3)) {
            const k = 0.8 + r() * 0.3;
            for (let x = 0; x < 16; x++) {
                g.fillStyle = css(c, k * 0.55);
                px(g, x, Math.floor(d + x * 0.5));
                g.fillStyle = css(c, k * 1.15);
                px(g, x, Math.floor(d + x * 0.5) - 1);
            }
        }
    },
    cracked: (g, r, c) => {
        DIRT.sandy(g, r, c);
        // Dried-out earth: a branching network of cracks with lit lips.
        const crack = (x: number, y: number, n: number) => {
            for (let k = 0; k < n; k++) {
                g.fillStyle = css(c, 0.4);
                px(g, x, y);
                g.fillStyle = css(c, 1.2);
                px(g, x, y - 1);
                if (r() < 0.5) x += r() < 0.5 ? -1 : 1;
                else y += r() < 0.5 ? -1 : 1;
                if (r() < 0.12) crack(x, y, Math.floor(n / 2));
            }
        };
        crack(Math.floor(r() * 16), Math.floor(r() * 16), 14);
    },
};

/** A pixel bevel in the dirt's own colour: the light top-left and dark bottom-right of a 1984 tile. */
function tileBevel(g: Ctx, c: number) {
    g.fillStyle = css(c, 1.25);
    g.fillRect(0, 0, 16, 1);
    g.fillStyle = css(c, 0.5);
    g.fillRect(0, 15, 16, 1);
    g.fillRect(15, 0, 1, 16);
}

export function dirtTextures(th: Theme, seed: number) {
    // Three styles per cave: the theme's on two variants, then two others seeded from the cave.
    const i = DIRT_STYLES.indexOf(th.dirtStyle);
    const n = DIRT_STYLES.length;
    const second = DIRT_STYLES[(i + 1 + (seed % (n - 1))) % n];
    let third = DIRT_STYLES[(i + 1 + ((seed >>> 4) % (n - 1))) % n];
    if (third === second) third = DIRT_STYLES[(DIRT_STYLES.indexOf(second) + 1) % n];
    const styles = [th.dirtStyle, th.dirtStyle, second, third];
    return Array.from({ length: DIRT_VARIANTS }, (_, v) =>
        canvasTex(
            16,
            (g, r) => {
                g.fillStyle = css(th.dirt, 0.92 + r() * 0.12);
                g.fillRect(0, 0, 16, 16);
                DIRT[styles[v]](g, r, th.dirt);
                tileBevel(g, th.dirt);
            },
            seed + v * 977
        )
    );
}

/** A staggered running bond: four courses of 7 × 3 bricks, each its own shade, some chipped (the magic and growing walls). */
function runningBond(g: Ctx, r: () => number, c: number) {
    g.fillStyle = css(c, 0.35);
    g.fillRect(0, 0, 16, 16);
    for (let row = 0; row < 4; row++) {
        const off = row % 2 ? 4 : 0;
        for (let x = -off; x < 16; x += 8) {
            const k = 0.8 + r() * 0.35;
            g.fillStyle = css(c, k);
            px(g, x, row * 4, 7, 3);
            if (x + 7 > 16) g.fillRect(0, row * 4, x + 7 - 16, 3);
            g.fillStyle = css(c, k + 0.25);
            px(g, x, row * 4, 6, 1);
            if (r() < 0.35) {
                g.fillStyle = css(c, 0.45);
                px(g, x + 1 + Math.floor(r() * 5), row * 4 + 1 + Math.floor(r() * 2));
            }
        }
    }
}

/**
 * A wandering line across the tile that leaves the right edge `climb` rows (a multiple of 16)
 * from where it entered the left, so drawn with px's wrap it runs on unbroken from block to
 * block (every wall block shows the same tile); a climb of ±16 crosses the tile diagonally.
 */
function seamless(r: () => number, wander: number, climb = 0) {
    const ys = [r() * 16];
    for (let x = 1; x < 16; x++) ys.push(ys[x - 1] + climb / 16 + (r() - 0.5) * wander);
    const drift = (ys[15] + (ys[15] - ys[14]) - ys[0] - climb) / 16;
    return ys.map((y, x) => Math.round(y - drift * x));
}

/** The cave's colour pulled toward another (a stone's own hue, tinted by the cave). */
const toward = (c: number, to: number, k: number) => new THREE.Color(c).lerp(new THREE.Color(to), k).getHex();

// Natural stone for the cave walls, in the cave's own colour. No mortar: a wall reads as one mass.
const STONE: Record<BrickStyle, (g: Ctx, r: () => number, c: number) => void> = {
    // Speckled granite: a grainy mid-tone with dark mica, pale quartz and warm feldspar grains.
    granite: (g, r, c) => {
        for (let y = 0; y < 16; y++)
            for (let x = 0; x < 16; x++) {
                const p = r();
                g.fillStyle =
                    p < 0.13
                        ? css(c, 0.38)
                        : p < 0.23
                          ? css(c, 1.45)
                          : p < 0.29
                            ? css(toward(c, 0xc8866a, 0.55))
                            : css(c, 0.74 + r() * 0.14);
                g.fillRect(x, y, 1, 1);
            }
        // A few grains in pairs, so the speckle has some coarser crystals in it.
        for (let k = 0; k < 5; k++) {
            g.fillStyle = r() < 0.5 ? css(c, 0.32) : css(c, 1.55);
            px(g, Math.floor(r() * 16), Math.floor(r() * 16), r() < 0.5 ? 2 : 1, r() < 0.5 ? 1 : 2);
        }
    },
    // Veined marble: a pale, softly clouded face crossed diagonally by one strong, wandering vein,
    // with a faint one drifting across (both seamless, so they run on across the wall).
    marble: (g, r, c) => {
        g.fillStyle = css(c, 1.38);
        g.fillRect(0, 0, 16, 16);
        for (let k = 0; k < 7; k++) {
            g.fillStyle = css(c, 1.22 + r() * 0.12);
            px(g, Math.floor(r() * 16), Math.floor(r() * 16), 2 + Math.floor(r() * 4), 1 + Math.floor(r() * 3));
        }
        const faint = seamless(r, 1.4),
            vein = seamless(r, 3.2, 16);
        g.fillStyle = css(c, 1.24);
        faint.forEach((y, x) => px(g, x, y));
        vein.forEach((y, x) => {
            g.fillStyle = css(c, 0.62);
            px(g, x, y);
            // The vein thickens where it turns, and a pale halo runs beside it.
            if (x && Math.abs(y - vein[x - 1]) > 0) px(g, x, vein[x - 1]);
            g.fillStyle = css(c, 1.55);
            px(g, x, y - 1);
        });
    },
    // Columnar basalt: charcoal stone (only tinted by the cave's colour) in columns of uneven
    // width, a fine grain on each face, dark joints, and cross-fractures at each column's own heights.
    basalt: (g, r, c) => {
        const b = toward(c, 0x34343a, 0.85);
        g.fillStyle = css(b, 0.45);
        g.fillRect(0, 0, 16, 16);
        for (let x = 0; x < 16;) {
            const w = Math.min(16 - x, 4 + Math.floor(r() * 4)),
                k = 0.85 + r() * 0.3;
            for (let y = 0; y < 16; y++)
                for (let i = 0; i < w - 1; i++) {
                    g.fillStyle = css(b, k + (r() - 0.5) * 0.22);
                    g.fillRect(x + i, y, 1, 1);
                }
            // A faint lit facet down one edge of each column, broken where the light misses it.
            g.fillStyle = css(b, k + 0.12);
            for (let y = 0; y < 16; y++) if (r() < 0.7) g.fillRect(x, y, 1, 1);
            // Cross-fractures, stepped where they cross the face; and the odd gas pit.
            g.fillStyle = css(b, 0.45);
            for (let y = 1 + Math.floor(r() * 6); y < 16; y += 4 + Math.floor(r() * 6)) {
                const half = Math.floor((w - 1) / 2);
                g.fillRect(x, y, half, 1);
                px(g, x + half, y + 1, w - 1 - half, 1);
            }
            if (r() < 0.7) px(g, x + 1 + Math.floor(r() * (w - 2)), Math.floor(r() * 16));
            x += w;
        }
    },
    // Sedimentary strata: horizontal beds of different tones and thicknesses, gently warped (the
    // warp is seamless, so beds run on from block to block), with broken seams and grit.
    strata: (g, r, c) => {
        const warp = seamless(r, 0.9);
        const w0 = warp[0];
        const beds: [number, number][] = [];
        for (let y = 0; y < 16;) {
            const h = 2 + Math.floor(r() * 3);
            beds.push([y, 0.6 + r() * 0.45]);
            y += h;
        }
        for (let x = 0; x < 16; x++) {
            const dy = Math.max(-1, Math.min(1, warp[x] - w0));
            for (let b = 0; b < beds.length; b++) {
                const top = beds[b][0],
                    end = b + 1 < beds.length ? beds[b + 1][0] : 16;
                g.fillStyle = css(c, beds[b][1]);
                for (let y = top; y < end; y++) px(g, x, y + dy);
                // The top of each bed catches the light.
                g.fillStyle = css(c, beds[b][1] + 0.12);
                px(g, x, top + dy);
            }
        }
        // Broken bedding seams and a little grit.
        g.fillStyle = css(c, 0.4);
        for (let k = 0; k < 3; k++) {
            const [y] = beds[1 + Math.floor(r() * (beds.length - 1))];
            const x = Math.floor(r() * 12);
            px(g, x, y, 3 + Math.floor(r() * 4), 1);
        }
        for (let k = 0; k < 6; k++) {
            g.fillStyle = r() < 0.5 ? css(c, 0.45) : css(c, 1.3);
            px(g, Math.floor(r() * 16), Math.floor(r() * 16));
        }
    },
};

const STEEL: Record<SteelStyle, (g: Ctx, r: () => number, c: number) => void> = {
    // A plate with a diagonal sheen and a rivet in each corner.
    riveted: (g, r, c) => {
        for (let i = 0; i < 16; i++) {
            g.fillStyle = `rgba(255,255,255,${0.05 + r() * 0.05})`;
            px(g, i, 15 - i, 2, 1);
        }
        for (const [x, y] of [
            [3, 3],
            [11, 3],
            [3, 11],
            [11, 11],
        ])
            rivet(g, c, x, y);
    },
    // Diamond tread plate: raised lozenges in alternating directions.
    tread: (g, _r, c) => {
        for (let y = 3; y < 14; y += 4)
            for (let x = 3; x < 14; x += 4) {
                const flip = ((x + y) / 4) % 2 < 1;
                g.fillStyle = css(c, 1.4);
                g.fillRect(x - 1 + (flip ? 0 : 1), y - 1, 2, 1);
                g.fillStyle = css(c, 0.5);
                g.fillRect(x - (flip ? 0 : 1), y, 2, 1);
            }
    },
    // Two bolted bands across a darker plate.
    banded: (g, _r, c) => {
        g.fillStyle = css(c, 0.65);
        g.fillRect(2, 2, 12, 12);
        for (const y of [3, 10]) {
            g.fillStyle = css(c, 1.1);
            g.fillRect(2, y, 12, 3);
            g.fillStyle = css(c, 1.45);
            g.fillRect(2, y, 12, 1);
            rivet(g, c, 3, y + 1);
            rivet(g, c, 11, y + 1);
        }
    },
};

function rivet(g: Ctx, c: number, x: number, y: number) {
    g.fillStyle = css(c, 0.4);
    g.fillRect(x, y, 2, 2);
    g.fillStyle = css(c, 1.5);
    g.fillRect(x, y, 1, 1);
}

export function caveTiles(th: Theme, seed: number) {
    const brick = canvasTex(16, (g, r) => STONE[th.brickStyle](g, r, th.brick), seed + 11);
    const steel = canvasTex(
        16,
        (g, r) => {
            g.fillStyle = css(th.steel, 0.85);
            g.fillRect(0, 0, 16, 16);
            STEEL[th.steelStyle](g, r, th.steel);
            // Every plate gets the same bevelled rim, so steel always reads as steel.
            g.fillStyle = css(th.steel, 1.35);
            g.fillRect(0, 0, 16, 2);
            g.fillRect(0, 0, 2, 16);
            g.fillStyle = css(th.steel, 0.45);
            g.fillRect(0, 14, 16, 2);
            g.fillRect(14, 0, 2, 16);
        },
        seed + 12
    );
    // Magic wall: bricks with glowing rune grooves; the glow map holds only the grooves.
    const runes: [number, number, number, number][] = [];
    const magic = canvasTex(
        16,
        (g, r) => {
            runningBond(g, r, 0x5a4a7a);
            for (let i = 0; i < 6; i++)
                runes.push([Math.floor(r() * 14), Math.floor(r() * 4) * 4 + 1, 1 + Math.floor(r() * 3), 1]);
            g.fillStyle = "#1a1030";
            for (const [x, y, w, h] of runes) g.fillRect(x, y, w, h);
        },
        seed + 13
    );
    const magicGlow = canvasTex(
        16,
        (g) => {
            g.fillStyle = "#000";
            g.fillRect(0, 0, 16, 16);
            g.fillStyle = css(MAGIC, 1.2);
            for (const [x, y, w, h] of runes) g.fillRect(x, y, w, h);
            g.fillStyle = css(MAGIC, 0.5);
            for (let y = 3; y < 16; y += 4) g.fillRect(0, y, 16, 1);
        },
        seed + 14
    );
    const amoeba = canvasTex(
        16,
        (g, r) => {
            g.fillStyle = css(th.amoeba, 0.55);
            g.fillRect(0, 0, 16, 16);
            for (let i = 0; i < 9; i++) {
                const x = r() * 16,
                    y = r() * 16,
                    rad = 1.5 + r() * 3;
                g.fillStyle = css(th.amoeba, 0.8 + r() * 0.5);
                g.beginPath();
                g.arc(x, y, rad, 0, Math.PI * 2);
                g.fill();
                g.fillStyle = "rgba(255,255,255,0.5)";
                g.fillRect(Math.floor(x - rad / 2), Math.floor(y - rad / 2), 1, 1);
            }
        },
        seed + 15
    );
    // Wall cracked by a nearby blast: the same stone with dark fractures across it.
    const brickCracked = canvasTex(
        16,
        (g, r) => {
            STONE[th.brickStyle](g, r, th.brick);
            g.fillStyle = "rgba(0,0,0,0.65)";
            for (let k = 0; k < 3; k++) {
                let x = 3 + Math.floor(r() * 10),
                    y = 0;
                while (y < 16) {
                    px(g, x, y);
                    y++;
                    if (r() < 0.5) x += r() < 0.5 ? -1 : 1;
                }
            }
        },
        seed + 11
    );
    // Locked door: banded planks with a brass lock plate (its keyhole glows in the glow map).
    const door = canvasTex(
        16,
        (g) => {
            g.fillStyle = "#6a4020";
            g.fillRect(0, 0, 16, 16);
            g.fillStyle = "#8a5a2a";
            for (const x of [1, 6, 11]) g.fillRect(x, 0, 4, 16);
            g.fillStyle = "#3a3a40";
            for (const y of [2, 12]) g.fillRect(0, y, 16, 2);
            g.fillStyle = "#d0a040";
            g.fillRect(6, 6, 4, 5);
            g.fillStyle = "#201010";
            g.fillRect(7, 7, 2, 2);
            g.fillRect(7, 9, 1, 1);
        },
        seed + 16
    );
    const slime = canvasTex(
        16,
        (g, r) => {
            g.fillStyle = "#3a6a2a";
            g.fillRect(0, 0, 16, 16);
            for (let i = 0; i < 6; i++) {
                const x = Math.floor(r() * 15),
                    len = 3 + Math.floor(r() * 9);
                g.fillStyle = r() < 0.5 ? "#6ab04a" : "#4a8a3a";
                g.fillRect(x, 0, 2, len);
                g.fillRect(x, len, 1, 1);
            }
            g.fillStyle = "rgba(255,255,255,0.35)";
            for (let i = 0; i < 5; i++) px(g, Math.floor(r() * 16), Math.floor(r() * 16));
        },
        seed + 17
    );
    // A conveyor: dark rubber with chevrons (view.ts scrolls it the way it runs).
    const belt = canvasTex(
        16,
        (g) => {
            g.fillStyle = "#2a2a32";
            g.fillRect(0, 0, 16, 16);
            g.fillStyle = "#e0c040";
            for (let y = 0; y < 16; y++) {
                const d = Math.abs(y - 7.5) / 2;
                g.fillRect(Math.floor(4 + d), y, 2, 1);
                g.fillRect(Math.floor(12 + d) % 16, y, 2, 1);
            }
            g.fillStyle = "#6a6a7a";
            g.fillRect(0, 0, 16, 2);
            g.fillRect(0, 14, 16, 2);
        },
        seed + 18
    );
    // Growing wall: brick in the cave's wall colour, with outward arrows, so it reads as "this spreads"
    // (laid brick, not the plain wall's natural stone, so it stands out from the wall it grows from).
    const grow = canvasTex(
        16,
        (g, r) => {
            runningBond(g, r, th.brick);
            g.fillStyle = "rgba(255,240,180,0.75)";
            for (const [x, dir] of [
                [2, -1],
                [13, 1],
            ])
                for (let k = 0; k < 3; k++) g.fillRect(x + dir * k, 7 - k, 1, 1 + k * 2);
        },
        seed + 19
    );
    return { brick, brickCracked, steel, magic, magicGlow, amoeba, door, slime, belt, grow };
}
