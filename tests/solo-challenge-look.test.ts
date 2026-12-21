/** The solo challenge look: how the answer boxes are arranged, and that rooms keep their own components. */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { pickAnswersLayout, SOLO_ANSWERS_GRID } from '../src/components/challenge/soloUi.tsx';
import { IslamicRoomQuestion, isIslamicQuestion } from '../src/components/challenge/IslamicQuestion.tsx';
import { SkillsResultsPage } from '../src/pages/SkillsResultsPage.tsx';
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

  test('no "well done, next" card under the answers', () => {
    for (const f of ['soloUi', 'SoloCompleteChallenge', 'SoloSurahChallenge', 'SoloAudioChallenge', 'IslamicQuestion']) {
      assert.doesNotMatch(read(`src/components/challenge/${f}.tsx`), /SoloSolvedCard|فتح الله عليك/, f);
    }
  });

  test('rooms keep their components', () => {
    const page = read('src/pages/ChallengeGamePage.tsx');
    for (const [room, solo] of [['SurahChallengeUI', 'SoloSurahChallenge'], ['AudioChallengeUI', 'SoloAudioChallenge']]) {
      assert.ok(page.includes(`isMultiplayer ? ${room} : ${solo}`), room);
    }
    assert.match(page, /isMultiplayer\s*\? \(isIslamicQuestion\(currentChallenge\) \? IslamicRoomQuestion : CompleteChallengeUI\)\s*: SoloCompleteChallenge/);
  });

  test('room Islamic questions are told apart from verse questions', () => {
    assert.ok(isIslamicQuestion({ id: 990003, sourceKey: 'akida/tawhid/1#4' }));
    assert.ok(isIslamicQuestion({ id: 5, sourceKey: 'general/all/easy#12' }));
    assert.ok(!isIslamicQuestion({ id: 12, sourceKey: 'ayah:2:5' }));
    assert.ok(!isIslamicQuestion({ id: 12 }));
    assert.ok(!isIslamicQuestion(null));
  });

  test('Islamic question: only the verse uses the Quran font; the answer shows only when revealed', () => {
    const options = [{ text: 'توحيد الألوهية', isCorrect: true }, { text: 'توحيد الربوبية', isCorrect: false }];
    const html = (feedback: boolean) => renderToStaticMarkup(React.createElement(IslamicRoomQuestion, {
      verseText: 'قوله تعالى: ﴿إِيَّاكَ نَعْبُدُ﴾ يدل على', options, selectedOption: options[1], onOptionSelect: () => {}, onConfirm: () => {}, feedback, correctText: options[0].text,
    }));
    assert.match(html(false), /<span class="quran-text">﴿إِيَّاكَ نَعْبُدُ﴾<\/span>/);
    assert.equal(html(false).match(/quran-text/g)?.length, 1);
    assert.doesNotMatch(html(false), /data-answer="(right|wrong)"|data-solo-verdict/);
    assert.match(html(true), /data-answer="right"[\s\S]*data-answer="wrong"[\s\S]*data-solo-verdict="wrong"/);
  });

  test('audio results: points of every verse opened, and the red words in the review', () => {
    const verse = (text: string, opened: boolean, missed: number[]) => ({ text, surah: 'الفيل', number: 1, opened, missed });
    const html = renderToStaticMarkup(React.createElement(SkillsResultsPage, {
      sessionCorrect: 1, sessionScore: 0, sessionWrong: 1, skillsType: 'audio', totalPoints: 3, cups: 0, showMistakes: true,
      sessionMistakes: [
        { type: 'AUDIO', keyword: 'ألم', isFullyCorrect: true, pointsEarned: 2, totalPossible: 2, verses: [verse('فعل ربك', true, [1]), verse('فعل ربنا', true, [])] },
        { type: 'AUDIO', keyword: 'ألم', isFullyCorrect: false, pointsEarned: 1, totalPossible: 2, verses: [verse('قال ربك', true, []), verse('قال ربنا', false, [0])] },
      ],
      onBackToChallenges: () => {},
    }));
    assert.match(html, /\+3 نقاط/);
    assert.match(html, /سؤال أكملته[\s\S]*سؤال لم تكمله/);
    assert.equal(html.match(/text-\[#dc2626\]/g)?.length, 1, 'red only in a verse that was opened');
    assert.match(html, /لم تكملها:/);
  });
});
