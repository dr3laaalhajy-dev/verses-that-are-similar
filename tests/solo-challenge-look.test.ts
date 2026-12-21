/** The solo challenge look: how the answer boxes are arranged, and that rooms keep their own components. */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { pickAnswersLayout, SOLO_ANSWERS_GRID } from '../src/components/challenge/soloUi.tsx';
import { SoloCompleteChallenge } from '../src/components/challenge/SoloCompleteChallenge.tsx';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

describe('solo challenge look', () => {
  test('landscape: one row when all fit, two per line when long, one per line when very long', () => {
    const roomFor = (n: number) => 800 / n;
    assert.equal(pickAnswersLayout(200, 4, roomFor), 'row');
    assert.equal(pickAnswersLayout(201, 4, roomFor), 'pairs');
    assert.equal(pickAnswersLayout(800, 4, roomFor), 'pairs');
    assert.equal(pickAnswersLayout(801, 4, roomFor), 'lines');
  });

  test('portrait: always one answer per line', () => {
    for (const cls of Object.values(SOLO_ANSWERS_GRID)) {
      assert.match(cls, /(^| )grid-cols-1( |$)/);
      assert.doesNotMatch(cls, /(^| )(sm|md|lg):grid-cols/);
    }
  });

  test('right and wrong answers are marked, in the Quran font, only after confirming', () => {
    const options = [{ text: 'يعلمون', isCorrect: true }, { text: 'يعقلون', isCorrect: false }];
    const html = (feedback: boolean) => renderToStaticMarkup(React.createElement(SoloCompleteChallenge, {
      verseText: 'آية', options, selectedOption: options[1], onOptionSelect: () => {}, onConfirm: () => {}, feedback, correctText: 'يعلمون',
    }));
    assert.doesNotMatch(html(false), /data-answer="(right|wrong)"|data-solo-verdict/);
    assert.match(html(true), /data-answer="right"[\s\S]*data-answer="wrong"[\s\S]*data-solo-verdict="wrong"/);
    assert.match(html(true), /data-answer-text="true" class="quran-text /);
  });

  test('rooms keep their components', () => {
    const page = read('src/pages/ChallengeGamePage.tsx');
    for (const [room, solo] of [['CompleteChallengeUI', 'SoloCompleteChallenge'], ['SurahChallengeUI', 'SoloSurahChallenge'], ['AudioChallengeUI', 'SoloAudioChallenge']]) {
      assert.ok(page.includes(`isMultiplayer ? ${room} : ${solo}`), room);
    }
  });
});
