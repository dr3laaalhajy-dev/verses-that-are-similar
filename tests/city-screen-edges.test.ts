/** The city fills an iPhone's screen under the notch, and its buttons stay clear of it. */
import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FREE_AREA, fillScreen, passEdges } from '../src/lib/screenEdges.ts';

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
