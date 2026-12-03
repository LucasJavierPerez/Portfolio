import * as THREE from 'three';
import { BRANCH_ORDER, FORK_POINT, ORIGIN_POINT, PROJECTS } from '../data/projects';
import { buildMapGeometry, project, type Polyline } from './routes';
import { WATER_LEVEL, WORLD_SIZE, heightAt, riverZ } from './terrain';

export interface WildlifeHandle {
  group: THREE.Group;
  update(timeSeconds: number): void;
  dispose(): void;
}

/** Deterministic PRNG so wildlife placement is identical every load. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function slopeAt(x: number, z: number): number {
  const e = 1.2;
  const dx = (heightAt(x + e, z) - heightAt(x - e, z)) / (2 * e);
  const dz = (heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e);
  return Math.hypot(dx, dz);
}

function makeClearanceCheck(): (x: number, z: number, roadPad: number, stopPad: number) => boolean {
  const geo = buildMapGeometry();
  const polys: Polyline[] = [geo.trunk, ...BRANCH_ORDER.map((id) => geo.branches[id])];
  const landmarks = [
    { x: ORIGIN_POINT.x, z: ORIGIN_POINT.z },
    { x: FORK_POINT.x, z: FORK_POINT.z },
    ...PROJECTS.map((p) => ({ x: p.x, z: p.z })),
  ];
  return (x: number, z: number, roadPad: number, stopPad: number): boolean => {
    for (const lm of landmarks) {
      if (Math.hypot(x - lm.x, z - lm.z) < stopPad) return false;
    }
    for (const poly of polys) {
      if (project(poly, { x, z }).dist < roadPad) return false;
    }
    return true;
  };
}

/* ─────────────────────────── fish & water ripples ────────────────────────── */

interface FishAgent {
  group: THREE.Group;
  tail: THREE.Mesh;
  xMin: number;
  xMax: number;
  x0: number;
  speed: number;
  dir: 1 | -1;
  lat: number;
  phase: number;
  jumpEvery: number;
  jumpPhase: number;
}

interface RippleAgent {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  phase: number;
  period: number;
}

function buildFishGeometry(): { body: THREE.BufferGeometry; tail: THREE.BufferGeometry } {
  // Elongated low-poly fish body facing +Z (length ~1.05).
  const body = new THREE.OctahedronGeometry(0.28, 0);
  body.scale(0.62, 0.72, 1.85);

  const tail = new THREE.BufferGeometry();
  tail.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [
        0, 0, 0,
        0, 0.24, -0.44,
        0, -0.24, -0.44,
      ],
      3,
    ),
  );
  tail.computeVertexNormals();
  return { body, tail };
}

/* ────────────────────────── pasture animals (cows/sheep) ─────────────────── */

interface GrazerAgent {
  head: THREE.Object3D;
  body: THREE.Object3D;
  baseY: number;
  phase: number;
  speed: number;
  kind: 'cow' | 'sheep';
}

/* ──────────────────────────────── birds ──────────────────────────────────── */

interface BirdAgent {
  group: THREE.Group;
  wingL: THREE.Mesh;
  wingR: THREE.Mesh;
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  altitude: number;
  speed: number;
  phase: number;
  flapRate: number;
  dir: 1 | -1;
}

function buildWingGeometry(side: -1 | 1): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  // Swept wing extending from x=0 outward along side * +X.
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [
        0, 0, 0.24,
        side * 1.18, 0.04, -0.1,
        0, 0, -0.24,
      ],
      3,
    ),
  );
  geo.computeVertexNormals();
  return geo;
}

/* ───────────────────────────────── builder ───────────────────────────────── */

