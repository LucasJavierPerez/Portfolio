import * as THREE from 'three';
import { WORLD_SIZE, heightAt } from './terrain';

export type CameraMode = 'follow' | 'free';

export interface FollowTarget {
  x: number;
  y: number;
  z: number;
}

export interface CameraOptions {
  narrow: boolean;
  reducedMotion: boolean;
}

const WORLD_LIMIT = WORLD_SIZE / 2 - 12;

/** Frame-rate independent exponential damping factor. */
const damp = (lambda: number, dt: number): number => 1 - Math.exp(-lambda * dt);

/**
 * Perspective camera rig with two modes:
 *  - follow: trails the path tangent (or fixed north-up) with smoothed position / heading
 *  - free:   orbit / pan / zoom around a pivot ("Explorar libremente")
 */
export class JourneyCamera {
  readonly camera: THREE.PerspectiveCamera;
  mode: CameraMode = 'follow';
  northUp = false;

  private narrow: boolean;
  private readonly reducedMotion: boolean;
  private readonly dom: HTMLElement;

  // Smoothed pose actually applied to the camera.
  private readonly pos = new THREE.Vector3(0, 40, 140);
  private readonly look = new THREE.Vector3(0, 4, 90);
  private readonly dir = new THREE.Vector2(0, -1);
  private initialized = false;

  // Latest follow target (kept so we can leave free mode toward it).
  private readonly target = new THREE.Vector3(0, 0, 95);
  private readonly heading = new THREE.Vector2(0, -1);

  // Free-mode spherical state.
  private readonly pivot = new THREE.Vector3();
  private yaw = 0;
  private pitch = 0.9;
  private radius = 70;

  // Pointer tracking for free mode.
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private lastPinch = 0;
  private dragButton = 0;
  private disposers: Array<() => void> = [];

  constructor(camera: THREE.PerspectiveCamera, dom: HTMLElement, opts: CameraOptions) {
    this.camera = camera;
    this.dom = dom;
    this.narrow = opts.narrow;
    this.reducedMotion = opts.reducedMotion;
    this.bindPointer();
  }

  setNarrow(narrow: boolean): void {
    this.narrow = narrow;
  }

  /** Updates the follow target and heading (called every frame by the controller). */
  setTarget(target: FollowTarget, heading: { x: number; z: number }): void {
    this.target.set(target.x, target.y, target.z);
    this.heading.set(heading.x, heading.z);
  }

  toggleNorthUp(): boolean {
    this.northUp = !this.northUp;
    return this.northUp;
  }

  /** Switch to free orbit mode starting from the current view, with no visual jump. */
  enterFree(): void {
    if (this.mode === 'free') return;
    this.mode = 'free';
    this.pivot.copy(this.look);
    const off = this.pos.clone().sub(this.pivot);
    this.radius = Math.min(260, Math.max(14, off.length()));
    this.yaw = Math.atan2(off.x, off.z);
    this.pitch = Math.min(1.4, Math.max(0.15, Math.asin(off.y / (this.radius || 1))));
    this.dom.style.touchAction = 'none';
    this.dom.classList.add('is-free');
  }

  /** Return to follow mode; the smoothed pose eases back to the route. */
  exitFree(): void {
    if (this.mode === 'follow') return;
    this.mode = 'follow';
    this.pointers.clear();
    this.dom.style.touchAction = '';
    this.dom.classList.remove('is-free');
  }

  /** Teleport the smoothed pose to the follow pose (first frame). */
  snap(): void {
    const { pos, look } = this.followPose();
    this.pos.copy(pos);
    this.look.copy(look);
    this.dir.copy(this.northUp ? new THREE.Vector2(0, -1) : this.heading);
    this.apply();
    this.initialized = true;
  }

  update(dt: number): void {
    if (!this.initialized) {
      this.snap();
      return;
    }
    const clampedDt = Math.min(dt, 0.1);
    let desiredPos: THREE.Vector3;
    let desiredLook: THREE.Vector3;
    let kPos: number;
    let kLook: number;

    if (this.mode === 'free') {
      const cp = Math.cos(this.pitch);
      desiredPos = new THREE.Vector3(
        this.pivot.x + Math.sin(this.yaw) * cp * this.radius,
        this.pivot.y + Math.sin(this.pitch) * this.radius,
        this.pivot.z + Math.cos(this.yaw) * cp * this.radius,
      );
      desiredLook = this.pivot.clone();
      kPos = 14;
      kLook = 14;
    } else {
      const f = this.followPose();
      desiredPos = f.pos;
      desiredLook = f.look;
      kPos = this.reducedMotion ? 40 : 3.4;
      kLook = this.reducedMotion ? 40 : 4.6;
      // Heading smoothing (kept as a vector so it never flips through 180°).
      const wanted = this.northUp ? new THREE.Vector2(0, -1) : this.heading;
      this.dir.lerp(wanted, damp(this.reducedMotion ? 40 : 3.2, clampedDt));
      if (this.dir.lengthSq() < 1e-6) this.dir.copy(wanted);
      this.dir.normalize();
    }

    // Keep the camera above the terrain.
    const floor = heightAt(desiredPos.x, desiredPos.z) + 6;
    if (desiredPos.y < floor) desiredPos.y = floor;

    this.pos.lerp(desiredPos, damp(kPos, clampedDt));
    this.look.lerp(desiredLook, damp(kLook, clampedDt));
    this.apply();
  }

