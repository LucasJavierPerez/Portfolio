/**
 * Single source of truth for the portfolio journey.
 * Every UI surface (3D map, HUD, preview panel, atlas grid, hero strip) reads from here.
 */

export type BranchId = 'docencia' | 'ia-datos' | 'territorio';
export type RouteFilter = 'all' | BranchId;

export interface BranchMeta {
  id: BranchId;
  /** Full branch name. */
  name: string;
  /** Compact label for filters, pins and pills. */
  shortLabel: string;
  /** Branch color (route ribbon, pills, dots). */
  color: string;
  /** One-line description shown on the fork marker. */
  blurb: string;
}

export interface ProjectStop {
  id: string;
  /** 1-based position along the full journey. */
  index: number;
  branch: BranchId;
  /** Highlighted in the hero, 3D map landmarks, preview panel, and atlas filter. */
  featured?: boolean;
  title: string;
  kicker: string;
  summary: string;
  liveUrl: string;
  repoUrl: string;
  previewImg: string;
  tags: string[];
  /** World coordinates (x east, z south; north is -z). */
  x: number;
  z: number;
}

/** Common starting point: Base · Río Cuarto. */
export const ORIGIN_POINT = { x: 0, z: 95 } as const;
/** Fork / Bifurcación where the three branches depart. */
export const FORK_POINT = { x: 0, z: 48 } as const;

export const BRANCHES: Record<BranchId, BranchMeta> = {
  docencia: {
    id: 'docencia',
    name: 'Cátedras & Docencia ITEC',
    shortLabel: 'Cátedras ITEC',
    color: '#2B6E52',
    blurb: 'Material docente y experiencias 3D del ITEC Río Cuarto',
  },
  'ia-datos': {
    id: 'ia-datos',
    name: 'IA, Datos & Calidad',
    shortLabel: 'IA, Datos & QA',
    color: '#236485',
    blurb: 'Inteligencia artificial, ETL y validación de software',
  },
  territorio: {
    id: 'territorio',
    name: 'Territorio, Web & Apps',
    shortLabel: 'Territorio & Apps',
    color: '#C54B2C',
    blurb: 'Mapas, presentaciones y demos web con impacto local',
  },
};

export const BRANCH_ORDER: BranchId[] = ['docencia', 'ia-datos', 'territorio'];

const GH_PAGES = 'https://lucasjavierperez.github.io/';
const GH_REPO = 'https://github.com/LucasJavierPerez/';

interface StopInput extends Omit<ProjectStop, 'previewImg' | 'liveUrl' | 'repoUrl'> {
  /** Either a GitHub Pages subpath or a full https:// URL. */
  livePath?: string;
  liveUrl?: string;
  repoName: string;
}

