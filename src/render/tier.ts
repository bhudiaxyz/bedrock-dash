/**
 * Tier — GPU classification into four quality tiers and the per-tier settings table.
 *
 * Purpose
 *   Scales visual cost to the device so older phones and laptops stay smooth while current
 *   desktops get the full look. A cave of voxels is cheap, so the tiers only trade
 *   resolution, anti-aliasing, bloom and particle count.
 *     high         desktop discrete GPU / Apple Silicon: DPR 2, 4x MSAA, bloom, soft shadows,
 *                  AO, 8x anisotropic filtering, image-based light, uncapped frame rate
 *     mobile-high  flagship phone / tablet (Adreno 730+, Xclipse, Mali-G710+), any WebGL2 iPad /
 *                  iPhone: DPR 2 (≤ 3.7 MP), 2x MSAA, bloom, soft shadows (redrawn every other
 *                  frame), 4x aniso, image-based light, 60 fps cap
 *     mid          modern integrated GPU, 2019-23 phones: DPR 1.5 (≤ 2.1 MP), 2x MSAA, bloom,
 *                  hard shadows (every other frame), 4x aniso, image-based light, 60 fps
 *     low          older Intel UHD/HD, budget phones, software GL: DPR 1, no MSAA, no bloom, 60 fps
 *   Every tier but low meshes 2 micro voxels per macro voxel (voxelSub; low: 1). A third level
 *   would be under 3 px on screen at the game's camera distance (a cell is about 64 px tall on
 *   an 800 px screen), so it would cost triangles and boot time for nothing visible.
 *
 * Operations
 *   - TIER_SETTINGS: one row per tier.
 *   - classifyGpu(probe): pure mapping from {renderer string, mobile, cores, memGB} to a tier
 *     (the same rules as the sibling thrust-force project, asserted there against real strings).
 *   - detectTier(choice?): `?tier=high|mobile-high|mid|low` override, else probes a throwaway
 *     WebGL2 context (returns 'none' without WebGL2), then Options' choice (high, mid or low; high
 *     is mobile-high on phones and tablets) or, on auto, classifies UNMASKED_RENDERER_WEBGL.
 *   - Governor: steps quality down at runtime if frames stay slow (resolution, then bloom,
 *     then shadows), so a wrong guess on an old phone or tablet still ends up smooth.
 *
 * Usage
 *   main.ts: const tier = detectTier(save.quality); new View(el, TIER_SETTINGS[tier]).
 *
 * See also: render/view.ts, main.ts; CONTRIBUTING.md "10. Quality tiers".
 */
export type Tier = "high" | "mobile-high" | "mid" | "low";

export interface TierSettings {
    /** Max device pixel ratio for the drawing buffer. */
    dprCap: number;
    /** Drawing-buffer pixel budget: DPR drops further on big screens (iPad Pro, 4K) to stay under it. */
    maxPixels: number;
    /** Render-rate cap (0 = the display's rate). The view interpolates 8 Hz ticks, so 60 fps is plenty on phones. */
    maxFps: number;
    /** Soft (PCF) shadow edges. */
    softShadows: boolean;
    /** MSAA samples on the post-processing render target (0 = off). */
    msaa: number;
    bloom: boolean;
    /** Key light shadow map edge in px (0 = no shadows). */
    shadowMap: number;
    particles: number;
    /** Ground-truth ambient occlusion (GTAOPass): contact shadows where blocks meet. */
    ao: boolean;
    /** Micro voxels per macro voxel on every model (render/voxel.ts SUB; 1 = macro only). */
    voxelSub: number;
    /** Most anisotropic filtering on the cave's textures (1 = off; capped by the GPU). */
    anisotropy: number;
    /** The shadow map is redrawn every this many frames (1 = every frame; rocks move at 8 ticks a second). */
    shadowEvery: number;
    /** Image-based light (a small prefiltered room): soft reflections on steel, rivets, keys and gems. */
    envLight: boolean;
    /** Extra particle touches: star sparkles off glinting gems, grit shed by falling rocks. */
    extraFx: boolean;
}

const MP = 1e6;
export const TIER_SETTINGS: Record<Tier, TierSettings> = {
    high: {
        dprCap: 2,
        maxPixels: 8.3 * MP,
        maxFps: 0,
        msaa: 4,
        bloom: true,
        shadowMap: 2048,
        softShadows: true,
        particles: 600,
        ao: true,
        voxelSub: 2,
        anisotropy: 8,
        shadowEvery: 1,
        envLight: true,
        extraFx: true,
    },
    "mobile-high": {
        dprCap: 2,
        maxPixels: 3.7 * MP,
        maxFps: 60,
        msaa: 2,
        bloom: true,
        shadowMap: 1024,
        softShadows: true,
        particles: 400,
        ao: false,
        voxelSub: 2,
        anisotropy: 4,
        shadowEvery: 2,
        envLight: true,
        extraFx: true,
    },
    mid: {
        dprCap: 1.5,
        maxPixels: 2.1 * MP,
        maxFps: 60,
        msaa: 2,
        bloom: true,
        // Hard-edged (no PCF softening); the Governor turns them off if frames run slow.
        shadowMap: 1024,
        softShadows: false,
        particles: 400,
        ao: false,
        voxelSub: 2,
        anisotropy: 4,
        shadowEvery: 2,
        envLight: true,
        extraFx: true,
    },
    low: {
        dprCap: 1,
        maxPixels: 1.3 * MP,
        maxFps: 60,
        msaa: 0,
        bloom: false,
        shadowMap: 0,
        softShadows: false,
        particles: 200,
        ao: false,
        voxelSub: 1,
        anisotropy: 1,
        shadowEvery: 1,
        envLight: false,
        extraFx: false,
    },
};

