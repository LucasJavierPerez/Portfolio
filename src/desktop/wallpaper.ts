/**
 * Bayer 4×4 ordered-dither pixel-art wallpaper: sky gradient, cumulus clouds, sierras, a river band
 * with a drifting sailboat. Rendered at a low logical resolution and scaled with `image-rendering: pixelated`.
 * Module scope is DOM-free so the sky helpers can be unit-tested in Node.
 */

export type SkyTheme = 'day' | 'sunset' | 'night';
export const SKY_ORDER: readonly SkyTheme[] = ['day', 'sunset', 'night'];
export const SKY_LABELS: Record<SkyTheme, string> = { day: 'Día', sunset: 'Tarde', night: 'Noche' };

export function nextSky(sky: SkyTheme): SkyTheme {
  return SKY_ORDER[(SKY_ORDER.indexOf(sky) + 1) % SKY_ORDER.length];
}

export function isSkyTheme(v: unknown): v is SkyTheme {
  return typeof v === 'string' && (SKY_ORDER as readonly string[]).includes(v);
}

const STORAGE_KEY = 'lp.desktop.sky';

export function loadSky(storage?: Pick<Storage, 'getItem'>): SkyTheme {
  try {
    const store = storage ?? (typeof localStorage === 'undefined' ? undefined : localStorage);
    const v = store?.getItem(STORAGE_KEY);
    return isSkyTheme(v) ? v : 'day';
  } catch {
    return 'day';
  }
}

export function saveSky(sky: SkyTheme, storage?: Pick<Storage, 'setItem'>): void {
  try {
    const store = storage ?? (typeof localStorage === 'undefined' ? undefined : localStorage);
    store?.setItem(STORAGE_KEY, sky);
  } catch {
    /* storage unavailable (private mode, blocked): the choice simply isn't persisted */
  }
}

/** Classic Bayer 4×4 index matrix (0‥15). */
export const BAYER4: readonly (readonly number[])[] = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

/** Threshold in (0,1) for pixel (x,y). */
export function bayerThreshold(x: number, y: number): number {
  return (BAYER4[y & 3][x & 3] + 0.5) / 16;
}

interface Palette {
  sky: [string, string, string];
  cloud: string;
  cloudShade: string;
  cloudEdge: string | null;
  farRidge: string;
  nearRidge: string;
  haze: string;
  water: [string, string];
  sparkle: string;
  land: [string, string];
  treeDark: string;
  treeLight: string;
  sail: string;
  hull: string;
  sun: string | null;
  sunHalo: string;
}

const PALETTES: Record<SkyTheme, Palette> = {
  day: {
    sky: ['#4A9BD1', '#8EC9EC', '#D5EFFC'],
    cloud: '#FFFFFF',
    cloudShade: '#D3E6F2',
    cloudEdge: null,
    farRidge: '#8FB0C4',
    nearRidge: '#6E94A8',
    haze: '#C9E4F2',
    water: ['#5CC0C8', '#2E8FA6'],
    sparkle: '#EAFBFF',
    land: ['#86AD5E', '#5E8446'],
    treeDark: '#3F7040',
    treeLight: '#6AA457',
    sail: '#FBF7EC',
    hull: '#8B4A2B',
    sun: '#FFF4BD',
    sunHalo: '#EAF7FF',
  },
  sunset: {
    sky: ['#3E4A7A', '#C96B4B', '#F4B86A'],
    cloud: '#FFD9A0',
    cloudShade: '#C96B4B',
    cloudEdge: '#F4B86A',
    farRidge: '#8A5A94',
    nearRidge: '#4C2F66',
    haze: '#E08A5E',
    water: ['#F4B86A', '#B8584A'],
    sparkle: '#FFE6A8',
    land: ['#5A3F5E', '#33233F'],
    treeDark: '#2A1B38',
    treeLight: '#4A3558',
    sail: '#FFE3B3',
    hull: '#4A2438',
    sun: '#FFE29A',
    sunHalo: '#F7C27B',
  },
  night: {
    sky: ['#121C36', '#22345E', '#384C78'],
    cloud: '#4A5E8E',
    cloudShade: '#2E4070',
    cloudEdge: '#6C80B0',
    farRidge: '#2A3C66',
    nearRidge: '#1A2850',
    haze: '#2E4272',
    water: ['#2C4270', '#142040'],
    sparkle: '#C9D8FF',
    land: ['#142038', '#0C1424'],
    treeDark: '#08101E',
    treeLight: '#16243E',
    sail: '#A9B8DE',
    hull: '#2A1D2C',
    sun: null,
    sunHalo: '#384C78',
  },
};

