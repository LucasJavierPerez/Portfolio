import './styles/main.css';
import { BRANCHES, FEATURED_PROJECTS, getProject } from './data/projects';
import { AtlasGrid } from './ui/atlasGrid';
import { PreviewPanel } from './ui/previewPanel';

const HERO_STRIP = ['pag-itec', 'itec-bulles', 'municipalidad-riv', 'tec-2anio-itec', 'oficios-barrio', 'etl-colesterol'];

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

function boot(): void {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const $ = <T extends HTMLElement>(sel: string): T => {
    const el = document.querySelector<T>(sel);
    if (!el) throw new Error(`Missing element ${sel}`);
    return el;
  };

  const panel = new PreviewPanel({
    onNavigate: () => {
      // Main page has no embedded 3D map; keep scroll position steady.
    },
  });

  // ── Atlas grid
  new AtlasGrid({
    mount: $('#atlas-mount'),
    onOpen: (id, mode) => panel.open(id, { source: 'atlas', mode }),
  });

  // ── Hero featured showcase (3 highlighted projects)
  const featuredHost = $('#hero-featured');
  featuredHost.innerHTML = `
    <div class="featured__head">
      <span class="featured__eyebrow"><span aria-hidden="true">★</span> Destacados</span>
      <span class="featured__note">Experiencias 3D e interactivas recomendadas para arrancar</span>
    </div>
    <div class="featured__grid">
      ${FEATURED_PROJECTS.map((p) => {
        const b = BRANCHES[p.branch];
        return `<article class="featured-card" data-id="${p.id}" style="--c:${b.color}">
          <button type="button" class="featured-card__shot" data-act="capture" aria-label="Ver captura de ${esc(p.title)}">
            <img src="${esc(p.previewImg)}" alt="Captura de ${esc(p.title)}" width="960" height="600" decoding="async">
            <span class="featured-card__star"><span aria-hidden="true">★</span> Destacado</span>
          </button>
          <div class="featured-card__body">
            <div class="featured-card__meta">
              <span class="pill"><span class="pill__dot"></span>${esc(b.shortLabel)}</span>
              <span class="featured-card__kicker">${esc(p.kicker)}</span>
            </div>
            <h2 class="featured-card__title">${esc(p.title)}</h2>
            <p class="featured-card__summary">${esc(p.summary)}</p>
            <div class="featured-card__actions">
              <button type="button" class="btn btn--primary" data-act="live">Probar en vivo</button>
              <a class="btn btn--ghost" href="./recorrido.html#stop=${encodeURIComponent(p.id)}">Ver en mapa 3D</a>
            </div>
          </div>
        </article>`;
      }).join('')}
    </div>`;
  featuredHost.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    const card = target.closest<HTMLElement>('.featured-card');
    const id = card?.dataset.id;
    if (!id) return;
    if (target.closest('[data-act="live"]')) {
      panel.open(id, { source: 'hero', mode: 'live' });
    } else if (target.closest('[data-act="capture"]')) {
      panel.open(id, { source: 'hero', mode: 'capture' });
    }
  });

  // ── Hero preview strip
  const strip = $('#hero-strip');
  strip.innerHTML = HERO_STRIP.map((id) => {
    const p = getProject(id);
    if (!p) return '';
    const b = BRANCHES[p.branch];
    return `<button type="button" class="strip__item" data-id="${p.id}" style="--c:${b.color}" aria-label="Preview de ${esc(p.title)}">
      <img src="${esc(p.previewImg)}" alt="" width="960" height="600" loading="lazy" decoding="async">
      <span class="strip__cap"><span class="strip__dot"></span>${esc(p.title)}</span>
    </button>`;
  }).join('');
  strip.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('.strip__item');
    if (btn?.dataset.id) panel.open(btn.dataset.id, { source: 'hero', mode: 'capture' });
  });

  // ── Smooth in-page navigation for #atlas and #contacto
  document.querySelectorAll<HTMLAnchorElement>('[data-scroll]').forEach((a) => {
    a.addEventListener('click', (e) => {
      const target = document.getElementById(a.dataset.scroll ?? '');
      if (!target) return;
      e.preventDefault();
      target.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth' });
    });
  });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
