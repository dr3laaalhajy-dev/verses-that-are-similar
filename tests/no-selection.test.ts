/** On phones a long press does not mark the page; what is meant to be copied still can be. */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

describe('a long press on a phone', () => {
  test('marks nothing, except in fields; with a mouse nothing changes', () => {
    const css = read('src/index.css');
    const block = css.slice(css.indexOf('@media (pointer: coarse) {\n    body {'), css.indexOf("html[data-font-size='small']"));
    assert.match(block, /body \{\s*-webkit-user-select: none;\s*user-select: none;\s*-webkit-touch-callout: none;/);
    assert.match(block, /input, textarea, \[contenteditable='true'\] \{\s*-webkit-user-select: text;/);
    assert.match(block, /img \{\s*-webkit-touch-callout: default;/);
  });

  test('the hadith and the book, which have no button to copy, can be marked', () => {
    const overlays = read('src/components/common/GlobalOverlays.tsx');
    assert.match(overlays.slice(overlays.indexOf('Selected Hadith Modal')), /select-text/);
    assert.match(read('src/components/BookReader.tsx'), /select-text/);
  });
});
