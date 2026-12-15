import { describe, expect, it } from 'vitest';
import { BRANCH_ORDER, FEATURED_PROJECTS, PROJECTS } from '../src/data/projects';
import { DESKTOP_ITEMS, ICONS, INK, SHORT_LABELS, UI_ICON_IDS, getIcon } from '../src/desktop/icons';
import {
  BAYER4,
  SKY_LABELS,
  SKY_ORDER,
  bayerThreshold,
  isSkyTheme,
  loadSky,
  nextSky,
  saveSky,
  type SkyTheme,
} from '../src/desktop/wallpaper';
import { LiveGate } from '../src/desktop/windows';

describe('pixel-art icons', () => {
  it('has a custom icon for recorrido-3d and all 13 projects', () => {
    expect(PROJECTS).toHaveLength(13);
    for (const id of ['recorrido-3d', ...PROJECTS.map((p) => p.id)]) {
      expect(ICONS[id], `icon for ${id}`).toBeTypeOf('string');
      expect(ICONS[id].length).toBeGreaterThan(400);
    }
  });

  it('has the small UI icons', () => {
    expect([...UI_ICON_IDS].sort()).toEqual(['github', 'globe', 'library', 'map', 'star', 'welcome']);
    for (const id of UI_ICON_IDS) expect(ICONS[id], id).toBeTypeOf('string');
  });

  it('emits crisp 32×32 SVGs with ink outlines', () => {
    for (const [id, svg] of Object.entries(ICONS)) {
      expect(svg, id).toContain('viewBox="0 0 32 32"');
      expect(svg, id).toContain('shape-rendering="crispEdges"');
      expect(svg, id).toContain(`fill="${INK}"`);
    }
  });

  it('gives every icon a distinct drawing', () => {
    const all = Object.values(ICONS);
    expect(new Set(all).size).toBe(all.length);
  });

  it('falls back to the welcome icon for unknown ids', () => {
    expect(getIcon('nope')).toBe(ICONS.welcome);
  });
});

describe('desktop items', () => {
  it('lists Recorrido 3D plus all 13 projects exactly once', () => {
    expect(DESKTOP_ITEMS).toHaveLength(14);
    const ids = DESKTOP_ITEMS.map((i) => i.id);
    expect(new Set(ids).size).toBe(14);
    for (const p of PROJECTS) expect(ids).toContain(p.id);
    expect(ids).toContain('recorrido-3d');
  });

  it('puts Recorrido 3D first, then the 3 featured projects in their showcase order', () => {
    expect(DESKTOP_ITEMS[0].id).toBe('recorrido-3d');
    expect(DESKTOP_ITEMS.slice(1, 4).map((i) => i.id)).toEqual(FEATURED_PROJECTS.map((p) => p.id));
    expect(DESKTOP_ITEMS.slice(1, 4).every((i) => i.featured)).toBe(true);
  });

  it('flags only the featured projects', () => {
    const flagged = DESKTOP_ITEMS.filter((i) => i.featured).map((i) => i.id);
    expect(flagged.sort()).toEqual(FEATURED_PROJECTS.map((p) => p.id).sort());
  });

  it('groups the remaining 10 projects by branch in journey order', () => {
    const rest = DESKTOP_ITEMS.slice(4);
    expect(rest).toHaveLength(10);
    const branchIdx = rest.map((i) => BRANCH_ORDER.indexOf(i.branch!));
    expect([...branchIdx].sort((a, b) => a - b)).toEqual(branchIdx);
  });

  it('has a short label and a window id for every item', () => {
    for (const it of DESKTOP_ITEMS) {
      expect(SHORT_LABELS[it.id]).toBeTruthy();
      expect(it.winId).toBe(it.kind === 'recorrido' ? 'recorrido-3d' : `project:${it.id}`);
    }
  });
});

describe('sky themes', () => {
  it('cycles day → sunset → night → day', () => {
    expect(SKY_ORDER).toEqual(['day', 'sunset', 'night']);
    expect(nextSky('day')).toBe('sunset');
    expect(nextSky('sunset')).toBe('night');
    expect(nextSky('night')).toBe('day');
  });

  it('labels the skies in Spanish', () => {
    expect(SKY_LABELS).toEqual({ day: 'Día', sunset: 'Tarde', night: 'Noche' });
  });

  it('validates and persists the chosen sky safely', () => {
    expect(isSkyTheme('sunset')).toBe(true);
    expect(isSkyTheme('dawn')).toBe(false);
    const mem = new Map<string, string>();
    const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    expect(loadSky(store)).toBe('day');
    saveSky('night', store);
    expect(loadSky(store)).toBe('night');
    mem.set([...mem.keys()][0], 'garbage');
    expect(loadSky(store)).toBe('day');
    const broken = {
      getItem: (): string => {
        throw new Error('blocked');
      },
      setItem: (): void => {
        throw new Error('blocked');
      },
    };
    expect(loadSky(broken)).toBe('day');
    expect(() => saveSky('sunset' as SkyTheme, broken)).not.toThrow();
  });
});

describe('Bayer 4×4 dithering', () => {
  it('is a complete 0‥15 ordered matrix with thresholds inside (0,1)', () => {
    const flat = BAYER4.flat();
    expect([...flat].sort((a, b) => a - b)).toEqual(Array.from({ length: 16 }, (_, i) => i));
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++) {
        const t = bayerThreshold(x, y);
        expect(t).toBeGreaterThan(0);
        expect(t).toBeLessThan(1);
      }
  });
});

describe('single live iframe gate', () => {
  it('stops the previous live window when another claims live mode', () => {
    const gate = new LiveGate();
    const stopped: string[] = [];
    gate.claim('a', () => stopped.push('a'));
    gate.claim('b', () => stopped.push('b'));
    expect(stopped).toEqual(['a']);
    expect(gate.owner()).toBe('b');
    gate.claim('b', () => stopped.push('b-again'));
    expect(stopped).toEqual(['a']);
    gate.release('a');
    expect(gate.owner()).toBe('b');
    gate.release('b');
    expect(gate.owner()).toBeNull();
  });
});
