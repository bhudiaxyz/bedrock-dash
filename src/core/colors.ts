/**
 * Colors — every named colour the game shares: fixed object colours (explosions, the exit, the
 * magic wall, sparks, stone), the first cave's look, and the UI colours.
 *
 * Purpose
 *   One value per colour, in one pure module (no imports), so the models, effects, textures,
 *   cave palettes (core/palette.ts), the cave editor's swatches and the CSS all reference the same
 *   constant instead of copies that drift apart.
 *
 * Operations
 *   - BOOM, BOOM_GEM, EXIT, MAGIC, EMBER: glowing things (bloomed through palette.ts hdr()).
 *   - ROCK, GRIT, DUST: boulder stone, stone chips and grit, dig and landing dust.
 *   - GEM, DIRT: the first cave's gem and earth (also the splash emblem's and the editor's).
 *   - KEY_GOLD: the key (model, its glow, the editor swatch).
 *   - UI: the interface colours, written into CSS custom properties (palette.ts applyUiColors).
 *   - cssHex(hex): a colour as a CSS "#rrggbb" string (the editor's swatches).
 *
 * Highlights
 *   - A colour only one file uses stays private to it, named; move it here when a second needs it.
 *   - Per-cave themes (dirt, wall, steel, gem, back wall) are in core/palette.ts.
 *
 * See also: core/palette.ts, render/view.ts, render/paint.ts, fx/effects.ts, ui/editor.ts.
 */

/** The first cave's gem (ice blue) and earth (ochre). */
export const GEM = 0x9af8ff,
    DIRT = 0xa0622d;

/** A creature's fiery explosion, and the gem-burst's (in the gem's ice blue). */
export const BOOM = 0xffa040,
    BOOM_GEM = GEM;

/** The open exit, the magic wall's glow, and hot orange (hunters' trailing embers, explosion sparks). */
export const EXIT = 0xfff07a,
    MAGIC = 0xc07aff,
    EMBER = 0xffb040;

/** Boulder stone (boulders, the emblem's pebbles, stones in the dirt), and grey stone chips and grit. */
export const ROCK = 0xb8b0a4,
    GRIT = 0x8a8278;

/** Dig and landing dust (dim, so additive sparks stay under the bloom threshold). */
export const DUST = 0x5a4632;

/** The key's gold. */
export const KEY_GOLD = 0xf0c040;

/** Interface colours (CSS custom properties --bg, --ink, …). */
export const UI = {
    bg: "#100c08",
    ink: "#f4ecd8",
    dim: "#b8a888",
    accent: "#eeee77",
    accent2: "#dd8855",
    gem: "#aaffee",
    danger: "#ff7777",
};

/** A 0xrrggbb colour as a CSS "#rrggbb" string. */
export const cssHex = (hex: number) => `#${hex.toString(16).padStart(6, "0")}`;
