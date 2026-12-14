/**
 * Retro-modern OS window manager: draggable stippled-titlebar windows, z-order stack, minimize/restore,
 * maximize (double-click titlebar), Esc-to-close and a phone "modal" mode (single full-viewport window).
 */
import { esc } from './util';

export interface WinMount {
  /** Called once when the window is closed or the manager is torn down. */
  dispose?: () => void;
  /** Called when the window is minimized (hide heavy resources such as live iframes). */
  onHide?: () => void;
}

export interface WinHandle {
  readonly id: string;
  readonly el: HTMLElement;
  close(): void;
  focus(): void;
}

export interface WinSpec {
  id: string;
  title: string;
  /** Short title used on taskbar tabs. */
  shortTitle: string;
  /** Inline SVG markup for the 16×16 titlebar/tab icon. */
  iconHtml: string;
  /** Titlebar stipple accent colour. */
  accent: string;
  featured?: boolean;
  /** Desktop width in CSS px. */
  width: number;
  /** CSS class suffix (e.g. `project`, `library`). */
  kind: string;
  mount: (body: HTMLElement, win: WinHandle) => WinMount | void;
  /** Preferred top-left (desktop). Falls back to a cascade. */
  at?: { x: number; y: number };
}

export interface WinInfo {
  id: string;
  title: string;
  shortTitle: string;
  iconHtml: string;
  accent: string;
  featured: boolean;
  minimized: boolean;
  focused: boolean;
}

export interface ManagerOptions {
  /** Positioned container (desktop area above the taskbar, or the phone modal layer). */
  area: HTMLElement;
  /** Phone mode: one full-viewport modal window at a time, no dragging. */
  modal: boolean;
  /** First cascade origin. */
  cascadeOrigin?: { x: number; y: number };
  onChange?: () => void;
}

interface Entry {
  spec: WinSpec;
  el: HTMLElement;
  mount: WinMount | void;
  minimized: boolean;
  maximized: boolean;
  restore?: { left: string; top: string; width: string };
  opener: Element | null;
}

const TITLE_H = 26;
const KEEP_VISIBLE = 110;

