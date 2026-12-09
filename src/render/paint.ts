/**
 * Paint — procedural pixel-art canvas textures: dirt, brick, steel, magic wall, amoeba, back wall.
 *
 * Purpose
 *   Gives every cave its own surfaces without image files. Everything is painted at runtime
 *   from a seed, so a cave always looks the same, in the chunky 16 × 16 pixel style of the era.
 *
 * Operations
 *   - seedOf(name): FNV-1a hash of a cave name, the seed for everything below.
 *   - canvasTex(size, paint, seed): a nearest-filtered, repeating canvas texture.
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
 *   - backdropTextures(theme, seed): the back wall seen through dug tunnels, in three layers:
 *       1. the theme gradient, quantised into flat bands;
 *       2. natural rock (theme.wall, mottled with soft patches of a second seeded style):
 *          rock, stone (boulders), rubble, marble, mud or fissured;
 *       3. a feature (theme.back): plain, strata waves, cave stalactites, glowworm stars,
 *          hanging roots or ore veins.
 *     Returns { map, glow }: glow is an emissive map holding only what should shine.
 *
 * Usage
 *   render/view.ts build() paints a cave's set and disposes it when the cave changes.
 *
 * Highlights
 *   - The back wall's rock and feature painters follow the sibling mayhem-miner project.
 *
 * See also: core/palette.ts (Theme), render/view.ts; CONTRIBUTING.md "7. Rendering".
 */
import * as THREE from "three";
import { MAGIC } from "../core/colors";
import { rng } from "../core/random";
import {
    DIRT_STYLES,
    WALL_STYLES,
    type BrickStyle,
    type DirtStyle,
    type SteelStyle,
    type Theme,
} from "../core/palette";

type Ctx = CanvasRenderingContext2D;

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

const shade = (r: () => number, k: number) => (r() < 0.5 ? `rgba(0,0,0,${r() * k})` : `rgba(255,255,255,${r() * k})`);

// ---- Back wall ----------------------------------------------------------------------------------------

const BW = 512,
    BH = 256;
/** How strongly the rock pattern and features show over the gradient (1 = full strength). */
const BACKDROP_DETAIL = 0.5;
/** Saturation of the back-wall gradient (1 = the theme's colours as written). */
const BACKDROP_SATURATION = 0.65;

/** Light or dark overlay of strength k (k < 0 darkens). */
const tone = (k: number) => (k < 0 ? `rgba(0,0,0,${-k})` : `rgba(255,255,255,${k})`);

