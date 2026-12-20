import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { BookOpen, Clock, Sparkles, Trophy, X } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { CompleteChallengeUI } from './CompleteChallengeUI';
import { SurahChallengeUI, SurahFeedbackData } from './SurahChallengeUI';
import { MAX_SURAH_ANSWERS, parseSurahAnswers } from '../../services/halaqahQuestions';
import { superNormalizeArabic } from '../../utils/challengeHelpers';
import { normalizeSurahName } from '../../utils/arabic';
import { sheikhVoice } from '../../services/sheikhVoice';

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
  complete: 45,
  /** أسماء السور (فيها كتابة) */
  surah: 60,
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

  // CompleteChallengeUI state
  const [selectedOption, setSelectedOption] = useState<any>(null);
  // SurahChallengeUI state
  const [surahInputs, setSurahInputs] = useState<string[]>(() => emptyInputs(questions[0]));
  const [surahFeedbackData, setSurahFeedbackData] = useState<SurahFeedbackData | null>(null);
  // Shared feedback
  const [feedback, setFeedback] = useState(false);
  const [isCorrect, setIsCorrect] = useState(false);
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
    setIsCorrect(false);
    void sheikhVoice.play(['timeup', 'wrong_answer_shown']);
  };

  const resetQuestionState = (nextQ: any) => {
    setFeedback(false);
    setIsCorrect(false);
    setSelectedOption(null);
    setSurahFeedbackData(null);
    setSurahInputs(emptyInputs(nextQ));
  };

  const handleConfirmComplete = () => {
    if (!currentQuestion || !selectedOption || feedback) return;
    const correctText = currentQuestion.correctText || currentQuestion.options?.find((o: any) => o.isCorrect)?.text || '';
    const selText = typeof selectedOption === 'object' ? selectedOption.text : String(selectedOption);
    const ok = Boolean(
      selectedOption.isCorrect ||
      (correctText && superNormalizeArabic(selText) === superNormalizeArabic(correctText))
    );
    setFeedback(true);
    setIsCorrect(ok);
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

    setSurahFeedbackData({
      isFullyCorrect: ok,
      correctSurahs: expected,
      outOfRangeAnswers: currentQuestion.outOfRangeAnswers || [],
    });
    setFeedback(true);
    setIsCorrect(ok);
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

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        data-testid="halaqah-challenge-modal"
        className="fixed inset-0 z-[70] bg-slate-950/75 [@media(hover:hover)]:bg-slate-950/45 [@media(hover:hover)]:backdrop-blur-[3px] flex items-center justify-center p-2.5 sm:p-5 overflow-y-auto"
        dir="rtl"
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.94, y: 16 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.94, y: 16 }}
          className="w-full max-w-2xl my-auto rounded-3xl bg-gradient-to-b from-emerald-950/90 via-slate-900/90 to-emerald-950/92 border border-amber-300/35 shadow-2xl p-3.5 sm:p-5 text-white relative"
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-white/10">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-emerald-600/30 border border-amber-300/40 flex items-center justify-center text-amber-300 shrink-0">
                <BookOpen className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs text-amber-300/90 font-bold">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>حلقة الذكر في المسجد</span>
                </div>
                <h3 className="text-sm sm:text-base font-black text-white truncate">
                  {title || (isSurahMode ? 'تحدي: المتشابهات' : 'تحدي: أكمل الآية')}
                </h3>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {!sessionDone && questions.length > 0 && (
                <span className="px-2.5 py-1 rounded-full bg-white/10 border border-white/15 text-xs font-bold tabular-nums">
                  {qIndex + 1} / {questions.length}
                </span>
              )}
              {!sessionDone && currentQuestion && (
                <span
                  role="timer"
                  aria-label="الوقت المتبقي"
                  className={`px-2.5 py-1 rounded-full border text-xs font-black tabular-nums flex items-center gap-1 ${
                    secondsLeft !== null && secondsLeft <= 10 && !feedback
                      ? 'bg-rose-500/25 border-rose-400/50 text-rose-100'
                      : 'bg-white/10 border-white/15'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5" />
                  {secondsLeft ?? limit}
                </span>
              )}
              <span className="px-2.5 py-1 rounded-full bg-amber-500/20 border border-amber-400/35 text-amber-200 text-xs font-black tabular-nums">
                {score} نقطة
              </span>
              {headerAction}
              <button
                type="button"
                onClick={handleFinishAndExit}
                aria-label="إغلاق والعودة للحلقة"
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Body */}
          {sessionDone ? (
            <div className="py-6 px-4 text-center space-y-4">
              <div className="w-16 h-16 rounded-2xl bg-amber-400/20 border border-amber-300/40 text-amber-300 mx-auto flex items-center justify-center">
                <Trophy className="w-8 h-8" />
              </div>
              <h4 className="text-xl sm:text-2xl font-black text-amber-200">بارك الله فيك!</h4>
              <p className="text-sm sm:text-base text-slate-200 font-medium">
                أتممت تحدي الحلقة بنتيجة{' '}
                <strong className="text-amber-300 font-black">
                  {score} من {questions.length}
                </strong>
                .
              </p>
              <button
                type="button"
                onClick={handleFinishAndExit}
                className="px-6 py-3 rounded-2xl bg-gradient-to-r from-emerald-600 to-emerald-700 hover:from-emerald-500 hover:to-emerald-600 text-white font-black text-sm sm:text-base border border-amber-300/40 shadow-lg cursor-pointer"
              >
                السلام والعودة إلى المسجد
              </button>
            </div>
          ) : currentQuestion ? (
            <div className="text-slate-900 space-y-3">
              {isSurahMode ? (
                <SurahChallengeUI
                  verseText={verseText}
                  inputs={surahInputs}
                  onInputChange={(idx, val) => {
                    setClockOn(true);
                    setSurahInputs((prev) => {
                      const next = [...prev];
                      next[idx] = val;
                      return next;
                    });
                  }}
                  onSubmit={handleSubmitSurah}
                  feedback={feedback}
                  isComplete={feedback && isCorrect}
                  KEYWORD={verseText}
                  score={score}
                  currentChallenge={currentQuestion}
                  surahFeedbackData={surahFeedbackData}
                  handlePromptNextChallenge={handleNext}
                />
              ) : (
                <CompleteChallengeUI
                  verseText={verseText}
                  options={currentQuestion.options || []}
                  selectedOption={selectedOption}
                  onOptionSelect={(opt) => {
                    sheikhVoice.stop();
                    setClockOn(true);
                    setSelectedOption(opt);
                  }}
                  onConfirm={handleConfirmComplete}
                  feedback={feedback}
                  correctText={currentQuestion.correctText}
                  isComplete={feedback && isCorrect}
                  KEYWORD={verseText}
                  score={score}
                  currentChallenge={currentQuestion}
                  handlePromptNextChallenge={handleNext}
                />
              )}

              {feedback && (
                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleFinishAndExit}
                    className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-amber-100 text-xs sm:text-sm font-bold border border-white/15 cursor-pointer"
                  >
                    إنهاء والعودة للحلقة
                  </button>
                  <button
                    type="button"
                    onClick={handleNext}
                    className="px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-emerald-950 text-xs sm:text-sm font-black shadow-md cursor-pointer"
                  >
                    {qIndex + 1 < questions.length ? 'السؤال التالي' : 'إنهاء جلسة الحلقة'}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="py-10 text-center space-y-3">
              <p className="text-sm text-amber-100">تعذّر تحميل أسئلة هذه الحلقة حالياً.</p>
              <button
                type="button"
                onClick={handleFinishAndExit}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-bold cursor-pointer"
              >
                العودة للحلقة
              </button>
            </div>
          )}
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
};

export default HalaqahChallengeModal;
