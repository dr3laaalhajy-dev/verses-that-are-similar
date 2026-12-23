/**
 * The password of a private room is covered until its eye is pressed: typed when making or joining
 * a room, and shown in the waiting room.
 *   node --import tsx --test tests/room-password-cover.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RoomPasswordChip, RoomPasswordInput } from '../src/components/room/RoomPassword.tsx';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('in the waiting room: neither the password nor its length is on the page before the eye', () => {
  const chip = (password: string) => renderToStaticMarkup(React.createElement(RoomPasswordChip, { password, onCopy: () => {} }));
  assert.ok(!chip('sirr-1234').includes('sirr-1234'));
  assert.equal(chip('a'), chip('a-much-longer-password'));
  assert.match(chip('a'), /data-room-password-eye/);
  const page = read('src/pages/GroupWaitingPage.tsx');
  assert.match(page, /<RoomPasswordChip/);
  assert.doesNotMatch(page, />\{room\.password\}</);
});

test('joining and making a room: covered with an eye', () => {
  const input = renderToStaticMarkup(React.createElement(RoomPasswordInput, { value: 'x', onChange: () => {} }));
  assert.match(input, /type="password"/);
  assert.match(input, /data-room-password-eye/);
  assert.match(read('src/components/common/GlobalOverlays.tsx'), /<RoomPasswordInput/);
  assert.match(read('src/pages/GroupCreatePage.tsx'), /const \[showPasswordText, setShowPasswordText\] = useState\(false\);/);
});
