/**
 * Boots the desktop OS: wallpaper, icon grid, windows, taskbar (desktop) or the phone home screen + dock (mobile).
 */
import { BRANCHES, FEATURED_PROJECTS, PROJECTS } from '../data/projects';
import { DESKTOP_ITEMS, SHORT_LABELS, getIcon, type DesktopItem } from './icons';
import { esc } from './util';
import { SKY_LABELS, Wallpaper, loadSky, nextSky, saveSky, type SkyTheme } from './wallpaper';
import { WindowManager, type WinInfo } from './windowManager';
import {
  JOURNEY_URL,
  LIBRARY_ID,
  LiveGate,
  WELCOME_ID,
  createSpec,
  projectWinId,
  welcomeHtml,
  type WinCtx,
} from './windows';

const MOBILE_QUERY = '(max-width: 760px)';
const DESKTOP_INITIAL_MIN = 1024;
const ICON_COLUMN = 236;

interface Session {
  destroy(): void;
}

interface SkyControl {
  get(): SkyTheme;
  cycle(): void;
  subscribe(fn: () => void): () => void;
}

const pad = (n: number): string => String(n).padStart(2, '0');
const clockText = (): string => {
  const d = new Date();
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** Live clock + sky badge button. Clicking cycles the wallpaper sky. */
function bindClock(btn: HTMLElement, sky: SkyControl): () => void {
  const render = (): void => {
    const cur = sky.get();
    const next = nextSky(cur);
    const time = clockText();
    btn.innerHTML = `<time class="clock__time">${time}</time><span class="clock__sky"><i class="clock__dot" aria-hidden="true"></i>${SKY_LABELS[cur]}</span>`;
    btn.setAttribute('aria-label', `Reloj ${time}. Cielo: ${SKY_LABELS[cur]}. Tocá para cambiar a ${SKY_LABELS[next]}`);
    btn.title = `Cambiar cielo: ${SKY_LABELS[cur]} → ${SKY_LABELS[next]}`;
    btn.dataset.sky = cur;
  };
  render();
  const timer = window.setInterval(render, 30_000);
  const off = sky.subscribe(render);
  const click = (): void => sky.cycle();
  btn.addEventListener('click', click);
  return () => {
    window.clearInterval(timer);
    off();
    btn.removeEventListener('click', click);
  };
}

const iconButton = (it: DesktopItem, variant: 'desk' | 'grid'): string => {
  const aria = `Abrir ${it.title}${it.featured ? ' (proyecto destacado)' : ''}`;
  const tip = `${it.title}${it.featured ? ' · ★ Destacado' : ''}`;
  return `<button type="button" class="icon icon--${variant}${it.featured ? ' icon--featured' : ''}${it.kind === 'recorrido' ? ' icon--journey' : ''}" data-open="${it.winId}" aria-label="${esc(aria)}" title="${esc(tip)}">
    <span class="icon__art">${getIcon(it.id)}${it.featured ? `<span class="icon__star" aria-hidden="true">${getIcon('star')}</span>` : ''}</span>
    <span class="icon__label">${esc(it.label)}</span>
  </button>`;
};

// ── Desktop ──────────────────────────────────────────────────────────────

function mountDesktop(host: HTMLElement, sky: SkyControl): Session {
  host.innerHTML = `
    <div class="desk">
      <nav class="desk__icons" aria-label="Proyectos y recorrido 3D">${DESKTOP_ITEMS.map((it) => iconButton(it, 'desk')).join('')}</nav>
      <div class="desk__area"></div>
    </div>
    <nav class="bar" aria-label="Barra de tareas">
      <div class="bar__left">
        <button type="button" class="bar__btn" data-act="library" aria-pressed="false">${getIcon('library')}<span>Proyectos</span></button>
        <a class="bar__btn" href="${JOURNEY_URL}">${getIcon('map')}<span>Recorrido 3D</span></a>
        <button type="button" class="bar__btn bar__btn--icon" data-act="welcome" aria-label="Abrir Bienvenida" title="Bienvenida">${getIcon('welcome')}</button>
      </div>
      <div class="bar__tabs" role="group" aria-label="Ventanas abiertas"></div>
      <button type="button" class="bar__clock" data-clock></button>
    </nav>`;

  const desk = host.querySelector<HTMLElement>('.desk')!;
  const area = host.querySelector<HTMLElement>('.desk__area')!;
  const icons = host.querySelector<HTMLElement>('.desk__icons')!;
  const tabs = host.querySelector<HTMLElement>('.bar__tabs')!;
  const libBtn = host.querySelector<HTMLButtonElement>('[data-act="library"]')!;
  const gate = new LiveGate();
  let touched = false;

  const ctx: WinCtx = {
    mobile: false,
    gate,
    open: (id) => {
      if (manager.has(id)) {
        manager.focus(id);
        return;
      }
      const spec = createSpec(id, ctx);
      if (spec) manager.open(spec);
    },
  };

  const renderTabs = (list: WinInfo[]): void => {
    tabs.innerHTML = list
      .map(
        (w) => `<button type="button" class="bar__tab${w.minimized ? ' bar__tab--min' : ''}" data-tab="${esc(w.id)}" aria-pressed="${w.focused}" title="${esc(w.title)}" style="--accent:${w.accent}">
          <span class="bar__tab-icon" aria-hidden="true">${w.iconHtml}</span><span class="bar__tab-name">${esc(w.shortTitle)}</span></button>`,
      )
      .join('');
    tabs.querySelector<HTMLElement>('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };

  const onChange = (): void => {
    const list = manager.list();
    renderTabs(list);
    const open = new Set(list.map((w) => w.id));
    icons.querySelectorAll<HTMLElement>('[data-open]').forEach((b) => b.classList.toggle('icon--open', open.has(b.dataset.open ?? '')));
    const lib = list.find((w) => w.id === LIBRARY_ID);
    libBtn.setAttribute('aria-pressed', String(Boolean(lib && !lib.minimized)));
  };

  const manager = new WindowManager({ area, modal: false, cascadeOrigin: { x: ICON_COLUMN + 12, y: 28 }, onChange });

  // Icons: a single click selects and opens/focuses the window.
  icons.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-open]');
    if (!btn?.dataset.open) return;
    icons.querySelectorAll('.icon--selected').forEach((n) => n.classList.remove('icon--selected'));
    btn.classList.add('icon--selected');
    ctx.open(btn.dataset.open);
  });
  desk.addEventListener('pointerdown', (e) => {
    if (!(e.target as HTMLElement).closest('.icon')) icons.querySelectorAll('.icon--selected').forEach((n) => n.classList.remove('icon--selected'));
  });
  area.addEventListener(
    'pointerdown',
    (e) => {
      if ((e.target as HTMLElement).closest('.win__title')) touched = true;
    },
    true,
  );

  host.querySelector('.bar')!.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const tab = t.closest<HTMLElement>('[data-tab]');
    if (tab?.dataset.tab) {
      manager.toggleFromTab(tab.dataset.tab);
      return;
    }
    const act = t.closest<HTMLElement>('[data-act]')?.dataset.act;
    if (act === 'library') {
      if (manager.has(LIBRARY_ID) && manager.activeId() === LIBRARY_ID) manager.close(LIBRARY_ID);
      else ctx.open(LIBRARY_ID);
    } else if (act === 'welcome') ctx.open(WELCOME_ID);
  });

  const disposeClock = bindClock(host.querySelector<HTMLElement>('[data-clock]')!, sky);

  // ── Initial desktop state
  const initial = window.innerWidth >= DESKTOP_INITIAL_MIN;
  const layoutInitial = (): void => {
    const aw = area.clientWidth;
    const ah = area.clientHeight;
    const x0 = ICON_COLUMN + 8;
    const top = 14;
    const gap = 12;
    const rightPad = 12;
    const avail = aw - x0 - rightPad;
    const ids = FEATURED_PROJECTS.map((p) => projectWinId(p.id));
    const size = (id: string): number => manager.element(id)?.offsetHeight ?? 0;
    if (!initial) {
      manager.move(WELCOME_ID, x0, top, 392);
      manager.focus(WELCOME_ID);
      return;
    }

    // Two featured windows on top, the third centred underneath: pick the widest width that fits the height.
    const maxFw = Math.min(364, Math.floor((avail - 344 - gap * 2) / 2));
    if (maxFw >= 300 && ids.length === 3) {
      let fw = maxFw;
      for (; fw >= 300; fw -= 8) {
        ids.forEach((id) => manager.move(id, x0, top, fw));
        if (top + Math.max(size(ids[0]), size(ids[1])) + gap + size(ids[2]) + 6 <= ah) break;
      }
      fw = Math.max(300, fw);
      const welcomeW = Math.max(344, Math.min(440, avail - 2 * fw - gap * 2));
      const colsX = x0 + welcomeW + gap;
      manager.move(WELCOME_ID, x0, top, welcomeW);
      manager.move(ids[0], colsX, top, fw);
      manager.move(ids[1], colsX + fw + gap, top, fw);
      const row1 = Math.max(size(ids[0]), size(ids[1]));
      const h3 = size(ids[2]);
      let y3 = top + row1 + gap;
      if (y3 + h3 > ah - 6) y3 = Math.max(top + 90, ah - h3 - 6);
      manager.move(ids[2], colsX + Math.round((fw + gap) / 2), y3, fw);
    } else {
      // Narrow desktops: a tidy diagonal cascade where every titlebar stays visible.
      const w = 340;
      manager.move(WELCOME_ID, x0, top, 344);
      ids.forEach((id, i) => {
        manager.move(id, Math.min(x0 + 344 + gap + i * 34, Math.max(0, aw - w - rightPad)), top + i * 44, w);
      });
    }
    manager.focus(WELCOME_ID);
  };

  ctx.open(WELCOME_ID);
  if (initial) {
    for (const p of FEATURED_PROJECTS) ctx.open(projectWinId(p.id));
  }
  layoutInitial();
  if (initial) {
    void document.fonts?.ready.then(() => {
      if (!touched && manager.has(WELCOME_ID)) layoutInitial();
    });
  }

  return {
    destroy: () => {
      disposeClock();
      manager.destroy();
    },
  };
}