function wall(g: Ctx, r: () => number, style: Theme["wall"]) {
    if (style === "stone") {
        // Natural stone: irregular boulders (Voronoi cells on a 4 px grid, so it stays blocky)
        // with dark seams between them and a lit upper edge on each.
        const C = 4,
            cols = BW / C,
            rows = BH / C;
        const seeds = Array.from({ length: 170 }, () => [r() * cols, r() * rows, (r() - 0.5) * 0.24]);
        const cell = new Int16Array(cols * rows);
        for (let y = 0; y < rows; y++)
            for (let x = 0; x < cols; x++) {
                let best = 0,
                    d0 = Infinity;
                for (let i = 0; i < seeds.length; i++) {
                    const dx = x - seeds[i][0],
                        dy = (y - seeds[i][1]) * 1.4;
                    const d = dx * dx + dy * dy;
                    if (d < d0) ((d0 = d), (best = i));
                }
                cell[y * cols + x] = best;
            }
        for (let y = 0; y < rows; y++)
            for (let x = 0; x < cols; x++) {
                const i = cell[y * cols + x];
                const seam =
                    (x + 1 < cols && cell[y * cols + x + 1] !== i) || (y + 1 < rows && cell[(y + 1) * cols + x] !== i);
                const lip = y > 0 && cell[(y - 1) * cols + x] !== i;
                g.fillStyle = seam
                    ? tone(-0.4)
                    : lip
                      ? tone(0.1)
                      : tone(seeds[i][2] < 0 ? seeds[i][2] : seeds[i][2] * 0.6);
                g.fillRect(x * C, y * C, C, C);
            }
    } else if (style === "marble") {
        // Smooth, cloudy rock with wandering, occasionally forking light veins.
        for (let i = 0; i < 60; i++) {
            const x = r() * BW,
                y = r() * BH,
                rad = 20 + r() * 50;
            const grad = g.createRadialGradient(x, y, 0, x, y, rad);
            grad.addColorStop(0, r() < 0.5 ? tone(0.06) : tone(-0.1));
            grad.addColorStop(1, "rgba(0,0,0,0)");
            g.fillStyle = grad;
            g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
        }
        for (let i = 0; i < 16; i++) {
            let x = r() * BW,
                y = r() * BH,
                a = r() * Math.PI * 2;
            const len = 60 + r() * 160;
            g.fillStyle = tone(0.06 + r() * 0.1);
            for (let k = 0; k < len; k++) {
                a += (r() - 0.5) * 0.5;
                x += Math.cos(a);
                y += Math.sin(a);
                g.fillRect(Math.floor(x), Math.floor(y), 1, 1);
                if (r() < 0.01) a += (r() - 0.5) * 2;
            }
        }
    } else if (style === "rubble") {
        g.fillStyle = tone(-0.25);
        g.fillRect(0, 0, BW, BH);
        for (let i = 0; i < 900; i++) {
            const x = r() * BW,
                y = r() * BH,
                rad = 3 + r() * 6;
            g.fillStyle = shade(r, 0.16);
            g.beginPath();
            g.ellipse(x, y, rad, rad * (0.6 + r() * 0.4), r() * 3, 0, Math.PI * 2);
            g.fill();
            g.fillStyle = tone(0.08);
            g.fillRect(Math.floor(x - rad / 2), Math.floor(y - rad / 2), Math.ceil(rad), 1);
        }
    } else if (style === "mud") {
        // Packed mud: dark, soft blotches, seep streaks running down, and embedded pebbles.
        g.fillStyle = "rgba(20,10,0,0.3)";
        g.fillRect(0, 0, BW, BH);
        for (let i = 0; i < 300; i++) {
            g.fillStyle = shade(r, 0.08);
            g.beginPath();
            g.ellipse(r() * BW, r() * BH, 6 + r() * 18, 3 + r() * 8, 0, 0, Math.PI * 2);
            g.fill();
        }
        g.fillStyle = tone(-0.18);
        for (let i = 0; i < 70; i++)
            g.fillRect(Math.floor(r() * BW), Math.floor(r() * BH), 2, 10 + Math.floor(r() * 40));
        for (let i = 0; i < 160; i++) {
            const x = Math.floor(r() * BW),
                y = Math.floor(r() * BH);
            g.fillStyle = tone(0.12);
            g.fillRect(x, y, 2, 2);
            g.fillStyle = tone(-0.3);
            g.fillRect(x, y + 2, 2, 1);
        }
    } else if (style === "fissured") {
        // Solid rock split by long cracks, each with a faint lit lip.
        for (let i = 0; i < 300; i++) {
            g.fillStyle = shade(r, 0.08);
            g.fillRect(Math.floor(r() * BW), Math.floor(r() * BH), 4 + Math.floor(r() * 12), 3 + Math.floor(r() * 8));
        }
        for (let i = 0; i < 18; i++) {
            let x = r() * BW,
                y = r() * BH,
                a = r() * Math.PI * 2;
            for (let k = 0, len = 40 + r() * 140; k < len; k++) {
                a += (r() - 0.5) * 0.9;
                x += Math.cos(a) * 1.5;
                y += Math.sin(a) * 1.5;
                g.fillStyle = tone(-0.32);
                g.fillRect(Math.floor(x), Math.floor(y), 1, 1);
                g.fillStyle = tone(0.06);
                g.fillRect(Math.floor(x), Math.floor(y) - 1, 1, 1);
            }
        }
    } else {
        // Rock: rough-hewn blotches and short chisel marks.
        for (let i = 0; i < 500; i++) {
            g.fillStyle = shade(r, 0.1);
            g.fillRect(Math.floor(r() * BW), Math.floor(r() * BH), 2 + Math.floor(r() * 8), 2 + Math.floor(r() * 6));
        }
        g.fillStyle = tone(-0.22);
        for (let i = 0; i < 260; i++)
            g.fillRect(Math.floor(r() * BW), Math.floor(r() * BH), 3 + Math.floor(r() * 6), 1);
    }
}