const RAW: StopInput[] = [
  // ── Ramal 1 · Cátedras & Docencia ITEC ───────────────────────────────
  {
    id: 'tec-2anio-itec',
    index: 1,
    branch: 'docencia',
    title: 'Segundo Año · Ciencia de Datos',
    kicker: 'Mapa curricular interactivo',
    summary:
      'Mapa curricular interactivo de las 9 materias de 2º año de la Tecnicatura Superior en Ciencia de Datos e IA (RM 213/22), sus unidades, tecnologías y conexiones entre materias.',
    livePath: 'Ciencia-de-Datos-e-Inteligencia-Artificial-ITEC/',
    repoName: 'Ciencia-de-Datos-e-Inteligencia-Artificial-ITEC',
    tags: ['HTML', 'Currícula', 'ITEC', 'Diseño interactivo'],
    x: -18,
    z: 38,
  },
  {
    id: 'algebra-itec',
    index: 2,
    branch: 'docencia',
    title: 'Álgebra — ITEC',
    kicker: 'Apuntes y notebooks',
    summary:
      'Apuntes web interactivos y notebooks ejecutables de las cinco unidades de Álgebra para la Tecnicatura en Ciencia de Datos e IA.',
    livePath: 'AlgebraITEC/',
    repoName: 'AlgebraITEC',
    tags: ['Álgebra', 'Notebooks', 'Docencia', 'HTML'],
    x: -36,
    z: 32,
  },
  {
    id: 'cs-datos-2anio',
    index: 3,
    branch: 'docencia',
    title: 'Ciencia de Datos · 2º Año',
    kicker: 'Datos aplicados a la región',
    summary:
      'Apuntes, notebooks y demos aplicados a organizaciones reales de la región —un tambo, un campo, una planta láctea— para conectar datos con decisiones.',
    livePath: 'CsDeDatos2anio/',
    repoName: 'CsDeDatos2anio',
    tags: ['Ciencia de Datos', 'Python', 'Notebooks', 'ITEC'],
    x: -54,
    z: 20,
  },
  {
    id: 'estadistica-2anio',
    index: 4,
    branch: 'docencia',
    title: 'Estadísticas y Exploración de Datos',
    kicker: 'Señal versus ruido',
    summary:
      'Material interactivo de estadística descriptiva, exploración y modelado para distinguir señales reales del ruido en conjuntos de datos.',
    livePath: 'Estadistica2anio/',
    repoName: 'Estadistica2anio',
    tags: ['Estadística', 'EDA', 'Notebooks', 'ITEC'],
    x: -74,
    z: 14,
  },
  {
    id: 'cuenca-datos',
    index: 5,
    branch: 'docencia',
    title: 'CuencaDatos',
    kicker: 'Datasets docentes',
    summary:
      'Datasets docentes de una cuenca productiva ficticia (agro, tambo y planta) compartidos entre Ciencia de Datos y Estadísticas en ITEC.',
    livePath: 'CuencaDatos/',
    repoName: 'CuencaDatos',
    tags: ['Datasets', 'Cadena de valor', 'Docencia', 'Datos'],
    x: -92,
    z: 0,
  },
  {
    id: 'pag-itec',
    index: 6,
    branch: 'docencia',
    title: 'ITEC Río Cuarto — Explorador 3D',
    kicker: 'Recorrido 3D interactivo',
    summary:
      'Explorador 3D interactivo del edificio del ITEC Río Cuarto: manejás un robot con WASD por las aulas de cada carrera y podés alternar entre 4 estilos visuales (Original, Low-Poly, Voxel y Cinemático).',
    liveUrl: 'https://pag-itec.l-perez.workers.dev/#mapa',
    repoName: 'pag_Itec',
    tags: ['3D', 'Three.js', 'cannon-es', 'TypeScript', 'ITEC'],
    x: -106,
    z: -16,
  },
  {
    id: 'itec-bulles',
    index: 7,
    branch: 'docencia',
    title: 'iTec Río Cuarto · Ingreso 2027',
    kicker: 'Experiencia WebGL en burbujas',
    summary:
      'Landing interactiva en 3D para ingresantes del Instituto Tecnológico Río Cuarto: cada propuesta educativa es una burbuja explorable construida con Nuxt 4, Three.js, GSAP y Howler.js.',
    liveUrl: 'https://itecbulles.l-perez.workers.dev/',
    repoName: 'ItecBulles',
    tags: ['3D', 'Three.js', 'Nuxt 4', 'GSAP', 'ITEC'],
    x: -112,
    z: -32,
  },

  // ── Ramal 2 · IA, Datos & Calidad ────────────────────────────────────
  {
    id: 'linea-tiempo-ia',
    index: 8,
    branch: 'ia-datos',
    featured: true,
    title: 'Cómo avanzó la IA',
    kicker: 'Línea de tiempo',
    summary:
      'Línea temporal educativa e interactiva del avance de la inteligencia artificial desde ChatGPT (2022) hasta post-entrenamiento, razonamiento, herramientas y agentes.',
    livePath: 'LineadeTiempoIA/',
    repoName: 'LineadeTiempoIA',
    tags: ['IA', 'Timeline', 'Storytelling', 'HTML'],
    x: 6,
    z: 24,
  },
  {
    id: 'llm-agent-3d',
    index: 9,
    branch: 'ia-datos',
    featured: true,
    title: 'Arquitectura IA 3D · 5 Capas y MCP',
    kicker: 'Exploración espacial 3D',
    summary:
      'Exploración espacial en Three.js y Rapier3D de las 5 capas de ingeniería determinista alrededor de un LLM pasivo y su conexión con software real mediante MCP.',
    livePath: 'LLmAgentArchitectureVisualizer/',
    repoName: 'LLmAgentArchitectureVisualizer',
    tags: ['3D', 'Three.js', 'Rapier3D', 'MCP', 'Agentes LLM'],
    x: 22,
    z: 4,
  },
  {
    id: 'etl-colesterol',
    index: 10,
    branch: 'ia-datos',
    title: 'ETL Colesterol y Triglicéridos',
    kicker: 'Procesos ETL · UNRC',
    summary:
      'Explicación paso a paso del trabajo final de Procesos ETL (UNRC, 2026) en Pentaho PDI: integración de dos fuentes sucias en una tabla limpia de 371 pacientes en CSV y MySQL.',
    livePath: 'etl-trabajo-final/',
    repoName: 'etl-trabajo-final',
    tags: ['Pentaho PDI', 'ETL', 'MySQL', 'UNRC'],
    x: 28,
    z: -20,
  },
  {
    id: 'metricas-testing',
    index: 11,
    branch: 'ia-datos',
    title: 'Métricas de Testing — OrangeHRM',
    kicker: 'Validación de software',
    summary:
      'Informe interactivo de validación de software: ejecución de casos, métricas seleccionadas, evidencias y conclusiones con TestMonitor sobre OrangeHRM OS 5.9.',
    livePath: 'EntregaValidacion/',
    repoName: 'EntregaValidacion',
    tags: ['QA', 'TestMonitor', 'OrangeHRM', 'Métricas'],
    x: 14,
    z: -42,
  },

  // ── Ramal 3 · Territorio, Web & Apps ─────────────────────────────────
  {
    id: 'municipalidad-riv',
    index: 12,
    branch: 'territorio',
    title: 'Río Cuarto · Presupuesto y Territorio',
    kicker: 'Datos abiertos y mapas',
    summary:
      'Plataforma dual en React + TypeScript + MapLibre GL JS: auditoría y simulador interactivo del Presupuesto Municipal 2026 junto al mapa temático de las 63 vecinales de Río Cuarto.',
    livePath: 'MunicipalidadRIV/',
    repoName: 'MunicipalidadRIV',
    tags: ['React', 'TypeScript', 'MapLibre GL', 'Recharts'],
    x: 50,
    z: 44,
  },
  {
    id: 'oficios-barrio',
    index: 13,
    branch: 'territorio',
    title: 'Oficios del Barrio · EFI 2026',
    kicker: 'Investigación UX/UI',
    summary:
      'Presentación animada de investigación UX/UI sobre economía local y empleo barrial con piloto en los barrios Alberdi, Banda Norte y Fénix de Río Cuarto.',
    livePath: 'EFI-Oficios-del-Barrio/',
    repoName: 'EFI-Oficios-del-Barrio',
    tags: ['UX/UI', 'Presentación', 'Economía local', 'EFI 2026'],
    x: 74,
    z: 50,
  },
  {
    id: 'eventos-aventura',
    index: 14,
    branch: 'territorio',
    featured: true,
    title: 'Eventos Aventura · Chacay 33K en 3D',
    kicker: 'Cartografía 3D',
    summary: 'Visualización 3D interactiva del recorrido y altimetría de la carrera de trail Chacay 33K.',
    livePath: 'EventosAventura/chacay33k/',
    repoName: 'EventosAventura',
    tags: ['3D', 'Trail Running', 'Cartografía', 'HTML'],
    x: 98,
    z: 44,
  },
  {
    id: 'detector-tono',
    index: 15,
    branch: 'territorio',
    title: 'Detector de Tono',
    kicker: 'Demo con NLP',
    summary:
      'Demo web interactiva impulsada por Jev (TypeSafe) que analiza mensajes de clientes y estima en tiempo real si el tono es enojado, frustrado, feliz o neutral.',
    livePath: 'detector-tono/',
    repoName: 'detector-tono',
    tags: ['NLP', 'TypeSafe', 'Demo en vivo', 'HTML'],
    x: 120,
    z: 66,
  },
];

