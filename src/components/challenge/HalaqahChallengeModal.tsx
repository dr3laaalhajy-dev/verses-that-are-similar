import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { BookOpen, Clock, Sparkles, Trophy, X } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { CompleteChallengeUI } from './CompleteChallengeUI';
import { SurahChallengeUI, SurahFeedbackData } from './SurahChallengeUI';
import { generateCompletionChallenges, generateSurahChallenges } from '../../services/challengeGenerator';
import { getAvailableSurahChallenges } from '../../services/JuzRepository';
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
  /** False while the sheikh is still greeting: questions load, but nothing is shown yet. */
  active?: boolean;
  headerAction?: React.ReactNode;
}

const SESSION_LENGTH = 3;

/** مدة السؤال بالثواني — غيّرها من هنا فقط. */
export const QUESTION_SECONDS = {
  /** إكمال الآية */
  complete: 45,
  /** أسماء السور (فيها كتابة) */
  surah: 60,
};

function parseSurahAnswers(challenge: any): string[] {
  const answers: string[] = [];
  if (Array.isArray(challenge?.inRangeAnswers) && challenge.inRangeAnswers.length > 0) {
    for (const a of challenge.inRangeAnswers) {
      if (a?.surah) answers.push(String(a.surah));
    }
  }
  if (answers.length === 0 && challenge?.correctText) {
    try {
      const raw = String(challenge.correctText);
      if (raw.startsWith('[')) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) answers.push(...parsed.map(String));
      } else {
        answers.push(raw);
      }
    } catch {}
  }
  if (answers.length === 0 && Array.isArray(challenge?.verses)) {
    for (const v of challenge.verses) {
      if (v?.surah) answers.push(String(v.surah));
    }
  }
  if (answers.length === 0 && challenge?.surah) {
    answers.push(String(challenge.surah));
  }
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const s of answers) {
    const clean = s.replace(/^سورة\s+/, '').trim();
    const norm = normalizeSurahName(clean);
    if (clean && !seen.has(norm)) {
      seen.add(norm);
      unique.push(clean);
    }
  }
  return unique.length > 0 ? unique : ['الفاتحة'];
}

