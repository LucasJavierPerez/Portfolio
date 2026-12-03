import type Lenis from 'lenis';
import {
  BRANCHES,
  BRANCH_ORDER,
  FORK_POINT,
  ORIGIN_POINT,
  PROJECTS,
  getProject,
  projectsOfBranch,
  type BranchId,
  type ProjectStop,
  type RouteFilter,
} from '../data/projects';
import { Hud } from './hud';
import { buildRoute, nearestStop, pointAt, project, smoothedHeading, type Pt, type RouteModel } from './routes';
import { JourneyScene } from './scene';
import { cotaOf, heightAt } from './terrain';

export interface JourneyOptions {
  section: HTMLElement;
  lenis: Lenis | null;
  reducedMotion: boolean;
  /** Open the preview panel for a stop (source: map). */
  onOpenStop(id: string): void;
  /** The HUD asked for list mode: the host should scroll to the atlas. */
  onListRequest(): void;
}

interface PinRef {
  id: string;
  el: HTMLElement;
  card: HTMLElement;
  img: HTMLImageElement;
  worldY: number;
  x: number;
  z: number;
  imgLoaded: boolean;
  active: boolean;
  hidden: boolean;
  inRoute: boolean;
}

interface SetFilterOptions {
  /** Where to put the camera after the switch. */
  anchor?: 'auto' | 'start' | 'keep';
}

const damp = (lambda: number, dt: number): number => 1 - Math.exp(-lambda * dt);
const pad2 = (n: number): string => String(n).padStart(2, '0');

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

export class JourneyController {
  private readonly o: JourneyOptions;
  private readonly section: HTMLElement;
  private readonly track: HTMLElement;
  private readonly stage: HTMLElement;
  private readonly canvasHost: HTMLElement;
  private readonly pinsHost: HTMLElement;
  private readonly hudRoot: HTMLElement;
  private readonly note: HTMLElement;
  private readonly hint: HTMLElement;

  private scene: JourneyScene | null = null;
  private hud: Hud | null = null;

  private filter: RouteFilter = 'all';
  private route: RouteModel = buildRoute('all');

  private progress = 0;
  private pos: Pt = { x: ORIGIN_POINT.x, z: ORIGIN_POINT.z };
  private heading: Pt = { x: 0, z: -1 };

  private pins: PinRef[] = [];
  private forkPin!: HTMLElement;
  private originPin!: HTMLElement;
  private activeId: string | null = null;

  private stageW = 1;
  private stageH = 1;
  private narrow = false;
  private trackH = 0;

  private running = false;
  private inView = true;
  private listMode = false;
  private paused = false;
  private joyX = 0;
  private joyY = 0;
  private raf = 0;
  private lastT = 0;
  private clock = 0;

  private observers: Array<{ disconnect(): void }> = [];
  private disposers: Array<() => void> = [];

  constructor(options: JourneyOptions) {
    this.o = options;
    this.section = options.section;
    const q = <T extends HTMLElement>(sel: string): T => {
      const el = this.section.querySelector<T>(sel);
      if (!el) throw new Error(`[journey] missing element ${sel}`);
      return el;
    };
    this.track = q('.journey__track');
    this.stage = q('.journey__stage');
    this.canvasHost = q('.journey__canvas');
    this.pinsHost = q('.journey__pins');
    this.hudRoot = q('.hud');
    this.note = q('.journey__note');
    this.hint = q('.journey__hint');
  }

