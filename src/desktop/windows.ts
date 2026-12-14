/**
 * Window factories for the desktop OS: Bienvenida, Biblioteca (Proyectos), Recorrido 3D and one
 * window per project. Also owns the "single live iframe" guarantee via LiveGate.
 */
import {
  BRANCHES,
  BRANCH_ORDER,
  FEATURED_PROJECTS,
  PROJECTS,
  countFor,
  getProject,
  type BranchId,
  type ProjectStop,
} from '../data/projects';
import { SHORT_LABELS, getIcon } from './icons';
import { esc, fold } from './util';
import type { WinHandle, WinMount, WinSpec } from './windowManager';

export const GITHUB_URL = 'https://github.com/LucasJavierPerez';
export const LINKEDIN_URL = 'https://www.linkedin.com/in/lucas-javier-perez-0997755a/';
export const EMAIL_URL = 'mailto:l.perez@itecriocuarto.org.ar';
export const JOURNEY_URL = './recorrido.html';

export const WELCOME_ID = 'welcome';
export const LIBRARY_ID = 'library';
export const JOURNEY_ID = 'recorrido-3d';
export const projectWinId = (id: string): string => `project:${id}`;

const ACCENT_FEATURED = '#D9A62E';
const ACCENT_JOURNEY = '#C54B2C';
const ACCENT_WELCOME = '#4F6D8F';
const ACCENT_LIBRARY = '#7A6A4F';

/**
 * Guarantees at most ONE live iframe across every window: claiming live mode for window B
 * synchronously switches the previous owner A back to "Captura" (which unmounts its iframe).
 */
export class LiveGate {
  private active: { id: string; stop: () => void } | null = null;

  claim(id: string, stop: () => void): void {
    const prev = this.active;
    this.active = { id, stop };
    if (prev && prev.id !== id) prev.stop();
  }

  release(id: string): void {
    if (this.active?.id === id) this.active = null;
  }

  owner(): string | null {
    return this.active?.id ?? null;
  }
}

export interface WinCtx {
  mobile: boolean;
  gate: LiveGate;
  /** Open (or focus) a window by id: `welcome`, `library`, `recorrido-3d`, `project:<id>`. */
  open(winId: string): void;
}

const pill = (b: BranchId): string => {
  const meta = BRANCHES[b];
  return `<span class="pill" style="--c:${meta.color}"><span class="pill__dot"></span>${esc(meta.shortLabel)}</span>`;
};

export const accentFor = (p: ProjectStop): string => (p.featured ? ACCENT_FEATURED : BRANCHES[p.branch].color);

/** Previous / next stop in journey order (wraps around). */
export function neighbors(id: string): { prev: ProjectStop; next: ProjectStop } {
  const i = Math.max(
    0,
    PROJECTS.findIndex((p) => p.id === id),
  );
  return { prev: PROJECTS[(i - 1 + PROJECTS.length) % PROJECTS.length], next: PROJECTS[(i + 1) % PROJECTS.length] };
}

// ── Welcome ─────────────────────────────────────────────────────────────

export function welcomeHtml(mobile: boolean): string {
  const how = mobile
    ? `<li>${getIcon('star')}<span>Tocá un ícono para abrir su ventana. Los <b>3 destacados ★</b> van primero.</span></li>
       <li>${getIcon('map')}<span>El <b>recorrido 3D</b> del mapa topográfico va aparte.</span></li>
       <li>${getIcon('welcome')}<span>El reloj de arriba cambia el cielo: día, tarde o noche.</span></li>`
    : `<li>${getIcon('library')}<span>Los <b>${PROJECTS.length} proyectos</b> están a la izquierda: un clic abre su ventana.</span></li>
       <li>${getIcon('star')}<span>Los <b>3 destacados ★</b> ya están abiertos a la derecha.</span></li>
       <li>${getIcon('map')}<span>El <b>recorrido 3D</b> del mapa topográfico va aparte.</span></li>
       <li>${getIcon('welcome')}<span>Arrastrá las ventanas y tocá el reloj para cambiar el cielo.</span></li>`;
  return `<div class="wl">
    <h3 class="wl__title">Hola, soy <em>Lucas Javier Pérez</em></h3>
    <p class="wl__role">Ciencia de Datos, IA, Docencia ITEC &amp; Desarrollo Web · Río Cuarto</p>
    <p class="wl__bio">Docente en el ITEC y desarrollador web. Estas son mis páginas en vivo: material de cátedra, experiencias 3D, proyectos de IA y datos, y apps con foco en el territorio.</p>
    <ul class="wl__how">${how}</ul>
    <div class="wl__links">
      <a class="chip" href="${GITHUB_URL}" target="_blank" rel="noopener noreferrer">${getIcon('github')}GitHub</a>
      <a class="chip" href="${LINKEDIN_URL}" target="_blank" rel="noopener noreferrer">${getIcon('globe')}LinkedIn</a>
      <a class="chip" href="${EMAIL_URL}">✉ Email</a>
    </div>
    ${
      mobile
        ? `<a class="wl__journey" href="${JOURNEY_URL}" aria-label="Abrir el recorrido 3D">
             <img src="./previews/recorrido-3d.jpg" alt="Mapa topográfico 3D con ríos, curvas de nivel y fauna" width="960" height="600" decoding="async" />
             <span class="btn btn--terra">Recorrido 3D →</span>
           </a>`
        : ''
    }
    <div class="wl__cta">
      ${mobile ? '' : `<a class="btn btn--terra" href="${JOURNEY_URL}">Recorrido 3D →</a>`}
      <button type="button" class="btn" data-act="library">Todos los proyectos (${PROJECTS.length})</button>
    </div>
  </div>`;
}

