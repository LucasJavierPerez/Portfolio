import * as THREE from 'three';
import {
  BRANCHES,
  BRANCH_ORDER,
  FORK_POINT,
  ORIGIN_POINT,
  PROJECTS,
  type BranchId,
  type RouteFilter,
} from '../data/projects';
import { JourneyCamera } from './camera';
import { buildMapGeometry, type Polyline, type RouteModel } from './routes';
import { PAPER_COLOR, createTerrain, heightAt, type TerrainHandle } from './terrain';
import { createWildlife, type WildlifeHandle } from './wildlife';

const INK = '#1B1E1D';
const PAPER = '#FBF7EC';
/** Ribbons float this far above the terrain so they never z-fight with it. */
const RIBBON_LIFT = 0.65;

/* ─────────────────────────────── ribbon helpers ──────────────────────────── */

/** Terrain-draped flat ribbon. `aS` carries the arc length (used for the progress clip and dashes). */
function buildRibbonGeometry(poly: Polyline, halfWidth: number, lift: number): THREE.BufferGeometry {
  const n = poly.pts.length;
  const positions = new Float32Array(n * 2 * 3);
  const aS = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const a = poly.pts[Math.max(0, i - 1)];
    const b = poly.pts[Math.min(n - 1, i + 1)];
    const tx = b.x - a.x;
    const tz = b.z - a.z;
    const len = Math.hypot(tx, tz) || 1;
    const nx = -tz / len;
    const nz = tx / len;
    const p = poly.pts[i];
    for (let side = 0; side < 2; side++) {
      const sgn = side === 0 ? 1 : -1;
      const x = p.x + nx * halfWidth * sgn;
      const z = p.z + nz * halfWidth * sgn;
      const k = (i * 2 + side) * 3;
      positions[k] = x;
      positions[k + 1] = heightAt(x, z) + lift;
      positions[k + 2] = z;
      aS[i * 2 + side] = poly.s[i];
    }
  }
  const index: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const a = i * 2;
    index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aS', new THREE.BufferAttribute(aS, 1));
  geo.setIndex(index);
  return geo;
}

const RIBBON_VERT = /* glsl */ `
  attribute float aS;
  varying float vS;
  void main() {
    vS = aS;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const RIBBON_FRAG = /* glsl */ `
  precision highp float;
  varying float vS;
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uClip;
  uniform float uDash;
  uniform float uDashLen;
  void main() {
    if (vS > uClip) discard;
    if (uDash > 0.5 && mod(vS, uDashLen * 2.0) > uDashLen) discard;
    gl_FragColor = vec4(uColor, uOpacity);
  }