  /** Returns false when WebGL is unavailable; the page then stays in list mode. */
  init(): boolean {
    this.narrow = window.innerWidth < 720;
    const scene = JourneyScene.create(this.canvasHost, {
      narrow: this.narrow,
      reducedMotion: this.o.reducedMotion,
      onContextLost: () => this.fallback('El contexto WebGL se perdió.'),
    });
    if (!scene) {
      this.fallback('Tu navegador no pudo iniciar el mapa 3D.');
      return false;
    }
    this.scene = scene;

    this.hud = new Hud(this.hudRoot, {
      onFilter: (f) => this.setFilter(f),
      onScrubS: (s, immediate) => this.scrubToS(s, immediate),
      onStep: (delta) => this.stepStop(delta),
      onJoystick: (nx, ny) => {
        this.joyX = nx;
        this.joyY = ny;
      },
      onCompass: () => this.hud?.setNorthUp(scene.rig.toggleNorthUp()),
      onExplore: () => (scene.rig.mode === 'free' ? this.exitFree() : this.enterFree()),
      onBack: () => this.exitFree(),
      onList: () => {
        this.setListMode(true);
        this.o.onListRequest();
      },
      onOpenStop: (id) => this.o.onOpenStop(id),
    });

    this.buildPins();
    this.applyFilter('all', { anchor: 'start' });
    this.measure();
    scene.rig.setTarget({ x: ORIGIN_POINT.x, y: heightAt(ORIGIN_POINT.x, ORIGIN_POINT.z), z: ORIGIN_POINT.z }, this.heading);
    scene.rig.snap();

    // Layout + visibility observers.
    const ro = new ResizeObserver(() => this.measure());
    ro.observe(this.stage);
    this.observers.push(ro);
    const io = new IntersectionObserver(
      (entries) => {
        this.inView = entries.some((e) => e.isIntersecting);
        this.updateRunning();
      },
      { rootMargin: '10% 0px' },
    );
    io.observe(this.section);
    this.observers.push(io);

    const onVis = (): void => this.updateRunning();
    document.addEventListener('visibilitychange', onVis);
    this.disposers.push(() => document.removeEventListener('visibilitychange', onVis));

    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && scene.rig.mode === 'free') this.exitFree();
    };
    window.addEventListener('keydown', onKey);
    this.disposers.push(() => window.removeEventListener('keydown', onKey));

    this.note.querySelector<HTMLButtonElement>('[data-act="back-3d"]')?.addEventListener('click', () => {
      this.setListMode(false);
      this.section.scrollIntoView({ behavior: this.o.reducedMotion ? 'auto' : 'smooth' });
    });

    this.updateRunning();
    return true;
  }

  /* ───────────────────────────────── public API ────────────────────────── */

  getFilter(): RouteFilter {
    return this.filter;
  }

  isFree(): boolean {
    return this.scene?.rig.mode === 'free';
  }

  isListMode(): boolean {
    return this.listMode;
  }

  hasStop(id: string): boolean {
    return this.route.stops.some((r) => r.stop.id === id);
  }

  setFilter(filter: RouteFilter, opts: SetFilterOptions = {}): void {
    if (!this.scene) return;
    this.applyFilter(filter, opts);
  }

  /** Fly the camera (via scroll) to a stop. Switches to the full route when the stop is not in the current one. */
  goToStop(id: string, immediate = false): void {
    if (!this.scene || this.listMode) return;
    if (!this.hasStop(id)) this.applyFilter('all', { anchor: 'keep' });
    const r = this.route.stops.find((x) => x.stop.id === id);
    if (!r) return;
    this.scrollToProgress(r.t, { immediate, duration: 1.8 });
  }

  /** Quick-jump from the fork marker: select the branch and fly to its first stop. */
  jumpToBranch(id: BranchId): void {
    if (!this.scene) return;
    this.applyFilter(id, { anchor: 'auto' });
    const first = projectsOfBranch(id)[0];
    const r = this.route.stops.find((x) => x.stop.id === first.id);
    if (r) this.scrollToProgress(r.t, { duration: 1.8 });
  }

  setListMode(on: boolean): void {
    if (!this.scene || this.listMode === on) return;
    this.listMode = on;
    this.section.classList.toggle('is-list', on);
    document.documentElement.classList.toggle('is-list-mode', on);
    if (on) {
      this.exitFree();
      this.track.style.height = '';
    } else {
      this.resizeTrack();
      this.measure();
    }
    this.o.lenis?.resize();
    this.updateRunning();
  }

  /** Pause the background 3D loop (e.g. while a live WebGL iframe is open in the preview panel). */
  setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    this.updateRunning();
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.observers.forEach((o) => o.disconnect());
    this.disposers.forEach((d) => d());
    this.hud?.dispose();
    this.scene?.dispose();
  }

  /* ─────────────────────────────── filter / route ──────────────────────── */

  private applyFilter(filter: RouteFilter, opts: SetFilterOptions): void {
    const scene = this.scene;
    if (!scene) return;
    const prevFilter = this.filter;
    this.filter = filter;
    this.route = buildRoute(filter);
    scene.setRoute(this.route, filter);
    this.hud?.setFilter(filter);
    this.hud?.setRoute(this.route);
    this.refreshPinVisibility();
    this.resizeTrack();

    const anchor = opts.anchor ?? 'auto';
    let s = 0;
    if (anchor === 'keep') {
      s = project(this.route.poly, this.pos).s;
    } else if (anchor === 'auto' && prevFilter !== filter) {
      const proj = project(this.route.poly, this.pos);
      s = proj.dist < 7 ? proj.s : Math.max(0, this.route.forkS - 14);
    }
    const t = this.route.lut.tOfS(s);
    this.progress = t;
    this.scrollToProgress(t, { immediate: true });
    this.activeId = null;
  }

  /* ───────────────────────────────── scrolling ─────────────────────────── */

  private resizeTrack(): void {
    if (this.listMode) return;
    const vh = this.stageH || window.innerHeight;
    const n = this.route.stops.length;
    const units = 1.2 + 0.9 * n + 0.004 * this.route.length;
    this.trackH = Math.round(vh * units);
    this.track.style.height = `${this.trackH}px`;
    void this.track.offsetHeight;
    this.o.lenis?.resize();
  }

  private trackTop(): number {
    return this.track.getBoundingClientRect().top + window.scrollY;
  }

  private scrollToProgress(t: number, opts: { immediate?: boolean; duration?: number } = {}): void {
    if (this.listMode) return;
    const range = Math.max(1, this.trackH - this.stageH);
    const y = this.trackTop() + Math.min(1, Math.max(0, t)) * range;
    const immediate = opts.immediate || this.o.reducedMotion;
    const lenis = this.o.lenis;
    if (lenis) {
      lenis.scrollTo(y, { immediate, duration: opts.duration ?? 1.4, force: true });
    } else {
      window.scrollTo({ top: y, behavior: immediate ? 'auto' : 'smooth' });
    }
  }

  private scrubToS(s: number, immediate: boolean): void {
    const t = this.route.lut.tOfS(s);
    if (immediate) this.progress = t;
    this.scrollToProgress(t, { immediate, duration: 1.2 });
  }

  /** Jump smoothly to the previous (-1) or next (+1) stop along the active route. */
  private stepStop(delta: -1 | 1): void {
    if (!this.scene || this.listMode) return;
    if (this.scene.rig.mode === 'free') this.exitFree();
    const stops = this.route.stops;
    if (!stops.length) return;
    const currentS = this.route.lut.sOfT(this.progress);
    let targetT: number;
    if (delta > 0) {
      const next = stops.find((r) => r.s > currentS + 2.5);
      targetT = next ? next.t : stops[stops.length - 1].t;
    } else {
      let prev = null;
      for (let i = stops.length - 1; i >= 0; i--) {
        if (stops[i].s < currentS - 2.5) {
          prev = stops[i];
          break;
        }
      }
      targetT = prev ? prev.t : 0;
    }
    this.scrollToProgress(targetT, { duration: 1.05 });
  }

  /* ─────────────────────────────── free exploration ────────────────────── */

  private enterFree(): void {
    const scene = this.scene;
    if (!scene) return;
    scene.rig.enterFree();
    this.o.lenis?.stop();
    this.hud?.setExplore(true);
    this.section.classList.add('is-free');
  }

  private exitFree(): void {
    const scene = this.scene;
    if (!scene || scene.rig.mode !== 'free') return;
    scene.rig.exitFree();
    this.o.lenis?.start();
    this.hud?.setExplore(false);
    this.section.classList.remove('is-free');
  }

  /* ───────────────────────────────── layout ────────────────────────────── */

  private measure(): void {
    const scene = this.scene;
    if (!scene) return;
    const rect = this.stage.getBoundingClientRect();
    const w = Math.round(rect.width) || window.innerWidth;
    const h = Math.round(rect.height) || window.innerHeight;
    if (w === this.stageW && h === this.stageH && this.trackH) return;
    this.stageW = w;
    this.stageH = h;
    this.narrow = w < 720;
    scene.resize(w, h, this.narrow);
    this.resizeTrack();
  }

  private updateRunning(): void {
    const should = !!this.scene && this.inView && !this.listMode && !this.paused && !document.hidden;
    if (should === this.running) return;
    this.running = should;
    if (should) {
      this.lastT = performance.now();
      this.raf = requestAnimationFrame(this.frame);
    } else {
      cancelAnimationFrame(this.raf);
    }
  }

  private fallback(message: string): void {
    this.section.classList.add('is-fallback', 'is-list');
    document.documentElement.classList.add('is-list-mode', 'no-webgl');
    const p = this.note.querySelector('.journey__note-text');
    if (p) p.textContent = `${message} Explorá los proyectos en la grilla de abajo.`;
    this.note.querySelector('[data-act="back-3d"]')?.setAttribute('hidden', '');
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.listMode = true;
    this.o.lenis?.resize();
  }

  /* ──────────────────────────────────── pins ───────────────────────────── */

  private buildPins(): void {
    const host = this.pinsHost;
    host.innerHTML = '';

    for (const stop of PROJECTS) {
      const branch = BRANCHES[stop.branch];
      const el = document.createElement('div');
      el.className = stop.featured ? 'pin pin--featured' : 'pin';
      el.dataset.id = stop.id;
      el.style.setProperty('--c', branch.color);
      const starPill = stop.featured ? '<span class="pin__star" aria-label="Destacado">★</span>' : '';
      const starBadge = stop.featured ? '<span class="pin__featured-tag">★ Destacado</span>' : '';
      el.innerHTML =
        `<button type="button" class="pin__pill" aria-label="${escapeHtml(stop.title)} — parada ${stop.index}">` +
        `<span class="pin__num">${pad2(stop.index)}</span><span class="pin__dot"></span>${starPill}` +
        `<span class="pin__label">${escapeHtml(stop.title)}</span></button>` +
        `<div class="pin__card" role="group" aria-label="${escapeHtml(stop.title)}">` +
        `<button type="button" class="pin__thumb" tabindex="-1" aria-label="Abrir preview de ${escapeHtml(stop.title)}"><img alt="" width="480" height="300" decoding="async"></button>` +
        `<div class="pin__body"><div class="pin__badges"><span class="pin__branch">${escapeHtml(branch.shortLabel)}</span>${starBadge}</div>` +
        `<strong class="pin__title">${escapeHtml(stop.title)}</strong>` +
        `<button type="button" class="pin__open">Abrir preview →</button></div></div>`;
      const pill = el.querySelector('.pin__pill') as HTMLButtonElement;
      const open = (): void => this.o.onOpenStop(stop.id);
      pill.addEventListener('click', () => this.onPillClick(stop));
      el.querySelector('.pin__open')?.addEventListener('click', open);
      el.querySelector('.pin__thumb')?.addEventListener('click', open);
      host.appendChild(el);
      this.pins.push({
        id: stop.id,
        el,
        card: el.querySelector('.pin__card') as HTMLElement,
        img: el.querySelector('img') as HTMLImageElement,
        worldY: heightAt(stop.x, stop.z) + 3,
        x: stop.x,
        z: stop.z,
        imgLoaded: false,
        active: false,
        hidden: false,
        inRoute: true,
      });
    }

    // Fork marker with quick-jump buttons.
    this.forkPin = document.createElement('div');
    this.forkPin.className = 'pin pin--fork';
    this.forkPin.innerHTML =
      '<div class="fork"><span class="fork__title"><span class="fork__icon" aria-hidden="true">⑂</span> Bifurcación</span>' +
      '<div class="fork__menu" role="group" aria-label="Elegir ramal">' +
      BRANCH_ORDER.map(
        (id) =>
          `<button type="button" class="fork__btn" data-branch="${id}" style="--c:${BRANCHES[id].color}"><span class="fork__dot"></span>${escapeHtml(BRANCHES[id].shortLabel)}</button>`,
      ).join('') +
      '</div></div>';
    this.forkPin.querySelectorAll<HTMLButtonElement>('.fork__btn').forEach((btn) => {
      btn.addEventListener('click', () => this.jumpToBranch(btn.dataset.branch as BranchId));
    });
    host.appendChild(this.forkPin);

    this.originPin = document.createElement('div');
    this.originPin.className = 'pin pin--origin';
    this.originPin.innerHTML = '<span class="origin"><span class="origin__flag" aria-hidden="true">⚑</span> Base · Río Cuarto</span>';
    host.appendChild(this.originPin);
  }

  private onPillClick(stop: ProjectStop): void {
    const scene = this.scene;
    if (!scene) return;
    if (scene.rig.mode === 'free' || this.activeId === stop.id) {
      this.o.onOpenStop(stop.id);
    } else {
      this.goToStop(stop.id);
    }
  }

  private refreshPinVisibility(): void {
    const inRoute = new Set(this.route.stops.map((r) => r.stop.id));
    for (const pin of this.pins) {
      pin.inRoute = inRoute.has(pin.id);
      pin.el.classList.toggle('is-off', !pin.inRoute);
    }
  }

  private setActive(id: string | null): void {
    if (id === this.activeId) return;
    this.activeId = id;
    this.scene?.setActiveStop(id);
    for (const pin of this.pins) {
      const on = pin.id === id;
      if (on === pin.active) continue;
      pin.active = on;
      pin.el.classList.toggle('is-active', on);
      if (on && !pin.imgLoaded) {
        const stop = getProject(pin.id);
        if (stop) pin.img.src = stop.previewImg;
        pin.imgLoaded = true;
      }
    }
  }

  private updatePins(nearFork: boolean): void {
    const scene = this.scene;
    if (!scene) return;
    const w = this.stageW;
    const h = this.stageH;
    const place = (el: HTMLElement, x: number, y: number, dist: number, visible: boolean, z: number): boolean => {
      const opacity = Math.min(1, (185 - dist) / 70);
      const off = !visible || opacity <= 0.05 || x < -90 || x > w + 90 || y < -60 || y > h + 60;
      el.style.visibility = off ? 'hidden' : 'visible';
      if (off) return false;
      el.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`;
      el.style.zIndex = String(z);
      el.style.opacity = String(Math.max(0.35, opacity));
      return true;
    };

    for (const pin of this.pins) {
      if (!pin.inRoute) continue;
      const p = scene.project(pin.x, pin.worldY, pin.z);
      const z = pin.active ? 3000 : 1000 - Math.round(p.dist);
      const shown = place(pin.el, p.x, p.y, pin.active ? 0 : p.dist, p.visible, z);
      pin.hidden = !shown;
    }

    const fp = scene.project(FORK_POINT.x, heightAt(FORK_POINT.x, FORK_POINT.z) + 9, FORK_POINT.z);
    place(this.forkPin, fp.x, fp.y, fp.dist * 0.7, fp.visible, 2500);
    this.forkPin.classList.toggle('is-near', nearFork);

    const op = scene.project(ORIGIN_POINT.x, heightAt(ORIGIN_POINT.x, ORIGIN_POINT.z) + 7, ORIGIN_POINT.z);
    place(this.originPin, op.x, op.y, op.dist, op.visible, 900);
  }

  /* ─────────────────────────────────── frame ───────────────────────────── */

  private frame = (now: number): void => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.frame);
    const scene = this.scene;
    if (!scene) return;

    const dt = Math.min(0.06, (now - this.lastT) / 1000);
    this.lastT = now;
    this.clock += dt;

    // Virtual joystick / hold-arrow drive.
    if (Math.hypot(this.joyX, this.joyY) > 0.04) {
      if (scene.rig.mode === 'free') {
        scene.rig.panByAxis(this.joyX, this.joyY, dt);
      } else {
        const drive = Math.max(-1, Math.min(1, -this.joyY * 0.92 + this.joyX * 0.62));
        if (Math.abs(drive) > 0.04) {
          const range = Math.max(1, this.trackH - this.stageH);
          const top = this.trackTop();
          const speed = Math.max(260, range * 0.065);
          const nextY = Math.max(top, Math.min(top + range, window.scrollY + drive * speed * dt));
          if (this.o.lenis) {
            this.o.lenis.scrollTo(nextY, { immediate: true, force: true });
          } else {
            window.scrollTo({ top: nextY, behavior: 'auto' });
          }
        }
      }
    }

    // Scroll -> progress.
    const range = Math.max(1, this.trackH - this.stageH);
    const rect = this.track.getBoundingClientRect();
    const target = Math.min(1, Math.max(0, -rect.top / range));
    this.progress += (target - this.progress) * damp(this.o.reducedMotion ? 60 : 10, dt);
    if (Math.abs(target - this.progress) < 1e-5) this.progress = target;

    const route = this.route;
    const s = route.lut.sOfT(this.progress);
    const p = pointAt(route.poly, s);
    const heading = smoothedHeading(route.poly, s);
    this.pos = p;
    this.heading = heading;
    const y = scene.setTraveler(p.x, p.z, heading);

    scene.rig.setTarget({ x: p.x, y, z: p.z }, heading);
    scene.rig.update(dt);
    scene.setProgress(s);
    scene.syncCamera();
    scene.render(this.clock);

    // Active stop + HUD.
    const near = nearestStop(route, s);
    const firstS = route.stops[0].s;
    const active = Math.abs(near.delta) < 30 ? route.stops[near.index].stop.id : null;
    this.setActive(active);
    const reached = s >= firstS - 24;
    const currentStop = reached ? route.stops[near.index].stop : null;
    this.hud?.update({
      filter: this.filter,
      s,
      currentIndex: reached ? near.index + 1 : 0,
      current: currentStop,
      cota: cotaOf(y),
      pos: p,
      heading,
      explore: scene.rig.mode === 'free',
      northUp: scene.rig.northUp,
    });

    this.updatePins(Math.abs(s - route.forkS) < 38);
    this.hint.classList.toggle('is-hidden', this.progress > 0.015);
  };
}
