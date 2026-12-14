/**
 * Pure route math for the journey. No WebGL / DOM dependency, so it is fully unit-testable.
 * Coordinates are 2D world coordinates (x east, z south). Heights are added by the scene.
 */
import {
  BRANCH_ORDER,
  FORK_POINT,
  ORIGIN_POINT,
  PROJECTS,
  projectsOfBranch,
  type BranchId,
  type ProjectStop,
  type RouteFilter,
} from '../data/projects';

export interface Pt {
  x: number;
  z: number;
}

/** Uniformly arc-length-resampled polyline. `s[i]` is the cumulative length at `pts[i]`. */
export interface Polyline {
  pts: Pt[];
  s: number[];
  length: number;
}

/* ───────────────────────────── spline + resampling ───────────────────────── */

const dist2 = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.z - b.z);

/** Centripetal Catmull–Rom through `controls` (interpolates every control point). */
function catmullRomCentripetal(controls: Pt[], samplesPerSegment: number): { pts: Pt[]; ctrlIdx: number[] } {
  const n = controls.length;
  if (n < 2) throw new Error('catmullRom needs at least 2 control points');
  const P: Pt[] = [
    { x: 2 * controls[0].x - controls[1].x, z: 2 * controls[0].z - controls[1].z },
    ...controls,
    { x: 2 * controls[n - 1].x - controls[n - 2].x, z: 2 * controls[n - 1].z - controls[n - 2].z },
  ];
  const pts: Pt[] = [];
  const ctrlIdx: number[] = [0];
  for (let i = 1; i < P.length - 2; i++) {
    const p0 = P[i - 1];
    const p1 = P[i];
    const p2 = P[i + 1];
    const p3 = P[i + 2];
    const t0 = 0;
    const t1 = t0 + Math.sqrt(dist2(p0, p1)) || 1e-4;
    const t2 = t1 + Math.sqrt(dist2(p1, p2)) || t1 + 1e-4;
    const t3 = t2 + Math.sqrt(dist2(p2, p3)) || t2 + 1e-4;
    if (i === 1) pts.push({ x: p1.x, z: p1.z });
    for (let k = 1; k <= samplesPerSegment; k++) {
      const t = t1 + ((t2 - t1) * k) / samplesPerSegment;
      const lerp = (a: Pt, b: Pt, ta: number, tb: number): Pt => {
        const w = (t - ta) / (tb - ta);
        return { x: a.x + (b.x - a.x) * w, z: a.z + (b.z - a.z) * w };
      };
      const a1 = lerp(p0, p1, t0, t1);
      const a2 = lerp(p1, p2, t1, t2);
      const a3 = lerp(p2, p3, t2, t3);
      const b1 = lerp(a1, a2, t0, t2);
      const b2 = lerp(a2, a3, t1, t3);
      pts.push(lerp(b1, b2, t1, t2));
    }
    ctrlIdx.push(pts.length - 1);
  }
  return { pts, ctrlIdx };
}

function cumulative(pts: Pt[]): number[] {
  const s = [0];
  for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + dist2(pts[i - 1], pts[i]));
  return s;
}

/** Resample a dense polyline at uniform arc-length spacing (last point is kept exactly). */
export function resample(pts: Pt[], spacing = 1): Polyline {
  const cum = cumulative(pts);
  return resampleWithCum(pts, cum, spacing);
}

function resampleWithCum(pts: Pt[], cum: number[], spacing: number): Polyline {
  const total = cum[cum.length - 1];
  const count = Math.max(2, Math.ceil(total / spacing) + 1);
  const out: Pt[] = [];
  const sOut: number[] = [];
  let j = 0;
  for (let i = 0; i < count; i++) {
    const target = i === count - 1 ? total : (total * i) / (count - 1);
    while (j < cum.length - 2 && cum[j + 1] < target) j++;
    const segLen = cum[j + 1] - cum[j] || 1e-9;
    const w = (target - cum[j]) / segLen;
    out.push({ x: pts[j].x + (pts[j + 1].x - pts[j].x) * w, z: pts[j].z + (pts[j + 1].z - pts[j].z) * w });
    sOut.push(target);
  }
  return { pts: out, s: sOut, length: total };
}

