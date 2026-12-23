/** The city opens sideways by itself: Android turns the screen, an iPhone gets the city laid on its side. */
import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TurnPhone } from '../src/components/city/TurnPhone.tsx';
import { askLandscape, boxStyle, isIPhone, keepFullScreen, turnQueries, turnQuery, useAskToTurn } from '../src/lib/sideways.ts';

describe('the city sideways', () => {
  const saved = ['window', 'document', 'screen', 'navigator'].map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)] as const);
  afterEach(() => saved.forEach(([k, d]) => (d ? Object.defineProperty(globalThis, k, d) : delete (globalThis as any)[k])));
  const page = (parts: Record<string, any>) =>
    Object.entries(parts).forEach(([k, value]) => Object.defineProperty(globalThis, k, { value, configurable: true, writable: true }));

  it('on an upright screen its left side is the top of the phone, where the notch is', () => {
    const box = boxStyle(true) as any;
    assert.equal(box.transform, 'rotate(90deg)');
    assert.deepEqual([box.width, box.height, box.left], ['100dvh', '100dvw', '100dvw']);
    assert.match(box['--edge-left'], /inset-top/);
    assert.match(box['--edge-top'], /inset-right/);
    assert.match(box['--edge-right'], /inset-bottom/);
    const flat = boxStyle(false) as any;
    assert.equal(flat.transform, undefined);
    assert.match(flat['--edge-left'], /inset-left/);
  });

  it('size queries are turned, nested ones too, and put back', () => {
    assert.equal(turnQuery('(min-width: 640px) and (max-height: 599px)'), '(min-height: 640px) and (max-width: 599px)');
    assert.equal(turnQuery('(width >= 40rem)'), '(height >= 40rem)');
    assert.equal(turnQuery('(prefers-color-scheme: dark)'), '(prefers-color-scheme: dark)');
    const inner = { media: { mediaText: '(min-height: 600px)' }, cssRules: [] };
    const outer = { media: { mediaText: '(width >= 40rem)' }, cssRules: [inner] };
    const back = turnQueries({ styleSheets: [{ get cssRules() { throw new Error('other site'); } }, { cssRules: [{ cssRules: [outer] }] }] } as any);
    assert.deepEqual([outer.media.mediaText, inner.media.mediaText], ['(height >= 40rem)', '(min-width: 600px)']);
    back();
    assert.deepEqual([outer.media.mediaText, inner.media.mediaText], ['(width >= 40rem)', '(min-height: 600px)']);
  });

  it('asks a phone for the full screen then the turn; a refusal or an iPhone breaks nothing', async () => {
    const asked: string[] = [];
    const phone = { window: { matchMedia: () => ({ matches: true }) }, navigator: { userAgent: 'Android' } };
    page({ ...phone, document: { documentElement: { requestFullscreen: async () => { asked.push('full'); } } }, screen: { orientation: { lock: async (o: string) => { asked.push(o); throw new Error('no'); } } } });
    askLandscape();
    await new Promise((r) => setTimeout(r));
    assert.deepEqual(asked, ['full', 'landscape']);
    page({ ...phone, document: { documentElement: {} }, screen: {} });
    askLandscape();
    page({ window: { matchMedia: () => ({ matches: false }) }, navigator: { userAgent: 'Macintosh' }, document: { documentElement: { requestFullscreen: () => assert.fail('a computer is left alone') } }, screen: {} });
    askLandscape();
  });

  it('an iPhone held upright is asked to turn, with a way to go on; other phones and a turned one are not', () => {
    const Ask = (p: { sideways: boolean; open: boolean }) => createElement('i', null, String(useAskToTurn(p.sideways, p.open)[0]));
    const asked = (sideways: boolean, open = true) => renderToStaticMarkup(createElement(Ask, { sideways, open })) === '<i>true</i>';
    page({ navigator: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)' } });
    assert.deepEqual([isIPhone(), asked(true), asked(false), asked(true, false)], [true, true, false, false]);
    page({ navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 15)' } });
    assert.equal(asked(true), false);
    const html = renderToStaticMarkup(createElement(TurnPhone, { onSkip() {} }));
    assert.match(html, /لُفّ هاتفك/);
    assert.match(html, /<button[^>]*>المتابعة بدون لفّ<\/button>/);
  });

  it('the city does not take the full screen from under the halaqah', () => {
    const doc: any = { documentElement: { requestFullscreen() {}, webkitRequestFullscreen() {} } };
    keepFullScreen(doc);
    assert.ok(!doc.documentElement.requestFullscreen && !doc.documentElement.webkitRequestFullscreen);
    keepFullScreen(null);
  });
});