const hex = (c: string): number => {
  const n = parseInt(c.slice(1), 16);
  // ImageData is RGBA bytes; on little-endian a Uint32 view is 0xAABBGGRR.
  return (0xff << 24) | (((n & 0xff) << 16) >>> 0) | (n & 0xff00) | ((n >> 16) & 0xff);
};
const INK = hex('#1B1E1D');

const hash = (a: number, b: number, c = 0): number => {
  let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const mod = (a: number, n: number): number => ((a % n) + n) % n;

/** Ordered-dither pick between two packed colours at mix fraction f (0 → a, 1 → b). */
const dither = (a: number, b: number, f: number, x: number, y: number): number => (f > bayerThreshold(x, y) ? b : a);

interface CloudDef {
  seed: number;
  y: number;
  speed: number;
  puffs: { dx: number; dy: number; r: number }[];
  half: number;
  top: number;
  bottom: number;
}

const SAIL = [
  '....o....',
  '...oso...',
  '...osso..',
  '..ossso..',
  '..osssso.',
  '.ossssso.',
  '....o....',
  'ohhhhhhho',
  '.ohhhhho.',
  '..ooooo..',
];

class Scene {
  readonly w: number;
  readonly h: number;
  private readonly pal: Palette;
  private readonly sky: SkyTheme;
  private readonly base: Uint32Array;
  /** 1 where the pixel is open water (so sparkles never paint over trees). */
  private readonly waterMask: Uint8Array;
  private readonly horizon: number;
  private readonly waterTop: number;
  private readonly waterBot: number;
  private readonly clouds: CloudDef[] = [];
  private readonly stars: { x: number; y: number; phase: number; big: boolean; dim: boolean }[] = [];
  private readonly sunPos: { x: number; y: number; r: number } | null;
  private readonly moonX: number;
  private readonly moonY: number;
  private readonly moonR: number;
  private readonly p: {
    farRidge: number;
    nearRidge: number;
    haze: number;
    cloud: number;
    cloudShade: number;
    cloudEdge: number;
    sparkle: number;
    waterA: number;
    waterB: number;
    sail: number;
    hull: number;
    star: number;
    starDim: number;
    water: number;
  };

  constructor(w: number, h: number, sky: SkyTheme) {
    this.w = w;
    this.h = h;
    this.sky = sky;
    this.pal = PALETTES[sky];
    this.horizon = Math.floor(h * 0.6);
    this.waterTop = Math.floor(h * 0.63);
    this.waterBot = Math.floor(h * 0.79);
    this.base = new Uint32Array(w * h);
    this.waterMask = new Uint8Array(w * h);
    const pal = this.pal;
    this.p = {
      farRidge: hex(pal.farRidge),
      nearRidge: hex(pal.nearRidge),
      haze: hex(pal.haze),
      cloud: hex(pal.cloud),
      cloudShade: hex(pal.cloudShade),
      cloudEdge: hex(pal.cloudEdge ?? pal.cloud),
      sparkle: hex(pal.sparkle),
      waterA: hex(pal.water[0]),
      waterB: hex(pal.water[1]),
      sail: hex(pal.sail),
      hull: hex(pal.hull),
      star: hex('#F4F7FF'),
      starDim: hex('#9FB2E0'),
      water: hex(pal.water[0]),
    };
    this.moonX = Math.round(w * 0.74);
    this.moonY = Math.round(this.horizon * 0.26);
    this.moonR = clamp(Math.round(h / 30), 6, 11);
    this.sunPos =
      sky === 'night'
        ? null
        : sky === 'sunset'
          ? { x: Math.round(w * 0.5), y: this.horizon - Math.round(h * 0.075), r: clamp(Math.round(h / 24), 7, 13) }
          : { x: Math.round(w * 0.62), y: Math.round(this.horizon * 0.2), r: clamp(Math.round(h / 40), 4, 8) };
    this.buildClouds();
    this.buildStars();
    this.buildBase();
  }

  private ridgeFar(x: number): number {
    const u = (x / this.w) * Math.PI * 2;
    const amp = this.h * 0.07;
    const v = 0.5 * Math.sin(u * 1.3 + 0.4) + 0.32 * Math.sin(u * 2.9 + 1.9) + 0.18 * Math.sin(u * 6.1 + 0.7);
    return Math.floor(this.horizon - amp * (1.1 + v));
  }

  private ridgeNear(x: number): number {
    const u = (x / this.w) * Math.PI * 2;
    const amp = this.h * 0.045;
    const v = 0.55 * Math.sin(u * 1.8 + 3.1) + 0.3 * Math.sin(u * 4.3 + 0.2) + 0.15 * Math.sin(u * 9.7 + 2.4);
    return Math.floor(this.horizon + 2 - amp * (0.7 + v));
  }

  private buildClouds(): void {
    const n = Math.max(3, Math.round(this.w / 85));
    for (let i = 0; i < n; i++) {
      const seed = hash(i, 11, 3);
      const size = 18 + Math.floor(hash(i, 5, 9) * 18);
      const puffCount = 4 + Math.floor(hash(i, 7, 1) * 3);
      const puffs: CloudDef['puffs'] = [];
      let top = 0;
      let bottom = 0;
      for (let k = 0; k < puffCount; k++) {
        const t = puffCount === 1 ? 0 : k / (puffCount - 1);
        const dx = Math.round((t - 0.5) * size * 2);
        const r = Math.round(size * (0.28 + 0.22 * Math.sin(t * Math.PI) + hash(i, k, 2) * 0.1));
        const dy = -Math.round(r * 0.35 * Math.sin(t * Math.PI + hash(i, k, 4)));
        puffs.push({ dx, dy, r });
        top = Math.min(top, dy - r);
        bottom = Math.max(bottom, dy + Math.round(r * 0.6));
      }
      puffs.push({ dx: 0, dy: Math.round(size * 0.12), r: Math.round(size * 0.42) });
      this.clouds.push({
        seed,
        y: Math.round(this.h * (0.08 + 0.3 * ((i * 0.618 + hash(i, 1, 1) * 0.3) % 1))),
        speed: 0.6 + hash(i, 2, 8) * 1.4,
        puffs,
        half: size + 12,
        top,
        bottom,
      });
    }
  }

  private buildStars(): void {
    if (this.sky !== 'night') return;
    const count = Math.floor(this.w * this.horizon * 0.0016);
    for (let i = 0; i < count; i++) {
      this.stars.push({
        x: Math.floor(hash(i, 1, 77) * this.w),
        y: Math.floor(hash(i, 2, 77) * this.horizon * 0.82),
        phase: hash(i, 3, 77) * 10,
        big: i % 11 === 0,
        dim: hash(i, 4, 77) > 0.55,
      });
    }
  }

  private buildBase(): void {
    const { w, h, base, pal, p, horizon, waterTop, waterBot } = this;
    const sky = pal.sky.map(hex);
    const water = pal.water.map(hex);
    const land = pal.land.map(hex);

    // Sky gradient (3 stops, ordered dither between neighbours)
    for (let y = 0; y < horizon + 6; y++) {
      const t = clamp(y / horizon, 0, 1);
      const seg = t < 0.5 ? 0 : 1;
      const f = t < 0.5 ? t / 0.5 : (t - 0.5) / 0.5;
      for (let x = 0; x < w; x++) base[y * w + x] = dither(sky[seg], sky[seg + 1], f, x, y);
    }

    // Moon / halo (night) and sun (day, sunset)
    if (this.sky === 'night') this.paintMoon();
    if (this.sunPos) this.paintSun(this.sunPos);

    // Far sierras
    for (let x = 0; x < w; x++) {
      const top = this.ridgeFar(x);
      const slope = this.ridgeFar(x - 3) - this.ridgeFar(x + 3);
      for (let y = top; y < horizon + 3; y++) {
        const k = (y - top) / Math.max(1, horizon + 3 - top);
        let c = dither(p.farRidge, p.haze, 0.15 + k * 0.7, x, y);
        if (y - top < 2) c = hex(lighten(pal.farRidge, 0.18));
        else if (slope < 0 && y - top < 9) c = dither(c, hex(darken(pal.farRidge, 0.16)), 0.5, x, y);
        base[y * w + x] = c;
      }
    }
    // Near sierras
    for (let x = 0; x < w; x++) {
      const top = this.ridgeNear(x);
      const slope = this.ridgeNear(x - 3) - this.ridgeNear(x + 3);
      for (let y = top; y < waterTop; y++) {
        const k = (y - top) / Math.max(1, waterTop - top);
        let c = dither(p.nearRidge, p.farRidge, k * 0.45, x, y);
        if (y - top < 2) c = hex(lighten(pal.nearRidge, 0.2));
        else if (slope < 0 && y - top < 8) c = dither(c, hex(darken(pal.nearRidge, 0.2)), 0.55, x, y);
        base[y * w + x] = c;
      }
    }

    // River / lake band
    for (let y = waterTop; y < waterBot; y++) {
      const t = (y - waterTop) / Math.max(1, waterBot - waterTop);
      for (let x = 0; x < w; x++) {
        let c = dither(water[0], water[1], t, x, y);
        // soft reflection of the sierras just under the horizon
        const refl = y - waterTop;
        if (refl < 6 && dither(0, 1, (1 - refl / 6) * 0.55, x + 1, y) === 1) c = p.nearRidge;
        base[y * w + x] = c;
        this.waterMask[y * w + x] = 1;
      }
    }

    // Foreground land (grass bank)
    for (let y = waterBot; y < h; y++) {
      const t = clamp((y - waterBot) / Math.max(1, h - waterBot), 0, 1);
      for (let x = 0; x < w; x++) {
        let c = dither(land[0], land[1], t, x, y);
        if (y - waterBot < 1) c = hex(lighten(pal.land[0], 0.2));
        else if (hash(x, y, 5) < 0.035) c = hex(darken(pal.land[1], 0.12));
        base[y * w + x] = c;
      }
    }

    // Willow-ish trees along the bank
    const treeCount = Math.max(3, Math.round(w / 55));
    for (let i = 0; i < treeCount; i++) {
      const x = Math.round(((i + 0.3 + hash(i, 9, 4) * 0.5) / treeCount) * w);
      this.paintTree(x, waterBot + 1 + Math.floor(hash(i, 3, 6) * Math.max(2, (h - waterBot) * 0.25)), 5 + Math.floor(hash(i, 8, 2) * 4));
    }
  }

  private paintMoon(): void {
    const { w, base, moonX } = this;
    const R = this.moonR;
    const cy = this.moonY;
    const halo = hex('#5D74AE');
    for (let y = cy - R * 3; y <= cy + R * 3; y++)
      for (let x = moonX - R * 3; x <= moonX + R * 3; x++) {
        if (x < 0 || y < 0 || x >= w || y >= this.h) continue;
        const d = Math.hypot(x - moonX, y - cy);
        if (d > R * 2.8) continue;
        const f = clamp(1 - (d - R) / (R * 1.8), 0, 1) * 0.5;
        if (f > 0 && f > bayerThreshold(x, y)) base[y * w + x] = halo;
      }
    const moon = hex('#F3EBC8');
    const shade = hex('#D9CF9E');
    for (let y = cy - R; y <= cy + R; y++)
      for (let x = moonX - R; x <= moonX + R; x++) {
        const inA = Math.hypot(x - moonX, y - cy) <= R;
        const inB = Math.hypot(x - (moonX + R * 0.5), y - (cy - R * 0.2)) <= R * 0.86;
        if (inA && !inB && x >= 0 && y >= 0 && x < w) base[y * w + x] = x < moonX - R * 0.55 && (x + y) % 2 === 0 ? shade : moon;
      }
  }

  private paintSun(s: { x: number; y: number; r: number }): void {
    const { w, base } = this;
    const halo = hex(this.pal.sunHalo);
    const core = hex(this.pal.sun ?? '#FFFFFF');
    for (let y = s.y - s.r * 3; y <= s.y + s.r * 3; y++)
      for (let x = s.x - s.r * 3; x <= s.x + s.r * 3; x++) {
        if (x < 0 || y < 0 || x >= w || y >= this.h) continue;
        const d = Math.hypot(x - s.x, y - s.y);
        if (d <= s.r) base[y * w + x] = core;
        else if (d < s.r * 2.8) {
          const f = (1 - (d - s.r) / (s.r * 1.8)) * 0.65;
          if (f > bayerThreshold(x, y)) base[y * w + x] = halo;
        }
      }
  }

  private paintTree(cx: number, baseY: number, r: number): void {
    const { w, h, base } = this;
    const dark = hex(this.pal.treeDark);
    const light = hex(this.pal.treeLight);
    const trunk = hex(darken(this.pal.treeDark, 0.2));
    for (let y = baseY - 3; y <= baseY; y++)
      if (y >= 0 && y < h && cx >= 0 && cx < w) {
        base[y * w + cx] = trunk;
        this.waterMask[y * w + cx] = 0;
      }
    const cy = baseY - 3 - Math.round(r * 0.8);
    for (let y = cy - r; y <= cy + r; y++)
      for (let x = cx - r - 1; x <= cx + r + 1; x++) {
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const dx = (x - cx) / (r + 1);
        const dy = (y - cy) / r;
        if (dx * dx + dy * dy > 1) continue;
        const lit = (-dx * 0.7 - dy * 0.7 + 1) / 2;
        base[y * w + x] = dither(dark, light, lit, x, y);
        this.waterMask[y * w + x] = 0;
      }
  }

  /** Render one frame into `out` (same length as base). `t` in seconds; static when reduced motion. */
  paint(out: Uint32Array, t: number): void {
    const { w, h, p, pal, horizon, waterTop, waterBot } = this;
    out.set(this.base);

    // Stars
    for (const s of this.stars) {
      const on = Math.floor(t * 1.4 + s.phase) % 6 !== 0;
      if (!on) continue;
      const c = s.dim ? p.starDim : p.star;
      out[s.y * w + s.x] = c;
      if (s.big) {
        if (s.x > 0) out[s.y * w + s.x - 1] = p.starDim;
        if (s.x < w - 1) out[s.y * w + s.x + 1] = p.starDim;
        if (s.y > 0) out[(s.y - 1) * w + s.x] = p.starDim;
        if (s.y < h - 1) out[(s.y + 1) * w + s.x] = p.starDim;
      }
    }

    // Clouds
    for (const c of this.clouds) {
      const span = w + c.half * 2;
      const cx = Math.round(mod(c.seed * span + t * c.speed, span) - c.half);
      for (let y = c.y + c.top; y <= c.y + c.bottom; y++) {
        if (y < 0 || y >= horizon) continue;
        for (let x = cx - c.half; x <= cx + c.half; x++) {
          if (x < 0 || x >= w) continue;
          if (!inCloud(c, x - cx, y - c.y)) continue;
          // the moon stays readable: clouds slip behind it
          if (this.sky === 'night' && Math.hypot(x - this.moonX, y - this.moonY) < this.moonR * 1.5) continue;
          const edge = !inCloud(c, x - cx, y - 1 - c.y);
          const f = clamp((y - c.y - c.top - 1) / Math.max(1, c.bottom - c.top), 0, 1);
          let col = dither(p.cloud, p.cloudShade, Math.max(0, f - 0.35) * 1.1, x, y);
          if (edge && pal.cloudEdge) col = p.cloudEdge;
          out[y * w + x] = col;
        }
      }
    }

    // Water ripples + sparkles
    const k = Math.floor(t * 2.4);
    const drift = Math.floor(t * 0.9);
    for (let y = waterTop; y < waterBot; y++) {
      const depth = (y - waterTop) / Math.max(1, waterBot - waterTop);
      const dir = y % 2 === 0 ? 1 : -1;
      for (let x = 0; x < w; x++) {
        if (!this.waterMask[y * w + x]) continue;
        const hx = x + dir * drift;
        if (hash(hx >> 3, y, 31) < 0.055 && (hx & 7) < 4) {
          out[y * w + x] = depth < 0.5 ? p.sparkle : p.waterA;
          continue;
        }
        if (hash(x >> 1, y, k + 100) < 0.008 + (1 - depth) * 0.01) {
          out[y * w + x] = p.sparkle;
          if (x + 1 < w && this.waterMask[y * w + x + 1]) out[y * w + x + 1] = p.sparkle;
        }
      }
    }
    // Sun / moon shimmer path on the water
    const lightX = this.sunPos ? this.sunPos.x : this.sky === 'night' ? this.moonX : -1;
    if (lightX >= 0) {
      for (let y = waterTop; y < waterBot; y += 2) {
        const spread = 2 + Math.floor(((y - waterTop) / Math.max(1, waterBot - waterTop)) * 8);
        const off = Math.round(Math.sin(t * 1.3 + y * 0.9) * 2);
        const len = 1 + ((hash(y, k, 3) * (spread / 2)) | 0);
        for (let i = 0; i < len; i++) {
          const x = lightX + off - (len >> 1) + i + Math.round((hash(y, 5, 5) - 0.5) * spread);
          if (x >= 0 && x < w && this.waterMask[y * w + x]) out[y * w + x] = p.sparkle;
        }
      }
    }

    // Sailboat
    const span = w + 40;
    const bx = Math.round(mod(w * 0.18 + t * 2.2, span) - 20);
    const by = Math.round(waterTop + (waterBot - waterTop) * 0.3) + (Math.sin(t * 1.4) > 0.3 ? 1 : 0);
    for (let r = 0; r < SAIL.length; r++) {
      const row = SAIL[r];
      for (let c = 0; c < row.length; c++) {
        const ch = row[c];
        if (ch === '.') continue;
        const x = bx + c;
        const y = by - SAIL.length + r + 2;
        if (x < 0 || x >= w || y < 0 || y >= h) continue;
        out[y * w + x] = ch === 'o' ? INK : ch === 's' ? p.sail : p.hull;
      }
    }
  }
}

function inCloud(c: CloudDef, dx: number, dy: number): boolean {
  for (const q of c.puffs) {
    const px = dx - q.dx;
    const py = (dy - q.dy) * 1.35;
    if (px * px + py * py <= q.r * q.r) return true;
  }
  return false;
}

function mix(a: string, b: number[], f: number): string {
  const n = parseInt(a.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v, i) => Math.round(v + (b[i] - v) * f));
  return '#' + ch.map((v) => v.toString(16).padStart(2, '0')).join('');
}
const lighten = (c: string, f: number): string => mix(c, [255, 255, 255], f);
const darken = (c: string, f: number): string => mix(c, [10, 12, 30], f);

