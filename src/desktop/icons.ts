/**
 * Handcrafted 32×32 pixel-art icons, drawn with a tiny pixel-grid painter and emitted as
 * inline crisp-edge SVG (one <path> per colour). Every icon gets a 1px ink silhouette outline.
 */
import { BRANCH_ORDER, FEATURED_PROJECTS, PROJECTS, type BranchId } from '../data/projects';

export const INK = '#1B1E1D';
const PAPER = '#FBF7EC';
const CREAM = '#F4EFE2';
const WHITE = '#FFFFFF';
const GOLD = '#F6D365';
const GOLD_D = '#C8922B';
const TERRA = '#C54B2C';
const TERRA_L = '#E8845F';
const TERRA_D = '#9C3A20';
const GREEN = '#2B6E52';
const GREEN_M = '#4E9A6E';
const GREEN_L = '#8FCBA3';
const BLUE = '#236485';
const BLUE_M = '#4A9BD1';
const BLUE_L = '#8EC9EC';
const BLUE_XL = '#D5EFFC';
const NAVY = '#1E2A52';
const GRAY = '#9AA39F';
const GRAY_D = '#5B6460';
const BROWN = '#8B5A3C';
const BROWN_L = '#B98258';
const PINK = '#E57A9A';

type Cell = string | null;

class Px {
  readonly g: Cell[] = Array.from({ length: 1024 }, () => null);

  set(x: number, y: number, c: Cell): void {
    if (x < 0 || y < 0 || x > 31 || y > 31) return;
    this.g[y * 32 + x] = c;
  }

  get(x: number, y: number): Cell {
    if (x < 0 || y < 0 || x > 31 || y > 31) return null;
    return this.g[y * 32 + x] ?? null;
  }

  rect(x: number, y: number, w: number, h: number, c: Cell): void {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) this.set(xx, yy, c);
  }

  disc(cx: number, cy: number, r: number, c: Cell): void {
    for (let y = 0; y < 32; y++)
      for (let x = 0; x < 32; x++) {
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        if (dx * dx + dy * dy <= r * r) this.set(x, y, c);
      }
  }

  ell(cx: number, cy: number, rx: number, ry: number, c: Cell): void {
    for (let y = 0; y < 32; y++)
      for (let x = 0; x < 32; x++) {
        const dx = (x + 0.5 - cx) / rx;
        const dy = (y + 0.5 - cy) / ry;
        if (dx * dx + dy * dy <= 1) this.set(x, y, c);
      }
  }

  /** Elliptical ring (optionally rotated, clipped by `only` colour or `keep` predicate). */
  ring(
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    c: Cell,
    o: { t?: number; rot?: number; only?: Cell; keep?: (x: number, y: number) => boolean } = {},
  ): void {
    const t = o.t ?? 1;
    const cos = Math.cos(o.rot ?? 0);
    const sin = Math.sin(o.rot ?? 0);
    for (let y = 0; y < 32; y++)
      for (let x = 0; x < 32; x++) {
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        const u = dx * cos + dy * sin;
        const v = -dx * sin + dy * cos;
        const outer = (u / rx) ** 2 + (v / ry) ** 2;
        const inner = (u / Math.max(0.1, rx - t)) ** 2 + (v / Math.max(0.1, ry - t)) ** 2;
        if (outer > 1 || inner < 1) continue;
        if (o.only !== undefined && this.get(x, y) !== o.only) continue;
        if (o.keep && !o.keep(x, y)) continue;
        this.set(x, y, c);
      }
  }

  line(x0: number, y0: number, x1: number, y1: number, c: Cell): void {
    let x = Math.round(x0);
    let y = Math.round(y0);
    const xe = Math.round(x1);
    const ye = Math.round(y1);
    const dx = Math.abs(xe - x);
    const dy = -Math.abs(ye - y);
    const sx = x < xe ? 1 : -1;
    const sy = y < ye ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      this.set(x, y, c);
      if (x === xe && y === ye) break;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        x += sx;
      }
      if (e2 <= dx) {
        err += dx;
        y += sy;
      }
    }
  }

  path(pts: [number, number][], c: Cell): void {
    for (let i = 0; i < pts.length - 1; i++) this.line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], c);
  }

  poly(pts: [number, number][], c: Cell, only?: Cell): void {
    for (let y = 0; y < 32; y++)
      for (let x = 0; x < 32; x++) {
        if (only !== undefined && this.get(x, y) !== only) continue;
        const px = x + 0.5;
        const py = y + 0.5;
        let inside = false;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
          const [xi, yi] = pts[i];
          const [xj, yj] = pts[j];
          if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
        }
        if (inside) this.set(x, y, c);
      }
  }

  /** Recolour pixels currently `from` where the predicate holds. */
  recolor(from: Cell, to: Cell, pred: (x: number, y: number) => boolean): void {
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) if (this.get(x, y) === from && pred(x, y)) this.set(x, y, to);
  }

  outline(c: string = INK): void {
    const add: number[] = [];
    for (let y = 0; y < 32; y++)
      for (let x = 0; x < 32; x++) {
        if (this.get(x, y) !== null) continue;
        if (this.get(x - 1, y) || this.get(x + 1, y) || this.get(x, y - 1) || this.get(x, y + 1)) add.push(y * 32 + x);
      }
    for (const i of add) this.g[i] = c;
  }

  svg(): string {
    const byColor = new Map<string, string[]>();
    for (let y = 0; y < 32; y++) {
      let x = 0;
      while (x < 32) {
        const c = this.g[y * 32 + x];
        if (!c) {
          x++;
          continue;
        }
        let w = 1;
        while (x + w < 32 && this.g[y * 32 + x + w] === c) w++;
        const list = byColor.get(c) ?? [];
        list.push(`M${x} ${y}h${w}v1h-${w}z`);
        byColor.set(c, list);
        x += w;
      }
    }
    const paths = [...byColor.entries()].map(([c, d]) => `<path fill="${c}" d="${d.join('')}"/>`).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32" shape-rendering="crispEdges" aria-hidden="true" focusable="false">${paths}</svg>`;
  }
}

