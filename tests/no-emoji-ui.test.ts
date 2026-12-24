/**
 * no-emoji-ui: the interface uses icons (lucide, SVG), never emoji.
 * Read: src, public, and the texts the server sends to the player (api/_lib).
 * Not read: src/data (questions, hadith, Quran). Plain signs such as ✓ ✕ ★ ✦ and © are not emoji.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const ROOT = new URL('../', import.meta.url);
const EMOJI = /(?![0-9#*©®™])\p{Emoji}|\uFE0F/u;
const TEXT_FILE = /\.(tsx?|jsx?|mjs|html|css|json|svg)$/;

/** Lines still to clean in files that had unsaved work when the rest was cleaned. Lower them, never raise them. */
const LEFT: Record<string, number> = {
  'src/contexts/AppContext.tsx': 9,
  'src/pages/MushafPage.tsx': 6,
};

const files = ['src', 'public', 'api/_lib'].flatMap((dir) =>
  (readdirSync(new URL(`${dir}/`, ROOT), { recursive: true }) as string[]).map((f) => `${dir}/${f}`))
  .filter((f) => TEXT_FILE.test(f) && !f.startsWith('src/data/'));

const emojiLines = (text: string) => text.split('\n').flatMap((line, i) => (EMOJI.test(line) ? [`${i + 1}: ${line.trim().slice(0, 80)}`] : []));

describe('no emoji in the interface', () => {
  test('the check sees emoji, and leaves plain signs, digits and Arabic alone', () => {
    for (const t of ['\u{1F389}', '\u23F3', '\u26A0\uFE0F', '\u2B50']) assert.match(t, EMOJI);
    for (const t of ['✓ ✕ ★ ✦ ☰', '© 2026 #1 *', 'متين ١٢٣']) assert.doesNotMatch(t, EMOJI);
  });
  test('src, public and api/_lib', () => {
    assert.ok(files.length > 200, 'the files are found');
    const found = files.flatMap((f) => {
      const lines = emojiLines(readFileSync(new URL(encodeURI(f), ROOT), 'utf8'));
      return lines.length > (LEFT[f] ?? 0) ? lines.map((l) => `${f}:${l}`) : [];
    });
    assert.deepEqual(found, []);
  });
});