export interface WallpaperOptions {
  reducedMotion: boolean;
  sky: SkyTheme;
}

export class Wallpaper {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly container: HTMLElement;
  private readonly reduced: boolean;
  private sky: SkyTheme;
  private scene: Scene | null = null;
  private image: ImageData | null = null;
  private view: Uint32Array | null = null;
  private timer = 0;
  private startedAt = 0;
  private observer: ResizeObserver | null = null;
  private visible = true;
  private readonly onVisibility = (): void => {
    this.visible = document.visibilityState !== 'hidden';
  };

  constructor(canvas: HTMLCanvasElement, opts: WallpaperOptions) {
    this.canvas = canvas;
    this.container = canvas.parentElement ?? document.body;
    this.ctx = canvas.getContext('2d');
    this.reduced = opts.reducedMotion;
    this.sky = opts.sky;
    canvas.style.imageRendering = 'pixelated';
  }

  start(): void {
    this.layout();
    this.observer = new ResizeObserver(() => this.layout());
    this.observer.observe(this.container);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.startedAt = performance.now();
    if (!this.reduced) this.timer = window.setInterval(() => this.tick(), 1000 / 10);
  }

  stop(): void {
    window.clearInterval(this.timer);
    this.observer?.disconnect();
    document.removeEventListener('visibilitychange', this.onVisibility);
  }