/** Mobile GPU generations at which a tier starts (model numbers from the renderer string). */
const ADRENO_HIGH = 730,
    ADRENO_MID = 630,
    MALI_HIGH = 710,
    MALI_MID = 76;

export interface GpuProbe {
    renderer: string;
    mobile: boolean;
    cores: number;
    memGB?: number;
}

export function classifyGpu(p: GpuProbe): Tier {
    const r = p.renderer.toLowerCase();
    if (/swiftshader|llvmpipe|software|basic render/.test(r) || (p.memGB ?? 8) <= 2) return "low";
    if (p.mobile) {
        // Every WebGL2-capable iOS / iPadOS device (A10+, 2016-) starts at mobile-high; the
        // pixel budget and the Governor catch the oldest. Safari under-reports cores, so check Apple first.
        if (/apple/.test(r)) return "mobile-high";
        // PowerVR (MediaTek Helio and other budget SoCs): low, whatever the core count.
        if (/powervr/.test(r)) return "low";
        // Adreno: 730+ flagships (8 Gen 1 on, e.g. the Galaxy S22) are mobile-high; the 7xx below
        // that are mid-range parts (7-series Snapdragons), mid with the 640-6xx flagships of 2019-21.
        const adreno = /adreno[^0-9]*(\d{3})/.exec(r);
        if (adreno) return +adreno[1] >= ADRENO_HIGH ? "mobile-high" : +adreno[1] >= ADRENO_MID ? "mid" : "low";
        if (/xclipse|immortalis/.test(r)) return "mobile-high";
        const mali = /mali-g(\d+)/.exec(r);
        if (mali) return +mali[1] >= MALI_HIGH ? "mobile-high" : +mali[1] >= MALI_MID ? "mid" : "low";
        return p.cores >= 8 ? "mid" : "low";
    }
    if (p.cores <= 2) return "low";
    // Entry-level / old discrete GPUs (GTX 9xx, 1030-1050, MX, GT): mid rather than high.
    if (/gtx ?(9\d\d|10[3-5]0)|\bmx ?\d{2,3}\b|\bgt ?\d{3,4}\b|rx ?5[56]0\b/.test(r)) return "mid";
    // Safari reports "Apple GPU" on every Mac, Intel ones included: Apple Silicon has 8+ cores.
    if (/apple gpu/.test(r)) return p.cores >= 8 ? "high" : "mid";
    if (/nvidia|geforce|rtx|radeon (rx|pro)|\brx ?\d{3,4}|apple m\d|arc\(tm\) a\d{3}/.test(r)) return "high";
    if (/arc|iris|radeon|vega/.test(r)) return "mid";
    if (/intel/.test(r)) return "low";
    return p.cores >= 8 ? "mid" : "low";
}

/** `?tier=` wins, then (WebGL2 permitting) the player's choice, then the GPU probe. */
export function detectTier(choice: "auto" | "high" | "mid" | "low" = "auto"): Tier | "none" {
    const forced = new URLSearchParams(location.search).get("tier");
    if (forced && forced in TIER_SETTINGS) return forced as Tier;
    let renderer = "";
    try {
        const gl = document.createElement("canvas").getContext("webgl2", { powerPreference: "high-performance" });
        if (!gl) return "none";
        const dbg = gl.getExtension("WEBGL_debug_renderer_info");
        renderer = String(gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || "");
        gl.getExtension("WEBGL_lose_context")?.loseContext();
    } catch {
        return "none";
    }
    const ua = navigator.userAgent;
    const mobile = /Mobi|Android|iPad|iPhone/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    if (choice !== "auto") return choice === "high" && mobile ? "mobile-high" : choice;
    return classifyGpu({
        renderer,
        mobile,
        cores: navigator.hardwareConcurrency || 4,
        memGB: (navigator as { deviceMemory?: number }).deviceMemory,
    });
}

/**
 * Governor: a safety net under the tier guess. Fed the time between rendered frames, it asks
 * for one step down (onStep) when the average stays slower than SLOW_MS for WINDOW_S, then
 * waits a fresh window before judging again. Steps never go back up, so quality can't
 * oscillate. SLOW_MS sits below iOS Low Power Mode's 30 fps cap, which must not count as slow.
 * Frames over 250 ms are clamped to 250, so one stall can't trigger a step on its own.
 * reset() after a pause, a hidden tab or a cave build (shader and texture uploads hitch).
 */
export class Governor {
    static SLOW_MS = 38;
    static WINDOW_S = 3;
    private sum = 0;
    private n = 0;
    private elapsed = 0;

    private onStep: () => boolean;

    constructor(onStep: () => boolean) {
        this.onStep = onStep;
    }

    frame(ms: number) {
        if (ms <= 0) return;
        // Clamp, don't drop, long frames: one stall (GC, a cave build) barely moves the average,
        // but a device that is simply very slow (several hundred ms a frame) must still count.
        ms = Math.min(ms, 250);
        this.sum += ms;
        this.n++;
        this.elapsed += ms / 1000;
        if (this.elapsed < Governor.WINDOW_S) return;
        const slow = this.sum / this.n > Governor.SLOW_MS;
        this.reset();
        if (slow && !this.onStep()) this.frame = () => {}; // nothing left to shed
    }

    reset() {
        this.sum = this.n = this.elapsed = 0;
    }
}