/* ───────────────────────────────── queries ───────────────────────────────── */

function segmentIndex(poly: Polyline, s: number): number {
  const { s: arr } = poly;
  let lo = 0;
  let hi = arr.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (arr[mid] <= s) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export function pointAt(poly: Polyline, s: number): Pt {
  const c = Math.min(poly.length, Math.max(0, s));
  const i = segmentIndex(poly, c);
  const a = poly.pts[i];
  const b = poly.pts[i + 1];
  const len = poly.s[i + 1] - poly.s[i] || 1e-9;
  const w = (c - poly.s[i]) / len;
  return { x: a.x + (b.x - a.x) * w, z: a.z + (b.z - a.z) * w };
}

/** Unit tangent at arc length `s`. */
export function tangentAt(poly: Polyline, s: number): Pt {
  const i = segmentIndex(poly, Math.min(poly.length, Math.max(0, s)));
  const a = poly.pts[i];
  const b = poly.pts[i + 1];
  const len = Math.hypot(b.x - a.x, b.z - a.z) || 1e-9;
  return { x: (b.x - a.x) / len, z: (b.z - a.z) / len };
}

export interface Projection {
  s: number;
  dist: number;
  point: Pt;
}

/** Closest point of the polyline to `p`. */
export function project(poly: Polyline, p: Pt): Projection {
  let best: Projection = { s: 0, dist: Infinity, point: poly.pts[0] };
  for (let i = 0; i < poly.pts.length - 1; i++) {
    const a = poly.pts[i];
    const b = poly.pts[i + 1];
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const len2 = abx * abx + abz * abz || 1e-12;
    const w = Math.min(1, Math.max(0, ((p.x - a.x) * abx + (p.z - a.z) * abz) / len2));
    const qx = a.x + abx * w;
    const qz = a.z + abz * w;
    const d = Math.hypot(p.x - qx, p.z - qz);
    if (d < best.dist) {
      best = { s: poly.s[i] + (poly.s[i + 1] - poly.s[i]) * w, dist: d, point: { x: qx, z: qz } };
    }
  }
  return best;
}

/**
 * Smoothed heading: weighted average of unit tangents from `behind` to `ahead` units around `s`.
 * Returns a unit vector; it never flips abruptly on tight bends.
 */
export function smoothedHeading(poly: Polyline, s: number, ahead = 20, behind = 8): Pt {
  const samples = 9;
  let hx = 0;
  let hz = 0;
  for (let k = 0; k < samples; k++) {
    const u = k / (samples - 1);
    const off = -behind + u * (behind + ahead);
    const w = 1 - Math.abs(u - 0.5) * 0.6;
    const t = tangentAt(poly, s + off);
    hx += t.x * w;
    hz += t.z * w;
  }
  const len = Math.hypot(hx, hz);
  if (len < 1e-6) return tangentAt(poly, s);
  return { x: hx / len, z: hz / len };
}

/** Sub-polyline between two arc lengths (re-based so it starts at s = 0). */
export function slice(poly: Polyline, s0: number, s1: number, spacing = 1): Polyline {
  const a = Math.max(0, Math.min(s0, s1));
  const b = Math.min(poly.length, Math.max(s0, s1));
  const pts: Pt[] = [pointAt(poly, a)];
  const i0 = segmentIndex(poly, a) + 1;
  for (let i = i0; i < poly.pts.length; i++) {
    if (poly.s[i] >= b) break;
    if (poly.s[i] > a) pts.push(poly.pts[i]);
  }
  pts.push(pointAt(poly, b));
  if (pts.length < 2) pts.push({ ...pts[0] });
  return resample(pts, spacing);
}

/* ─────────────────────────────── dwell mapping ───────────────────────────── */

export interface DwellLUT {
  length: number;
  /** Arc length at sample i (strictly increasing from 0 to length). */
  sArr: Float64Array;
  /** Scroll progress at sample i (strictly increasing from 0 to 1). */
  tArr: Float64Array;
  /** Scroll progress -> arc length. */
  sOfT(t: number): number;
  /** Arc length -> scroll progress. */
  tOfS(s: number): number;
}

export interface DwellOptions {
  /** Extra scroll density at the center of a stop (1 = none). */
  boost?: number;
  /** Gaussian half-width of the slow zone, in world units. */
  width?: number;
  /** LUT resolution in world units. */
  step?: number;
}

/**
 * Builds the scroll-progress <-> arc-length mapping. Density is 1 everywhere plus a gaussian bump
 * at each stop, so the camera slows down (more scroll per unit of path) near stops.
 */
export function buildDwellLUT(length: number, stopS: number[], opts: DwellOptions = {}): DwellLUT {
  const boost = opts.boost ?? 7;
  const width = opts.width ?? 8;
  const step = opts.step ?? 0.5;
  const n = Math.max(2, Math.ceil(length / step) + 1);
  const sArr = new Float64Array(n);
  const tArr = new Float64Array(n);
  const density = (s: number): number => {
    let d = 1;
    for (const sk of stopS) {
      const u = (s - sk) / width;
      d += boost * Math.exp(-0.5 * u * u);
    }
    return d;
  };
  sArr[0] = 0;
  tArr[0] = 0;
  for (let i = 1; i < n; i++) {
    sArr[i] = i === n - 1 ? length : (length * i) / (n - 1);
    const ds = sArr[i] - sArr[i - 1];
    tArr[i] = tArr[i - 1] + 0.5 * (density(sArr[i]) + density(sArr[i - 1])) * ds;
  }
  const total = tArr[n - 1];
  for (let i = 1; i < n; i++) tArr[i] /= total;
  tArr[n - 1] = 1;

  const interp = (xs: Float64Array, ys: Float64Array, x: number): number => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (xs[mid] <= x) lo = mid;
      else hi = mid;
    }
    const w = (x - xs[lo]) / (xs[hi] - xs[lo]);
    return ys[lo] + (ys[hi] - ys[lo]) * w;
  };

  return {
    length,
    sArr,
    tArr,
    sOfT: (t) => interp(tArr, sArr, t),
    tOfS: (s) => interp(sArr, tArr, s),
  };
}