function feature(g: Ctx, glow: Ctx, r: () => number, th: Theme) {
    const accent = `#${new THREE.Color(th.mote).getHexString()}`;
    const vein = `#${new THREE.Color(th.gem).getHexString()}`;
    if (th.back === "plain") return;
    if (th.back === "strata") {
        // Wavy sediment layers across the whole wall.
        for (let k = 0; k < 9; k++) {
            const y0 = (k + r()) * (BH / 9),
                amp = 3 + r() * 8,
                f = 0.01 + r() * 0.02,
                ph = r() * 6;
            g.fillStyle = k % 2 ? "rgba(0,0,0,0.12)" : "rgba(255,255,255,0.06)";
            g.beginPath();
            g.moveTo(0, BH);
            for (let x = 0; x <= BW; x += 8) g.lineTo(x, y0 + Math.sin(x * f + ph) * amp);
            g.lineTo(BW, BH);
            g.fill();
        }
    } else if (th.back === "cave") {
        // Stalactites from the ceiling, stalagmites from the floor (dark silhouettes).
        g.fillStyle = "rgba(0,0,0,0.42)";
        for (let x = 0; x < BW; x += 6 + r() * 18) {
            const w = 6 + r() * 14,
                h = 10 + r() * 50;
            g.beginPath();
            g.moveTo(x, 16);
            g.lineTo(x + w / 2, 16 + h);
            g.lineTo(x + w, 16);
            g.fill();
            if (r() < 0.5) {
                const h2 = 6 + r() * 26;
                g.beginPath();
                g.moveTo(x, BH - 16);
                g.lineTo(x + w / 2, BH - 16 - h2);
                g.lineTo(x + w, BH - 16);
                g.fill();
            }
        }
    } else if (th.back === "stars") {
        g.fillStyle = "rgba(0,0,0,0.3)";
        g.fillRect(0, 0, BW, BH);
        // Glowworms: clusters of tiny lights, brighter toward the ceiling.
        for (let c = 0; c < 22; c++) {
            const cx = r() * BW,
                cy = 16 + r() * r() * (BH - 32);
            for (let i = 0; i < 12; i++) {
                const x = Math.floor(cx + (r() - 0.5) * 60),
                    y = Math.floor(cy + (r() - 0.5) * 30),
                    s = r() < 0.2 ? 2 : 1;
                for (const ctx of [g, glow]) {
                    ctx.fillStyle = accent;
                    ctx.globalAlpha = 0.5 + r() * 0.5;
                    ctx.fillRect(x, y, s, s);
                }
            }
        }
        g.globalAlpha = glow.globalAlpha = 1;
    } else if (th.back === "roots") {
        // Roots hanging from the ceiling: wavering strands that fork and taper as they go down.
        const strand = (x: number, y: number, len: number, w: number) => {
            let a = Math.PI / 2;
            for (let k = 0; k < len; k++) {
                a += (r() - 0.5) * 0.25 + (Math.PI / 2 - a) * 0.05;
                x += Math.cos(a);
                y += Math.sin(a);
                g.fillStyle = "rgba(30,16,6,0.4)";
                g.fillRect(Math.floor(x), Math.floor(y), Math.max(1, Math.round(w * (1 - k / len))), 1);
                if (w > 1.5 && r() < 0.012) strand(x, y, (len - k) * 0.6, w * 0.6);
            }
        };
        for (let x = r() * 30; x < BW; x += 20 + r() * 50) strand(x, 16, 30 + r() * 110, 2 + r() * 3);
    } else if (th.back === "veins") {
        // Ore veins: jagged glowing seams with nuggets along them.
        for (let i = 0; i < 7; i++) {
            let x = r() * BW,
                y = 16 + r() * (BH - 32),
                a = (r() - 0.5) * 1.2;
            const len = 80 + r() * 200;
            for (let k = 0; k < len; k++) {
                a += (r() - 0.5) * 0.6;
                x += Math.cos(a) * 1.5;
                y += Math.sin(a);
                const s = r() < 0.06 ? 3 : 2;
                for (const ctx of [g, glow]) {
                    ctx.fillStyle = vein;
                    ctx.globalAlpha = ctx === g ? 0.4 : 0.2;
                    ctx.fillRect(Math.floor(x), Math.floor(y), s, s);
                }
            }
        }
        g.globalAlpha = glow.globalAlpha = 1;
    }
}

