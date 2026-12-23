/** The city fills an iPhone's screen under the notch, and its buttons stay clear of it. */
import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BAND, CITY_BACK, FREE_AREA, darkEdges, fillScreen, passEdges } from '../src/lib/screenEdges.ts';

const read = (file: string) => readFileSync(join(import.meta.dirname, '..', file), 'utf8');

describe('the edges of the screen', () => {
  afterEach(() => { delete (globalThis as any).getComputedStyle; });

  it('asks for the whole screen while the city is open, and gives the page back as it was', () => {
    const before = /name="viewport" content="([^"]+)"/.exec(read('index.html'))![1];
    let content = before;
    const meta = { getAttribute: () => content, setAttribute: (_: string, value: string) => { content = value; } };
    const leave = fillScreen({ querySelector: () => meta } as any);
    assert.equal(content, `${before}, viewport-fit=cover`);
    leave();
    assert.equal(content, before);
    fillScreen({ querySelector: () => null } as any)();
  });

  it('the bars of the browser are dark while a scene is open, and the page gets its own colours back', () => {
    const element = () => {
      const [attributes, css]: any[] = [{}, {}];
      return {
        attributes, css,
        getAttribute: (k: string) => attributes[k] ?? null,
        setAttribute: (k: string, v: string) => { attributes[k] = v; },
        style: { getPropertyValue: (k: string) => css[k] ?? '', getPropertyPriority: () => '', setProperty: (k: string, v: string) => { css[k] = v; }, removeProperty: (k: string) => { delete css[k]; } },
      } as any;
    };
    const [html, body] = [element(), element()];
    body.css.background = 'white';
    const metas: any[] = [];
    const doc: any = {
      documentElement: html, body, querySelector: () => metas[0] ?? null,
      createElement: () => Object.assign(element(), { remove() { metas.pop(); } }), head: { appendChild: (m: any) => metas.push(m) },
    };
    const leave = darkEdges(doc);
    assert.deepEqual(metas[0].attributes, { name: 'theme-color', content: CITY_BACK });
    assert.deepEqual([html.css.background, body.css.background], [CITY_BACK, CITY_BACK]);
    leave();
    assert.deepEqual([metas.length, html.css.background, body.css.background], [0, undefined, 'white']);
  });

  it('the iPhone finds a dark box at the top for the bar of the clock, and no retired tag', () => {
    assert.ok(BAND.height > 10 && BAND.position === 'fixed' && BAND.top === 0 && BAND.background === CITY_BACK && BAND.pointerEvents === 'none');
    assert.doesNotMatch(read('index.html'), /<meta name="apple-mobile-web-app-status-bar-style"/);
    assert.match(read('src/pages/CityExplorePage.tsx'), /sideways && fromHomeScreen\(\) && <div[^>]*style=\{BAND\}/);
  });

  it('tells the city how wide the notch is on each side', () => {
    assert.equal(FREE_AREA.left, 'var(--edge-left, env(safe-area-inset-left, 0px))');
    (globalThis as any).getComputedStyle = () => ({ top: '0px', right: '59px', bottom: '21px', left: 'auto' });
    const set: Record<string, string> = {};
    passEdges({} as any, { documentElement: { style: { setProperty: (k: string, v: string) => { set[k] = v; } } } } as any);
    assert.deepEqual(set, { '--safe-top': '0px', '--safe-right': '59px', '--safe-bottom': '21px' });
    passEdges({} as any, null);
  });

  it('every edge in the city is read in one place, which the app can write', () => {
    const css = read('public/durub-al-fajr/css/style.css');
    assert.equal(css.match(/env\(safe-area/g)!.length, 4);
    assert.match(read('public/durub-al-fajr/Play.html'), /viewport-fit=cover/);
  });
});