/* ───────────────────────────── waypoints & routes ────────────────────────── */

const P = (x: number, z: number): Pt => ({ x, z });

const TRUNK: Pt[] = [P(ORIGIN_POINT.x, ORIGIN_POINT.z), P(4, 84), P(-3, 72), P(3, 60)];
const FORK: Pt = P(FORK_POINT.x, FORK_POINT.z);

const stopPt = (s: ProjectStop): Pt => P(s.x, s.z);

/** Extra control points before / after the stops of each branch. */
const BRANCH_LEAD: Record<BranchId, Pt[]> = {
  docencia: [],
  'ia-datos': [P(3, 36)],
  territorio: [P(16, 52), P(32, 47)],
};
const BRANCH_TAIL: Record<BranchId, Pt[]> = {
  docencia: [P(-118, -44)],
  'ia-datos': [P(8, -56)],
  territorio: [P(136, 72)],
};

/** Mountain pass between the end of the docencia branch and the start of the IA ridge. */
const MOUNTAIN_PASS: Pt[] = [P(-98, -46), P(-80, -52), P(-62, -52), P(-44, -42), P(-30, -30), P(-18, -12), P(-8, 8)];
/** Ridge crossing between the end of the IA ridge and the start of the territory branch. */
const RIDGE_CROSSING: Pt[] = [P(34, -42), P(50, -22), P(55, 6), P(52, 28)];

interface ControlRef {
  pt: Pt;
  /** Marker used to find the arc length of key points after the spline is built. */
  tag?: string;
}

const ref = (pt: Pt, tag?: string): ControlRef => ({ pt, tag });
const stopRefs = (stops: ProjectStop[]): ControlRef[] => stops.map((s) => ref(stopPt(s), s.id));

function controlsFor(filter: RouteFilter): ControlRef[] {
  const base: ControlRef[] = [...TRUNK.map((p) => ref(p)), ref(FORK, 'fork')];
  if (filter === 'all') {
    return [
      ...base,
      ...stopRefs(projectsOfBranch('docencia')),
      ...MOUNTAIN_PASS.map((p) => ref(p)),
      ...stopRefs(projectsOfBranch('ia-datos')),
      ...RIDGE_CROSSING.map((p) => ref(p)),
      ...stopRefs(projectsOfBranch('territorio')),
      ...BRANCH_TAIL.territorio.map((p) => ref(p)),
    ];
  }
  return [
    ...base,
    ...BRANCH_LEAD[filter].map((p) => ref(p)),
    ...stopRefs(projectsOfBranch(filter)),
    ...BRANCH_TAIL[filter].map((p) => ref(p)),
  ];
}