const starPoly = (cx: number, cy: number, ro: number, ri: number): [number, number][] =>
  Array.from({ length: 10 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 === 0 ? ro : ri;
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r] as [number, number];
  });

const sparkle = (p: Px, cx: number, cy: number, c: string, long = 2): void => {
  p.set(cx, cy, c);
  for (let i = 1; i <= long; i++) {
    p.set(cx - i, cy, c);
    p.set(cx + i, cy, c);
    p.set(cx, cy - i, c);
    p.set(cx, cy + i, c);
  }
};

type Painter = (p: Px) => void;

const PAINT: Record<string, Painter> = {
  // ── 3D topographic map slab with mountain + route trail ───────────────
  'recorrido-3d': (p) => {
    p.poly([[3, 17], [16, 24], [16, 28], [3, 21]], '#1F5A44');
    p.poly([[16, 24], [29, 17], [29, 21], [16, 28]], '#143D2F');
    p.poly([[16, 10], [29, 17], [16, 24], [3, 17]], GREEN_M);
    p.ring(16, 17, 11, 5, GREEN_L, { only: GREEN_M });
    p.ring(16, 17, 7, 3, GREEN_L, { only: GREEN_M });
    // mountain
    p.poly([[16, 5], [24, 18], [8, 18]], '#9CA9A2');
    p.poly([[16, 5], [24, 18], [16, 18]], '#6F7D76');
    p.poly([[16, 5], [13, 10], [15, 9], [16, 11], [17, 9], [19, 10]], WHITE);
    p.poly([[16, 5], [19, 10], [17, 9], [16, 11]], '#D8E4EE');
    // route trail + pin
    const trail: [number, number][] = [[9, 18], [12, 16], [15, 15], [13, 13], [16, 11]];
    for (let i = 0; i < trail.length - 1; i++) {
      const [a, b] = [trail[i], trail[i + 1]];
      p.line(a[0], a[1], b[0], b[1], TERRA);
    }
    p.outline();
    p.line(16, 4, 16, 1, INK);
    p.rect(17, 1, 3, 2, TERRA);
    p.set(20, 1, INK);
    p.rect(17, 0, 3, 1, INK);
    p.set(17, 3, INK);
    p.set(18, 3, INK);
    p.set(19, 3, INK);
  },

  // ── Orbital planet in layered bands + ring + satellite ────────────────
  'llm-agent-3d': (p) => {
    const ringRot = -0.38;
    p.ring(16, 17, 14, 5, GOLD_D, { rot: ringRot, t: 1.6 });
    p.disc(15, 16, 9, '#3B6FB6');
    p.rect(6, 11, 19, 2, '#5E94D6');
    p.rect(6, 16, 19, 2, '#2C5494');
    p.rect(6, 20, 19, 1, '#5E94D6');
    p.recolor('#3B6FB6', '#2C5494', (x, y) => (x - 15) * 0.7 + (y - 16) > 7);
    p.recolor('#5E94D6', '#3B6FB6', (x, y) => (x - 15) * 0.7 + (y - 16) > 7);
    p.disc(12, 12, 2.4, '#9CC4F0');
    p.disc(11, 11, 1.2, '#E2F0FF');
    // front half of the ring crosses over the planet
    p.ring(16, 17, 14, 5, GOLD, { rot: ringRot, t: 1.6, keep: (x, y) => y + (x - 16) * -0.38 > 17 });
    p.disc(26.5, 6.5, 2.6, PINK);
    p.set(25, 5, WHITE);
    p.outline();
    sparkle(p, 5, 5, GOLD, 2);
    sparkle(p, 27, 26, WHITE, 1);
  },

  // ── Mountain peak with trail, flag and sun ────────────────────────────
  'eventos-aventura': (p) => {
    p.disc(25, 7, 3.4, GOLD);
    p.disc(24, 6, 1.4, '#FFF1B5');
    p.poly([[21, 11], [31, 26], [11, 26]], '#6E8FA8');
    p.poly([[21, 11], [31, 26], [21, 26]], '#4F6F88');
    p.poly([[12, 5], [24, 26], [0, 26]], '#A9BECD');
    p.poly([[12, 5], [24, 26], [12, 26]], '#7D97AB');
    p.poly([[12, 5], [8, 12], [10.5, 10.5], [12, 13], [14, 10.5], [16, 12]], WHITE);
    p.poly([[12, 5], [16, 12], [14, 10.5], [12, 13]], '#D3E1EC');
    p.rect(0, 26, 32, 4, GREEN_M);
    p.rect(0, 26, 32, 1, GREEN_L);
    // trail
    p.path([[12, 29], [15, 26], [10, 22], [14, 18], [10, 15], [12, 11]], TERRA);
    p.set(12, 29, TERRA_D);
    p.outline();
    p.line(12, 4, 12, 1, INK);
    p.rect(13, 1, 3, 2, TERRA);
    p.rect(13, 0, 4, 1, INK);
    p.rect(13, 3, 3, 1, INK);
  },

  // ── Glowing timeline with spark ───────────────────────────────────────
  'linea-tiempo-ia': (p) => {
    p.rect(2, 4, 28, 24, NAVY);
    p.rect(2, 4, 28, 1, '#34468C');
    for (let y = 6; y < 27; y++) for (let x = 3; x < 29; x++) if ((x + y) % 2 === 0 && x > 18 && y < 14) p.set(x, y, '#2B3C78');
    p.rect(4, 24, 24, 1, '#4B5FA3');
    for (let x = 5; x < 28; x += 4) p.rect(x, 25, 1, 1, '#4B5FA3');
    const pts: [number, number][] = [[6, 21], [12, 17], [18, 13], [24, 9]];
    p.path(pts, GOLD);
    p.path(pts.map(([x, y]) => [x, y + 1] as [number, number]), GOLD_D);
    for (const [x, y] of pts.slice(0, 3)) {
      p.disc(x + 0.5, y + 0.5, 2.4, GOLD);
      p.disc(x + 0.5, y + 0.5, 1, WHITE);
    }
    sparkle(p, 24, 9, WHITE, 3);
    p.set(23, 8, GOLD);
    p.set(25, 8, GOLD);
    p.set(23, 10, GOLD);
    p.set(25, 10, GOLD);
    p.outline();
  },

  // ── Voxel robot ───────────────────────────────────────────────────────
  'pag-itec': (p) => {
    p.rect(15, 3, 2, 3, GRAY_D);
    p.disc(16, 2.6, 1.8, TERRA);
    p.rect(7, 6, 18, 11, '#59B6C8');
    p.rect(7, 6, 18, 2, '#9BDDE8');
    p.rect(23, 8, 2, 9, '#3A8CA0');
    p.rect(4, 9, 3, 5, GRAY);
    p.rect(25, 9, 3, 5, GRAY_D);
    p.rect(10, 9, 4, 4, INK);
    p.rect(18, 9, 4, 4, INK);
    p.rect(11, 10, 2, 2, '#FFE680');
    p.rect(19, 10, 2, 2, '#FFE680');
    p.rect(12, 15, 8, 1, '#2E6E7E');
    for (let x = 13; x < 20; x += 2) p.rect(x, 14, 1, 2, '#2E6E7E');
    p.rect(11, 18, 10, 2, GRAY_D);
    p.rect(8, 20, 16, 8, '#4A86C5');
    p.rect(8, 20, 16, 1, '#7DB0E6');
    p.rect(21, 21, 3, 7, '#356AA2');
    p.rect(12, 22, 8, 4, GOLD);
    p.rect(12, 22, 8, 1, '#FFF1B5');
    p.set(14, 24, TERRA);
    p.set(17, 24, GREEN);
    p.rect(5, 21, 3, 6, '#59B6C8');
    p.rect(24, 21, 3, 6, '#3A8CA0');
    p.outline();
    p.rect(7, 19, 18, 1, INK);
  },

  // ── Iridescent bubble ─────────────────────────────────────────────────
  'itec-bulles': (p) => {
    const cols = ['#F5B3D3', '#C7B5F2', '#9AE3EE', '#FBEAA0'];
    p.disc(14.5, 16.5, 11, '#F5B3D3');
    for (let y = 0; y < 32; y++)
      for (let x = 0; x < 32; x++) {
        if (p.get(x, y) !== '#F5B3D3') continue;
        const d = Math.hypot(x + 0.5 - 14.5, y + 0.5 - 16.5);
        const band = Math.floor(((x + 0.5 - 14.5) * 0.7 + (y + 0.5 - 16.5) * 0.9 + d * 0.8 + 40) / 4.2);
        let c = cols[band % cols.length];
        if (d > 8.2 && (x + y) % 2 === 0) c = cols[(band + 1) % cols.length];
        p.set(x, y, c);
      }
    p.ring(14.5, 16.5, 11, 11, '#FFFFFF', { t: 1, keep: (x, y) => x + y > 30 });
    p.rect(8, 9, 4, 1, WHITE);
    p.rect(7, 10, 2, 1, WHITE);
    p.rect(6, 11, 2, 3, WHITE);
    p.set(12, 10, WHITE);
    p.disc(26.5, 6.5, 2.8, '#9AE3EE');
    p.set(25, 5, WHITE);
    p.disc(26, 25, 2.2, '#F5B3D3');
    p.set(25, 24, WHITE);
    p.outline();
  },

  // ── Curriculum grid (9 materias) ──────────────────────────────────────
  'tec-2anio-itec': (p) => {
    const colors = [GREEN_M, BLUE_M, TERRA_L, GOLD, GREEN_M, BLUE_M, BLUE_M, TERRA_L, GOLD];
    p.rect(2, 2, 28, 28, CREAM);
    for (let r = 0; r < 3; r++)
      for (let c = 0; c < 3; c++) {
        const x = 3 + c * 9;
        const y = 3 + r * 9;
        p.rect(x, y, 7, 7, INK);
        p.rect(x + 1, y + 1, 5, 5, colors[r * 3 + c]);
        p.rect(x + 1, y + 1, 5, 1, WHITE);
        p.rect(x + 2, y + 3, 3, 1, INK);
        p.rect(x + 2, y + 5, 2, 1, INK);
      }
    const link = (x: number, y: number, w: number, h: number): void => p.rect(x, y, w, h, TERRA);
    link(10, 6, 2, 1);
    link(19, 6, 2, 1);
    link(15, 10, 1, 2);
    link(10, 15, 2, 1);
    link(24, 19, 1, 2);
    link(19, 24, 2, 1);
    link(6, 19, 1, 2);
    p.outline();
  },

  // ── Matrix with identity digits ───────────────────────────────────────
  'algebra-itec': (p) => {
    p.rect(2, 3, 28, 26, PAPER);
    p.rect(2, 3, 28, 1, WHITE);
    p.outline();
    // brackets
    p.rect(4, 6, 2, 20, INK);
    p.rect(4, 6, 5, 2, INK);
    p.rect(4, 24, 5, 2, INK);
    p.rect(26, 6, 2, 20, INK);
    p.rect(23, 6, 5, 2, INK);
    p.rect(23, 24, 5, 2, INK);
    const one = (x: number, y: number, c: string): void => {
      p.rect(x + 1, y, 2, 9, c);
      p.rect(x, y + 1, 1, 2, c);
      p.rect(x, y + 8, 4, 1, c);
    };
    const zero = (x: number, y: number, c: string): void => {
      p.rect(x, y, 5, 9, c);
      p.rect(x + 1, y + 1, 3, 7, PAPER);
    };
    one(9, 8, TERRA);
    zero(17, 8, BLUE);
    zero(9, 16, BLUE);
    one(17, 16, TERRA);
  },

  // ── Dairy barn + rising data bars ─────────────────────────────────────
  'cs-datos-2anio': (p) => {
    p.rect(0, 27, 32, 3, GREEN_M);
    p.rect(0, 27, 32, 1, GREEN_L);
    p.rect(3, 14, 14, 13, TERRA);
    for (let x = 5; x < 17; x += 3) p.rect(x, 15, 1, 12, TERRA_D);
    p.poly([[2, 15], [10, 6], [18, 15]], BROWN);
    p.poly([[2, 15], [10, 6], [10, 15]], BROWN_L);
    p.rect(8, 18, 5, 9, PAPER);
    p.line(8, 18, 12, 26, INK);
    p.line(12, 18, 8, 26, INK);
    p.rect(9, 10, 2, 2, PAPER);
    p.rect(20, 20, 3, 7, GREEN);
    p.rect(24, 14, 3, 13, GREEN_M);
    p.rect(28, 8, 3, 19, GREEN);
    p.rect(20, 20, 3, 1, GREEN_L);
    p.rect(24, 14, 3, 1, GREEN_L);
    p.rect(28, 8, 3, 1, GREEN_L);
    p.outline();
    p.rect(8, 18, 5, 1, INK);
    p.rect(8, 18, 1, 9, INK);
    p.rect(12, 18, 1, 9, INK);
  },

  // ── Bell curve ────────────────────────────────────────────────────────
  'estadistica-2anio': (p) => {
    p.rect(2, 3, 28, 26, PAPER);
    p.rect(2, 3, 28, 1, WHITE);
    p.outline();
    p.rect(4, 24, 24, 1, INK);
    for (let x = 5; x <= 26; x++) {
      const dx = x + 0.5 - 16;
      const h = Math.round(16 * Math.exp(-(dx * dx) / (2 * 4.4 * 4.4)));
      if (h < 1) continue;
      const inSigma = Math.abs(dx) <= 4.4;
      p.rect(x, 24 - h, 1, h, inSigma ? BLUE : BLUE_M);
      p.set(x, 24 - h, INK);
      if (!inSigma && h > 1) p.set(x, 25 - h, BLUE_L);
    }
    for (let y = 6; y < 24; y += 2) p.set(16, y, TERRA);
    p.rect(11, 26, 11, 1, INK);
    p.rect(11, 25, 1, 2, INK);
    p.rect(21, 25, 1, 2, INK);
  },

  // ── River basin ───────────────────────────────────────────────────────
  'cuenca-datos': (p) => {
    p.rect(2, 3, 28, 26, '#9CCB85');
    p.ell(7, 8, 6, 4, '#7DB06A');
    p.ell(25, 24, 6, 3, '#7DB06A');
    p.ring(9, 8, 7, 5, '#B9DDA5', { only: '#9CCB85' });
    p.outline();
    const water = BLUE_M;
    p.path([[5, 5], [8, 8], [11, 10], [14, 14], [16, 17]], water);
    p.path([[6, 5], [9, 8], [12, 10], [15, 14], [17, 17]], water);
    p.path([[27, 5], [24, 8], [21, 11], [19, 14], [17, 17]], water);
    p.path([[26, 5], [23, 8], [20, 11], [18, 14], [16, 17]], water);
    p.path([[16, 17], [16, 21], [15, 24]], water);
    p.path([[17, 17], [17, 21], [16, 24]], water);
    p.path([[18, 17], [18, 21], [17, 24]], water);
    p.ell(16, 26, 9, 3, water);
    p.ell(16, 25.5, 6, 1.6, BLUE_L);
    p.rect(12, 26, 3, 1, BLUE);
    p.rect(18, 27, 4, 1, BLUE);
    for (const [x, y] of [[8, 11], [22, 12], [13, 20], [21, 20]] as [number, number][]) {
      p.disc(x + 0.5, y + 0.5, 1.6, GOLD);
      p.set(x, y, WHITE);
    }
    p.outline();
  },

  // ── ETL funnel: two dirty sources → clean table ───────────────────────
  'etl-colesterol': (p) => {
    p.poly([[3, 9], [29, 9], [19, 19], [19, 23], [13, 23], [13, 19]], '#8AA0B3');
    p.poly([[3, 9], [8, 9], [14, 19], [14, 23], [13, 23], [13, 19]], '#C3D2DE');
    p.poly([[29, 9], [24, 9], [18, 19], [18, 23], [19, 23], [19, 19]], '#5E7689');
    p.rect(3, 8, 26, 2, '#5E7689');
    p.disc(9, 4.4, 2.6, TERRA);
    p.set(8, 3, TERRA_L);
    p.set(10, 5, BROWN);
    p.disc(23, 4.4, 2.6, BROWN_L);
    p.set(22, 3, '#D9B48E');
    p.set(24, 5, TERRA_D);
    p.set(9, 7, TERRA);
    p.set(23, 7, BROWN);
    p.rect(8, 24, 16, 2, GREEN);
    p.rect(8, 26, 16, 2, WHITE);
    p.rect(8, 28, 16, 2, '#DCEFE3');
    p.outline();
    p.rect(14, 26, 1, 4, INK);
    p.rect(19, 26, 1, 4, INK);
    p.rect(8, 26, 16, 1, INK);
  },

  // ── QA radar + check badge ────────────────────────────────────────────
  'metricas-testing': (p) => {
    p.disc(14.5, 14.5, 12, '#16382D');
    p.ring(14.5, 14.5, 9, 9, '#2B6E52');
    p.ring(14.5, 14.5, 5.5, 5.5, '#2B6E52');
    p.rect(14, 3, 1, 23, '#2B6E52');
    p.rect(3, 14, 23, 1, '#2B6E52');
    p.poly([[14.5, 14.5], [14.5, 3], [23.5, 7]], '#3FA06E');
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) if ((x + y) % 2 === 1 && p.get(x, y) === '#3FA06E') p.set(x, y, '#2F8458');
    p.line(14, 14, 14, 3, '#9BF0BD');
    p.disc(20.5, 9.5, 1.3, GOLD);
    p.disc(9.5, 19.5, 1.3, TERRA_L);
    p.disc(21.5, 21.5, 7.4, INK);
    p.disc(21.5, 21.5, 6.2, '#2B8A57');
    p.disc(20, 19.5, 2.4, '#4FBF7F');
    p.path([[18, 22], [20, 24], [25, 18]], WHITE);
    p.path([[18, 23], [20, 25], [25, 19]], WHITE);
    p.outline();
  },

  // ── City map + coin ───────────────────────────────────────────────────
  'municipalidad-riv': (p) => {
    p.poly([[2, 6], [10, 4], [10, 24], [2, 26]], CREAM);
    p.poly([[10, 4], [20, 6], [20, 26], [10, 24]], '#E6DABC');
    p.poly([[20, 6], [29, 4], [29, 24], [20, 26]], CREAM);
    p.path([[3, 12], [9, 11]], GRAY);
    p.path([[3, 18], [9, 17]], GRAY);
    p.path([[11, 10], [19, 12]], GRAY);
    p.path([[21, 12], [28, 10]], GRAY);
    p.path([[21, 19], [28, 17]], GRAY);
    p.path([[6, 6], [6, 25]], BLUE_M);
    p.path([[24, 5], [25, 25]], GRAY);
    p.rect(12, 14, 6, 5, GREEN_L);
    p.rect(22, 6, 5, 4, BLUE_L);
    // pin
    p.disc(14.5, 9.5, 3.2, TERRA);
    p.poly([[11.8, 11], [17.2, 11], [14.5, 16]], TERRA);
    p.disc(14.5, 9.5, 1.2, WHITE);
    // coin
    p.disc(23.5, 22.5, 7, GOLD_D);
    p.disc(23, 22, 6, GOLD);
    p.ring(23, 22, 6, 6, GOLD_D, { t: 1 });
    p.rect(22, 18, 2, 8, GOLD_D);
    p.rect(20, 19, 5, 1, GOLD_D);
    p.rect(20, 22, 5, 1, GOLD_D);
    p.rect(20, 25, 5, 1, GOLD_D);
    p.rect(20, 20, 1, 2, GOLD_D);
    p.rect(25, 23, 1, 2, GOLD_D);
    p.outline();
  },

  // ── Neighbourhood house ───────────────────────────────────────────────
  'oficios-barrio': (p) => {
    p.rect(0, 27, 32, 3, GREEN_M);
    p.rect(0, 27, 32, 1, GREEN_L);
    p.rect(17, 8, 3, 6, TERRA_D);
    p.rect(4, 16, 16, 11, CREAM);
    p.rect(16, 16, 4, 11, '#DCCFAE');
    p.poly([[1, 17], [12, 6], [23, 17]], TERRA);
    p.poly([[1, 17], [12, 6], [12, 17]], TERRA_L);
    for (let y = 10; y < 17; y += 3) p.rect(5 + (y - 10) * 0, y, 14, 1, TERRA_D);
    p.rect(10, 21, 4, 6, BROWN);
    p.set(13, 24, GOLD);
    p.rect(6, 19, 3, 3, BLUE_L);
    p.rect(7, 19, 1, 3, PAPER);
    p.rect(6, 20, 3, 1, PAPER);
    p.rect(15, 19, 3, 3, BLUE_L);
    p.rect(16, 19, 1, 3, PAPER);
    p.rect(15, 20, 3, 1, PAPER);
    p.rect(26, 21, 2, 6, BROWN);
    p.disc(27, 17, 4.2, GREEN);
    p.disc(25, 19, 3, GREEN_M);
    p.disc(28, 15.5, 2, GREEN_M);
    p.outline();
  },

  // ── Speech bubble with audio bars + mood face ─────────────────────────
  'detector-tono': (p) => {
    p.rect(2, 4, 28, 18, WHITE);
    p.poly([[6, 21], [14, 21], [7, 28]], WHITE);
    const bars: [number, number, string][] = [
      [5, 5, BLUE_M],
      [8, 9, BLUE_M],
      [11, 13, GREEN_M],
      [14, 7, GREEN_M],
      [17, 11, GOLD_D],
      [20, 6, TERRA_L],
      [23, 3, TERRA],
    ];
    for (const [x, h, c] of bars) p.rect(x, 13 - Math.floor(h / 2), 2, h, c);
    p.disc(24.5, 23.5, 6.2, GOLD);
    p.disc(23, 21.5, 2, '#FFF1B5');
    p.rect(22, 22, 1, 2, INK);
    p.rect(26, 22, 1, 2, INK);
    p.path([[21, 26], [22, 27], [26, 27], [27, 26]], INK);
    p.outline();
  },

  // ── UI: Happy-Mac style welcome ───────────────────────────────────────
  welcome: (p) => {
    p.rect(5, 3, 22, 24, '#E8E0CB');
    p.rect(5, 3, 22, 1, WHITE);
    p.rect(25, 4, 2, 23, '#C9BFA3');
    p.rect(8, 6, 16, 13, INK);
    p.rect(9, 7, 14, 11, BLUE_XL);
    p.rect(9, 7, 14, 1, WHITE);
    p.rect(12, 10, 2, 3, INK);
    p.rect(19, 10, 2, 3, INK);
    p.rect(16, 11, 1, 4, INK);
    p.path([[12, 15], [13, 16], [19, 16], [20, 15]], INK);
    p.rect(9, 22, 9, 1, GRAY_D);
    p.rect(21, 22, 3, 1, TERRA);
    p.rect(8, 27, 16, 2, '#C9BFA3');
    p.outline();
  },

  // ── UI: library (books) ───────────────────────────────────────────────
  library: (p) => {
    p.rect(3, 8, 5, 18, TERRA);
    p.rect(3, 8, 5, 1, TERRA_L);
    p.rect(3, 12, 5, 1, GOLD);
    p.rect(3, 22, 5, 1, GOLD);
    p.rect(9, 5, 6, 21, BLUE);
    p.rect(9, 5, 6, 1, BLUE_M);
    p.rect(9, 10, 6, 1, WHITE);
    p.rect(9, 20, 6, 1, WHITE);
    p.rect(16, 9, 5, 17, GREEN);
    p.rect(16, 9, 5, 1, GREEN_L);
    p.rect(16, 15, 5, 2, GOLD);
    p.poly([[23, 26], [21.5, 10], [26, 8.5], [29, 25]], '#7A5BA8');
    p.line(22, 13, 26, 12, WHITE);
    p.rect(2, 26, 28, 3, BROWN);
    p.rect(2, 26, 28, 1, BROWN_L);
    p.outline();
  },

  // ── UI: star ──────────────────────────────────────────────────────────
  star: (p) => {
    p.poly(starPoly(16, 17, 14.5, 6), GOLD);
    p.recolor(GOLD, GOLD_D, (x, y) => (x - 16) * 0.55 + (y - 17) * 0.85 > 3.5);
    p.poly([[16, 8], [14.5, 12.5], [11, 13]], '#FFF1B5');
    p.set(11, 11, WHITE);
    p.outline();
  },

  // ── UI: globe ─────────────────────────────────────────────────────────
  globe: (p) => {
    p.disc(16, 16, 13, BLUE_M);
    p.poly([[7, 9], [13, 6], [16, 10], [13, 14], [9, 15]], GREEN_M);
    p.poly([[19, 14], [25, 12], [27, 18], [22, 24], [19, 20]], GREEN_M);
    p.poly([[10, 20], [14, 19], [14, 25], [11, 24]], GREEN_M);
    p.ring(16, 16, 6, 13, BLUE_XL, { t: 1, keep: () => true });
    p.rect(3, 16, 26, 1, BLUE_XL);
    p.recolor(BLUE_M, BLUE, (x, y) => (x - 16) * 0.6 + (y - 16) * 0.8 > 9);
    p.disc(11, 11, 2.2, '#E3F5FF');
    p.outline();
  },

  // ── UI: github-style cat head ─────────────────────────────────────────
  github: (p) => {
    p.disc(16, 16, 13, '#2A2F36');
    p.disc(16, 17, 8, '#F6F8FA');
    p.poly([[8.5, 12], [9.5, 5.5], [15, 10]], '#F6F8FA');
    p.poly([[23.5, 12], [22.5, 5.5], [17, 10]], '#F6F8FA');
    p.rect(12, 15, 2, 3, '#2A2F36');
    p.rect(18, 15, 2, 3, '#2A2F36');
    p.rect(15, 19, 2, 1, '#2A2F36');
    p.path([[13, 21], [14, 22], [18, 22], [19, 21]], '#2A2F36');
    p.rect(10, 24, 12, 4, '#2A2F36');
    p.poly([[22, 26], [28, 22], [27, 27]], '#F6F8FA');
    p.outline();
  },

  // ── UI: folded map ────────────────────────────────────────────────────
  map: (p) => {
    p.poly([[2, 7], [10, 5], [10, 25], [2, 27]], CREAM);
    p.poly([[10, 5], [21, 7], [21, 27], [10, 25]], '#E6DABC');
    p.poly([[21, 7], [30, 5], [30, 25], [21, 27]], CREAM);
    p.rect(11, 17, 9, 5, GREEN_L);
    p.rect(22, 9, 6, 4, BLUE_L);
    p.path([[3, 20], [7, 15], [12, 20], [16, 14], [21, 19], [27, 15]], TERRA);
    p.disc(26.5, 14.5, 2, TERRA);
    p.set(26, 14, WHITE);
    p.outline();
  },
};

