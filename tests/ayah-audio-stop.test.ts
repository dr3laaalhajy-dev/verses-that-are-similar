/**
 * The recitation of the ayah window stops with the window: closed, another ayah, another reciter,
 * or the Mushaf left. (No DOM library here, so the window itself is checked by its source.)
 *   node --import tsx --test tests/ayah-audio-stop.test.ts
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { stopAyahAudio } from '../src/lib/ayahAudio.ts';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

describe('stopAyahAudio', () => {
  it('stops the sound, empties the source and takes the listeners off first', () => {
    const calls: string[] = [];
    const audio: any = {
      onended: () => {}, ontimeupdate: () => {}, onerror: () => {},
      pause() { calls.push('pause'); },
      removeAttribute(name: string) { calls.push(`remove ${name}`); assert.equal(this.onerror, null); },
      load() { calls.push('load'); },
    };
    stopAyahAudio(audio);
    assert.deepEqual(calls, ['pause', 'remove src', 'load']);
    assert.deepEqual([audio.onended, audio.ontimeupdate, audio.onerror], [null, null, null]);
  });
  it('nothing was played: nothing to do', () => {
    assert.doesNotThrow(() => stopAyahAudio(null));
  });
});

describe('where it is called', () => {
  const sheet = read('../src/components/AyahActionSheet.tsx');
  it('in the cleanup of the ayah and reciter effect: runs on every change and when the window closes', () => {
    assert.match(sheet, /return \(\) => \{\s*stopAyahAudio\(audioRef\.current\);\s*audioRef\.current = null;\s*\};\s*\}, \[surah, ayah, selectedReciter\]\);/);
  });
  it('a sound that was still loading when it was stopped changes nothing afterwards', () => {
    assert.equal(sheet.match(/if \(audioRef\.current !== audio\) return;/g)?.length, 2);
  });
  it('leaving the Mushaf closes the window', () => {
    assert.match(read('../src/contexts/AppContext.tsx'), /view !== 'mushaf' && prevViewForMushafRef\.current === 'mushaf'\) \{\s*setSelectedAyah\(null\);/);
  });
});
