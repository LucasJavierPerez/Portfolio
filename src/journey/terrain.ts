import * as THREE from 'three';
import { FORK_POINT } from '../data/projects';

export const WORLD_SIZE = 320;
const HALF = WORLD_SIZE / 2;

/** Sea-level-ish plane: anything below this is drawn as water. */
export const WATER_LEVEL = 1.9;
export const PAPER_COLOR = '#F4EFE2';

/* ─────────────────────────── deterministic noise ─────────────────────────── */

function hash2(ix: number, iz: number): number {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/** Smooth value noise in [0, 1]. */
function vnoise(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = fade(x - ix);
  const fz = fade(z - iz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}

/** Fractal Brownian motion, roughly in [-1, 1]. */
function fbm(x: number, z: number, octaves: number): number {
  let amp = 0.5;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += (vnoise(x * freq + i * 17.3, z * freq - i * 9.1) * 2 - 1) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.02;
  }
  return sum / norm;
}

/** Ridged noise in [0, 1]: sharp crests, used for sierras. */
function ridged(x: number, z: number, octaves: number): number {
  let amp = 0.55;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(vnoise(x * freq + i * 5.7, z * freq + i * 3.3) * 2 - 1);
    sum += n * n * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.1;
  }
  return sum / norm;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function gauss(x: number, z: number, cx: number, cz: number, sx: number, sz: number): number {
  const dx = (x - cx) / sx;
  const dz = (z - cz) / sz;
  return Math.exp(-(dx * dx + dz * dz));
}

/* ───────────────────────────────── height ────────────────────────────────── */

/** River centerline z(x) cutting through the central basin and southern lowlands. */
export function riverZ(x: number): number {
  return 60 + 9 * Math.sin(x / 36 + 0.8) + 4 * Math.sin(x / 13);
}

/**
 * Pure, deterministic terrain height in world units (≈ 0 … 34).
 *  - smooth FBM base
 *  - sierras rising toward the north-west
 *  - gentle central basin + river around the fork (0, 48)
 *  - a ridge for the IA branch, rolling lowland for the territory branch
 *  - a notch (mountain pass) linking the docencia and IA branches
 */
export function heightAt(x: number, z: number): number {
  let h = 8.2 + fbm(x * 0.011 + 3.1, z * 0.011 - 1.7, 5) * 6.5;

  // Sierras toward the north-west.
  const nwDist = -(x + z) * 0.7071;
  const sierra = smoothstep(10, 135, nwDist);
  h += sierra * (8 + ridged(x * 0.017 + 8.2, z * 0.017 + 2.4, 5) * 24);

  // Docencia: elevated plateau stepping up toward the west.
  h += gauss(x, z, -62, 6, 46, 34) * 5.5;

  // IA ridge: elongated crest running north along x ≈ 10…20.
  const ridgeAxisX = 10 + (48 - z) * 0.1;
  const ridgeLong = smoothstep(62, 30, z) * smoothstep(-95, -45, z) + smoothstep(-45, -95, z) * 0.35;
  const ridgeLat = Math.exp(-(((x - ridgeAxisX) / 21) ** 2));
  h += ridgeLat * ridgeLong * (7 + ridged(x * 0.03 + 1.4, z * 0.03 - 6.2, 3) * 8);

  // Territory: wide, rolling lowland to the south-east.
  h -= gauss(x, z, 78, 56, 46, 26) * 1.2;
  h += fbm(x * 0.035 + 20, z * 0.035 + 4, 3) * 1.6 * gauss(x, z, 80, 56, 70, 40);

  // Central basin around the fork and its river.
  h -= gauss(x, z, FORK_POINT.x, FORK_POINT.z + 4, 36, 26) * 4.0;
  const rz = riverZ(x);
  const riverBand = Math.exp(-(((z - rz) / 3.2) ** 2));
  const riverReach = smoothstep(150, 70, Math.abs(x));
  h -= riverBand * riverReach * 3.6;

  // Meadow around the origin (Base · Río Cuarto).
  h -= gauss(x, z, 0, 96, 30, 24) * 2.2;

  // Mountain pass between the docencia sierra and the IA ridge.
  h -= gauss(x, z, -62, -50, 30, 11) * 9;
  h -= gauss(x, z, -30, -30, 16, 14) * 4;

  // Soften toward the world edge so the silhouette dissolves into paper.
  const edge = Math.max(Math.abs(x), Math.abs(z)) / HALF;
  h = h + (4.5 - h) * smoothstep(0.78, 1.0, edge);

  return Math.max(0.15, h);
}

/** Symbolic elevation ("cota") in meters for the HUD. */
export function cotaOf(h: number): number {
  return Math.round(410 + h * 41);
}

/* ─────────────────────────────── mesh + shader ───────────────────────────── */

const TERRAIN_VERT = /* glsl */ `
  varying float vH;
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying float vDepth;
  void main() {
    vH = position.y;
    vNormal = normalize(normal);
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vec4 mv = viewMatrix * world;
    vDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

const TERRAIN_FRAG = /* glsl */ `
  precision highp float;
  varying float vH;
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying float vDepth;

  uniform float uTime;
  uniform float uWater;
  uniform float uHalf;
  uniform float uFogNear;
  uniform float uFogFar;
  uniform vec3 uPaper;

  const vec3 C_WATER = vec3(0.7765, 0.8510, 0.8627);   // #C6D9DC
  const vec3 C_LOW   = vec3(0.9373, 0.9020, 0.8196);   // #EFE6D1
  const vec3 C_SAGE1 = vec3(0.7843, 0.8118, 0.6863);   // #C8CFAF
  const vec3 C_SAGE2 = vec3(0.6000, 0.6667, 0.4784);   // #99AA7A
  const vec3 C_OCHRE1 = vec3(0.7255, 0.6157, 0.4196);  // #B99D6B
  const vec3 C_OCHRE2 = vec3(0.5490, 0.4471, 0.3137);  // #8C7250
  const vec3 INK = vec3(0.3098, 0.2549, 0.1843);       // warm brown ink for contours

  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }
  float fbm(vec2 p) {
    float s = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      s += vnoise(p) * a;
      p *= 2.03;
      a *= 0.5;
    }
    return s;
  }

  // Antialiased contour line: 1 on the line, 0 elsewhere.
  float contour(float v, float width) {
    float fw = max(fwidth(v), 1e-4);
    float g = abs(fract(v - 0.5) - 0.5) / fw;
    return 1.0 - smoothstep(width - 0.75, width + 0.75, g);
  }

  void main() {
    float h = vH;

    // ── Hypsometric palette
    vec3 col = C_LOW;
    col = mix(col, C_SAGE1, smoothstep(4.5, 9.0, h));
    col = mix(col, C_SAGE2, smoothstep(11.0, 17.0, h));
    col = mix(col, C_OCHRE1, smoothstep(17.0, 22.0, h));
    col = mix(col, C_OCHRE2, smoothstep(24.0, 32.0, h));

    // ── Water (basin + river), with a soft shoreline
    float wmask = 1.0 - smoothstep(uWater - 0.25, uWater + 0.35, h);
    float ripple = vnoise(vWorld.xz * 0.35 + vec2(uTime * 0.05, 0.0));
    vec3 water = mix(C_WATER, C_WATER * 0.94 + vec3(0.04), ripple * 0.5);
    col = mix(col, water, wmask);

    // ── Directional hillshade (light from the north-west)
    vec3 n = normalize(vNormal);
    vec3 L = normalize(vec3(-0.55, 0.78, -0.45));
    float lambert = dot(n, L);
    float shade = clamp(0.62 + lambert * 0.62, 0.0, 1.25);
    col *= mix(0.80, 1.07, clamp(shade, 0.0, 1.0));
    col *= 1.0 - smoothstep(0.35, -0.2, lambert) * 0.10 * (1.0 - wmask);

    // ── Contour lines (minor every 1.0, major every 5th)
    float fw = fwidth(h);
    float lodFade = 1.0 - smoothstep(0.30, 0.75, fw);
    float minor = contour(h, 0.55) * lodFade;
    float major = contour(h / 5.0, 0.9) * (1.0 - smoothstep(0.9, 1.8, fw * 5.0));
    float land = 1.0 - wmask;
    col = mix(col, INK, minor * 0.20 * land);
    col = mix(col, INK * 0.85, major * 0.50 * land);
    // Water shoreline contour
    col = mix(col, INK, contour(h - uWater, 0.8) * lodFade * 0.28);

    // ── Slow drifting cloud shadows
    vec2 cp = vWorld.xz * 0.010 + vec2(uTime * 0.006, uTime * 0.0035);
    float cloud = smoothstep(0.52, 0.78, fbm(cp));
    col *= 1.0 - cloud * 0.11;

    // ── Aerial perspective + radial/edge vignette into paper
    float r = length(vWorld.xz) / uHalf;
    float e = max(abs(vWorld.x), abs(vWorld.z)) / uHalf;
    float vig = smoothstep(0.60, 0.99, mix(r * 0.9, e, 0.55));
    float fog = smoothstep(uFogNear, uFogFar, vDepth) * 0.9;
    col = mix(col, uPaper, clamp(max(vig, fog), 0.0, 1.0));

    gl_FragColor = vec4(col, 1.0);
  }