export const PROJECT_ICON_IDS: string[] = PROJECTS.map((p) => p.id);
export const ICON_IDS: string[] = ['recorrido-3d', ...PROJECT_ICON_IDS];
export const UI_ICON_IDS = ['welcome', 'library', 'star', 'globe', 'github', 'map'] as const;
export type UiIconId = (typeof UI_ICON_IDS)[number];

/** id → inline SVG markup for every project, the 3D journey and the UI glyphs. */
export const ICONS: Record<string, string> = Object.fromEntries(
  Object.entries(PAINT).map(([id, paint]) => {
    const px = new Px();
    paint(px);
    return [id, px.svg()];
  }),
);

export function getIcon(id: string): string {
  return ICONS[id] ?? ICONS.welcome;
}

/** Short desktop labels (fit under a 64px icon in two lines). */
export const SHORT_LABELS: Record<string, string> = {
  'recorrido-3d': 'Recorrido 3D',
  'llm-agent-3d': 'Arquitectura IA 3D',
  'eventos-aventura': 'Chacay 33K 3D',
  'linea-tiempo-ia': 'Cómo avanzó la IA',
  'tec-2anio-itec': 'Segundo Año',
  'algebra-itec': 'Álgebra ITEC',
  'cs-datos-2anio': 'CS de Datos',
  'estadistica-2anio': 'Estadística',
  'cuenca-datos': 'CuencaDatos',
  'pag-itec': 'ITEC 3D',
  'itec-bulles': 'Ingreso 2027',
  'etl-colesterol': 'ETL Colesterol',
  'metricas-testing': 'Testing QA',
  'municipalidad-riv': 'Presupuesto RIV',
  'oficios-barrio': 'Oficios Barrio',
  'detector-tono': 'Detector Tono',
};