export const HalaqahChallengeModal: React.FC<HalaqahChallengeModalProps> = ({
  challengeId,
  title,
  onClose,
  active = true,
  headerAction,
}) => {
  const app = useApp();
  const isSurahMode = challengeId === 'surah';

  const [questions, setQuestions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [qIndex, setQIndex] = useState(0);
  const [score, setScore] = useState(0);
  const [sessionDone, setSessionDone] = useState(false);

  // CompleteChallengeUI state
  const [selectedOption, setSelectedOption] = useState<any>(null);
  // SurahChallengeUI state
  const [surahInputs, setSurahInputs] = useState<string[]>(['']);
  const [surahFeedbackData, setSurahFeedbackData] = useState<SurahFeedbackData | null>(null);
  // Shared feedback
  const [feedback, setFeedback] = useState(false);
  const [isCorrect, setIsCorrect] = useState(false);
  // null until the clock starts: after the sheikh reads the question, or at the player's first move
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [clockOn, setClockOn] = useState(false);
  const limit = isSurahMode ? QUESTION_SECONDS.surah : QUESTION_SECONDS.complete;
  const allChallengesRef = useRef(app?.allChallenges);
  allChallengesRef.current = app?.allChallenges;

  useEffect(() => {
    let active = true;
    const loadQuestions = async () => {
      setLoading(true);
      let pool: any[] = [];
      const dbType = isSurahMode ? 'SURAH' : 'COMPLETION';

      try {
        const res = await fetch(`/api/challenges?type=${dbType}&limit=10`, {
          signal: AbortSignal.timeout(2000),
        });
        if (res.ok) {
          const data = await res.json();
          const list = Array.isArray(data) ? data : data?.challenges || [];
          if (list.length > 0) pool = list;
        }
      } catch {}

      const cachedAll = allChallengesRef.current;
      if (pool.length === 0 && Array.isArray(cachedAll) && cachedAll.length > 0) {
        if (isSurahMode) {
          pool = getAvailableSurahChallenges(cachedAll, {
            scopeMode: 'juz',
            selectedJuzs: [],
            selectedSurahs: [],
          });
        } else {
          pool = cachedAll.filter((c: any) => (c.type || '').toUpperCase() === 'COMPLETION');
        }
      }

      if (isSurahMode) {
        if (pool.length < SESSION_LENGTH) {
          const gen = generateSurahChallenges(SESSION_LENGTH + 2);
          pool = [...pool, ...gen];
        }
      } else {
        const validComplete = pool
          .filter((c: any) => {
            const kw = String(c?.verseText || c?.keyword || c?.text || '').trim();
            if (!kw || /^test[-_]/i.test(kw)) return false;
            return Array.isArray(c?.options) && c.options.length >= 2;
          })
          .map((c: any) => ({
            ...c,
            options: (c.options || [])
              .map((opt: any) =>
                typeof opt === 'string'
                  ? { text: opt, isCorrect: opt === c.correctText }
                  : { ...opt, text: String(opt?.text ?? opt?.label ?? '') }
              )
              .filter((o: any) => o.text.trim().length > 0),
          }))
          .filter((c: any) => c.options.length >= 2);
        if (validComplete.length < SESSION_LENGTH) {
          const gen = generateCompletionChallenges(SESSION_LENGTH + 3, { juzs: [1, 2, 18, 29, 30] }).map((g, idx) => ({
            id: 96000 + idx,
            type: 'COMPLETION',
            keyword: g.prompt,
            verseText: g.prompt,
            text: g.prompt,
            category: g.verseSource,
            options: g.options.map((opt) => ({
              text: opt,
              isCorrect: opt === g.options[g.correctIndex],
            })),
            correctText: g.options[g.correctIndex],
            verses: [{ id: `halaqah-comp-${idx}`, number: 1, text: g.prompt, surah: g.surah, juz: g.juz }],
          }));
          pool = [...validComplete, ...gen];
        } else {
          pool = validComplete;
        }
      }

      const picked = [...pool].sort(() => Math.random() - 0.5).slice(0, SESSION_LENGTH);
      if (active) {
        setQuestions(picked);
        setQIndex(0);
        setScore(0);
        setFeedback(false);
        setIsCorrect(false);
        setSelectedOption(null);
        setSurahFeedbackData(null);
        if (picked[0] && isSurahMode) {
          const ansCount = Math.min(3, Math.max(1, parseSurahAnswers(picked[0]).length));
          setSurahInputs(Array(ansCount).fill(''));
        }
        setLoading(false);
      }
    };

    loadQuestions();
    return () => {
      active = false;
    };
  }, [challengeId, isSurahMode]);

  const currentQuestion = questions[qIndex] || null;
  const verseText = useMemo(() => {
    if (!currentQuestion) return '';
    return currentQuestion.verseText || currentQuestion.keyword || currentQuestion.text || '';
  }, [currentQuestion]);

  const questionReady = active && !loading && !sessionDone && Boolean(currentQuestion);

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
    if (isSurahMode && nextQ) {
      const count = Math.min(3, Math.max(1, parseSurahAnswers(nextQ).length));
      setSurahInputs(Array(count).fill(''));
    } else {
      setSurahInputs(['']);
    }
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
      total: questions.length || SESSION_LENGTH,
    });
  };

  if (!active) return null;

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
              {!loading && !sessionDone && questions.length > 0 && (
                <span className="px-2.5 py-1 rounded-full bg-white/10 border border-white/15 text-xs font-bold tabular-nums">
                  {qIndex + 1} / {questions.length}
                </span>
              )}
              {!loading && !sessionDone && currentQuestion && (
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
          {loading ? (
            <div className="py-12 text-center text-amber-100/90 text-sm font-bold">
              جاري تجهيز أسئلة الحلقة...
            </div>
          ) : sessionDone ? (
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