// ── Mobile ───────────────────────────────────────────────────────────────

function mountMobile(host: HTMLElement, sky: SkyControl, reducedMotion: boolean): Session {
  const projectItems = DESKTOP_ITEMS.filter((it) => it.kind === 'project');
  const title = (icon: string, text: string, accent: string): string =>
    `<header class="card__title" style="--accent:${accent}"><span class="win__icon" aria-hidden="true">${getIcon(icon)}</span><h2 class="win__name">${text}</h2></header>`;

  host.innerHTML = `
    <header class="m-status">
      <span class="m-status__name">Lucas Javier Pérez</span>
      <button type="button" class="bar__clock m-clock" data-clock></button>
    </header>
    <div class="m-scroll">
      <section class="card card--welcome" id="m-welcome" aria-label="Bienvenida" tabindex="-1">
        ${title('welcome', 'Bienvenida', '#4F6D8F')}
        <div class="card__body">${welcomeHtml(true)}</div>
      </section>
      <section class="card card--featured" aria-label="Proyectos destacados">
        ${title('star', '★ Destacados', '#D9A62E')}
        <div class="card__body frows">
          ${FEATURED_PROJECTS.map(
            (p) => `<button type="button" class="frow" data-open="${projectWinId(p.id)}" style="--c:${BRANCHES[p.branch].color}" aria-label="Abrir ${esc(p.title)} (destacado)">
              <img src="${esc(p.previewImg)}" alt="" width="960" height="600" loading="lazy" decoding="async" />
              <span class="frow__text"><b>${esc(SHORT_LABELS[p.id] ?? p.title)}</b><small>${esc(p.kicker)}</small></span>
              <span class="frow__go" aria-hidden="true">›</span>
            </button>`,
          ).join('')}
        </div>
      </section>
      <section class="card" aria-label="Todas las páginas">
        ${title('library', `Todas las páginas (${PROJECTS.length})`, '#7A6A4F')}
        <div class="card__body icongrid">${projectItems.map((it) => iconButton(it, 'grid')).join('')}</div>
      </section>
      <footer class="m-foot">© Lucas Javier Pérez · Río Cuarto</footer>
    </div>
    <div class="m-modal"></div>
    <nav class="dock" aria-label="Navegación">
      <button type="button" class="dock__btn" data-act="library">${getIcon('library')}<span>Proyectos</span></button>
      <a class="dock__btn" href="${JOURNEY_URL}">${getIcon('map')}<span>Recorrido 3D</span></a>
      <button type="button" class="dock__btn" data-act="about">${getIcon('welcome')}<span>Sobre mí</span></button>
    </nav>`;

  const gate = new LiveGate();
  const modalLayer = host.querySelector<HTMLElement>('.m-modal')!;
  const scroller = host.querySelector<HTMLElement>('.m-scroll')!;
  let pushed = false;

  const ctx: WinCtx = {
    mobile: true,
    gate,
    open: (id) => {
      const spec = createSpec(id, ctx);
      if (spec) manager.open(spec);
    },
  };

  const manager: WindowManager = new WindowManager({
    area: modalLayer,
    modal: true,
    onChange: () => {
      const open = manager.list().length > 0;
      host.classList.toggle('has-modal', open);
      if (open && !pushed) {
        history.pushState({ dw: 1 }, '');
        pushed = true;
      } else if (!open && pushed) {
        pushed = false;
        if ((history.state as { dw?: number } | null)?.dw) history.back();
      }
    },
  });

  const onPop = (): void => {
    if (!pushed) return;
    pushed = false;
    manager.closeAll();
  };
  window.addEventListener('popstate', onPop);

  host.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const open = t.closest<HTMLElement>('[data-open]');
    if (open?.dataset.open && !t.closest('.win')) {
      ctx.open(open.dataset.open);
      return;
    }
    const act = t.closest<HTMLElement>('[data-act]')?.dataset.act;
    if (act === 'library') ctx.open(LIBRARY_ID);
    else if (act === 'about') {
      manager.closeAll();
      scroller.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
      host.querySelector<HTMLElement>('#m-welcome')?.focus({ preventScroll: true });
    }
  });
  const disposeClock = bindClock(host.querySelector<HTMLElement>('[data-clock]')!, sky);

  return {
    destroy: () => {
      window.removeEventListener('popstate', onPop);
      disposeClock();
      manager.destroy();
    },
  };
}

