import { describe, expect, it } from 'vitest';
import {
  BRANCHES,
  FEATURED_PROJECTS,
  FORK_POINT,
  ORIGIN_POINT,
  PROJECTS,
  countFor,
  projectsOfBranch,
  type BranchId,
  type RouteFilter,
} from '../src/data/projects';
import { WATER_LEVEL, WORLD_SIZE, heightAt, riverZ } from '../src/journey/terrain';
import {
  ALL_FILTERS,
  buildDwellLUT,
  buildMapGeometry,
  buildRoute,
  pointAt,
  project,
  smoothedHeading,
} from '../src/journey/routes';

describe('projects data', () => {
  it('has 15 projects with unique ids', () => {
    expect(PROJECTS).toHaveLength(15);
    expect(new Set(PROJECTS.map((p) => p.id)).size).toBe(15);
    expect(PROJECTS.map((p) => p.index)).toEqual(Array.from({ length: 15 }, (_, i) => i + 1));
  });

  it('splits 7 / 4 / 4 across the three branches', () => {
    expect(projectsOfBranch('docencia')).toHaveLength(7);
    expect(projectsOfBranch('ia-datos')).toHaveLength(4);
    expect(projectsOfBranch('territorio')).toHaveLength(4);
    expect(countFor('all')).toBe(15);
  });

  it('highlights the 3 featured projects in order', () => {
    expect(FEATURED_PROJECTS.map((p) => p.id)).toEqual(['llm-agent-3d', 'eventos-aventura', 'linea-tiempo-ia']);
    for (const p of FEATURED_PROJECTS) expect(p.featured).toBe(true);
  });

  it('uses valid live URLs (GitHub Pages or Cloudflare Workers), repo URLs, and local previews', () => {
    for (const p of PROJECTS) {
      expect(p.liveUrl).toMatch(
        /^https:\/\/(lucasjavierperez\.github\.io\/[\w-]+\/(?:[\w-]+\/)?|[\w-]+\.l-perez\.workers\.dev\/(?:#[\w-]+)?)$/i,
      );
      expect(p.repoUrl).toMatch(/^https:\/\/github\.com\/LucasJavierPerez\/[\w-]+$/);
      expect(p.previewImg).toBe(`./previews/${p.id}.jpg`);
      expect(p.tags.length).toBeGreaterThan(0);
      expect(p.summary.length).toBeGreaterThan(20);
      expect(Object.keys(BRANCHES)).toContain(p.branch);
    }
  });

  it('keeps every stop inside the world and away from the fork', () => {
    const half = WORLD_SIZE / 2;
    for (const p of PROJECTS) {
      expect(Math.abs(p.x)).toBeLessThan(half);
      expect(Math.abs(p.z)).toBeLessThan(half);
      expect(Math.hypot(p.x - FORK_POINT.x, p.z - FORK_POINT.z)).toBeGreaterThan(15);
    }
    expect(ORIGIN_POINT).toEqual({ x: 0, z: 95 });
    expect(FORK_POINT).toEqual({ x: 0, z: 48 });
  });
});

describe('terrain', () => {
  it('heightAt is finite and deterministic', () => {
    for (let x = -160; x <= 160; x += 20) {
      for (let z = -160; z <= 160; z += 20) {
        const a = heightAt(x, z);
        expect(Number.isFinite(a)).toBe(true);
        expect(a).toBeGreaterThan(0);
        expect(heightAt(x, z)).toBe(a);
      }
    }
  });

  it('is higher in the north-west sierras than in the central basin', () => {
    expect(heightAt(-110, -90)).toBeGreaterThan(heightAt(FORK_POINT.x, FORK_POINT.z) + 8);
  });

  it('keeps every stop on dry land', () => {
    for (const p of PROJECTS) expect(heightAt(p.x, p.z)).toBeGreaterThan(2.5);
  });

  it('carves a wet river channel across the central basin', () => {
    for (let x = -20; x <= 80; x += 10) {
      expect(heightAt(x, riverZ(x))).toBeLessThan(WATER_LEVEL);
    }
  });
});

describe('routes', () => {
  const filters: RouteFilter[] = ALL_FILTERS;

  it('exposes the four selectable filters', () => {
    expect(filters).toEqual(['all', 'docencia', 'ia-datos', 'territorio']);
  });

  for (const filter of filters) {
    describe(`route "${filter}"`, () => {
      const route = buildRoute(filter);

      it('produces a valid, finite, uniformly sampled spline starting at the origin', () => {
        expect(route.poly.pts.length).toBeGreaterThan(50);
        expect(route.poly.pts[0].x).toBeCloseTo(ORIGIN_POINT.x, 5);
        expect(route.poly.pts[0].z).toBeCloseTo(ORIGIN_POINT.z, 5);
        let prev = -1;
        route.poly.pts.forEach((pt, i) => {
          expect(Number.isFinite(pt.x) && Number.isFinite(pt.z)).toBe(true);
          expect(route.poly.s[i]).toBeGreaterThan(prev);
          prev = route.poly.s[i];
        });
        expect(route.length).toBeCloseTo(route.poly.s[route.poly.s.length - 1], 6);
        const fork = pointAt(route.poly, route.forkS);
        expect(Math.hypot(fork.x - FORK_POINT.x, fork.z - FORK_POINT.z)).toBeLessThan(0.8);
      });

      it('has a strictly increasing dwell LUT from 0 to 1', () => {
        const { tArr, sArr } = route.lut;
        expect(tArr[0]).toBe(0);
        expect(tArr[tArr.length - 1]).toBe(1);
        for (let i = 1; i < tArr.length; i++) {
          expect(tArr[i]).toBeGreaterThan(tArr[i - 1]);
          expect(sArr[i]).toBeGreaterThan(sArr[i - 1]);
        }
        expect(route.lut.sOfT(0)).toBe(0);
        expect(route.lut.sOfT(1)).toBeCloseTo(route.length, 6);
        expect(route.lut.sOfT(route.lut.tOfS(route.length / 2))).toBeCloseTo(route.length / 2, 3);
      });

      it('passes through every stop of the route in order', () => {
        const expected = filter === 'all' ? PROJECTS : projectsOfBranch(filter);
        expect(route.stops.map((r) => r.stop.id)).toEqual(expected.map((p) => p.id));
        let prevS = -1;
        let prevT = -1;
        for (const r of route.stops) {
          expect(r.dist).toBeLessThan(0.35);
          const proj = project(route.poly, { x: r.stop.x, z: r.stop.z });
          expect(proj.dist).toBeLessThan(0.35);
          expect(r.s).toBeGreaterThan(prevS);
          expect(r.t).toBeGreaterThan(prevT);
          expect(r.t).toBeGreaterThan(0);
          expect(r.t).toBeLessThan(1);
          prevS = r.s;
          prevT = r.t;
        }
      });

      it('slows scroll progression near stops (dwell)', () => {
        const free = route.lut.tOfS(route.forkS + 0.4) - route.lut.tOfS(route.forkS);
        const s0 = route.stops[0].s;
        const near = route.lut.tOfS(s0 + 0.4) - route.lut.tOfS(s0 - 0.4);
        expect(near / 0.8).toBeGreaterThan(free / 0.4);
      });

      it('has finite smoothed headings along the whole route', () => {
        for (let s = 0; s <= route.length; s += 10) {
          const h = smoothedHeading(route.poly, s);
          expect(Math.hypot(h.x, h.z)).toBeCloseTo(1, 5);
        }
      });
    });
  }

  it('"all" visits docencia, then IA, then territory, with two connectors', () => {
    const all = buildRoute('all');
    const order: BranchId[] = all.stops.map((r) => r.stop.branch);
    expect(order).toEqual([
      ...Array(7).fill('docencia'),
      ...Array(4).fill('ia-datos'),
      ...Array(4).fill('territorio'),
    ]);
    expect(all.connectors).toHaveLength(2);
  });

  it('single-branch routes only contain their own stops', () => {
    for (const id of ['docencia', 'ia-datos', 'territorio'] as BranchId[]) {
      const r = buildRoute(id);
      expect(r.stops.every((s) => s.stop.branch === id)).toBe(true);
    }
  });

  it('map geometry shows the trunk and all three branches departing the fork', () => {
    const geo = buildMapGeometry();
    expect(geo.trunk.length).toBeGreaterThan(40);
    for (const id of ['docencia', 'ia-datos', 'territorio'] as BranchId[]) {
      const b = geo.branches[id];
      expect(Math.hypot(b.pts[0].x - FORK_POINT.x, b.pts[0].z - FORK_POINT.z)).toBeLessThan(0.8);
      for (const stop of projectsOfBranch(id)) {
        expect(project(b, { x: stop.x, z: stop.z }).dist).toBeLessThan(0.35);
      }
    }
  });

  it('buildDwellLUT stays strictly increasing for arbitrary inputs', () => {
    const lut = buildDwellLUT(200, [10, 60, 150]);
    for (let i = 1; i < lut.tArr.length; i++) expect(lut.tArr[i]).toBeGreaterThan(lut.tArr[i - 1]);
  });
});
