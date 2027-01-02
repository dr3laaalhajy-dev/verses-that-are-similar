import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Clock, Trophy } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { HalaqahFrame, PRIMARY, SOFT } from './HalaqahFrame';
import { OptionList, QuestionLayout, SurahAnswers, withSurah } from './HalaqahQuestion';
import type { SurahFeedbackData } from './SurahChallengeUI';
import { MAX_SURAH_ANSWERS, parseSurahAnswers } from '../../services/halaqahQuestions';
import { superNormalizeArabic } from '../../utils/challengeHelpers';
import { normalizeSurahName } from '../../utils/arabic';
import { sheikhVoice } from '../../services/sheikhVoice';
import { learningStore, resultOf } from '../../lib/learning';

export interface HalaqahChallengeResult {
  completed: boolean;
  challengeId: string;
  score: number;
  total: number;
}

export interface HalaqahChallengeModalProps {
  challengeId: string;
  title?: string;
  onClose: (result: HalaqahChallengeResult) => void;
  questions: any[];
  headerAction?: React.ReactNode;
}

/** مدة السؤال بالثواني — غيّرها من هنا فقط. */
export const QUESTION_SECONDS = {
  /** إكمال الآية */
  complete: 20,
  /** أسماء السور (فيها كتابة) */
  surah: 30,
};

const emptyInputs = (question: any): string[] =>
  Array(Math.min(MAX_SURAH_ANSWERS, parseSurahAnswers(question).length)).fill('');