`;

function makeRibbonMaterial(color: string, opacity: number, dashLen = 0): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: RIBBON_VERT,
    fragmentShader: RIBBON_FRAG,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: opacity },
      uClip: { value: 1e9 },
      uDash: { value: dashLen > 0 ? 1 : 0 },
      uDashLen: { value: dashLen || 1 },
    },
  });
}

function terrainNormal(x: number, z: number): THREE.Vector3 {
  const e = 0.8;
  const dx = heightAt(x + e, z) - heightAt(x - e, z);
  const dz = heightAt(x, z + e) - heightAt(x, z - e);
  return new THREE.Vector3(-dx / (2 * e), 1, -dz / (2 * e)).normalize();
}

interface BranchRibbon {
  ink: THREE.Mesh;
  color: THREE.Mesh;
}

interface StopRing {
  group: THREE.Group;
  materials: THREE.MeshBasicMaterial[];
  branch: BranchId;
  id: string;
}

export interface SceneOptions {
  narrow: boolean;
  reducedMotion: boolean;
  onContextLost?: () => void;
}

export interface ScreenPoint {
  x: number;
  y: number;
  /** Distance from the camera in world units. */
  dist: number;
  visible: boolean;
}

/** Owns the renderer, terrain, route ribbons, stop rings and landmarks. */
export class JourneyScene {
  readonly rig: JourneyCamera;
  readonly camera: THREE.PerspectiveCamera;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly terrain: TerrainHandle;
  private readonly wildlife: WildlifeHandle;
  private readonly disposables: Array<{ dispose(): void }> = [];

  private readonly branchRibbons = new Map<BranchId, BranchRibbon>();
  private trail: THREE.Mesh | null = null;
  private connectorGroup = new THREE.Group();
  private readonly rings: StopRing[] = [];
  private readonly traveler = new THREE.Group();
  private readonly travelerHalo: THREE.Mesh;
  private readonly forkGroup = new THREE.Group();

  private width = 1;
  private height = 1;
  private activeStop: string | null = null;
  private lostHandler: (() => void) | null = null;
  private readonly tmp = new THREE.Vector3();

  /** Returns null when WebGL is unavailable (caller falls back to list mode). */
  static create(host: HTMLElement, opts: SceneOptions): JourneyScene | null {
    try {
      const probe = document.createElement('canvas');
      const gl = probe.getContext('webgl2') || probe.getContext('webgl');
      if (!gl) return null;
      return new JourneyScene(host, opts);
    } catch (err) {
      console.warn('[journey] WebGL unavailable, falling back to list mode.', err);
      return null;
    }
  }

  private constructor(host: HTMLElement, opts: SceneOptions) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(new THREE.Color(PAPER_COLOR), 1);
    this.renderer.domElement.className = 'journey__gl';
    this.renderer.domElement.setAttribute('aria-hidden', 'true');
    host.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(opts.narrow ? 56 : 45, 1, 0.5, 900);
    this.rig = new JourneyCamera(this.camera, this.renderer.domElement, {
      narrow: opts.narrow,
      reducedMotion: opts.reducedMotion,
    });

    this.terrain = createTerrain({ narrow: opts.narrow, reducedMotion: opts.reducedMotion });
    this.scene.add(this.terrain.mesh);

    this.wildlife = createWildlife({ narrow: opts.narrow, reducedMotion: opts.reducedMotion });
    this.scene.add(this.wildlife.group);

    this.buildRibbons();
    this.buildRings();
    this.buildLandmarks();
    this.scene.add(this.connectorGroup);

    // Traveler marker (current position along the route).
    const body = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.95, 0),
      new THREE.MeshBasicMaterial({ color: INK, depthTest: false }),
    );
    body.renderOrder = 10;
    body.position.y = 1.5;
    const haloMat = new THREE.MeshBasicMaterial({
      color: INK,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.travelerHalo = new THREE.Mesh(new THREE.RingGeometry(1.5, 1.85, 40), haloMat);
    this.travelerHalo.rotation.x = -Math.PI / 2;
    this.travelerHalo.position.y = 0.45;
    this.traveler.add(body, this.travelerHalo);
    this.scene.add(this.traveler);
    this.disposables.push(body.geometry, body.material as THREE.Material, this.travelerHalo.geometry, haloMat);

    this.lostHandler = (): void => opts.onContextLost?.();
    this.renderer.domElement.addEventListener('webglcontextlost', this.onLost);
  }

  private onLost = (e: Event): void => {
    e.preventDefault();
    this.lostHandler?.();
  };

  /* ───────────────────────────────── build ─────────────────────────────── */

  private buildRibbons(): void {
    const geo = buildMapGeometry();
    const make = (poly: Polyline, color: string, order: number): BranchRibbon => {
      const inkGeo = buildRibbonGeometry(poly, 0.54, RIBBON_LIFT);
      const colGeo = buildRibbonGeometry(poly, 0.34, RIBBON_LIFT + 0.05);
      const ink = new THREE.Mesh(inkGeo, makeRibbonMaterial(INK, 0.9));
      const col = new THREE.Mesh(colGeo, makeRibbonMaterial(color, 1));
      ink.renderOrder = order;
      col.renderOrder = order + 1;
      ink.frustumCulled = false;
      col.frustumCulled = false;
      this.scene.add(ink, col);
      this.disposables.push(inkGeo, colGeo, ink.material as THREE.Material, col.material as THREE.Material);
      return { ink, color: col };
    };
    make(geo.trunk, '#A89F88', 1);
    for (const id of BRANCH_ORDER) this.branchRibbons.set(id, make(geo.branches[id], BRANCHES[id].color, 3));
  }

  private buildRings(): void {
    for (const stop of PROJECTS) {
      const color = BRANCHES[stop.branch].color;
      const outer = new THREE.MeshBasicMaterial({ color: INK, transparent: true, depthWrite: false, side: THREE.DoubleSide });
      const mid = new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, side: THREE.DoubleSide });
      const core = new THREE.MeshBasicMaterial({ color: PAPER, transparent: true, depthWrite: false, side: THREE.DoubleSide });
      for (const m of [outer, mid, core]) {
        m.polygonOffset = true;
        m.polygonOffsetFactor = -4;
        m.polygonOffsetUnits = -4;
      }
      const g1 = new THREE.RingGeometry(1.55, 1.95, 48);
      const g2 = new THREE.RingGeometry(1.0, 1.55, 48);
      const g3 = new THREE.CircleGeometry(1.0, 40);
      const group = new THREE.Group();
      const a = new THREE.Mesh(g1, outer);
      const b = new THREE.Mesh(g2, mid);
      const c = new THREE.Mesh(g3, core);
      a.renderOrder = 6;
      b.renderOrder = 7;
      c.renderOrder = 8;
      group.add(a, b, c);
      const mats: THREE.MeshBasicMaterial[] = [outer, mid, core];
      if (stop.featured) {
        const gold = new THREE.MeshBasicMaterial({
          color: '#C8922B',
          transparent: true,
          opacity: 0.95,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        gold.polygonOffset = true;
        gold.polygonOffsetFactor = -4;
        gold.polygonOffsetUnits = -4;
        const gHalo = new THREE.RingGeometry(2.15, 2.55, 48);
        const halo = new THREE.Mesh(gHalo, gold);
        halo.renderOrder = 6;
        group.add(halo);
        mats.push(gold);
        this.disposables.push(gHalo, gold);
      }
      const h = heightAt(stop.x, stop.z);
      group.position.set(stop.x, h + 0.55, stop.z);
      group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), terrainNormal(stop.x, stop.z));
      this.scene.add(group);
      this.rings.push({ group, materials: mats, branch: stop.branch, id: stop.id });
      this.disposables.push(g1, g2, g3, outer, mid, core);
    }
  }

  private buildLandmarks(): void {
    const inkMat = new THREE.MeshBasicMaterial({ color: INK });
    const paperMat = new THREE.MeshBasicMaterial({ color: PAPER });

    // Fork: ring + waystone with three colored arrow-cones pointing down each branch.
    const fh = heightAt(FORK_POINT.x, FORK_POINT.z);
    this.forkGroup.position.set(FORK_POINT.x, fh, FORK_POINT.z);
    const ringGeo = new THREE.RingGeometry(3.1, 3.85, 56);
    const ringMesh = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: INK, side: THREE.DoubleSide, transparent: true, opacity: 0.9, depthWrite: false }));
    ringMesh.rotation.x = -Math.PI / 2;
    ringMesh.position.y = 0.6;
    const discGeo = new THREE.CircleGeometry(3.1, 56);
    const disc = new THREE.Mesh(discGeo, new THREE.MeshBasicMaterial({ color: PAPER, side: THREE.DoubleSide, transparent: true, opacity: 0.85, depthWrite: false }));
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = 0.55;
    const poleGeo = new THREE.CylinderGeometry(0.22, 0.3, 6.5, 8);
    const pole = new THREE.Mesh(poleGeo, inkMat);
    pole.position.y = 3.3;
    const capGeo = new THREE.SphereGeometry(0.62, 16, 12);
    const cap = new THREE.Mesh(capGeo, paperMat);
    cap.position.y = 6.7;
    this.forkGroup.add(disc, ringMesh, pole, cap);
    const coneGeo = new THREE.ConeGeometry(0.85, 2.6, 4);
    const dirs: Record<BranchId, [number, number]> = {
      docencia: [-0.82, -0.57],
      'ia-datos': [0.2, -0.98],
      territorio: [0.97, 0.08],
    };
    for (const id of BRANCH_ORDER) {
      const mat = new THREE.MeshBasicMaterial({ color: BRANCHES[id].color });
      const cone = new THREE.Mesh(coneGeo, mat);
      const [dx, dz] = dirs[id];
      cone.position.set(dx * 2.6, 5.2, dz * 2.6);
      cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx, 0, dz));
      this.forkGroup.add(cone);
      this.disposables.push(mat);
    }
    this.scene.add(this.forkGroup);
    this.disposables.push(inkMat, paperMat, ringGeo, discGeo, poleGeo, capGeo, coneGeo, ringMesh.material as THREE.Material, disc.material as THREE.Material);

    // Origin: base flag.
    const oh = heightAt(ORIGIN_POINT.x, ORIGIN_POINT.z);
    const base = new THREE.Group();
    base.position.set(ORIGIN_POINT.x, oh, ORIGIN_POINT.z);
    const oPole = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 5, 8), inkMat);
    oPole.position.y = 2.5;
    const flagGeo = new THREE.BufferGeometry();
    flagGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 5, 0, 2.8, 4.3, 0, 0, 3.6, 0], 3));
    const flag = new THREE.Mesh(flagGeo, new THREE.MeshBasicMaterial({ color: '#C54B2C', side: THREE.DoubleSide }));
    const oRingGeo = new THREE.RingGeometry(2.6, 3.3, 40);
    const oRing = new THREE.Mesh(oRingGeo, new THREE.MeshBasicMaterial({ color: INK, side: THREE.DoubleSide, transparent: true, opacity: 0.85, depthWrite: false }));
    oRing.rotation.x = -Math.PI / 2;
    oRing.position.y = 0.55;
    base.add(oPole, flag, oRing);
    this.scene.add(base);
    this.disposables.push(oPole.geometry, flagGeo, oRingGeo, flag.material as THREE.Material, oRing.material as THREE.Material);
  }

  /* ──────────────────────────────── state ──────────────────────────────── */

  /** Applies the active route: dims unselected branches, rebuilds the progress trail and connectors. */
  setRoute(route: RouteModel, filter: RouteFilter): void {
    for (const id of BRANCH_ORDER) {
      const rb = this.branchRibbons.get(id);
      if (!rb) continue;
      const on = filter === 'all' || filter === id;
      (rb.ink.material as THREE.ShaderMaterial).uniforms.uOpacity.value = on ? 0.92 : 0.12;
      (rb.color.material as THREE.ShaderMaterial).uniforms.uOpacity.value = on ? 1 : 0.28;
    }
    for (const ring of this.rings) {
      const on = filter === 'all' || filter === ring.branch;
      ring.materials.forEach((m) => (m.opacity = on ? 1 : 0.22));
    }

    // Progress trail along the active route.
    if (this.trail) {
      this.scene.remove(this.trail);
      this.trail.geometry.dispose();
      (this.trail.material as THREE.Material).dispose();
    }
    const trailGeo = buildRibbonGeometry(route.poly, 0.2, RIBBON_LIFT + 0.12);
    this.trail = new THREE.Mesh(trailGeo, makeRibbonMaterial(INK, 1));
    this.trail.renderOrder = 5;
    this.trail.frustumCulled = false;
    (this.trail.material as THREE.ShaderMaterial).uniforms.uClip.value = 0;
    this.scene.add(this.trail);

    // Dashed connectors (mountain pass / ridge crossing) in the `all` route.
    this.connectorGroup.children.slice().forEach((c) => {
      this.connectorGroup.remove(c);
      const m = c as THREE.Mesh;
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    });
    for (const poly of route.connectors) {
      const geo = buildRibbonGeometry(poly, 0.2, RIBBON_LIFT + 0.08);
      const mesh = new THREE.Mesh(geo, makeRibbonMaterial(INK, 0.58, 2.0));
      mesh.renderOrder = 4;
      mesh.frustumCulled = false;
      this.connectorGroup.add(mesh);
    }
  }

  /** Progress trail clip (arc length along the active route). */
  setProgress(s: number): void {
    if (this.trail) (this.trail.material as THREE.ShaderMaterial).uniforms.uClip.value = s;
  }

  setActiveStop(id: string | null): void {
    this.activeStop = id;
  }

  setTraveler(x: number, z: number, heading: { x: number; z: number }): number {
    const h = heightAt(x, z);
    this.traveler.position.set(x, h, z);
    this.traveler.rotation.y = Math.atan2(heading.x, heading.z);
    return h;
  }

  /* ───────────────────────────────── frame ─────────────────────────────── */

  resize(width: number, height: number, narrow: boolean): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(this.width, this.height, false);
    const canvas = this.renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    this.camera.aspect = this.width / this.height;
    this.camera.fov = narrow ? 56 : 45;
    this.camera.updateProjectionMatrix();
    this.rig.setNarrow(narrow);
  }

  render(timeSeconds: number): void {
    this.terrain.update(timeSeconds);
    this.wildlife.update(timeSeconds);
    const pulse = 0.5 + 0.5 * Math.sin(timeSeconds * 2.4);
    this.travelerHalo.scale.setScalar(1 + pulse * 0.45);
    (this.travelerHalo.material as THREE.MeshBasicMaterial).opacity = 0.65 - pulse * 0.35;
    for (const ring of this.rings) {
      const active = ring.id === this.activeStop;
      const target = active ? 1.28 + pulse * 0.1 : 1;
      ring.group.scale.setScalar(ring.group.scale.x + (target - ring.group.scale.x) * 0.2);
    }
    this.renderer.render(this.scene, this.camera);
  }

  /** Project a world point to canvas-relative CSS pixels. */
  project(x: number, y: number, z: number): ScreenPoint {
    const v = this.tmp.set(x, y, z);
    const dist = v.distanceTo(this.camera.position);
    v.project(this.camera);
    return {
      x: (v.x * 0.5 + 0.5) * this.width,
      y: (-v.y * 0.5 + 0.5) * this.height,
      dist,
      visible: v.z < 1 && v.z > -1,
    };
  }

  /** Must be called once per frame after the rig update and before `project`. */
  syncCamera(): void {
    this.camera.updateMatrixWorld();
  }

  dispose(): void {
    this.rig.dispose();
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onLost);
    this.terrain.dispose();
    this.wildlife.dispose();
    this.disposables.forEach((d) => d.dispose());
    this.trail?.geometry.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