export interface DesktopItem {
  id: string;
  kind: 'recorrido' | 'project';
  /** Window id understood by the window factory (`recorrido-3d` | `project:<id>`). */
  winId: string;
  label: string;
  title: string;
  featured: boolean;
  branch: BranchId | null;
}

const projectItem = (id: string): DesktopItem => {
  const p = PROJECTS.find((x) => x.id === id);
  if (!p) throw new Error(`Unknown project ${id}`);
  return {
    id: p.id,
    kind: 'project',
    winId: `project:${p.id}`,
    label: SHORT_LABELS[p.id] ?? p.title,
    title: p.title,
    featured: Boolean(p.featured),
    branch: p.branch,
  };
};

/**
 * Left-hand desktop icons: Recorrido 3D, then the 3 featured projects (prominent, top of the grid),
 * then the remaining 12 grouped by branch in journey order.
 */
export const DESKTOP_ITEMS: DesktopItem[] = [
  {
    id: 'recorrido-3d',
    kind: 'recorrido',
    winId: 'recorrido-3d',
    label: SHORT_LABELS['recorrido-3d'],
    title: 'Recorrido 3D · mapa topográfico',
    featured: false,
    branch: null,
  },
  ...FEATURED_PROJECTS.map((p) => projectItem(p.id)),
  ...BRANCH_ORDER.flatMap((b) => PROJECTS.filter((p) => p.branch === b && !p.featured).map((p) => projectItem(p.id))),
];