`;

export interface TerrainHandle {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  update(timeSeconds: number): void;
  dispose(): void;
}

export interface TerrainOptions {
  /** Narrow (mobile) viewports use a 160×160 mesh instead of 240×240. */
  narrow: boolean;
  /** Freeze the cloud drift (prefers-reduced-motion). */
  reducedMotion?: boolean;
}

export function createTerrain(opts: TerrainOptions): TerrainHandle {
  const seg = opts.narrow ? 160 : 240;
  const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, seg, seg);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    pos.setY(i, heightAt(pos.getX(i), pos.getZ(i)));
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();

  const paper = new THREE.Color(PAPER_COLOR);
  const material = new THREE.ShaderMaterial({
    vertexShader: TERRAIN_VERT,
    fragmentShader: TERRAIN_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uWater: { value: WATER_LEVEL },
      uHalf: { value: HALF },
      uFogNear: { value: 120 },
      uFogFar: { value: 330 },
      uPaper: { value: new THREE.Vector3(paper.r, paper.g, paper.b) },
    },
  });

  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 0;

  return {
    mesh,
    material,
    update(t: number) {
      material.uniforms.uTime.value = opts.reducedMotion ? 0 : t;
    },
    dispose() {
      geo.dispose();
      material.dispose();
    },
  };
}