export class WindowManager {
  private readonly area: HTMLElement;
  private readonly modal: boolean;
  private readonly origin: { x: number; y: number };
  private readonly onChange?: () => void;
  private readonly wins = new Map<string, Entry>();
  /** Bottom → top. */
  private stack: string[] = [];
  private cascade = 0;
  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    const top = this.activeId();
    if (top) {
      e.preventDefault();
      this.close(top);
    }
  };
  private readonly onResize = (): void => {
    for (const e of this.wins.values()) this.clamp(e.el);
  };

  constructor(opts: ManagerOptions) {
    this.area = opts.area;
    this.modal = opts.modal;
    this.origin = opts.cascadeOrigin ?? { x: 244, y: 28 };
    this.onChange = opts.onChange;
    document.addEventListener('keydown', this.onKey);
    window.addEventListener('resize', this.onResize);
  }

  destroy(): void {
    document.removeEventListener('keydown', this.onKey);
    window.removeEventListener('resize', this.onResize);
    this.closeAll(true);
  }

  has(id: string): boolean {
    return this.wins.has(id);
  }

  element(id: string): HTMLElement | null {
    return this.wins.get(id)?.el ?? null;
  }

  /** Id of the focused (top-most visible) window, if any. */
  activeId(): string | null {
    for (let i = this.stack.length - 1; i >= 0; i--) {
      const e = this.wins.get(this.stack[i]);
      if (e && !e.minimized) return e.spec.id;
    }
    return null;
  }

  list(): WinInfo[] {
    const active = this.activeId();
    return [...this.wins.values()].map((e) => ({
      id: e.spec.id,
      title: e.spec.title,
      shortTitle: e.spec.shortTitle,
      iconHtml: e.spec.iconHtml,
      accent: e.spec.accent,
      featured: Boolean(e.spec.featured),
      minimized: e.minimized,
      focused: e.spec.id === active,
    }));
  }

  open(spec: WinSpec): WinHandle {
    const existing = this.wins.get(spec.id);
    if (existing) {
      this.focus(spec.id);
      return this.handle(existing);
    }
    if (this.modal) this.closeAll(true);

    const el = document.createElement('section');
    el.className = `win win--${spec.kind}${spec.featured ? ' win--featured' : ''}${this.modal ? ' win--modal' : ''}`;
    el.dataset.win = spec.id;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', spec.title);
    el.tabIndex = -1;
    el.style.setProperty('--accent', spec.accent);
    el.innerHTML = `
      <header class="win__title">
        <span class="win__icon" aria-hidden="true">${spec.iconHtml}</span>
        <h2 class="win__name">${spec.featured ? '<span class="win__star" aria-hidden="true">★</span> ' : ''}${esc(spec.title)}</h2>
        <button type="button" class="win__close" aria-label="Cerrar ${esc(spec.title)}" title="Cerrar (Esc)"><span aria-hidden="true">×</span></button>
      </header>
      <div class="win__body"></div>`;

    if (!this.modal) {
      el.style.width = `${spec.width}px`;
      const n = this.cascade++ % 8;
      const at = spec.at ?? { x: this.origin.x + n * 28, y: this.origin.y + n * 26 };
      el.style.left = `${at.x}px`;
      el.style.top = `${at.y}px`;
    }

    const entry: Entry = {
      spec,
      el,
      mount: undefined,
      minimized: false,
      maximized: false,
      opener: document.activeElement,
    };
    this.wins.set(spec.id, entry);
    this.stack.push(spec.id);
    this.area.appendChild(el);

    const body = el.querySelector<HTMLElement>('.win__body');
    if (body) entry.mount = spec.mount(body, this.handle(entry));

    this.wireChrome(entry);
    this.clamp(el);
    this.restack();
    this.onChange?.();
    return this.handle(entry);
  }

  focus(id: string): void {
    const e = this.wins.get(id);
    if (!e) return;
    const wasMin = e.minimized;
    e.minimized = false;
    e.el.hidden = false;
    const already = this.stack[this.stack.length - 1] === id && !wasMin;
    if (already && e.el.classList.contains('win--focused')) return;
    this.stack = this.stack.filter((x) => x !== id);
    this.stack.push(id);
    this.restack();
    this.onChange?.();
  }

  minimize(id: string): void {
    const e = this.wins.get(id);
    if (!e || e.minimized) return;
    e.minimized = true;
    e.el.hidden = true;
    e.mount?.onHide?.();
    this.restack();
    this.onChange?.();
  }

  /** Taskbar tab behaviour: restore → focus → (when already focused) minimize. */
  toggleFromTab(id: string): void {
    const e = this.wins.get(id);
    if (!e) return;
    if (e.minimized) this.focus(id);
    else if (this.activeId() === id && !this.modal) this.minimize(id);
    else this.focus(id);
  }

  toggleMaximize(id: string): void {
    const e = this.wins.get(id);
    if (!e || this.modal) return;
    const el = e.el;
    if (e.maximized) {
      if (e.restore) {
        el.style.left = e.restore.left;
        el.style.top = e.restore.top;
        el.style.width = e.restore.width;
      }
      el.classList.remove('win--max');
      e.maximized = false;
    } else {
      e.restore = { left: el.style.left, top: el.style.top, width: el.style.width };
      el.classList.add('win--max');
      el.style.left = '0px';
      el.style.top = '0px';
      el.style.width = '100%';
      e.maximized = true;
    }
    this.focus(id);
  }

  move(id: string, x: number, y: number, width?: number): void {
    const e = this.wins.get(id);
    if (!e) return;
    e.el.style.left = `${x}px`;
    e.el.style.top = `${y}px`;
    if (width) e.el.style.width = `${width}px`;
    this.clamp(e.el);
  }

  close(id: string): void {
    const e = this.wins.get(id);
    if (!e) return;
    this.dispose(e);
    this.restack();
    this.onChange?.();
    const o = e.opener;
    if (o instanceof HTMLElement && o.isConnected && !this.modal) {
      // Return focus to whatever launched the window (icon, taskbar button…).
      o.focus({ preventScroll: true });
    }
  }

  closeAll(silent = false): void {
    for (const e of [...this.wins.values()]) this.dispose(e);
    if (!silent) {
      this.restack();
      this.onChange?.();
    }
  }

  private dispose(e: Entry): void {
    try {
      e.mount?.dispose?.();
    } finally {
      e.el.remove();
      this.wins.delete(e.spec.id);
      this.stack = this.stack.filter((x) => x !== e.spec.id);
    }
  }

  private handle(e: Entry): WinHandle {
    return {
      id: e.spec.id,
      el: e.el,
      close: () => this.close(e.spec.id),
      focus: () => this.focus(e.spec.id),
    };
  }

  private restack(): void {
    const active = this.activeId();
    this.stack.forEach((id, i) => {
      const e = this.wins.get(id);
      if (!e) return;
      e.el.style.zIndex = String(10 + i);
      const focused = id === active;
      e.el.classList.toggle('win--focused', focused);
      e.el.setAttribute('aria-modal', this.modal ? 'true' : 'false');
    });
  }

  private clamp(el: HTMLElement): void {
    if (this.modal || el.classList.contains('win--max')) return;
    const aw = this.area.clientWidth;
    const ah = this.area.clientHeight;
    const w = el.offsetWidth;
    const left = Math.min(Math.max(el.offsetLeft, KEEP_VISIBLE - w), Math.max(0, aw - KEEP_VISIBLE));
    const top = Math.min(Math.max(el.offsetTop, 0), Math.max(0, ah - TITLE_H));
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
  }

  private wireChrome(e: Entry): void {
    const { el } = e;
    const id = e.spec.id;
    const title = el.querySelector<HTMLElement>('.win__title');
    const closeBtn = el.querySelector<HTMLButtonElement>('.win__close');
    if (!title || !closeBtn) return;

    closeBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.close(id);
    });
    el.addEventListener('pointerdown', () => this.focus(id), true);
    title.addEventListener('dblclick', (ev) => {
      if ((ev.target as HTMLElement).closest('button')) return;
      this.toggleMaximize(id);
    });

    if (this.modal) return;
    title.addEventListener('pointerdown', (ev) => {
      if ((ev.target as HTMLElement).closest('button')) return;
      if (ev.pointerType === 'mouse' && ev.button !== 0) return;
      if (e.maximized) return;
      ev.preventDefault();
      const sx = ev.clientX;
      const sy = ev.clientY;
      const sl = el.offsetLeft;
      const st = el.offsetTop;
      title.setPointerCapture(ev.pointerId);
      el.classList.add('win--dragging');
      const move = (m: PointerEvent): void => {
        const aw = this.area.clientWidth;
        const ah = this.area.clientHeight;
        const w = el.offsetWidth;
        const left = Math.min(Math.max(sl + m.clientX - sx, KEEP_VISIBLE - w), Math.max(0, aw - KEEP_VISIBLE));
        const top = Math.min(Math.max(st + m.clientY - sy, 0), Math.max(0, ah - TITLE_H));
        el.style.left = `${left}px`;
        el.style.top = `${top}px`;
      };
      const up = (u: PointerEvent): void => {
        title.removeEventListener('pointermove', move);
        title.removeEventListener('pointerup', up);
        title.removeEventListener('pointercancel', up);
        if (title.hasPointerCapture(u.pointerId)) title.releasePointerCapture(u.pointerId);
        el.classList.remove('win--dragging');
      };
      title.addEventListener('pointermove', move);
      title.addEventListener('pointerup', up);
      title.addEventListener('pointercancel', up);
    });
  }
}
