import {
  BRANCHES,
  BRANCH_ORDER,
  FEATURED_PROJECTS,
  PROJECTS,
  countFor,
  type BranchId,
  type ProjectStop,
  type RouteFilter,
} from '../data/projects';
import type { PreviewMode } from './previewPanel';

type AtlasFilter = RouteFilter | 'featured';

export interface AtlasOptions {
  mount: HTMLElement;
  onOpen(id: string, mode: PreviewMode): void;
}

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

const norm = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const pad2 = (n: number): string => String(n).padStart(2, '0');

const shortUrl = (url: string): string => url.replace(/^https?:\/\//, '').replace(/\/$/, '');

function haystack(p: ProjectStop): string {
  return norm([p.title, p.kicker, p.summary, p.tags.join(' '), BRANCHES[p.branch].name].join(' '));
}

/** Filterable, searchable grid of browser-framed project cards. */
export class AtlasGrid {
  private readonly opts: AtlasOptions;
  private readonly grid: HTMLElement;
  private readonly empty: HTMLElement;
  private readonly status: HTMLElement;
  private readonly search: HTMLInputElement;
  private readonly filterBtns = new Map<AtlasFilter, HTMLButtonElement>();
  private readonly cards = new Map<string, HTMLElement>();
  private readonly index = new Map<string, string>();
  private filter: AtlasFilter = 'all';
  private query = '';

  constructor(opts: AtlasOptions) {
    this.opts = opts;
    const m = opts.mount;
    m.innerHTML = `
      <div class="atlas__tools">
        <div class="atlas__filters" role="group" aria-label="Filtrar por ramal"></div>
        <label class="atlas__search">
          <span class="visually-hidden">Buscar proyectos</span>
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M16 16l5 5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
          <input type="search" placeholder="Buscar por título, resumen o tecnología…" autocomplete="off" spellcheck="false">
        </label>
      </div>
      <p class="atlas__status" role="status" aria-live="polite"></p>
      <div class="atlas__grid"></div>
      <p class="atlas__empty" hidden>No hay proyectos que coincidan con la búsqueda.</p>`;
    this.grid = m.querySelector('.atlas__grid') as HTMLElement;
    this.empty = m.querySelector('.atlas__empty') as HTMLElement;
    this.status = m.querySelector('.atlas__status') as HTMLElement;
    this.search = m.querySelector('input') as HTMLInputElement;

    const filters = m.querySelector('.atlas__filters') as HTMLElement;
    const defs: Array<{ f: AtlasFilter; label: string }> = [
      { f: 'all', label: `Todas (${countFor('all')})` },
      { f: 'featured', label: '★ Destacados' },
      ...BRANCH_ORDER.map((id) => ({ f: id as AtlasFilter, label: BRANCHES[id].shortLabel })),
    ];
    for (const { f, label } of defs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = f === 'featured' ? 'atlas__filter atlas__filter--featured' : 'atlas__filter';
      btn.setAttribute('aria-pressed', 'false');
      const color = f === 'all' ? '#1B1E1D' : f === 'featured' ? '#C8922B' : BRANCHES[f as BranchId].color;
      const count =
        f === 'all'
          ? ''
          : f === 'featured'
            ? `<span class="atlas__count">${FEATURED_PROJECTS.length}</span>`
            : `<span class="atlas__count">${countFor(f)}</span>`;
      const dot = f === 'featured' ? '' : `<span class="rail__dot" style="--dot:${color}"></span>`;
      btn.innerHTML = `${dot}<span>${esc(label)}</span>${count}`;
      btn.addEventListener('click', () => this.setFilter(f));
      filters.appendChild(btn);
      this.filterBtns.set(f, btn);
    }

    for (const p of PROJECTS) {
      const card = this.renderCard(p);
      this.cards.set(p.id, card);
      this.index.set(p.id, haystack(p));
      this.grid.appendChild(card);
    }

    this.search.addEventListener('input', () => {
      this.query = norm(this.search.value.trim());
      this.apply();
    });
    this.setFilter('all');
  }

  setFilter(filter: AtlasFilter): void {
    this.filter = filter;
    this.filterBtns.forEach((btn, f) => {
      const on = f === filter;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', String(on));
    });
    this.apply();
  }

  private apply(): void {
    const terms = this.query.split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const p of PROJECTS) {
      const card = this.cards.get(p.id) as HTMLElement;
      const hay = this.index.get(p.id) as string;
      const okBranch =
        this.filter === 'all' || (this.filter === 'featured' ? Boolean(p.featured) : p.branch === this.filter);
      const okText = terms.every((t) => hay.includes(t));
      const on = okBranch && okText;
      card.hidden = !on;
      if (on) shown++;
    }
    this.empty.hidden = shown !== 0;
    this.status.textContent = shown === PROJECTS.length ? `${shown} proyectos` : `${shown} de ${PROJECTS.length} proyectos`;
  }

  private renderCard(p: ProjectStop): HTMLElement {
    const branch = BRANCHES[p.branch];
    const card = document.createElement('article');
    card.className = p.featured ? 'card card--featured' : 'card';
    card.dataset.id = p.id;
    card.style.setProperty('--c', branch.color);
    const featuredPill = p.featured ? '<span class="featured-pill"><span aria-hidden="true">★</span> Destacado</span>' : '';
    card.innerHTML = `
      <button type="button" class="card__shot" aria-label="Ver captura de ${esc(p.title)}">
        <span class="card__bar" aria-hidden="true"><span class="browser__dots"><i></i><i></i><i></i></span><span class="card__url">${esc(shortUrl(p.liveUrl))}</span></span>
        <img src="${esc(p.previewImg)}" alt="Captura de ${esc(p.title)}" width="960" height="600" loading="lazy" decoding="async">
      </button>
      <div class="card__body">
        <div class="card__meta"><span class="card__idx">${pad2(p.index)}</span><span class="pill"><span class="pill__dot"></span>${esc(branch.shortLabel)}</span>${featuredPill}</div>
        <h3 class="card__title">${esc(p.title)}</h3>
        <p class="card__summary">${esc(p.summary)}</p>
        <ul class="tags">${p.tags.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
        <div class="card__actions">
          <button type="button" class="btn btn--primary" data-act="live">Preview en vivo</button>
          <a class="btn" href="${esc(p.liveUrl)}" target="_blank" rel="noopener noreferrer">Visitar ↗</a>
          <a class="btn btn--ghost" href="${esc(p.repoUrl)}" target="_blank" rel="noopener noreferrer">GitHub</a>
        </div>
      </div>`;
    card.querySelector('.card__shot')?.addEventListener('click', () => this.opts.onOpen(p.id, 'capture'));
    card.querySelector('[data-act="live"]')?.addEventListener('click', () => this.opts.onOpen(p.id, 'live'));
    return card;
  }
}