export function wireWelcome(root: HTMLElement, ctx: WinCtx): void {
  root.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('[data-act="library"]')) ctx.open(LIBRARY_ID);
  });
}

function welcomeSpec(ctx: WinCtx): WinSpec {
  return {
    id: WELCOME_ID,
    title: 'Bienvenida',
    shortTitle: 'Bienvenida',
    iconHtml: getIcon('welcome'),
    accent: ACCENT_WELCOME,
    width: 392,
    kind: 'welcome',
    mount(body) {
      body.innerHTML = welcomeHtml(false);
      wireWelcome(body, ctx);
    },
  };
}

// ── Recorrido 3D ────────────────────────────────────────────────────────

function journeySpec(): WinSpec {
  return {
    id: JOURNEY_ID,
    title: 'Recorrido 3D',
    shortTitle: 'Recorrido 3D',
    iconHtml: getIcon('recorrido-3d'),
    accent: ACCENT_JOURNEY,
    width: 380,
    kind: 'journey',
    mount(body) {
      body.innerHTML = `<div class="jw">
        <a class="jw__shot" href="${JOURNEY_URL}" aria-label="Abrir el recorrido 3D">
          <img src="./previews/recorrido-3d.jpg" alt="Mapa topográfico 3D con curvas de nivel, río y fauna" width="960" height="600" decoding="async" />
        </a>
        <p class="jw__pitch">Un mapa topográfico 3D a pantalla completa: <b>curvas de nivel</b>, un <b>río con pescaditos</b>, <b>animales en el campo</b>, pájaros y <b>3 ramales</b> que llevan a los ${PROJECTS.length} proyectos.</p>
        <div class="jw__branches" role="group" aria-label="Entrar directo a un ramal">
          ${BRANCH_ORDER.map(
            (b) =>
              `<a class="pill pill--link" style="--c:${BRANCHES[b].color}" href="${JOURNEY_URL}#branch=${b}"><span class="pill__dot"></span>${esc(BRANCHES[b].shortLabel)} (${countFor(b)})</a>`,
          ).join('')}
        </div>
        <a class="btn btn--terra btn--block" href="${JOURNEY_URL}">Abrir Recorrido 3D →</a>
      </div>`;
    },
  };
}

// ── Library ─────────────────────────────────────────────────────────────

type LibFilter = 'all' | 'featured' | BranchId;