  /** Fly-to helper for follow mode is implicit: moving the target moves the pose smoothly. */
  private followPose(): { pos: THREE.Vector3; look: THREE.Vector3 } {
    const dir = this.northUp ? new THREE.Vector2(0, -1) : this.dir.lengthSq() > 1e-6 ? this.dir : this.heading;
    const back = this.northUp ? 34 : this.narrow ? 44 : 38;
    const height = this.northUp ? 64 : this.narrow ? 50 : 44;
    const ahead = this.northUp ? 4 : this.narrow ? 2 : 16;
    const pos = new THREE.Vector3(this.target.x - dir.x * back, this.target.y + height, this.target.z - dir.y * back);
    const lx = this.target.x + dir.x * ahead;
    const lz = this.target.z + dir.y * ahead;
    const look = new THREE.Vector3(lx, heightAt(lx, lz) * 0.6 + this.target.y * 0.4, lz);
    return { pos, look };
  }

  private apply(): void {
    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.look);
  }

  /* ─────────────────────────── free mode pointer input ──────────────────── */

  private bindPointer(): void {
    const el = this.dom;
    const on = <K extends keyof HTMLElementEventMap>(
      type: K,
      fn: (e: HTMLElementEventMap[K]) => void,
      options?: AddEventListenerOptions,
    ): void => {
      el.addEventListener(type, fn as EventListener, options);
      this.disposers.push(() => el.removeEventListener(type, fn as EventListener, options));
    };

    on('pointerdown', (e) => {
      if (this.mode !== 'free') return;
      el.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.dragButton = e.button;
      if (this.pointers.size === 2) this.lastPinch = this.pinchDistance();
    });

    on('pointermove', (e) => {
      if (this.mode !== 'free') return;
      const prev = this.pointers.get(e.pointerId);
      if (!prev) return;
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this.pointers.size >= 2) {
        const d = this.pinchDistance();
        if (this.lastPinch > 0 && d > 0) this.zoomBy(this.lastPinch / d);
        this.lastPinch = d;
        this.pan(dx * 0.5, dy * 0.5);
      } else if (this.dragButton === 2 || e.shiftKey || e.ctrlKey) {
        this.pan(dx, dy);
      } else {
        this.yaw -= dx * 0.0055;
        this.pitch = Math.min(1.45, Math.max(0.12, this.pitch + dy * 0.0045));
      }
    });

    const end = (e: PointerEvent): void => {
      this.pointers.delete(e.pointerId);
      this.lastPinch = 0;
    };
    on('pointerup', end);
    on('pointercancel', end);

    on(
      'wheel',
      (e) => {
        if (this.mode !== 'free') return;
        e.preventDefault();
        this.zoomBy(Math.exp(e.deltaY * 0.0012));
      },
      { passive: false },
    );
    on('contextmenu', (e) => {
      if (this.mode === 'free') e.preventDefault();
    });
  }

  private pinchDistance(): number {
    const pts = [...this.pointers.values()];
    if (pts.length < 2) return 0;
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  }

  private zoomBy(factor: number): void {
    this.radius = Math.min(260, Math.max(12, this.radius * factor));
  }

  private pan(dx: number, dy: number): void {
    const scale = this.radius * 0.0016;
    const rx = Math.cos(this.yaw);
    const rz = -Math.sin(this.yaw);
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    this.pivot.x = Math.min(WORLD_LIMIT, Math.max(-WORLD_LIMIT, this.pivot.x + (-rx * dx + fx * dy) * scale));
    this.pivot.z = Math.min(WORLD_LIMIT, Math.max(-WORLD_LIMIT, this.pivot.z + (-rz * dx + fz * dy) * scale));
    this.pivot.y = heightAt(this.pivot.x, this.pivot.z);
  }

  /** Moves the free-camera pivot smoothly from a normalized virtual joystick [-1, 1]. */
  panByAxis(nx: number, ny: number, dt: number): void {
    if (this.mode !== 'free') return;
    const speed = Math.max(24, this.radius * 0.72) * Math.min(dt, 0.1);
    const rx = Math.cos(this.yaw);
    const rz = -Math.sin(this.yaw);
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    this.pivot.x = Math.min(WORLD_LIMIT, Math.max(-WORLD_LIMIT, this.pivot.x + (rx * nx - fx * ny) * speed));
    this.pivot.z = Math.min(WORLD_LIMIT, Math.max(-WORLD_LIMIT, this.pivot.z + (rz * nx - fz * ny) * speed));
    this.pivot.y = heightAt(this.pivot.x, this.pivot.z);
  }

  dispose(): void {
    this.disposers.forEach((d) => d());
    this.disposers = [];
  }
}
