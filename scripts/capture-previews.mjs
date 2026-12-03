import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT_DIR, 'public', 'previews');

const CHROME_PATH =
  process.env.CHROME_PATH ||
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const CDP_PORT = Number(process.env.CDP_PORT || 9222);

const PAGES = [
  {
    id: 'tec-2anio-itec',
    url: 'https://lucasjavierperez.github.io/Ciencia-de-Datos-e-Inteligencia-Artificial-ITEC/',
    delayMs: 2500,
  },
  {
    id: 'algebra-itec',
    url: 'https://lucasjavierperez.github.io/AlgebraITEC/',
    delayMs: 2500,
  },
  {
    id: 'cs-datos-2anio',
    url: 'https://lucasjavierperez.github.io/CsDeDatos2anio/',
    delayMs: 2500,
  },
  {
    id: 'estadistica-2anio',
    url: 'https://lucasjavierperez.github.io/Estadistica2anio/',
    delayMs: 2500,
  },
  {
    id: 'cuenca-datos',
    url: 'https://lucasjavierperez.github.io/CuencaDatos/',
    delayMs: 2500,
  },
  {
    id: 'pag-itec',
    url: 'https://pag-itec.l-perez.workers.dev/#mapa',
    delayMs: 5500,
    beforeShot: `(() => {
      const btn = [...document.querySelectorAll('button')].find((b) => /sin conexi/i.test(b.textContent || ''));
      if (btn) { btn.click(); return true; }
      return false;
    })()`,
  },
  {
    id: 'itec-bulles',
    url: 'https://itecbulles.l-perez.workers.dev/',
    delayMs: 5500,
  },
  {
    id: 'linea-tiempo-ia',
    url: 'https://lucasjavierperez.github.io/LineadeTiempoIA/',
    delayMs: 2500,
  },
  {
    id: 'llm-agent-3d',
    url: 'https://lucasjavierperez.github.io/LLmAgentArchitectureVisualizer/',
    delayMs: 5000,
  },
  {
    id: 'etl-colesterol',
    url: 'https://lucasjavierperez.github.io/etl-trabajo-final/',
    delayMs: 2500,
  },
  {
    id: 'metricas-testing',
    url: 'https://lucasjavierperez.github.io/EntregaValidacion/',
    delayMs: 2500,
  },
  {
    id: 'municipalidad-riv',
    url: 'https://lucasjavierperez.github.io/MunicipalidadRIV/',
    delayMs: 5000,
  },
  {
    id: 'oficios-barrio',
    url: 'https://lucasjavierperez.github.io/EFI-Oficios-del-Barrio/',
    delayMs: 5000,
  },
  {
    id: 'eventos-aventura',
    url: 'https://lucasjavierperez.github.io/EventosAventura/chacay33k/',
    delayMs: 5000,
  },
  {
    id: 'detector-tono',
    url: 'https://lucasjavierperez.github.io/detector-tono/',
    delayMs: 2500,
  },
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForTarget(port, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (res.ok) {
        const list = await res.json();
        const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
        if (page) return page;
      }
    } catch {
      // Chrome not listening yet
    }
    await sleep(200);
  }
  throw new Error(`Timed out waiting for Chrome DevTools on port ${port}`);
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();

    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', () => resolve());
      this.ws.addEventListener('error', (err) => reject(err));
    });

    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id) {
        const entry = this.pending.get(msg.id);
        if (entry) {
          this.pending.delete(msg.id);
          if (msg.error) {
            entry.reject(new Error(`${msg.error.message} (${msg.error.code})`));
          } else {
            entry.resolve(msg.result);
          }
        }
      } else if (msg.method) {
        const set = this.listeners.get(msg.method);
        if (set) {
          for (const cb of [...set]) cb(msg.params);
        }
      }
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  waitForEvent(method, timeoutMs = 25000) {
    return new Promise((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          cleanup();
          resolve(null);
        }
      }, timeoutMs);

      const handler = (params) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          cleanup();
          resolve(params);
        }
      };

      const cleanup = () => {
        const set = this.listeners.get(method);
        if (set) set.delete(handler);
      };

      let set = this.listeners.get(method);
      if (!set) {
        set = new Set();
        this.listeners.set(method, set);
      }
      set.add(handler);
    });
  }

  close() {
    for (const [, entry] of this.pending) {
      entry.reject(new Error('CDP connection closed'));
    }
    this.pending.clear();
    if (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING) {
      this.ws.close();
    }
  }
}

async function main() {
  const onlyArg = process.argv.find((a) => a.startsWith('--only='));
  const filterIds = onlyArg
    ? new Set(onlyArg.slice('--only='.length).split(',').map((s) => s.trim()).filter(Boolean))
    : null;

  const targets = filterIds ? PAGES.filter((p) => filterIds.has(p.id)) : PAGES;
  if (targets.length === 0) {
    throw new Error('No matching pages selected for capture.');
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'portfolio-chrome-'));

  const chrome = spawn(
    CHROME_PATH,
    [
      '--headless=new',
      `--remote-debugging-port=${CDP_PORT}`,
      '--window-size=1280,800',
      '--hide-scrollbars',
      '--disable-gpu-sandbox',
      '--enable-webgl',
      '--use-gl=angle',
      '--use-angle=metal',
      '--no-first-run',
      '--no-default-browser-check',
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );

  let chromeStderr = '';
  chrome.stderr.on('data', (chunk) => {
    chromeStderr += chunk.toString();
  });

  let cdp = null;
  try {
    const target = await waitForTarget(CDP_PORT, 15000);
    cdp = new CDPClient(target.webSocketDebuggerUrl);
    await cdp.ready;

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false,
    });

    for (const page of targets) {
      const outPath = path.join(OUT_DIR, `${page.id}.jpg`);
      process.stdout.write(`Capturing ${page.id} (${page.url})... `);

      const loadPromise = cdp.waitForEvent('Page.loadEventFired', 25000);
      await cdp.send('Page.navigate', { url: page.url });
      await loadPromise;

      // Best-effort wait for fonts and initial layout
      await Promise.race([
        cdp.send('Runtime.evaluate', {
          expression: 'document.fonts ? document.fonts.ready.then(() => true) : true',
          awaitPromise: true,
        }),
        sleep(2500),
      ]);

      await sleep(page.delayMs);

      if (page.beforeShot) {
        await cdp.send('Runtime.evaluate', { expression: page.beforeShot, returnByValue: true });
        await sleep(900);
      }

      const { data } = await cdp.send('Page.captureScreenshot', {
        format: 'jpeg',
        quality: 84,
      });

      fs.writeFileSync(outPath, Buffer.from(data, 'base64'));
      execFileSync('sips', ['-z', '600', '960', outPath], { stdio: 'ignore' });

      const bytes = fs.statSync(outPath).size;
      console.log(`saved (${(bytes / 1024).toFixed(1)} KB)`);
    }
  } catch (err) {
    console.error('\nCapture failed:', err);
    if (chromeStderr.trim()) {
      console.error('Chrome stderr:\n', chromeStderr.slice(-1500));
    }
    process.exitCode = 1;
  } finally {
    if (cdp) cdp.close();
    if (!chrome.killed) {
      chrome.kill('SIGTERM');
      await sleep(500);
      if (!chrome.killed) chrome.kill('SIGKILL');
    }
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

main();