export const PROJECTS: ProjectStop[] = RAW.map(({ livePath, liveUrl, repoName, ...rest }) => ({
  ...rest,
  liveUrl: liveUrl ?? GH_PAGES + (livePath ?? ''),
  repoUrl: GH_REPO + repoName,
  previewImg: './previews/' + rest.id + '.jpg',
}));

/** Featured showcase projects ordered intentionally for hero spotlight. */
const FEATURED_ORDER = ['llm-agent-3d', 'eventos-aventura', 'linea-tiempo-ia'];
export const FEATURED_PROJECTS: ProjectStop[] = FEATURED_ORDER.map((id) => PROJECTS.find((p) => p.id === id)).filter(
  (p): p is ProjectStop => Boolean(p),
);

export function getProject(id: string): ProjectStop | undefined {
  return PROJECTS.find((p) => p.id === id);
}

export function projectsOfBranch(branch: BranchId): ProjectStop[] {
  return PROJECTS.filter((p) => p.branch === branch);
}

export function countFor(filter: RouteFilter): number {
  return filter === 'all' ? PROJECTS.length : projectsOfBranch(filter).length;
}

/** Label used on filter buttons: "Todo el recorrido (13)", "Cátedras ITEC (5)"… */
export function filterLabel(filter: RouteFilter): string {
  return filter === 'all' ? 'Todo el recorrido' : BRANCHES[filter].shortLabel;
}
