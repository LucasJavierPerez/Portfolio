import {
  BRANCHES,
  BRANCH_ORDER,
  PROJECTS,
  countFor,
  filterLabel,
  type ProjectStop,
  type RouteFilter,
} from '../data/projects';
import { ALL_FILTERS, buildMapGeometry, pointAt, project, type Polyline, type Pt, type RouteModel } from './routes';
import { heightAt } from './terrain';

export interface HudCallbacks {
  onFilter(filter: RouteFilter): void;
  /** Scrub to an arc length on the active route. `immediate` is true while dragging. */
  onScrubS(s: number, immediate: boolean): void;
  /** Step one stop backward (-1) or forward (+1) on the active route. */
  onStep(delta: -1 | 1): void;
  /** Continuous normalized touch joystick vector in [-1, 1] (0,0 when released). */
  onJoystick(nx: number, ny: number): void;
  onCompass(): void;
  onExplore(): void;
  onBack(): void;
  onList(): void;
  onOpenStop(id: string): void;
}

export interface HudState {
  filter: RouteFilter;
  s: number;
  /** 0 when the camera has not reached the first stop yet. */
  currentIndex: number;
  current: ProjectStop | null;
  cota: number;
  pos: Pt;
  heading: Pt;
  explore: boolean;
  northUp: boolean;
}

const MAP_BOUNDS = { x0: -128, x1: 148, z0: -72, z1: 112 };
const PROFILE_H = 78;
const PROFILE_PAD = 12;

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  html = '',
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.innerHTML = html;
  return node;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

export class Hud {
  private readonly cb: HudCallbacks;
  private route: RouteModel | null = null;
  private filter: RouteFilter = 'all';

  // DOM refs
  private readonly railBtns = new Map<RouteFilter, HTMLButtonElement>();
  private readonly count: HTMLElement;
  private readonly total: HTMLElement;
  private readonly branchLabel: HTMLElement;
  private readonly cotaLabel: HTMLElement;
  private readonly compassBtn: HTMLButtonElement;
  private readonly exploreBtn: HTMLButtonElement;
  private readonly backBtn: HTMLButtonElement;
  private readonly profile: SVGSVGElement;
  private readonly profileLayer: SVGGElement;
  private readonly cursor: SVGGElement;
  private readonly minimap: HTMLCanvasElement;
  private readonly nowcard: HTMLButtonElement;
  private readonly nowImg: HTMLImageElement;
  private readonly nowTitle: HTMLElement;
  private readonly nowBranch: HTMLElement;
  private readonly nowIndex: HTMLElement;
  private readonly prevStepBtn: HTMLButtonElement;
  private readonly nextStepBtn: HTMLButtonElement;
  private readonly joyPad: HTMLElement;
  private readonly joyKnob: HTMLElement;

  private profileW = 600;
  private mapBg: HTMLCanvasElement | null = null;
  private mapW = 0;
  private mapH = 0;
  private mapDpr = 1;
  private lastState: HudState | null = null;
  private currentStopId: string | null = null;
  private readonly mapGeo = buildMapGeometry();
  private resizeObserver: ResizeObserver;