function librarySpec(ctx: WinCtx): WinSpec {
  return {
    id: LIBRARY_ID,
    title: 'Proyectos',
    shortTitle: 'Proyectos',
    iconHtml: getIcon('library'),
    accent: ACCENT_LIBRARY,
    width: 580,
    kind: 'library',
    mount(body) {
      const filters: { id: LibFilter; label: string }[] = [
        { id: 'all', label: `Todos (${countFor('all')})` },
        { id: 'featured', label: `★ Destacados (${FEATURED_PROJECTS.length})` },
        ...BRANCH_ORDER.map((b) => ({ id: b as LibFilter, label: `${BRANCHES[b].shortLabel} (${countFor(b)})` })),
      ];
      body.innerHTML = `<div class="lib">
        <div class="lib__bar">
          <label class="lib__search"><span class="sr-only">Buscar proyectos</span>
            <input type="search" placeholder="Buscar por nombre, tecnología…" autocomplete="off" spellcheck="false" />
          </label>
          <div class="lib__tabs" role="group" aria-label="Filtrar por ramal">
            ${filters.map((f) => `<button type="button" class="tab" data-filter="${f.id}" aria-pressed="${f.id === 'all'}">${esc(f.label)}</button>`).join('')}
          </div>
        </div>
        <ul class="lib__grid"></ul>
        <p class="lib__empty" hidden>No hay proyectos que coincidan.</p>
      </div>`;
      const input = body.querySelector<HTMLInputElement>('input')!;
      const grid = body.querySelector<HTMLElement>('.lib__grid')!;
      const empty = body.querySelector<HTMLElement>('.lib__empty')!;
      const tabs = [...body.querySelectorAll<HTMLButtonElement>('.tab')];
      let filter: LibFilter = 'all';

      const render = (): void => {
        const q = fold(input.value.trim());
        const items = PROJECTS.filter((p) => {
          if (filter === 'featured' && !p.featured) return false;
          if (filter !== 'all' && filter !== 'featured' && p.branch !== filter) return false;
          if (!q) return true;
          return fold([p.title, p.kicker, p.summary, p.tags.join(' '), BRANCHES[p.branch].shortLabel].join(' ')).includes(q);
        });
        grid.innerHTML = items
          .map(
            (p) => `<li><button type="button" class="lib__item" data-open="${projectWinId(p.id)}" style="--c:${BRANCHES[p.branch].color}" aria-label="Abrir ${esc(p.title)}${p.featured ? ' (destacado)' : ''}">
              <span class="lib__thumb"><img src="${esc(p.previewImg)}" alt="" width="960" height="600" loading="lazy" decoding="async" />${p.featured ? '<span class="lib__star" aria-hidden="true">★</span>' : ''}</span>
              <span class="lib__name">${esc(p.title)}</span>
              <span class="lib__meta"><span class="pill__dot"></span>${esc(BRANCHES[p.branch].shortLabel)}</span>
            </button></li>`,
          )
          .join('');
        empty.hidden = items.length > 0;
      };

      input.addEventListener('input', render);
      body.addEventListener('click', (e) => {
        const t = e.target as HTMLElement;
        const tab = t.closest<HTMLButtonElement>('.tab');
        if (tab) {
          filter = tab.dataset.filter as LibFilter;
          tabs.forEach((b) => b.setAttribute('aria-pressed', String(b === tab)));
          render();
          return;
        }
        const item = t.closest<HTMLElement>('[data-open]');
        if (item?.dataset.open) ctx.open(item.dataset.open);
      });
      render();
      if (!ctx.mobile) queueMicrotask(() => input.focus({ preventScroll: true }));
    },
  };
}

// ── Project ─────────────────────────────────────────────────────────────

function projectSpec(p: ProjectStop, ctx: WinCtx): WinSpec {
  const label = SHORT_LABELS[p.id] ?? p.title;
  return {
    id: projectWinId(p.id),
    title: p.title,
    shortTitle: label,
    iconHtml: getIcon(p.id),
    accent: accentFor(p),
    featured: Boolean(p.featured),
    width: p.featured ? 360 : 380,
    kind: 'project',
    mount(body, win) {
      return mountProject(body, win, p, ctx);
    },
  };
}

