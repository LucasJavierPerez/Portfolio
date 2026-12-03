import { BRANCHES, PROJECTS, getProject, type ProjectStop } from '../data/projects';

export type PreviewMode = 'capture' | 'live';
export type PreviewSource = 'map' | 'atlas' | 'hero' | 'nowcard';

export interface PreviewPanelOptions {
  /** Called when Anterior / Siguiente moves to another stop (the host flies the map camera). */
  onNavigate(id: string, source: PreviewSource): void;
  onOpen?(): void;
  onClose?(): void;
  /** Called whenever a live iframe is mounted/unmounted so the host can pause background WebGL. */
  onLiveChange?(live: boolean): void;
}

export interface OpenOptions {
  mode?: PreviewMode;
  source?: PreviewSource;
}

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

const pad2 = (n: number): string => String(n).padStart(2, '0');

const displayUrl = (url: string): string => url.replace(/^https?:\/\//, '');

const FOCUSABLE = 'a[href], button:not([disabled]), iframe, [tabindex]:not([tabindex="-1"])';

/**
 * Slide-over / modal preview panel. Shows an instant screenshot by default; the live site is
 * mounted lazily in ONE iframe and unmounted as soon as the user leaves live mode, changes stop or closes.
 */
export class PreviewPanel {
  private readonly root: HTMLElement;
  private readonly sheet: HTMLElement;
  private readonly opts: PreviewPanelOptions;

  private readonly badge: HTMLElement;
  private readonly featuredBadge: HTMLElement;
  private readonly idx: HTMLElement;
  private readonly title: HTMLElement;
  private readonly summary: HTMLElement;
  private readonly url: HTMLElement;
  private readonly img: HTMLImageElement;
  private readonly liveBox: HTMLElement;
  private readonly spinner: HTMLElement;
  private readonly slow: HTMLElement;
  private readonly browser: HTMLElement;
  private readonly expandBtn: HTMLButtonElement;
  private readonly tags: HTMLElement;
  private readonly openLink: HTMLAnchorElement;
  private readonly repoLink: HTMLAnchorElement;
  private readonly prevBtn: HTMLButtonElement;
  private readonly nextBtn: HTMLButtonElement;
  private readonly modeBtns: HTMLButtonElement[];
  private readonly closeBtn: HTMLButtonElement;

  private iframe: HTMLIFrameElement | null = null;
  private mountTimer = 0;
  private slowTimer = 0;
  private liveActive = false;
  private current: ProjectStop | null = null;
  private source: PreviewSource = 'map';
  private opened = false;
  private returnFocus: HTMLElement | null = null;

  constructor(opts: PreviewPanelOptions) {
    this.opts = opts;
    this.root = document.createElement('div');
    this.root.className = 'panel';
    this.root.hidden = true;
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-labelledby', 'panel-title');
    this.root.innerHTML = `
      <div class="panel__backdrop" data-close></div>
      <aside class="panel__sheet" tabindex="-1">
        <header class="panel__head">
          <span class="panel__badge"></span>
          <span class="panel__featured" hidden>★ Destacado</span>
          <span class="panel__idx"></span>
          <button type="button" class="panel__close" aria-label="Cerrar preview" data-close>✕</button>
        </header>
        <div class="panel__scroll">
          <h2 class="panel__title" id="panel-title"></h2>
          <p class="panel__summary"></p>
          <div class="browser">
            <div class="browser__bar">
              <span class="browser__dots" aria-hidden="true"><i></i><i></i><i></i></span>
              <span class="browser__url"></span>
              <div class="seg" role="group" aria-label="Modo de vista previa">
                <button type="button" class="seg__btn is-active" data-mode="capture" aria-pressed="true">Captura</button>
                <button type="button" class="seg__btn" data-mode="live" aria-pressed="false">Probar en vivo</button>
              </div>
              <button type="button" class="browser__expand" data-act="expand" hidden aria-label="Pantalla completa" title="Pantalla completa">⤢</button>
            </div>
            <div class="browser__view">
              <img class="browser__img" alt="" width="960" height="600" decoding="async">
              <div class="browser__live" hidden>
                <div class="browser__spinner" role="status" aria-live="polite"><span class="spinner"></span><span>Cargando sitio en vivo…</span></div>
                <div class="browser__slow" hidden>Si el sitio no carga aquí, usá <b>Abrir página ↗</b>.</div>
              </div>
            </div>
          </div>
          <ul class="tags panel__tags"></ul>
          <div class="panel__links">
            <a class="btn btn--primary" target="_blank" rel="noopener noreferrer" data-act="open">Abrir página ↗</a>
            <a class="btn" target="_blank" rel="noopener noreferrer" data-act="repo">Ver repositorio en GitHub</a>
          </div>
        </div>
        <footer class="panel__nav">
          <button type="button" class="btn btn--ghost" data-act="prev">← Anterior</button>
          <button type="button" class="btn btn--ghost" data-act="next">Siguiente →</button>
        </footer>
      </aside>`;
    document.body.appendChild(this.root);

    const q = <T extends HTMLElement>(sel: string): T => this.root.querySelector(sel) as T;
    this.sheet = q('.panel__sheet');
    this.badge = q('.panel__badge');
    this.featuredBadge = q('.panel__featured');
    this.idx = q('.panel__idx');
    this.title = q('.panel__title');
    this.summary = q('.panel__summary');
    this.url = q('.browser__url');
    this.img = q('.browser__img');
    this.liveBox = q('.browser__live');
    this.spinner = q('.browser__spinner');
    this.slow = q('.browser__slow');
    this.browser = q('.browser');
    this.expandBtn = q('[data-act="expand"]');
    this.tags = q('.panel__tags');
    this.openLink = q('[data-act="open"]');
    this.repoLink = q('[data-act="repo"]');
    this.prevBtn = q('[data-act="prev"]');
    this.nextBtn = q('[data-act="next"]');
    this.closeBtn = q('.panel__close');
    this.modeBtns = Array.from(this.root.querySelectorAll<HTMLButtonElement>('.seg__btn'));

    this.root.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('[data-close]')) this.close();
    });
    this.modeBtns.forEach((b) => b.addEventListener('click', () => this.setMode(b.dataset.mode as PreviewMode)));
    this.expandBtn.addEventListener('click', () => this.toggleExpand());
    this.prevBtn.addEventListener('click', () => this.step(-1));
    this.nextBtn.addEventListener('click', () => this.step(1));
    document.addEventListener('keydown', this.onKey);
  }

  isOpen(): boolean {
    return this.opened;
  }

  open(id: string, options: OpenOptions = {}): void {
    const stop = getProject(id);
    if (!stop) return;
    const wasOpen = this.opened;
    this.source = options.source ?? 'map';
    if (!this.opened) {
      this.returnFocus = document.activeElement as HTMLElement | null;
      this.opened = true;
      this.root.hidden = false;
      document.documentElement.classList.add('panel-open');
      // Next frame so the slide-in transition runs.
      requestAnimationFrame(() => this.root.classList.add('is-open'));
      this.opts.onOpen?.();
    }
    const mode = options.mode ?? 'capture';
    this.show(stop, mode, !wasOpen && mode === 'live');
    this.closeBtn.focus({ preventScroll: true });
  }

  close(): void {
    if (!this.opened) return;
    this.unmountLive();
    this.setExpanded(false);
    this.opened = false;
    this.root.classList.remove('is-open');
    document.documentElement.classList.remove('panel-open');
    const done = (): void => {
      if (!this.opened) this.root.hidden = true;
    };
    window.setTimeout(done, 260);
    this.opts.onClose?.();
    this.returnFocus?.focus({ preventScroll: true });
    this.returnFocus = null;
  }

  /* ──────────────────────────────── internals ──────────────────────────── */

  private show(stop: ProjectStop, mode: PreviewMode, deferLive = false): void {
    // Changing stop always unmounts any live iframe first.
    this.unmountLive();
    this.current = stop;
    const branch = BRANCHES[stop.branch];
    this.root.style.setProperty('--c', branch.color);
    this.badge.textContent = branch.name;
    this.featuredBadge.hidden = !stop.featured;
    this.idx.textContent = `${pad2(stop.index)} / ${pad2(PROJECTS.length)}`;
    this.title.textContent = stop.title;
    this.summary.textContent = stop.summary;
    this.url.textContent = displayUrl(stop.liveUrl);
    this.url.title = stop.liveUrl;
    this.img.src = stop.previewImg;
    this.img.alt = `Captura de ${stop.title}`;
    this.tags.innerHTML = stop.tags.map((t) => `<li>${esc(t)}</li>`).join('');
    this.openLink.href = stop.liveUrl;
    this.repoLink.href = stop.repoUrl;
    this.prevBtn.disabled = stop.index <= 1;
    this.nextBtn.disabled = stop.index >= PROJECTS.length;
    this.root.querySelector('.panel__scroll')?.scrollTo({ top: 0 });
    this.setMode(mode, deferLive);
  }

  private setMode(mode: PreviewMode, deferLive = false): void {
    this.modeBtns.forEach((b) => {
      const on = b.dataset.mode === mode;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', String(on));
    });
    if (mode === 'live') {
      this.mountLive(deferLive);
    } else {
      this.unmountLive();
    }
    this.browser.classList.toggle('is-live', mode === 'live');
    this.expandBtn.hidden = mode !== 'live';
    if (mode !== 'live') this.setExpanded(false);
  }

  private setLiveActive(active: boolean): void {
    if (this.liveActive === active) return;
    this.liveActive = active;
    document.documentElement.classList.toggle('panel-live', active);
    this.opts.onLiveChange?.(active);
  }

  private mountLive(defer = false): void {
    if (!this.current) return;
    const stop = this.current;
    this.unmountLive();
    this.setLiveActive(true);
    this.liveBox.hidden = false;
    this.spinner.hidden = false;
    this.slow.hidden = true;

    const attach = (): void => {
      if (!this.opened || this.current !== stop || !this.liveActive) return;
      const frame = document.createElement('iframe');
      frame.className = 'browser__frame';
      frame.title = `Sitio en vivo: ${stop.title}`;
      frame.setAttribute('referrerpolicy', 'no-referrer');
      frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-forms allow-modals');
      frame.setAttribute('allow', 'fullscreen');
      frame.addEventListener('load', () => {
        this.spinner.hidden = true;
        this.slow.hidden = true;
        window.clearTimeout(this.slowTimer);
      });
      frame.src = stop.liveUrl;
      this.liveBox.appendChild(frame);
      this.iframe = frame;
      this.slowTimer = window.setTimeout(() => {
        if (!this.spinner.hidden) this.slow.hidden = false;
      }, 12000);
    };

    if (defer) {
      // Wait for the drawer slide-in transform to settle before initializing a WebGL iframe.
      this.mountTimer = window.setTimeout(attach, 300);
    } else {
      attach();
    }
  }

  private unmountLive(): void {
    window.clearTimeout(this.mountTimer);
    this.mountTimer = 0;
    window.clearTimeout(this.slowTimer);
    this.slowTimer = 0;
    if (this.iframe) {
      this.iframe.src = 'about:blank';
      this.iframe.remove();
      this.iframe = null;
    }
    this.liveBox.hidden = true;
    this.spinner.hidden = false;
    this.slow.hidden = true;
    this.setLiveActive(false);
  }

  private toggleExpand(): void {
    this.setExpanded(!this.browser.classList.contains('is-expanded'));
  }

  private setExpanded(on: boolean): void {
    this.browser.classList.toggle('is-expanded', on);
    document.documentElement.classList.toggle('panel-expanded', on);
    this.expandBtn.textContent = on ? '⤡' : '⤢';
    const label = on ? 'Salir de pantalla completa' : 'Pantalla completa';
    this.expandBtn.setAttribute('aria-label', label);
    this.expandBtn.title = label;
  }

  private step(delta: number): void {
    if (!this.current) return;
    const next = PROJECTS[this.current.index - 1 + delta];
    if (!next) return;
    // Leaving a stop always drops the live iframe; the new stop starts in capture mode.
    this.show(next, 'capture');
    this.opts.onNavigate(next.id, this.source);
  }

  private onKey = (e: KeyboardEvent): void => {
    if (!this.opened) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      if (this.browser.classList.contains('is-expanded')) this.setExpanded(false);
      else this.close();
      return;
    }
    if (e.key === 'ArrowLeft' && !(e.target instanceof HTMLInputElement)) this.step(-1);
    if (e.key === 'ArrowRight' && !(e.target instanceof HTMLInputElement)) this.step(1);
    if (e.key === 'Tab') {
      const nodes = Array.from(this.sheet.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((n) => n.offsetParent !== null);
      if (!nodes.length) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !this.sheet.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !this.sheet.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    }
  };
}