// ── Entry ────────────────────────────────────────────────────────────────

export function bootDesktop(root: HTMLElement): void {
  document.documentElement.classList.add('js-desktop');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let current: SkyTheme = loadSky();
  const listeners = new Set<() => void>();

  root.innerHTML = '<div class="wallpaper" aria-hidden="true"><canvas></canvas></div><div class="shell"></div>';
  root.dataset.sky = current;
  const canvas = root.querySelector<HTMLCanvasElement>('canvas')!;
  const shell = root.querySelector<HTMLElement>('.shell')!;
  const wallpaper = new Wallpaper(canvas, { reducedMotion, sky: current });
  wallpaper.start();

  const sky: SkyControl = {
    get: () => current,
    cycle: () => {
      current = nextSky(current);
      root.dataset.sky = current;
      wallpaper.setSky(current);
      saveSky(current);
      listeners.forEach((fn) => fn());
    },
    subscribe: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };

  const mq = window.matchMedia(MOBILE_QUERY);
  let session: Session | null = null;
  const mount = (): void => {
    session?.destroy();
    shell.innerHTML = '';
    root.dataset.mode = mq.matches ? 'mobile' : 'desktop';
    session = mq.matches ? mountMobile(shell, sky, reducedMotion) : mountDesktop(shell, sky);
  };
  mq.addEventListener('change', mount);
  mount();
}
