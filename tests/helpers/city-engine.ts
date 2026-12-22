/**
 * Loads the real 3D engine (public/durub-al-fajr/js) in Node, without a browser or WebGL: the last
 * line of game.js, which starts the page, is left out and its internals are exported instead.
 */
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ENGINE = join(import.meta.dirname, '..', '..', 'public', 'durub-al-fajr', 'js');

/** What the page's device checks read; change it between calls to act as another device. */
export const device = { touch: false, embedded: false, userAgent: 'desktop', dpr: 2, safe: false };

/** Any page element: every property exists and every call works. */
const anything = (): any =>
  new Proxy(function () {}, {
    get: (_t, key) => (key === Symbol.toPrimitive ? () => '' : key === 'hidden' ? true : anything()),
    set: () => true,
    apply: () => anything(),
  });

function installPage(search: string) {
  const page: Record<string, any> = {
    document: { createElement: anything, querySelector: anything, querySelectorAll: () => [], addEventListener() {} },
    localStorage: { getItem: () => null, setItem() {} },
    sessionStorage: { getItem: (k: string) => (k === 'durub_mobile_safe' && device.safe ? '1' : null), setItem() {}, removeItem() {} },
    location: { search, origin: '', href: 'http://localhost/' },
    MutationObserver: class { observe() {} },
    window: globalThis,
    self: globalThis,
    addEventListener() {},
    matchMedia: () => ({ matches: device.touch, addEventListener() {} }),
    innerWidth: 800,
    innerHeight: 400,
  };
  for (const [key, value] of Object.entries(page)) {
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { get userAgent() { return device.userAgent; }, get maxTouchPoints() { return device.touch ? 5 : 0; }, platform: '' },
  });
  Object.defineProperty(globalThis, 'top', { configurable: true, get: () => (device.embedded ? {} : globalThis) });
  Object.defineProperty(globalThis, 'devicePixelRatio', { configurable: true, get: () => device.dpr });
}

/** search: the page's address, such as '?scene=aqsa'. */
export async function loadCityEngine(search = ''): Promise<any> {
  installPage(search);
  const dir = mkdtempSync(join(tmpdir(), 'matin-city-'));
  try {
    cpSync(ENGINE, dir, { recursive: true });
    writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
    const source = readFileSync(join(dir, 'game.js'), 'utf8');
    const start = source.lastIndexOf('Ps().catch(');
    if (start < 0) throw new Error('The line that starts the page was not found in game.js');
    writeFileSync(
      join(dir, 'game.js'),
      `${source.slice(0, start)}export { vs as buildCity, m2 as Renderer, Oo as Builder, E as material, go as surfaceShader, ys as Player, ot as tree, Ze as door, Ss as Audio };`,
    );
    return await import(pathToFileURL(join(dir, 'game.js')).href);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