function mountProject(body: HTMLElement, win: WinHandle, p: ProjectStop, ctx: WinCtx): WinMount {
  const nav = neighbors(p.id);
  body.innerHTML = `<div class="pw" style="--c:${BRANCHES[p.branch].color}">
    <div class="pw__stage">
      <img class="pw__shot" src="${esc(p.previewImg)}" alt="Captura de ${esc(p.title)}" width="960" height="600" decoding="async" />
      <div class="pw__live" hidden>
        <div class="pw__spinner" role="status">Cargando sitio…</div>
        <p class="pw__slow" hidden>Tarda más de lo normal. Probá <a href="${esc(p.liveUrl)}" target="_blank" rel="noopener noreferrer">abrirlo en una pestaña</a>.</p>
      </div>
      <button type="button" class="pw__expand" hidden aria-label="Pantalla completa" title="Pantalla completa">⤢</button>
    </div>
    <div class="pw__modes" role="group" aria-label="Modo de vista">
      <button type="button" class="seg" data-mode="capture" aria-pressed="true">Captura</button>
      <button type="button" class="seg" data-mode="live" aria-pressed="false">Probar en vivo</button>
    </div>
    <p class="pw__summary">${esc(p.summary)}</p>
    <div class="pw__meta">
      ${pill(p.branch)}
      ${p.featured ? '<span class="badge-star"><span aria-hidden="true">★</span> Destacado</span>' : ''}
    </div>
    <ul class="pw__tags">${p.tags.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
    <div class="pw__actions">
      <a class="btn btn--ink" href="${esc(p.liveUrl)}" target="_blank" rel="noopener noreferrer">Abrir sitio ↗</a>
      <a class="btn" href="${esc(p.repoUrl)}" target="_blank" rel="noopener noreferrer">GitHub</a>
      <a class="btn" href="${JOURNEY_URL}#stop=${encodeURIComponent(p.id)}">Mapa 3D</a>
    </div>
    ${
      ctx.mobile
        ? `<div class="pw__nav">
             <button type="button" class="btn" data-open="${projectWinId(nav.prev.id)}" aria-label="Anterior: ${esc(nav.prev.title)}">← Ant.</button>
             <span class="pw__pos">${p.index} / ${PROJECTS.length}</span>
             <button type="button" class="btn" data-open="${projectWinId(nav.next.id)}" aria-label="Siguiente: ${esc(nav.next.title)}">Sig. →</button>
           </div>`
        : ''
    }
  </div>`;

  const root = body.querySelector<HTMLElement>('.pw')!;
  const live = root.querySelector<HTMLElement>('.pw__live')!;
  const spinner = root.querySelector<HTMLElement>('.pw__spinner')!;
  const slow = root.querySelector<HTMLElement>('.pw__slow')!;
  const expand = root.querySelector<HTMLButtonElement>('.pw__expand')!;
  const segs = [...root.querySelectorAll<HTMLButtonElement>('.seg')];
  let mode: 'capture' | 'live' = 'capture';
  let frame: HTMLIFrameElement | null = null;
  let mountTimer = 0;
  let slowTimer = 0;
  let expanded = false;

  const onEsc = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && expanded) {
      e.stopPropagation();
      e.preventDefault();
      setExpanded(false);
    }
  };

  const setExpanded = (on: boolean): void => {
    expanded = on;
    root.classList.toggle('pw--expanded', on);
    expand.textContent = on ? '⤡' : '⤢';
    expand.setAttribute('aria-label', on ? 'Salir de pantalla completa' : 'Pantalla completa');
    expand.title = expand.getAttribute('aria-label') ?? '';
    document.removeEventListener('keydown', onEsc, true);
    if (on) document.addEventListener('keydown', onEsc, true);
  };

  const unmountFrame = (): void => {
    window.clearTimeout(mountTimer);
    window.clearTimeout(slowTimer);
    if (frame) {
      frame.src = 'about:blank';
      frame.remove();
      frame = null;
    }
    live.hidden = true;
    spinner.hidden = true;
    slow.hidden = true;
  };

  const attach = (): void => {
    if (mode !== 'live' || frame) return;
    const f = document.createElement('iframe');
    f.className = 'pw__frame';
    f.title = `Sitio en vivo: ${p.title}`;
    f.setAttribute('referrerpolicy', 'no-referrer');
    f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-forms allow-modals');
    f.setAttribute('allow', 'fullscreen');
    f.addEventListener('load', () => {
      spinner.hidden = true;
      slow.hidden = true;
      window.clearTimeout(slowTimer);
    });
    f.src = p.liveUrl;
    live.appendChild(f);
    frame = f;
    slowTimer = window.setTimeout(() => {
      if (!spinner.hidden) slow.hidden = false;
    }, 12000);
  };

  const setMode = (next: 'capture' | 'live'): void => {
    if (next === mode) return;
    mode = next;
    root.classList.toggle('pw--live', next === 'live');
    segs.forEach((s) => s.setAttribute('aria-pressed', String(s.dataset.mode === next)));
    if (next === 'live') {
      // Any other window's live iframe is switched back to Captura (and unmounted) first.
      ctx.gate.claim(win.id, () => setMode('capture'));
      live.hidden = false;
      spinner.hidden = false;
      slow.hidden = true;
      expand.hidden = false;
      // Let the layout settle before booting a WebGL page.
      mountTimer = window.setTimeout(attach, 60);
    } else {
      unmountFrame();
      setExpanded(false);
      expand.hidden = true;
      ctx.gate.release(win.id);
    }
  };

  root.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const seg = t.closest<HTMLButtonElement>('.seg');
    if (seg) {
      setMode(seg.dataset.mode === 'live' ? 'live' : 'capture');
      return;
    }
    if (t.closest('.pw__expand')) {
      setExpanded(!expanded);
      return;
    }
    const open = t.closest<HTMLElement>('[data-open]');
    if (open?.dataset.open) ctx.open(open.dataset.open);
  });

  return {
    dispose: () => {
      setMode('capture');
      setExpanded(false);
    },
    onHide: () => setMode('capture'),
  };
}

// ── Factory ─────────────────────────────────────────────────────────────

/** Build a window spec from an id (`welcome`, `library`, `recorrido-3d`, `project:<id>`). */
export function createSpec(winId: string, ctx: WinCtx): WinSpec | null {
  if (winId === WELCOME_ID) return welcomeSpec(ctx);
  if (winId === LIBRARY_ID) return librarySpec(ctx);
  if (winId === JOURNEY_ID) return journeySpec();
  if (winId.startsWith('project:')) {
    const p = getProject(winId.slice('project:'.length));
    return p ? projectSpec(p, ctx) : null;
  }
  return null;
}