  constructor(root: HTMLElement, cb: HudCallbacks) {
    this.cb = cb;
    root.innerHTML = '';

    // ── Top bar: back link + filter rail + actions
    const top = h('div', { class: 'hud__top' });
    const backLink = h(
      'a',
      { class: 'hud__back', href: './index.html', 'aria-label': 'Volver a la página principal' },
      '<span aria-hidden="true">←</span><span>Portfolio</span>',
    );
    const rail = h('div', { class: 'rail', role: 'group', 'aria-label': 'Filtrar por ramal' });
    for (const f of ALL_FILTERS) {
      const btn = h('button', { class: 'rail__btn', type: 'button', 'data-filter': f, 'aria-pressed': 'false' });
      const color = f === 'all' ? '#1B1E1D' : BRANCHES[f].color;
      btn.innerHTML = `<span class="rail__dot" style="--dot:${color}"></span><span class="rail__label">${filterLabel(f)} (${countFor(f)})</span>`;
      btn.addEventListener('click', () => cb.onFilter(f));
      rail.appendChild(btn);
      this.railBtns.set(f, btn);
    }
    const actions = h('div', { class: 'hud__actions' });
    this.compassBtn = h('button', { class: 'chip chip--icon', type: 'button', 'aria-pressed': 'false', title: 'Alternar norte arriba' });
    this.compassBtn.innerHTML =
      '<svg class="compass" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M12 4l3 8h-6z" fill="currentColor"/><path d="M12 20l-3-8h6z" fill="none" stroke="currentColor" stroke-width="1.2"/></svg><span class="chip__text">Norte</span>';
    this.compassBtn.addEventListener('click', () => cb.onCompass());
    this.exploreBtn = h('button', { class: 'chip', type: 'button', 'aria-pressed': 'false' }, 'Explorar libremente');
    this.exploreBtn.addEventListener('click', () => cb.onExplore());
    const listBtn = h('button', { class: 'chip', type: 'button' }, 'Ver en grilla');
    listBtn.addEventListener('click', () => cb.onList());
    actions.append(this.compassBtn, this.exploreBtn, listBtn);
    top.append(backLink, rail, actions);

    this.backBtn = h('button', { class: 'back-route', type: 'button', hidden: '' }, '← Volver al recorrido');
    this.backBtn.addEventListener('click', () => cb.onBack());

    // ── Bottom: position + elevation profile + minimap
    const bottom = h('div', { class: 'hud__bottom' });
    const pos = h('div', { class: 'pos', 'aria-live': 'polite' });
    pos.innerHTML =
      '<div class="pos__count"><b class="pos__n">00</b><span class="pos__sep">/</span><span class="pos__total">13</span></div>' +
      '<div class="pos__branch">Base · Río Cuarto</div>' +
      '<div class="pos__cota">cota <b>—</b> m</div>';
    this.count = pos.querySelector('.pos__n') as HTMLElement;
    this.total = pos.querySelector('.pos__total') as HTMLElement;
    this.branchLabel = pos.querySelector('.pos__branch') as HTMLElement;
    this.cotaLabel = pos.querySelector('.pos__cota b') as HTMLElement;

    const profileWrap = h('div', { class: 'profile', title: 'Perfil de elevación: clic o arrastre para recorrer' });
    this.profile = svg('svg', { class: 'profile__svg', height: PROFILE_H, role: 'slider', 'aria-label': 'Perfil de elevación del recorrido', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': 0, tabindex: 0 });
    this.profileLayer = svg('g');
    this.cursor = svg('g', { class: 'profile__cursor' });
    this.cursor.append(
      svg('line', { x1: 0, x2: 0, y1: 4, y2: PROFILE_H - 6, stroke: '#1B1E1D', 'stroke-width': 1.5 }),
      svg('circle', { cx: 0, cy: 0, r: 4.5, class: 'profile__cursor-dot' }),
    );
    this.profile.append(this.profileLayer, this.cursor);
    profileWrap.appendChild(this.profile);
    this.bindProfile();

    const mapWrap = h('div', { class: 'minimap', title: 'Minimapa: clic para saltar' });
    this.minimap = h('canvas', { class: 'minimap__canvas', 'aria-label': 'Minimapa del recorrido' });
    mapWrap.appendChild(this.minimap);
    this.minimap.addEventListener('click', (e) => this.onMinimapClick(e));
    bottom.append(pos, profileWrap, mapWrap);

    // ── Mobile "now" card
    this.nowcard = h('button', { class: 'nowcard', type: 'button', hidden: '' });
    this.nowcard.innerHTML =
      '<img class="nowcard__img" alt="" width="96" height="60" decoding="async"><span class="nowcard__body"><span class="nowcard__meta"><b class="nowcard__idx"></b><span class="nowcard__branch"></span></span><span class="nowcard__title"></span></span><span class="nowcard__go" aria-hidden="true">→</span>';
    this.nowImg = this.nowcard.querySelector('img') as HTMLImageElement;
    this.nowTitle = this.nowcard.querySelector('.nowcard__title') as HTMLElement;
    this.nowBranch = this.nowcard.querySelector('.nowcard__branch') as HTMLElement;
    this.nowIndex = this.nowcard.querySelector('.nowcard__idx') as HTMLElement;
    this.nowcard.addEventListener('click', () => {
      if (this.currentStopId) cb.onOpenStop(this.currentStopId);
    });

    // ── Mobile / touch controls: prev/next step arrows + circular virtual joystick
    const touchBar = h('div', { class: 'touch-bar', 'aria-label': 'Controles táctiles de recorrido' });
    const stepsWrap = h('div', { class: 'touch-steps', role: 'group', 'aria-label': 'Avanzar o retroceder parada' });
    this.prevStepBtn = h(
      'button',
      { class: 'touch-step', type: 'button', 'aria-label': 'Parada anterior (mantener para retroceder)' },
      '<span aria-hidden="true">◀</span><span class="touch-step__txt">Ant.</span>',
    );
    this.nextStepBtn = h(
      'button',
      { class: 'touch-step touch-step--next', type: 'button', 'aria-label': 'Siguiente parada (mantener para avanzar)' },
      '<span class="touch-step__txt">Sig.</span><span aria-hidden="true">▶</span>',
    );
    stepsWrap.append(this.prevStepBtn, this.nextStepBtn);
    this.bindStepButton(this.prevStepBtn, -1);
    this.bindStepButton(this.nextStepBtn, 1);

    this.joyPad = h(
      'div',
      {
        class: 'joystick',
        role: 'slider',
        tabindex: '0',
        'aria-label': 'Joystick circular para recorrer el mapa',
        'aria-valuemin': '-100',
        'aria-valuemax': '100',
        'aria-valuenow': '0',
      },
      '<span class="joystick__tick joystick__tick--n" aria-hidden="true">▲</span>' +
        '<span class="joystick__tick joystick__tick--s" aria-hidden="true">▼</span>' +
        '<span class="joystick__tick joystick__tick--w" aria-hidden="true">◀</span>' +
        '<span class="joystick__tick joystick__tick--e" aria-hidden="true">▶</span>' +
        '<span class="joystick__knob" aria-hidden="true"></span>',
    );
    this.joyKnob = this.joyPad.querySelector('.joystick__knob') as HTMLElement;
    this.bindJoystick();
    touchBar.append(stepsWrap, this.joyPad);

    root.append(top, this.backBtn, touchBar, this.nowcard, bottom);

    this.resizeObserver = new ResizeObserver(() => {
      this.layoutProfile();
      this.layoutMinimap();
      if (this.lastState) this.update(this.lastState, true);
    });
    this.resizeObserver.observe(profileWrap);
    this.resizeObserver.observe(mapWrap);
    this.total.textContent = String(PROJECTS.length);
  }

  /* ───────────────────────────────── public ────────────────────────────── */

  setFilter(filter: RouteFilter): void {
    this.filter = filter;
    this.railBtns.forEach((btn, f) => {
      const on = f === filter;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', String(on));
    });
  }

  setRoute(route: RouteModel): void {
    this.route = route;
    this.total.textContent = String(route.stops.length);
    this.layoutProfile();
    this.drawMinimap();
  }

  setExplore(on: boolean): void {
    this.exploreBtn.setAttribute('aria-pressed', String(on));
    this.exploreBtn.classList.toggle('is-active', on);
    this.backBtn.hidden = !on;
  }

  setNorthUp(on: boolean): void {
    this.compassBtn.setAttribute('aria-pressed', String(on));
    this.compassBtn.classList.toggle('is-active', on);
  }

  update(state: HudState, force = false): void {
    this.lastState = state;
    const route = this.route;
    if (!route) return;

    const idx = state.currentIndex;
    this.count.textContent = String(idx).padStart(2, '0');
    const stop = state.current;
    this.branchLabel.textContent = stop ? BRANCHES[stop.branch].name : 'Base · Río Cuarto';
    this.branchLabel.style.setProperty('--branch', stop ? BRANCHES[stop.branch].color : '#1B1E1D');
    this.cotaLabel.textContent = String(state.cota);

    // Mobile now-card follows the nearest stop.
    const nextId = stop ? stop.id : null;
    if (nextId !== this.currentStopId || force) {
      this.currentStopId = nextId;
      if (stop) {
        this.nowImg.src = stop.previewImg;
        this.nowTitle.textContent = stop.title;
        this.nowBranch.textContent = BRANCHES[stop.branch].shortLabel;
        this.nowIndex.textContent = String(stop.index).padStart(2, '0');
        this.nowcard.style.setProperty('--branch', BRANCHES[stop.branch].color);
        this.nowcard.hidden = false;
      } else {
        this.nowcard.hidden = true;
      }
    }

    // Profile cursor.
    const x = this.sToX(state.s, route.length);
    const y = this.profileY(heightAt(state.pos.x, state.pos.z));
    this.cursor.setAttribute('transform', `translate(${x.toFixed(1)},0)`);
    (this.cursor.querySelector('circle') as SVGCircleElement).setAttribute('cy', y.toFixed(1));
    this.profile.setAttribute('aria-valuenow', String(Math.round((state.s / route.length) * 100)));

    // Update touch prev/next disabled hints at route ends.
    this.prevStepBtn.disabled = state.s <= 1 && !state.explore;
    this.nextStepBtn.disabled = state.s >= route.length - 1 && !state.explore;
    this.joyPad.classList.toggle('is-free', state.explore);

    this.drawMinimap();
  }

  dispose(): void {
    this.cb.onJoystick(0, 0);
    this.resizeObserver.disconnect();
  }

  /* ─────────────────────────────── touch controls ──────────────────────── */

  private bindStepButton(btn: HTMLButtonElement, delta: -1 | 1): void {
    let holdTimer = 0;
    let holding = false;
    let activePointer = -1;

    const release = (triggerTap: boolean): void => {
      window.clearTimeout(holdTimer);
      holdTimer = 0;
      if (holding) {
        holding = false;
        this.cb.onJoystick(0, 0);
      } else if (triggerTap && !btn.disabled) {
        this.cb.onStep(delta);
      }
      activePointer = -1;
      btn.classList.remove('is-held');
    };

    btn.addEventListener('pointerdown', (e) => {
      if (btn.disabled) return;
      e.preventDefault();
      activePointer = e.pointerId;
      try {
        btn.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic or non-capturable pointer
      }
      btn.classList.add('is-held');
      holdTimer = window.setTimeout(() => {
        holding = true;
        // Up/forward is -Y, down/back is +Y.
        this.cb.onJoystick(0, delta > 0 ? -0.95 : 0.95);
      }, 220);
    });
    btn.addEventListener('pointerup', (e) => {
      if (e.pointerId !== activePointer) return;
      release(true);
    });
    btn.addEventListener('pointercancel', (e) => {
      if (e.pointerId !== activePointer) return;
      release(false);
    });
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        this.cb.onStep(delta);
      }
    });
  }

  private bindJoystick(): void {
    const pad = this.joyPad;
    const knob = this.joyKnob;
    let activeId = -1;
    let cx = 0;
    let cy = 0;
    let maxR = 22;

    const setStick = (nx: number, ny: number): void => {
      knob.style.transform = `translate3d(${(nx * maxR).toFixed(1)}px, ${(ny * maxR).toFixed(1)}px, 0)`;
      pad.setAttribute('aria-valuenow', String(Math.round(-ny * 100)));
      this.cb.onJoystick(nx, ny);
    };

    const move = (e: PointerEvent): void => {
      const dx = e.clientX - cx;
      const dy = e.clientY - cy;
      const dist = Math.hypot(dx, dy);
      const clamped = Math.min(maxR, dist);
      const scale = dist > 1e-4 ? clamped / dist : 0;
      const nx = (dx * scale) / maxR;
      const ny = (dy * scale) / maxR;
      setStick(nx, ny);
    };

    const reset = (): void => {
      activeId = -1;
      pad.classList.remove('is-active');
      setStick(0, 0);
    };

    pad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const rect = pad.getBoundingClientRect();
      cx = rect.left + rect.width / 2;
      cy = rect.top + rect.height / 2;
      maxR = Math.max(16, rect.width * 0.34);
      activeId = e.pointerId;
      try {
        pad.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic or non-capturable pointer
      }
      pad.classList.add('is-active');
      move(e);
    });
    pad.addEventListener('pointermove', (e) => {
      if (e.pointerId !== activeId) return;
      move(e);
    });
    pad.addEventListener('pointerup', (e) => {
      if (e.pointerId !== activeId) return;
      reset();
    });
    pad.addEventListener('pointercancel', (e) => {
      if (e.pointerId !== activeId) return;
      reset();
    });
  }

  /* ─────────────────────────────── elevation profile ───────────────────── */

  private hRange = { min: 0, max: 1 };

  private sToX(s: number, length: number): number {
    return PROFILE_PAD + (s / length) * (this.profileW - PROFILE_PAD * 2);
  }

  private profileY(height: number): number {
    const { min, max } = this.hRange;
    const t = (height - min) / (max - min || 1);
    return PROFILE_H - 16 - t * (PROFILE_H - 38);
  }

  private layoutProfile(): void {
    const route = this.route;
    const w = this.profile.parentElement?.clientWidth || 600;
    this.profileW = w;
    this.profile.setAttribute('width', String(w));
    this.profile.setAttribute('viewBox', `0 0 ${w} ${PROFILE_H}`);
    if (!route) return;

    const N = 200;
    const samples: Array<{ s: number; h: number }> = [];
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < N; i++) {
      const s = (route.length * i) / (N - 1);
      const p = pointAt(route.poly, s);
      const hh = heightAt(p.x, p.z);
      samples.push({ s, h: hh });
      min = Math.min(min, hh);
      max = Math.max(max, hh);
    }
    this.hRange = { min, max };

    this.profileLayer.innerHTML = '';
    const base = PROFILE_H - 8;
    const line = samples.map((p, i) => `${i ? 'L' : 'M'}${this.sToX(p.s, route.length).toFixed(1)} ${this.profileY(p.h).toFixed(1)}`).join('');
    const area = `${line}L${this.sToX(route.length, route.length).toFixed(1)} ${base}L${this.sToX(0, route.length).toFixed(1)} ${base}Z`;
    this.profileLayer.append(
      svg('path', { d: area, class: 'profile__area' }),
      svg('path', { d: line, class: 'profile__line', fill: 'none' }),
      svg('line', { x1: PROFILE_PAD, x2: w - PROFILE_PAD, y1: base, y2: base, class: 'profile__base' }),
    );
    // Fork tick.
    const fx = this.sToX(route.forkS, route.length);
    this.profileLayer.append(svg('line', { x1: fx, x2: fx, y1: 8, y2: base, class: 'profile__fork' }));

    for (const r of route.stops) {
      const cx = this.sToX(r.s, route.length);
      const cy = this.profileY(heightAt(r.stop.x, r.stop.z));
      const g = svg('g', { class: 'profile__stop', transform: `translate(${cx.toFixed(1)},${cy.toFixed(1)})` });
      g.append(
        svg('circle', { r: 7, fill: BRANCHES[r.stop.branch].color, class: 'profile__stop-dot' }),
        Object.assign(svg('text', { y: 2.6, class: 'profile__stop-num', 'text-anchor': 'middle' }), {
          textContent: String(r.stop.index),
        }),
      );
      this.profileLayer.appendChild(g);
    }
  }

  private bindProfile(): void {
    const svgEl = this.profile;
    const toS = (clientX: number): number => {
      const rect = svgEl.getBoundingClientRect();
      const route = this.route;
      if (!route) return 0;
      const t = (clientX - rect.left - PROFILE_PAD) / Math.max(1, rect.width - PROFILE_PAD * 2);
      return Math.min(1, Math.max(0, t)) * route.length;
    };
    let dragging = false;
    svgEl.addEventListener('pointerdown', (e) => {
      dragging = true;
      svgEl.setPointerCapture(e.pointerId);
      this.cb.onScrubS(toS(e.clientX), true);
    });
    svgEl.addEventListener('pointermove', (e) => {
      if (dragging) this.cb.onScrubS(toS(e.clientX), true);
    });
    const end = (e: PointerEvent): void => {
      dragging = false;
      if (svgEl.hasPointerCapture(e.pointerId)) svgEl.releasePointerCapture(e.pointerId);
    };
    svgEl.addEventListener('pointerup', end);
    svgEl.addEventListener('pointercancel', end);
    svgEl.addEventListener('keydown', (e) => {
      const route = this.route;
      const st = this.lastState;
      if (!route || !st) return;
      const step = route.length * 0.03;
      if (e.key === 'ArrowRight') this.cb.onScrubS(Math.min(route.length, st.s + step), false);
      else if (e.key === 'ArrowLeft') this.cb.onScrubS(Math.max(0, st.s - step), false);
      else return;
      e.preventDefault();
    });
  }

  /* ───────────────────────────────── minimap ───────────────────────────── */

  private mapToCanvas(x: number, z: number): [number, number] {
    const b = MAP_BOUNDS;
    return [((x - b.x0) / (b.x1 - b.x0)) * this.mapW, ((z - b.z0) / (b.z1 - b.z0)) * this.mapH];
  }

  private layoutMinimap(): void {
    const wrap = this.minimap.parentElement;
    if (!wrap) return;
    const cssW = wrap.clientWidth || 190;
    const cssH = Math.round((cssW * (MAP_BOUNDS.z1 - MAP_BOUNDS.z0)) / (MAP_BOUNDS.x1 - MAP_BOUNDS.x0));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (cssW === this.mapW && cssH === this.mapH && dpr === this.mapDpr && this.mapBg) return;
    this.mapW = cssW;
    this.mapH = cssH;
    this.mapDpr = dpr;
    this.minimap.width = Math.round(cssW * dpr);
    this.minimap.height = Math.round(cssH * dpr);
    this.minimap.style.width = `${cssW}px`;
    this.minimap.style.height = `${cssH}px`;
    this.mapBg = this.renderMapBackground();
  }

  /** One-off hypsometric + hillshade raster of the terrain for the minimap. */
  private renderMapBackground(): HTMLCanvasElement {
    const cw = Math.max(1, Math.round(this.mapW * this.mapDpr));
    const ch = Math.max(1, Math.round(this.mapH * this.mapDpr));
    // Sample at reduced resolution then upscale for smoothness and speed.
    const sw = Math.min(cw, 140);
    const sh = Math.max(1, Math.round((sw * ch) / cw));
    const small = document.createElement('canvas');
    small.width = sw;
    small.height = sh;
    const sctx = small.getContext('2d') as CanvasRenderingContext2D;
    const img = sctx.createImageData(sw, sh);
    const b = MAP_BOUNDS;
    const lerp = (a: number[], c: number[], t: number): number[] => a.map((v, i) => v + (c[i] - v) * t);
    const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
    const C = {
      water: [198, 217, 220],
      low: [239, 230, 209],
      sage1: [200, 207, 175],
      sage2: [153, 170, 122],
      och1: [185, 157, 107],
      och2: [140, 114, 80],
    };
    for (let j = 0; j < sh; j++) {
      for (let i = 0; i < sw; i++) {
        const x = b.x0 + ((i + 0.5) / sw) * (b.x1 - b.x0);
        const z = b.z0 + ((j + 0.5) / sh) * (b.z1 - b.z0);
        const hh = heightAt(x, z);
        let col = C.low;
        col = lerp(col, C.sage1, clamp01((hh - 4.5) / 4.5));
        col = lerp(col, C.sage2, clamp01((hh - 11) / 6));
        col = lerp(col, C.och1, clamp01((hh - 17) / 5));
        col = lerp(col, C.och2, clamp01((hh - 24) / 8));
        if (hh < 2.1) col = C.water;
        const dh = heightAt(x - 2, z - 2) - heightAt(x + 2, z + 2);
        const shade = 1 + Math.max(-0.22, Math.min(0.2, dh * 0.035));
        const frac = hh % 5;
        const contour = frac < 0.28 ? 0.9 : 1;
        const k = (j * sw + i) * 4;
        img.data[k] = Math.min(255, col[0] * shade * contour);
        img.data[k + 1] = Math.min(255, col[1] * shade * contour);
        img.data[k + 2] = Math.min(255, col[2] * shade * contour);
        img.data[k + 3] = 255;
      }
    }
    sctx.putImageData(img, 0, 0);
    const bg = document.createElement('canvas');
    bg.width = cw;
    bg.height = ch;
    const bctx = bg.getContext('2d') as CanvasRenderingContext2D;
    bctx.imageSmoothingEnabled = true;
    bctx.imageSmoothingQuality = 'high';
    bctx.drawImage(small, 0, 0, cw, ch);
    return bg;
  }

  private strokePoly(ctx: CanvasRenderingContext2D, poly: Polyline): void {
    ctx.beginPath();
    poly.pts.forEach((p, i) => {
      const [x, y] = this.mapToCanvas(p.x, p.z);
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
    ctx.stroke();
  }

  private drawMinimap(): void {
    if (!this.mapBg) this.layoutMinimap();
    const ctx = this.minimap.getContext('2d');
    if (!ctx || !this.mapBg) return;
    const dpr = this.mapDpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, this.mapW, this.mapH);
    ctx.drawImage(this.mapBg, 0, 0, this.mapW, this.mapH);

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const drawLine = (poly: Polyline, color: string, alpha: number): void => {
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = '#1B1E1D';
      ctx.lineWidth = 4.2;
      this.strokePoly(ctx, poly);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.4;
      this.strokePoly(ctx, poly);
    };
    drawLine(this.mapGeo.trunk, '#8A8372', 1);
    for (const id of BRANCH_ORDER) {
      const on = this.filter === 'all' || this.filter === id;
      drawLine(this.mapGeo.branches[id], BRANCHES[id].color, on ? 1 : 0.35);
    }
    ctx.globalAlpha = 1;

    // Connectors (all route).
    if (this.route && this.route.connectors.length) {
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = 'rgba(27,30,29,0.7)';
      ctx.lineWidth = 1.2;
      this.route.connectors.forEach((c) => this.strokePoly(ctx, c));
      ctx.setLineDash([]);
    }

    // Stops.
    const inRoute = new Set(this.route?.stops.map((r) => r.stop.id));
    for (const stop of PROJECTS) {
      const [x, y] = this.mapToCanvas(stop.x, stop.z);
      const on = inRoute.has(stop.id);
      const active = stop.id === this.currentStopId;
      ctx.globalAlpha = on ? 1 : 0.35;
      ctx.beginPath();
      ctx.arc(x, y, active ? 4.6 : 3.1, 0, Math.PI * 2);
      ctx.fillStyle = active ? '#FBF7EC' : BRANCHES[stop.branch].color;
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = '#1B1E1D';
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Camera marker.
    const st = this.lastState;
    if (st) {
      const [x, y] = this.mapToCanvas(st.pos.x, st.pos.z);
      const ang = Math.atan2(st.heading.x, -st.heading.z);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.moveTo(0, -7);
      ctx.lineTo(4.6, 5);
      ctx.lineTo(0, 2.4);
      ctx.lineTo(-4.6, 5);
      ctx.closePath();
      ctx.fillStyle = '#1B1E1D';
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = '#FBF7EC';
      ctx.stroke();
      ctx.restore();
    }
  }

  private onMinimapClick(e: MouseEvent): void {
    const route = this.route;
    if (!route) return;
    const rect = this.minimap.getBoundingClientRect();
    const b = MAP_BOUNDS;
    const wx = b.x0 + ((e.clientX - rect.left) / rect.width) * (b.x1 - b.x0);
    const wz = b.z0 + ((e.clientY - rect.top) / rect.height) * (b.z1 - b.z0);
    // Prefer a stop when the click lands near one.
    let best: { s: number; d: number } | null = null;
    for (const r of route.stops) {
      const d = Math.hypot(r.stop.x - wx, r.stop.z - wz);
      if (d < 11 && (!best || d < best.d)) best = { s: r.s, d };
    }
    const proj = project(route.poly, { x: wx, z: wz });
    this.cb.onScrubS(best ? best.s : proj.s, false);
  }
}
