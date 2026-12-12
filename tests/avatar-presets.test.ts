/**
 * Preset profile pictures (the owner's designs): the allowed list (api/_lib/avatars.ts) and the
 * WebP files in public/avatars.
 *   node --import tsx --experimental-test-module-mocks --test tests/avatar-presets.test.ts
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { AVATAR_COUNT, AVATAR_IDS, avatarSrc, isValidAvatarId } from '../api/_lib/avatars.ts';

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
    for (const bad of ['avatar-00', 'avatar-25', 'avatar-1', 'AVATAR-01', ' avatar-01', '../avatar-01', 'avatar-01.svg', 'avatar-01.webp', '', null, undefined, 1, {}, ['avatar-01']]) {
      assert.equal(isValidAvatarId(bad), false, String(bad));
    }
  });
  test('avatarSrc: the file path for a listed id, else null', () => {
    assert.equal(avatarSrc('avatar-07'), '/avatars/avatar-07.webp');
    assert.equal(avatarSrc('javascript:alert(1)'), null);
    assert.equal(avatarSrc(null), null);
  });
});

/** Width and height of a WebP file (VP8X, VP8 or VP8L), or null if it is not WebP. */
function webpSize(b: Buffer): { w: number; h: number } | null {
  if (b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WEBP') return null;
  const kind = b.toString('ascii', 12, 16);
  if (kind === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
  if (kind === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
  if (kind === 'VP8L') { const v = b.readUInt32LE(21); return { w: 1 + (v & 0x3fff), h: 1 + ((v >> 14) & 0x3fff) }; }
  return null;
}

describe('files', () => {
  test('exactly one WebP per id, nothing else in public/avatars (no old SVGs)', () => {
    assert.deepEqual(readdirSync(DIR).sort(), AVATAR_IDS.map((id) => `${id}.webp`));
  });
  test('each picture is a 256x256 WebP under 30 KB', () => {
    for (const id of AVATAR_IDS) {
      const p = join(DIR, `${id}.webp`);
      const size = statSync(p).size;
      assert.ok(size < 30 * 1024, `${id} is ${size} bytes`);
      assert.deepEqual(webpSize(readFileSync(p)), { w: 256, h: 256 }, id);
    }
  });
  test('no two pictures are the same', () => {
    const files = AVATAR_IDS.map((id) => readFileSync(join(DIR, `${id}.webp`)).toString('base64'));
    assert.equal(new Set(files).size, AVATAR_IDS.length);
  });
  test('the list matches the files: AVATAR_COUNT is the real number of pictures', () => {
    assert.equal(AVATAR_COUNT, readdirSync(DIR).filter((f) => f.endsWith('.webp')).length);
  });
});

describe('PlayerAvatar (one component everywhere a player is shown)', () => {
  test('picture for a listed id, first letter otherwise, no emoji', async () => {
    const React = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { PlayerAvatar } = await import('../src/components/common/PlayerAvatar.tsx');
    const html = (p: any) => renderToStaticMarkup(React.createElement(PlayerAvatar, p));
    assert.match(html({ avatarId: 'avatar-03', name: 'Ali' }), /<img[^>]+src="\/avatars\/avatar-03\.webp"/);
    assert.equal(html({ avatarId: null, name: 'ali' }), '<span class="">A</span>');
    assert.equal(html({ avatarId: 'avatar-99', name: 'عمر' }), '<span class="">ع</span>');
    assert.equal(html({ avatarId: 'javascript:x', name: '' }), '<span class="">ل</span>');
    assert.equal(html({ name: '  ', fallback: 'ع' }), '<span class="">ع</span>');
  });

  test('player screens no longer draw the letter themselves', () => {
    const files = [
      'src/components/Settings/SettingsView.tsx',
      'src/components/layout/MainLayout.tsx',
      'src/components/profile/PublicProfileModal.tsx',
      'src/components/friends/FriendsModal.tsx',
      'src/components/room/RoomGameChrome.tsx',
      'src/pages/LeaderboardPage.tsx',
      'src/pages/GroupWaitingPage.tsx',
      'src/pages/GroupGameResultsPage.tsx',
    ];
    for (const f of files) {
      const src = readFileSync(join(import.meta.dirname, '..', f), 'utf8');
      assert.doesNotMatch(src, /\.name[^\n]{0,20}\.charAt\(0\)|playerName[^\n]{0,20}\.charAt\(0\)/, f);
      assert.match(src, /<PlayerAvatar\b/, f);
    }
  });
});