export interface RouteStop {
  stop: ProjectStop;
  /** Arc length along the route polyline. */
  s: number;
  /** Scroll progress (0..1) at which the camera is at this stop. */
  t: number;
  /** Distance between the stop and the route curve (≈ 0 by construction). */
  dist: number;
}

export interface RouteModel {
  filter: RouteFilter;
  poly: Polyline;
  stops: RouteStop[];
  lut: DwellLUT;
  /** Arc length of the fork (0, 48) on this route. */
  forkS: number;
  /** Non-branch connector sections (only for `all`): mountain pass, ridge crossing. */
  connectors: Polyline[];
  length: number;
}

const cache = new Map<RouteFilter, RouteModel>();

export function buildRoute(filter: RouteFilter): RouteModel {
  const hit = cache.get(filter);
  if (hit) return hit;

  const controls = controlsFor(filter);
  const { pts: dense, ctrlIdx } = catmullRomCentripetal(
    controls.map((c) => c.pt),
    28,
  );
  const cum = cumulative(dense);
  const poly = resampleWithCum(dense, cum, 1);

  const tagS = new Map<string, number>();
  controls.forEach((c, i) => {
    if (c.tag) tagS.set(c.tag, cum[ctrlIdx[i]]);
  });

  const wanted = filter === 'all' ? PROJECTS : projectsOfBranch(filter);
  const rawStops = wanted.map((stop) => ({ stop, s: tagS.get(stop.id) ?? 0 }));
  const lut = buildDwellLUT(
    poly.length,
    rawStops.map((r) => r.s),
  );
  const stops: RouteStop[] = rawStops.map(({ stop, s }) => ({
    stop,
    s,
    t: lut.tOfS(s),
    dist: project(poly, stopPt(stop)).dist,
  }));

  const connectors: Polyline[] = [];
  if (filter === 'all') {
    const docStops = stops.filter((r) => r.stop.branch === 'docencia');
    const iaStops = stops.filter((r) => r.stop.branch === 'ia-datos');
    const terrStops = stops.filter((r) => r.stop.branch === 'territorio');
    const lastDoc = docStops[docStops.length - 1];
    const firstIa = iaStops[0];
    const lastIa = iaStops[iaStops.length - 1];
    const firstTerr = terrStops[0];
    if (lastDoc && firstIa) connectors.push(slice(poly, lastDoc.s, firstIa.s));
    if (lastIa && firstTerr) connectors.push(slice(poly, lastIa.s, firstTerr.s));
  }

  const model: RouteModel = {
    filter,
    poly,
    stops,
    lut,
    forkS: tagS.get('fork') ?? 0,
    connectors,
    length: poly.length,
  };
  cache.set(filter, model);
  return model;
}

export const ALL_FILTERS: RouteFilter[] = ['all', ...BRANCH_ORDER];

export interface MapGeometry {
  trunk: Polyline;
  branches: Record<BranchId, Polyline>;
}

/** Trunk and the three branch curves, all drawn simultaneously on the map. */
export function buildMapGeometry(): MapGeometry {
  const branches = {} as Record<BranchId, Polyline>;
  let trunk: Polyline | null = null;
  for (const id of BRANCH_ORDER) {
    const r = buildRoute(id);
    branches[id] = slice(r.poly, r.forkS, r.length);
    if (!trunk) trunk = slice(r.poly, 0, r.forkS);
  }
  return { trunk: trunk as Polyline, branches };
}

/** Index of the stop nearest (in arc length) to `s`, plus the signed offset. */
export function nearestStop(route: RouteModel, s: number): { index: number; delta: number } {
  let bi = 0;
  let bd = Infinity;
  route.stops.forEach((r, i) => {
    const d = Math.abs(r.s - s);
    if (d < bd) {
      bd = d;
      bi = i;
    }
  });
  return { index: bi, delta: route.stops[bi].s - s };
}