  setSky(sky: SkyTheme): void {
    if (sky === this.sky && this.scene) return;
    this.sky = sky;
    this.scene = null;
    this.layout(true);
  }

  getSky(): SkyTheme {
    return this.sky;
  }

  /** Logical resolution of the current scene (for diagnostics/tests). */
  size(): { w: number; h: number } {
    return { w: this.canvas.width, h: this.canvas.height };
  }

  private layout(force = false): void {
    if (!this.ctx) return;
    const cw = Math.max(1, this.container.clientWidth || window.innerWidth);
    const ch = Math.max(1, this.container.clientHeight || window.innerHeight);
    const scale = Math.max(2, Math.round(Math.max(cw, ch) / 480));
    const w = Math.ceil(cw / scale);
    const h = Math.ceil(ch / scale);
    if (!force && this.scene && this.scene.w === w && this.scene.h === h) return;
    this.canvas.width = w;
    this.canvas.height = h;
    this.canvas.style.width = `${w * scale}px`;
    this.canvas.style.height = `${h * scale}px`;
    this.scene = new Scene(w, h, this.sky);
    this.image = this.ctx.createImageData(w, h);
    this.view = new Uint32Array(this.image.data.buffer);
    this.draw(this.now());
  }

  private now(): number {
    return this.reduced ? 3 : (performance.now() - this.startedAt) / 1000;
  }

  private tick(): void {
    if (!this.visible) return;
    this.draw(this.now());
  }

  private draw(t: number): void {
    if (!this.scene || !this.image || !this.view || !this.ctx) return;
    this.scene.paint(this.view, t);
    this.ctx.putImageData(this.image, 0, 0);
  }
}
