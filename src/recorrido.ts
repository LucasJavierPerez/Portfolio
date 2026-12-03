import './styles/main.css';
import Lenis from 'lenis';
import { BRANCH_ORDER, getProject, type BranchId } from './data/projects';
import { JourneyController } from './journey/controller';
import { PreviewPanel } from './ui/previewPanel';

function parseHash(): { stop?: string; branch?: BranchId } {
  const raw = window.location.hash.replace(/^#/, '');
  if (!raw) return {};
  const params = new URLSearchParams(raw);
  const stop = params.get('stop') ?? undefined;
  const branchParam = params.get('branch');
  const branch =
    branchParam && (BRANCH_ORDER as string[]).includes(branchParam) ? (branchParam as BranchId) : undefined;
  return { stop, branch };
}

function boot(): void {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const lenis = reducedMotion ? null : new Lenis({ lerp: 0.1, smoothWheel: true, autoRaf: true });

  const section = document.querySelector<HTMLElement>('#recorrido');
  if (!section) throw new Error('Missing #recorrido section');

  let journey: JourneyController | null = null;

  const panel = new PreviewPanel({
    onOpen: () => lenis?.stop(),
    onClose: () => {
      if (!journey?.isFree()) lenis?.start();
    },
    onLiveChange: (live) => journey?.setPaused(live),
    onNavigate: (id: string) => {
      journey?.goToStop(id);
    },
  });

  journey = new JourneyController({
    section,
    lenis,
    reducedMotion,
    onOpenStop: (id) => panel.open(id, { source: 'map', mode: 'capture' }),
    onListRequest: () => {
      window.location.href = './index.html#atlas';
    },
  });

  if (!journey.init()) return;

  const { stop, branch } = parseHash();
  if (stop && getProject(stop)) {
    journey.goToStop(stop, true);
  } else if (branch) {
    journey.setFilter(branch, { anchor: 'start' });
  }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
