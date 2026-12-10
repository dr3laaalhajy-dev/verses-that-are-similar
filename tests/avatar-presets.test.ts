/**
 * Preset profile pictures: the allowed list (api/_lib/avatars.ts) and the files in public/avatars.
 *   node --import tsx --experimental-test-module-mocks --test tests/avatar-presets.test.ts
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { AVATAR_IDS, avatarSrc, isValidAvatarId } from '../api/_lib/avatars.ts';

const DIR = join(import.meta.dirname, '..', 'public', 'avatars');

describe('allowed list', () => {
  test('24 fixed ids avatar-01 ... avatar-24', () => {
    assert.equal(AVATAR_IDS.length, 24);
    assert.equal(AVATAR_IDS[0], 'avatar-01');
    assert.equal(AVATAR_IDS[23], 'avatar-24');
    assert.equal(new Set(AVATAR_IDS).size, 24);
  });
  test('only listed ids are valid; anything else is refused', () => {
    for (const id of AVATAR_IDS) assert.equal(isValidAvatarId(id), true);
    for (const bad of ['avatar-00', 'avatar-25', 'avatar-1', 'AVATAR-01', ' avatar-01', '../avatar-01', 'avatar-01.svg', '', null, undefined, 1, {}, ['avatar-01']]) {
      assert.equal(isValidAvatarId(bad), false, String(bad));
    }
  });
  test('avatarSrc: the file path for a listed id, else null', () => {
    assert.equal(avatarSrc('avatar-07'), '/avatars/avatar-07.svg');
    assert.equal(avatarSrc('javascript:alert(1)'), null);
    assert.equal(avatarSrc(null), null);
  });
});

describe('files', () => {
  test('exactly one SVG per id, nothing else in public/avatars', () => {
    assert.deepEqual(readdirSync(DIR).sort(), AVATAR_IDS.map((id) => `${id}.svg`));
  });
  test('small, self-contained SVG: no script, no external image or link, no text, no emoji', () => {
    for (const id of AVATAR_IDS) {
      const p = join(DIR, `${id}.svg`);
      const svg = readFileSync(p, 'utf8');
      assert.ok(statSync(p).size < 4096, `${id} is ${statSync(p).size} bytes`);
      assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 96 96">/);
      assert.doesNotMatch(svg, /<script|<image|<text|<foreignObject|href=|on\w+=/i, id);
      assert.doesNotMatch(svg, /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/u, id);
    }
  });
  test('no two pictures are the same', () => {
    const texts = AVATAR_IDS.map((id) => readFileSync(join(DIR, `${id}.svg`), 'utf8'));
    assert.equal(new Set(texts).size, 24);
  });
});