export const HalaqahChallengeModal: React.FC<HalaqahChallengeModalProps> = ({
  challengeId,
  title,
  onClose,
  questions,
  headerAction,
}) => {
  const app = useApp();
  const isSurahMode = challengeId === 'surah';

  const [qIndex, setQIndex] = useState(0);
  const [score, setScore] = useState(0);
  const [sessionDone, setSessionDone] = useState(false);

  // Completing the ayah
  const [selectedOption, setSelectedOption] = useState<any>(null);
  // Naming the surahs
  const [surahInputs, setSurahInputs] = useState<string[]>(() => emptyInputs(questions[0]));
  const [surahFeedbackData, setSurahFeedbackData] = useState<SurahFeedbackData | null>(null);
  // Shared feedback
  const [feedback, setFeedback] = useState(false);
  // null until the clock starts: after the sheikh reads the question, or at the player's first move
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [clockOn, setClockOn] = useState(false);
  const limit = isSurahMode ? QUESTION_SECONDS.surah : QUESTION_SECONDS.complete;
  const currentQuestion = questions[qIndex] || null;
  const verseText = useMemo(() => {
    if (!currentQuestion) return '';
    return currentQuestion.verseText || currentQuestion.keyword || currentQuestion.text || '';
  }, [currentQuestion]);

  const questionReady = !sessionDone && Boolean(currentQuestion);

  useEffect(() => {
    setClockOn(false);
    setSecondsLeft(null);
    if (!questionReady) return;
    let current = true;
    const clip = !isSurahMode
      ? 'q_choose_completion'
      : parseSurahAnswers(currentQuestion).length > 1
        ? 'q_surah_names'
        : 'q_surah_name';
    void sheikhVoice.play(sheikhVoice.questionClips(qIndex, clip)).then((finished) => {
      if (finished && current) setClockOn(true);
    });
    return () => {
      current = false;
    };
  }, [questionReady, currentQuestion, qIndex, isSurahMode]);

  useEffect(() => {
    if (questionReady) void sheikhVoice.preloadNumbers(questions.length);
  }, [questionReady, questions.length]);

  const ticking = clockOn && questionReady && !feedback;
  const handleTimeUpRef = useRef<() => void>(() => {});
  useEffect(() => {
    if (!ticking) return;
    const endsAt = Date.now() + limit * 1000;
    const tick = () => {
      const left = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
      setSecondsLeft(left);
      if (left === 0) {
        clearInterval(timer);
        handleTimeUpRef.current();
      }
    };
    const timer = setInterval(tick, 250);
    tick();
    return () => clearInterval(timer);
  }, [ticking, limit, currentQuestion]);

  useEffect(() => {
    if (sessionDone) void sheikhVoice.play([sheikhVoice.pick('end')]);
  }, [sessionDone]);

  const speakResult = (ok: boolean) => {
    void sheikhVoice.play(
      ok ? [sheikhVoice.pick('correct')] : [sheikhVoice.pick('wrong'), 'wrong_answer_shown']
    );
  };

  handleTimeUpRef.current = () => {
    if (!currentQuestion || feedback) return;
    if (isSurahMode) {
      setSurahFeedbackData({
        isFullyCorrect: false,
        correctSurahs: parseSurahAnswers(currentQuestion),
        outOfRangeAnswers: currentQuestion.outOfRangeAnswers || [],
      });
    } else {
      // An option that was never confirmed does not count as an answer.
      setSelectedOption(null);
    }
    setFeedback(true);
    void sheikhVoice.play(['timeup', 'wrong_answer_shown']);
  };

  const resetQuestionState = (nextQ: any) => {
    setFeedback(false);
    setSelectedOption(null);
    setSurahFeedbackData(null);
    setSurahInputs(emptyInputs(nextQ));
  };

  const correctText = currentQuestion?.correctText || currentQuestion?.options?.find((o: any) => o.isCorrect)?.text || '';
  const isRight = (option: any) =>
    Boolean(option.isCorrect || (correctText && superNormalizeArabic(option.text) === superNormalizeArabic(correctText)));

  const handleConfirmComplete = () => {
    if (!currentQuestion || !selectedOption || feedback) return;
    const ok = isRight(selectedOption);
    learningStore.answered(resultOf({ challenge: currentQuestion, userAnswer: selectedOption.text, isFullyCorrect: ok }));
    setFeedback(true);
    speakResult(ok);
    if (ok) {
      setScore((prev) => prev + 1);
      app?.addPoint?.({ challengeId: Number(currentQuestion.id) || undefined, points: 1 });
    }
  };

  const handleSubmitSurah = () => {
    if (!currentQuestion || feedback) return;
    const expected = parseSurahAnswers(currentQuestion);
    const expectedNorm = expected.map((s) => normalizeSurahName(s));
    const userNorms = surahInputs.map((v) => normalizeSurahName(v)).filter(Boolean);
    const matched = new Set(userNorms.filter((u) => expectedNorm.includes(u)));
    const ok = matched.size >= expectedNorm.length && userNorms.length > 0;
    learningStore.answered(resultOf({ correctSurahsList: expected, userInputs: surahInputs, isFullyCorrect: ok }));

    setSurahFeedbackData({
      isFullyCorrect: ok,
      correctSurahs: expected,
      outOfRangeAnswers: currentQuestion.outOfRangeAnswers || [],
    });
    setFeedback(true);
    speakResult(ok);
    if (ok) {
      setScore((prev) => prev + 1);
      app?.addPoint?.({ challengeId: Number(currentQuestion.id) || undefined, points: 1 });
    }
  };

  const handleNext = () => {
    if (qIndex + 1 < questions.length) {
      const nextIdx = qIndex + 1;
      setQIndex(nextIdx);
      resetQuestionState(questions[nextIdx]);
    } else {
      setSessionDone(true);
    }
  };

  const handleFinishAndExit = () => {
    onClose({
      completed: true,
      challengeId,
      score,
      total: questions.length,
    });
  };

  const heading = title || (isSurahMode ? 'تحدي: المتشابهات' : 'تحدي: أكمل الآية');
  const pill = 'h-[34px] px-3 rounded-[10px] text-[13px] font-bold tabular-nums flex items-center gap-1.5 whitespace-nowrap';
  const hurry = secondsLeft !== null && secondsLeft <= 10 && !feedback;
  const correct = !feedback
    ? null
    : isSurahMode
      ? Boolean(surahFeedbackData?.isFullyCorrect)
      : Boolean(selectedOption && isRight(selectedOption));
  const place = currentQuestion?.verses?.[0];

  return (
    <HalaqahFrame
      testId="halaqah-challenge-modal"
      title={heading}
      icon={<BookOpen className="w-[18px] h-[18px]" />}
      onClose={handleFinishAndExit}
      actions={
        <>
          {questionReady && (
            <span
              role="timer"
              aria-label="الوقت المتبقي"
              className={`${pill} ${hurry ? 'bg-[#fee2e2] text-[#b91c1c]' : 'bg-[#f5f5f4] dark:bg-obsidian-800 text-[#57534e] dark:text-zinc-300'}`}
            >
              <Clock className="w-4 h-4" />
              {secondsLeft ?? limit}
            </span>
          )}
          <span className={`${pill} bg-[#fef3c7] text-[#92400e]`}>{score} نقطة</span>
          {headerAction}
        </>
      }
    >
      {sessionDone ? (
        <div className="flex-1 min-h-0 overflow-y-auto flex flex-col items-center justify-center gap-3 p-6 text-center">
          <span className="w-16 h-16 rounded-[20px] bg-[#fef3c7] text-[#92400e] flex items-center justify-center shrink-0">
            <Trophy className="w-8 h-8" />
          </span>
          <h4 className="text-xl font-bold">فتح الله عليك</h4>
          <p className={`text-[15px] ${SOFT}`}>أتممت تحدي الحلقة، ونتيجتك</p>
          <div className="text-3xl font-bold text-[#065f46] dark:text-emerald-400 tabular-nums">
            {score} من {questions.length}
          </div>
          <div className="w-full max-w-xs mt-2">
            <button type="button" onClick={handleFinishAndExit} className={PRIMARY}>السلام والعودة إلى المسجد</button>
          </div>
        </div>
      ) : currentQuestion ? (
        <>
          <div
            role="progressbar"
            aria-label="تقدّم الأسئلة"
            aria-valuemin={1}
            aria-valuemax={questions.length}
            aria-valuenow={qIndex + 1}
            className="shrink-0 h-1 bg-[#efeae0] dark:bg-obsidian-700"
          >
            <div
              className="h-full bg-[#059669] transition-[width] duration-300"
              style={{ width: `${((qIndex + 1) / questions.length) * 100}%` }}
            />
          </div>
          <QuestionLayout
            key={qIndex}
            prompt={`السؤال ${qIndex + 1} من ${questions.length} · ${isSurahMode ? 'في أي سورة وردت؟' : 'أكمل الآية'}`}
            verseText={verseText}
            correct={correct}
            answer={
              isSurahMode
                ? correct
                  ? null
                  : `الإجابة: ${(surahFeedbackData?.correctSurahs || []).join('، ')}`
                : place?.surah && `${withSurah(place.surah)}${place.juz ? ` · الجزء ${place.juz}` : ''}`
            }
            nextLabel={qIndex + 1 < questions.length ? 'السؤال التالي' : 'عرض النتيجة'}
            onNext={handleNext}
            confirmDisabled={isSurahMode ? !surahInputs.some((v) => v.trim()) : !selectedOption}
            onConfirm={isSurahMode ? handleSubmitSurah : handleConfirmComplete}
          >
            {isSurahMode ? (
              <SurahAnswers
                inputs={surahInputs}
                onInput={(idx, val) => {
                  setClockOn(true);
                  setSurahInputs((prev) => prev.map((v, i) => (i === idx ? val : v)));
                }}
                onSubmit={() => surahInputs.some((v) => v.trim()) && handleSubmitSurah()}
                result={surahFeedbackData}
              />
            ) : (
              <OptionList
                options={currentQuestion.options || []}
                selected={selectedOption}
                isRight={isRight}
                answered={feedback}
                onSelect={(option) => {
                  sheikhVoice.stop();
                  setClockOn(true);
                  setSelectedOption(option);
                }}
              />
            )}
          </QuestionLayout>
        </>
      ) : (
        <div className="flex-1 flex flex-col items-center justify-center gap-4 p-6 text-center">
          <p className={`text-[15px] ${SOFT}`}>تعذّر تحميل أسئلة هذه الحلقة حالياً.</p>
          <div className="w-full max-w-xs">
            <button type="button" onClick={handleFinishAndExit} className={PRIMARY}>العودة للحلقة</button>
          </div>
        </div>
      )}
    </HalaqahFrame>
  );
};

export default HalaqahChallengeModal;
