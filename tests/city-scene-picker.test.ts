/** The screen that chooses between Madinat Matin and the Dome of the Rock scene. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CityScenePicker } from '../src/components/city/CityScenePicker.tsx';
import { CITY_SCENES, cityScene } from '../src/lib/cityScenes.ts';
// @ts-expect-error plain browser module, no types
import { sceneFor } from '../public/durub-al-fajr/js/scenes/settings.js';

const read = (file: string) => readFileSync(join(import.meta.dirname, '..', file), 'utf8');

/** Every host element of a tree of hook-free components. */
function hostElements(node: any): any[] {
  if (node == null || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap(hostElements);
  if (typeof node.type === 'function') return hostElements(node.type(node.props));
  return [node, ...hostElements(node.props?.children)];
}

describe('scene picker', () => {
  const picked: string[] = [];
  let left = 0;
  const tree = React.createElement(CityScenePicker, { onPick: (id) => picked.push(id), onBack: () => { left += 1; } });
  const html = renderToStaticMarkup(tree);

  it('offers both scenes by name and opens the one that is pressed', () => {
    const cards = hostElements(tree).filter((el) => el.props['data-city-scene']);
    assert.deepEqual(cards.map((el) => el.props['data-city-scene']), ['city', 'aqsa']);
    assert.ok(html.includes('مدينة متين') && html.includes('قبة الصخرة والمسجد الأقصى'));
    for (const card of cards) card.props.onClick();
    assert.deepEqual(picked, ['city', 'aqsa']);
  });

  it('each card shows a light picture of its own scene', () => {
    for (const { image } of CITY_SCENES) {
      assert.ok(html.includes(`src="${image}"`));
      assert.ok(statSync(join(import.meta.dirname, '..', 'public', image)).size < 120_000, image);
    }
  });

  it('goes back, and has no list of sources and no emoji', () => {
    hostElements(tree).find((el) => 'data-hub-back' in el.props).props.onClick();
    assert.equal(left, 1);
    assert.doesNotMatch(html, /OpenStreetMap|المصادر/);
    assert.doesNotMatch(html, /\p{Extended_Pictographic}(?<!©)/u);
  });

  it('OpenStreetMap is credited, with a link, where the scene drawn from it begins', () => {
    const { credit } = sceneFor('?scene=aqsa');
    assert.match(credit.words, /© OpenStreetMap/);
    assert.equal(credit.href, 'https://www.openstreetmap.org/copyright');
    assert.match(read('public/durub-al-fajr/CREDITS.md'), /OpenStreetMap contributors/);
  });

  it('Madinat Matin keeps its address; the new scene is named in its own', () => {
    assert.equal(cityScene('city').src, '/durub-al-fajr/Play.html');
    assert.equal(new URL(cityScene('aqsa').src, 'http://x').searchParams.get('scene'), 'aqsa');
    assert.equal(CITY_SCENES.length, 2);
  });
});