export function createWildlife(opts: { reducedMotion: boolean; narrow: boolean }): WildlifeHandle {
  const rand = mulberry32(20260417);
  const group = new THREE.Group();
  const disposables: Array<{ dispose(): void }> = [];
  const isClear = makeClearanceCheck();

  /* ── 1. Fish swimming in the river (x ∈ [-28, 90] is wet) ── */
  const fishAgents: FishAgent[] = [];
  const { body: fishBodyGeo, tail: fishTailGeo } = buildFishGeometry();
  disposables.push(fishBodyGeo, fishTailGeo);

  const fishPalette = ['#D46A44', '#C95A3A', '#3D7B8A', '#D19A3E'];
  const fishMats = fishPalette.map(
    (color) => new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }),
  );
  disposables.push(...fishMats);

  const fishCount = opts.narrow ? 16 : 26;
  for (let i = 0; i < fishCount; i++) {
    const mat = fishMats[i % fishMats.length];
    const g = new THREE.Group();
    const bMesh = new THREE.Mesh(fishBodyGeo, mat);
    const tMesh = new THREE.Mesh(fishTailGeo, mat);
    tMesh.position.z = -0.45;
    g.add(bMesh, tMesh);
    const scale = 0.72 + rand() * 0.52;
    g.scale.setScalar(scale);

    // Keep fish in the wettest river segment [-26, 88].
    const xMin = -26 + rand() * 14;
    const xMax = 68 + rand() * 20;
    const x0 = xMin + rand() * (xMax - xMin);
    const dir: 1 | -1 = rand() > 0.5 ? 1 : -1;
    const lat = (rand() - 0.5) * 3.0;
    g.position.set(x0, WATER_LEVEL + 0.08, riverZ(x0) + lat);
    group.add(g);

    fishAgents.push({
      group: g,
      tail: tMesh,
      xMin,
      xMax,
      x0,
      speed: 2.1 + rand() * 2.2,
      dir,
      lat,
      phase: rand() * Math.PI * 2,
      jumpEvery: 6.5 + rand() * 9.0,
      jumpPhase: rand() * 12,
    });
  }

  // Subtle water ripples along the river.
  const ripples: RippleAgent[] = [];
  const rippleGeo = new THREE.RingGeometry(0.45, 0.62, 24);
  rippleGeo.rotateX(-Math.PI / 2);
  disposables.push(rippleGeo);
  const rippleCount = opts.narrow ? 6 : 10;
  for (let i = 0; i < rippleCount; i++) {
    const rx = -22 + (i / (rippleCount - 1)) * 106 + (rand() - 0.5) * 5;
    const rz = riverZ(rx) + (rand() - 0.5) * 2.4;
    if (heightAt(rx, rz) >= WATER_LEVEL) continue;
    const mat = new THREE.MeshBasicMaterial({
      color: '#FBF7EC',
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(rippleGeo, mat);
    mesh.position.set(rx, WATER_LEVEL + 0.08, rz);
    mesh.renderOrder = 2;
    group.add(mesh);
    disposables.push(mat);
    ripples.push({ mesh, mat, phase: rand() * 4.5, period: 3.4 + rand() * 2.2 });
  }

  /* ── 2. Pasture animals: cows & sheep in gentle meadows ── */
  const grazers: GrazerAgent[] = [];
  const animalSpots: Array<{ x: number; z: number }> = [];

  const cowBodyGeo = new THREE.BoxGeometry(0.95, 0.56, 1.55);
  const cowSpotGeo = new THREE.BoxGeometry(0.98, 0.34, 0.55);
  const cowHeadGeo = new THREE.BoxGeometry(0.52, 0.46, 0.58);
  const cowLegGeo = new THREE.BoxGeometry(0.16, 0.42, 0.16);
  const sheepBodyGeo = new THREE.IcosahedronGeometry(0.48, 0);
  const sheepHeadGeo = new THREE.BoxGeometry(0.28, 0.28, 0.38);
  const sheepLegGeo = new THREE.BoxGeometry(0.11, 0.26, 0.11);

  const creamMat = new THREE.MeshBasicMaterial({ color: '#FBF7EC' });
  const woolMat = new THREE.MeshBasicMaterial({ color: '#F3ECE0' });
  const darkMat = new THREE.MeshBasicMaterial({ color: '#272928' });
  const brownCowMat = new THREE.MeshBasicMaterial({ color: '#8C5B38' });
  disposables.push(
    cowBodyGeo,
    cowSpotGeo,
    cowHeadGeo,
    cowLegGeo,
    sheepBodyGeo,
    sheepHeadGeo,
    sheepLegGeo,
    creamMat,
    woolMat,
    darkMat,
    brownCowMat,
  );

  // Curated pasture centers (gentle valleys near Base, Docencia foothills, and Territory plains).
  const cowHerds: Array<{ cx: number; cz: number; count: number }> = [
    { cx: -22, cz: 86, count: 4 },
    { cx: 26, cz: 88, count: 4 },
    { cx: 64, cz: 76, count: 4 },
    { cx: -46, cz: 44, count: 3 },
    { cx: 92, cz: 26, count: 3 },
  ];

  for (const herd of cowHerds) {
    for (let k = 0; k < herd.count; k++) {
      let placed = false;
      for (let tries = 0; tries < 25 && !placed; tries++) {
        const x = herd.cx + (rand() - 0.5) * 18;
        const z = herd.cz + (rand() - 0.5) * 16;
        const h = heightAt(x, z);
        if (h < WATER_LEVEL + 1.1 || h > 13.5 || slopeAt(x, z) > 0.34) continue;
        if (!isClear(x, z, 6.2, 8.5)) continue;
        if (animalSpots.some((p) => Math.hypot(p.x - x, p.z - z) < 3.2)) continue;

        const cow = new THREE.Group();
        const isBrown = rand() < 0.32;
        const body = new THREE.Mesh(cowBodyGeo, isBrown ? brownCowMat : creamMat);
        body.position.y = 0.62;
        cow.add(body);
        if (!isBrown) {
          const spot = new THREE.Mesh(cowSpotGeo, darkMat);
          spot.position.set(0, 0.66, 0.12);
          cow.add(spot);
        }
        const headPivot = new THREE.Group();
        headPivot.position.set(0, 0.72, 0.8);
        const head = new THREE.Mesh(cowHeadGeo, isBrown ? brownCowMat : darkMat);
        head.position.set(0, -0.02, 0.2);
        headPivot.add(head);
        cow.add(headPivot);

        for (const [lx, lz] of [
          [-0.32, 0.52],
          [0.32, 0.52],
          [-0.32, -0.52],
          [0.32, -0.52],
        ]) {
          const leg = new THREE.Mesh(cowLegGeo, darkMat);
          leg.position.set(lx, 0.21, lz);
          cow.add(leg);
        }

        const scale = 0.85 + rand() * 0.25;
        cow.scale.setScalar(scale);
        cow.position.set(x, h, z);
        cow.rotation.y = rand() * Math.PI * 2;
        group.add(cow);
        animalSpots.push({ x, z });
        grazers.push({
          head: headPivot,
          body: cow,
          baseY: h,
          phase: rand() * Math.PI * 2,
          speed: 0.7 + rand() * 0.55,
          kind: 'cow',
        });
        placed = true;
      }
    }
  }

  const sheepFlocks: Array<{ cx: number; cz: number; count: number }> = [
    { cx: -68, cz: 32, count: 4 },
    { cx: -32, cz: 10, count: 4 },
    { cx: 40, cz: 26, count: 4 },
    { cx: 88, cz: 74, count: 4 },
    { cx: -12, cz: 26, count: 3 },
    { cx: 112, cz: 34, count: 3 },
  ];

  for (const flock of sheepFlocks) {
    for (let k = 0; k < flock.count; k++) {
      let placed = false;
      for (let tries = 0; tries < 25 && !placed; tries++) {
        const x = flock.cx + (rand() - 0.5) * 16;
        const z = flock.cz + (rand() - 0.5) * 14;
        const h = heightAt(x, z);
        if (h < WATER_LEVEL + 1.2 || h > 15.5 || slopeAt(x, z) > 0.4) continue;
        if (!isClear(x, z, 5.8, 8.0)) continue;
        if (animalSpots.some((p) => Math.hypot(p.x - x, p.z - z) < 2.2)) continue;

        const sheep = new THREE.Group();
        const body = new THREE.Mesh(sheepBodyGeo, woolMat);
        body.scale.set(0.95, 0.85, 1.22);
        body.position.y = 0.46;
        sheep.add(body);

        const headPivot = new THREE.Group();
        headPivot.position.set(0, 0.5, 0.52);
        const head = new THREE.Mesh(sheepHeadGeo, darkMat);
        head.position.set(0, -0.02, 0.12);
        headPivot.add(head);
        sheep.add(headPivot);

        for (const [lx, lz] of [
          [-0.18, 0.24],
          [0.18, 0.24],
          [-0.18, -0.24],
          [0.18, -0.24],
        ]) {
          const leg = new THREE.Mesh(sheepLegGeo, darkMat);
          leg.position.set(lx, 0.13, lz);
          sheep.add(leg);
        }

        const scale = 0.82 + rand() * 0.26;
        sheep.scale.setScalar(scale);
        sheep.position.set(x, h, z);
        sheep.rotation.y = rand() * Math.PI * 2;
        group.add(sheep);
        animalSpots.push({ x, z });
        grazers.push({
          head: headPivot,
          body: sheep,
          baseY: h,
          phase: rand() * Math.PI * 2,
          speed: 1.0 + rand() * 0.7,
          kind: 'sheep',
        });
        placed = true;
      }
    }
  }

  /* ── 3. Stylized low-poly trees (3 InstancedMesh draw calls) ── */
  const maxTrees = opts.narrow ? 90 : 145;
  const pinePositions: Array<{ x: number; y: number; z: number; s: number; rot: number }> = [];
  const oakPositions: Array<{ x: number; y: number; z: number; s: number; rot: number }> = [];
  const half = WORLD_SIZE / 2 - 22;

  for (let tries = 0; tries < 950 && pinePositions.length + oakPositions.length < maxTrees; tries++) {
    const x = (rand() * 2 - 1) * half;
    const z = (rand() * 2 - 1) * half;
    const h = heightAt(x, z);
    if (h < WATER_LEVEL + 1.0 || h > 23 || slopeAt(x, z) > 0.55) continue;
    if (!isClear(x, z, 5.2, 7.5)) continue;
    if (animalSpots.some((p) => Math.hypot(p.x - x, p.z - z) < 3.4)) continue;

    const entry = { x, y: h, z, s: 0.75 + rand() * 0.65, rot: rand() * Math.PI * 2 };
    if (h > 10.5 || x < -35) pinePositions.push(entry);
    else oakPositions.push(entry);
  }

  const allTrees = [...pinePositions, ...oakPositions];
  if (allTrees.length > 0) {
    const trunkGeo = new THREE.CylinderGeometry(0.14, 0.22, 1.35, 6);
    trunkGeo.translate(0, 0.65, 0);
    const trunkMat = new THREE.MeshBasicMaterial({ color: '#6E553E' });
    const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, allTrees.length);

    const dummy = new THREE.Object3D();
    allTrees.forEach((t, idx) => {
      dummy.position.set(t.x, t.y - 0.1, t.z);
      dummy.rotation.set(0, t.rot, 0);
      dummy.scale.setScalar(t.s);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(idx, dummy.matrix);
    });
    trunkInst.instanceMatrix.needsUpdate = true;
    group.add(trunkInst);
    disposables.push(trunkGeo, trunkMat);

    if (pinePositions.length > 0) {
      const pineGeo = new THREE.ConeGeometry(0.95, 2.55, 6);
      pineGeo.translate(0, 2.2, 0);
      const pineMat = new THREE.MeshBasicMaterial({ color: '#45684C' });
      const pineInst = new THREE.InstancedMesh(pineGeo, pineMat, pinePositions.length);
      pinePositions.forEach((t, idx) => {
        dummy.position.set(t.x, t.y - 0.1, t.z);
        dummy.rotation.set(0, t.rot, 0);
        dummy.scale.setScalar(t.s);
        dummy.updateMatrix();
        pineInst.setMatrixAt(idx, dummy.matrix);
      });
      pineInst.instanceMatrix.needsUpdate = true;
      group.add(pineInst);
      disposables.push(pineGeo, pineMat);
    }

    if (oakPositions.length > 0) {
      const oakGeo = new THREE.DodecahedronGeometry(0.95, 0);
      oakGeo.scale(1.05, 0.85, 1.05);
      oakGeo.translate(0, 1.85, 0);
      const oakMat = new THREE.MeshBasicMaterial({ color: '#6B8453' });
      const oakInst = new THREE.InstancedMesh(oakGeo, oakMat, oakPositions.length);
      oakPositions.forEach((t, idx) => {
        dummy.position.set(t.x, t.y - 0.1, t.z);
        dummy.rotation.set(0, t.rot, 0);
        dummy.scale.setScalar(t.s);
        dummy.updateMatrix();
        oakInst.setMatrixAt(idx, dummy.matrix);
      });
      oakInst.instanceMatrix.needsUpdate = true;
      group.add(oakInst);
      disposables.push(oakGeo, oakMat);
    }
  }

  /* ── 4. Soaring flocks of birds in the sky ── */
  const birds: BirdAgent[] = [];
  const wingLGeo = buildWingGeometry(-1);
  const wingRGeo = buildWingGeometry(1);
  const birdMat = new THREE.MeshBasicMaterial({ color: '#242928', side: THREE.DoubleSide });
  disposables.push(wingLGeo, wingRGeo, birdMat);

  const flocks: Array<{ cx: number; cz: number; rx: number; rz: number; alt: number; count: number; dir: 1 | -1 }> = [
    { cx: -65, cz: -5, rx: 34, rz: 24, alt: 28, count: 6, dir: 1 },
    { cx: 5, cz: 58, rx: 28, rz: 18, alt: 19, count: 6, dir: -1 },
    { cx: 22, cz: -14, rx: 26, rz: 22, alt: 27, count: 5, dir: 1 },
    { cx: 82, cz: 46, rx: 30, rz: 20, alt: 20, count: 5, dir: -1 },
  ];

  for (const f of flocks) {
    const count = opts.narrow ? Math.max(3, f.count - 2) : f.count;
    const baseSpeed = 0.16 + rand() * 0.08;
    const flockOffset = rand() * Math.PI * 2;
    for (let i = 0; i < count; i++) {
      const g = new THREE.Group();
      const wingL = new THREE.Mesh(wingLGeo, birdMat);
      const wingR = new THREE.Mesh(wingRGeo, birdMat);
      g.add(wingL, wingR);
      const scale = 0.72 + rand() * 0.42;
      g.scale.setScalar(scale);
      group.add(g);

      birds.push({
        group: g,
        wingL,
        wingR,
        cx: f.cx + (rand() - 0.5) * 10,
        cz: f.cz + (rand() - 0.5) * 10,
        rx: f.rx + (rand() - 0.5) * 6,
        rz: f.rz + (rand() - 0.5) * 6,
        altitude: f.alt + (rand() - 0.5) * 4,
        speed: baseSpeed * (0.94 + rand() * 0.12),
        phase: flockOffset + i * 0.28,
        flapRate: 5.5 + rand() * 2.2,
        dir: f.dir,
      });
    }
  }

  /* ───────────────────────────── animation loop ────────────────────────── */

  const update = (timeSeconds: number): void => {
    const t = opts.reducedMotion ? 0 : timeSeconds;

    // Fish swimming smoothly along the river channel + occasional playful jump.
    for (const f of fishAgents) {
      const span = f.xMax - f.xMin;
      const raw = ((f.x0 - f.xMin) + f.dir * t * f.speed) % span;
      const wrapped = raw < 0 ? raw + span : raw;
      const x = f.xMin + wrapped;
      const z = riverZ(x) + f.lat + Math.sin(t * 2.2 + f.phase) * 0.35;

      // Tangent along the river for orientation.
      const dx = f.dir * 0.8;
      const dz = riverZ(x + dx) - riverZ(x);
      let y = WATER_LEVEL + 0.06;
      let pitch = 0;

      // Occasional little jump arc above the water.
      const cycle = (t + f.jumpPhase) % f.jumpEvery;
      if (!opts.reducedMotion && cycle < 0.75) {
        const u = cycle / 0.75;
        y += Math.sin(u * Math.PI) * 1.15;
        pitch = -Math.cos(u * Math.PI) * 0.65;
      }

      f.group.position.set(x, y, z);
      f.group.rotation.set(pitch, Math.atan2(dx, dz), 0);
      f.tail.rotation.y = Math.sin(t * 11 + f.phase) * 0.48;
    }

    // Expanding river ripples.
    for (const r of ripples) {
      const u = ((t + r.phase) % r.period) / r.period;
      r.mesh.scale.setScalar(0.5 + u * 2.6);
      r.mat.opacity = (1 - u) * (1 - u) * 0.45;
    }

    // Grazing cows & sheep.
    for (const g of grazers) {
      const wave = Math.sin(t * g.speed + g.phase);
      // Dip head down toward grass periodically.
      g.head.rotation.x = 0.28 + Math.max(0, wave) * 0.42;
      if (g.kind === 'sheep') {
        g.body.position.y = g.baseY + Math.max(0, Math.sin(t * g.speed * 1.8 + g.phase)) * 0.05;
      }
    }

    // Birds circling with alternating flap and glide cycles.
    for (const b of birds) {
      const a = b.phase + b.dir * t * b.speed;
      const x = b.cx + Math.cos(a) * b.rx;
      const z = b.cz + Math.sin(a) * b.rz;
      const vx = -Math.sin(a) * b.rx * b.dir;
      const vz = Math.cos(a) * b.rz * b.dir;
      const y = b.altitude + Math.sin(t * 0.7 + b.phase) * 1.1;

      b.group.position.set(x, y, z);
      b.group.rotation.set(0, Math.atan2(vx, vz), -b.dir * 0.22);

      // Flap for ~45% of each 5s cycle, then glide serenely.
      const glideGate = Math.max(0, Math.sin(t * 1.2 + b.phase * 1.7));
      const flap = Math.sin(t * b.flapRate + b.phase) * 0.62 * glideGate;
      b.wingL.rotation.z = -0.14 - flap;
      b.wingR.rotation.z = 0.14 + flap;
    }
  };

  // Initial pose so reduced-motion frames render everything properly placed.
  update(0);

  return {
    group,
    update,
    dispose() {
      disposables.forEach((d) => d.dispose());
    },
  };
}