export function backdropTextures(th: Theme, seed: number) {
    const glowCanvas = document.createElement("canvas");
    glowCanvas.width = BW;
    glowCanvas.height = BH;
    const glow = glowCanvas.getContext("2d")!;
    glow.fillStyle = "#000";
    glow.fillRect(0, 0, BW, BH);
    const map = canvasTex(
        [BW, BH],
        (g, r) => {
            const grad = g.createLinearGradient(0, 0, 0, BH);
            th.bars.forEach((s, i) => grad.addColorStop(i / (th.bars.length - 1), s));
            g.fillStyle = grad;
            g.fillRect(0, 0, BW, BH);
            // Quantise into flat bands (the copper-list look), desaturated so the wall stays calm.
            const img = g.getImageData(0, 0, 1, BH).data;
            for (let y = 0; y < BH; y += 8) {
                const [R, G, B] = [img[y * 4], img[y * 4 + 1], img[y * 4 + 2]];
                const l = 0.3 * R + 0.59 * G + 0.11 * B;
                const mix = (c: number) => Math.round(l + (c - l) * BACKDROP_SATURATION);
                g.fillStyle = `rgb(${mix(R)},${mix(G)},${mix(B)})`;
                g.fillRect(0, y, BW, 8);
            }
            // Rock and features go on their own layer, blended in softly: the wall is a backdrop,
            // and the level in front of it must always stand out.
            const canvas = () => {
                const c = document.createElement("canvas");
                c.width = BW;
                c.height = BH;
                return [c, c.getContext("2d")!] as const;
            };
            const [layer, lg] = canvas();
            wall(lg, r, th.wall);
            // A mottled mix: soft patches of a second rock style (seeded) blended into the first.
            const others = WALL_STYLES.filter((w) => w !== th.wall);
            const [patch, pg] = canvas();
            wall(pg, r, others[Math.floor(r() * others.length)]);
            const [mask, mg] = canvas();
            for (let i = 0; i < 9; i++) {
                const x = r() * BW,
                    y = r() * BH,
                    rad = 40 + r() * 90;
                const m = mg.createRadialGradient(x, y, 0, x, y, rad);
                m.addColorStop(0, "rgba(0,0,0,1)");
                m.addColorStop(1, "rgba(0,0,0,0)");
                mg.fillStyle = m;
                mg.fillRect(x - rad, y - rad, rad * 2, rad * 2);
            }
            pg.globalCompositeOperation = "destination-in";
            pg.drawImage(mask, 0, 0);
            lg.drawImage(patch, 0, 0);
            feature(lg, glow, r, th);
            g.globalAlpha = BACKDROP_DETAIL;
            g.drawImage(layer, 0, 0);
            g.globalAlpha = 1;
        },
        seed
    );
    const glowTex = new THREE.CanvasTexture(glowCanvas);
    glowTex.magFilter = THREE.NearestFilter;
    glowTex.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
    return { map, glow: glowTex };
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

function px(g: Ctx, x: number, y: number, w = 1, h = 1) {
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
