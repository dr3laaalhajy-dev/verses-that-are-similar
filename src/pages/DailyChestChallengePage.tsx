import React, { useState, useMemo, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Heart,
  ArrowRight,
  Trophy,
  RotateCcw,
  Home,
  Gift
} from 'lucide-react';
import { Lottie } from 'lottie-react';
import dollarCoinsChestAnimation from '../assets/lottie/dollar-coins-chest.json';
import { useApp } from '../contexts/AppContext';
import {
  getDailyChallengeConfigForDate,
  getQuestionsPoolForCategory,
  calculateDecayingPoints
} from '../utils/dailyChestChallenge';
import { Question } from '../data/quizQuestionsData';
import { HubBadge } from '../components/hub/HubList';
import { IslamicQuestion } from '../components/challenge/IslamicQuestion';
import {
  SOLO_CARD, SOLO_MUTED, SOLO_PRIMARY_BUTTON, SOLO_RIGHT_BOX, SOLO_SECONDARY_BUTTON, SOLO_TEXT,
} from '../components/challenge/soloUi';
import { useBackLayer } from '../lib/backLayers';
import { askToLeave, LEAVE_GAME_TEXT } from '../lib/viewLayers';

// Helper: Convert to Arabic-Indic digits
const toArabicIndic = (num: number | string): string => {
  const arabicDigits = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
  return String(num)
    .split('')
    .map((ch) => {
      const parsed = parseInt(ch, 10);
      return !isNaN(parsed) && arabicDigits[parsed] !== undefined ? arabicDigits[parsed] : ch;
    })
    .join('');
};

export const DailyChestChallengePage: React.FC = () => {
  const app = useApp();
  const dailyGift = app?.dailyGift;

  // Resolve config for today
  const todayKey = useMemo(() => {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }, []);

  const config = useMemo(() => {
    return getDailyChallengeConfigForDate(todayKey);
  }, [todayKey]);

  const category = dailyGift?.category || config.category;
  const categoryTitle = dailyGift?.categoryTitle || config.categoryTitle;
  const target = dailyGift?.target || config.target;
  const attemptsCount = dailyGift?.attemptsCount || 1;
  const rewardPoints = calculateDecayingPoints(attemptsCount);
  const maxLives = dailyGift?.maxLives || config.maxLives || 3;

  // Question pool (shuffled)
  const [pool, setPool] = useState<Question[]>(() => {
    return getQuestionsPoolForCategory(category);
  });

  // Gameplay State: correctAnswers & lives
  const [correctAnswers, setCorrectAnswers] = useState<number>(0);
  const [lives, setLives] = useState<number>(maxLives);
  const [questionIndex, setQuestionIndex] = useState<number>(0);

  // Active question interaction state
  const [selectedOption, setSelectedOption] = useState<string | null>(null);
  const [isAnswerChecked, setIsAnswerChecked] = useState<boolean>(false);
  const [gameStatus, setGameStatus] = useState<'playing' | 'won' | 'lost'>('playing');

  // Hearts animation trigger
  const [heartLostIndex, setHeartLostIndex] = useState<number | null>(null);

  // Current active question
  const currentQuestion = useMemo(() => {
    if (pool.length === 0) return null;
    return pool[questionIndex % pool.length];
  }, [pool, questionIndex]);

  // Restart challenge
  const handleRestart = useCallback(() => {
    app?.recordDailyChestRetry?.();
    const freshPool = getQuestionsPoolForCategory(category);
    setPool(freshPool);
    setCorrectAnswers(0);
    setLives(maxLives);
    setQuestionIndex(0);
    setSelectedOption(null);
    setIsAnswerChecked(false);
    setGameStatus('playing');
    setHeartLostIndex(null);
  }, [category, maxLives, app]);

  // Option select handler
  const handleSelectOption = (option: string) => {
    if (isAnswerChecked || gameStatus !== 'playing' || !currentQuestion) return;

    setSelectedOption(option);
    setIsAnswerChecked(true);

    const isCorrect = option === currentQuestion.answer;

    if (isCorrect) {
      const nextCorrect = correctAnswers + 1;
      setCorrectAnswers(nextCorrect);

      if (nextCorrect >= target) {
        setTimeout(() => {
          setGameStatus('won');
          app?.completeDailyChestChallenge?.();
        }, 1100);
      } else {
        setTimeout(() => {
          setQuestionIndex((prev) => prev + 1);
          setSelectedOption(null);
          setIsAnswerChecked(false);
        }, 1100);
      }
    } else {
      const nextLives = lives - 1;
      setHeartLostIndex(lives - 1);
      setLives(nextLives);

      if (nextLives <= 0) {
        setTimeout(() => {
          setGameStatus('lost');
        }, 1300);
      } else {
        setTimeout(() => {
          setQuestionIndex((prev) => prev + 1);
          setSelectedOption(null);
          setIsAnswerChecked(false);
          setHeartLostIndex(null);
        }, 1300);
      }
    }
  };

  const handleReturnHome = () => {
    if (app?.setView) {
      app.setView('home');
    }
  };

  const statusRef = useRef(gameStatus);
  statusRef.current = gameStatus;
  useBackLayer(gameStatus === 'playing', () => {
    void askToLeave(LEAVE_GAME_TEXT).then((sure) => { if (sure && statusRef.current === 'playing') handleReturnHome(); });
    return false;
  });

  const handleClaimRewardAndExit = async () => {
    if (app?.claimDailyGiftReward) {
      await app.claimDailyGiftReward();
    }
    if (app?.refreshUserProfile) {
      await app.refreshUserProfile();
    }
    if (app?.setView) {
      app.setView('home');
    }
  };

  const progressPercentage = Math.min(100, Math.round((correctAnswers / target) * 100));

  return (
    // Starts right under the app bar, as the settings screens do (it was centred in the screen's
    // height, which left a large empty space above the question).
    <div data-daily-chest className="w-full max-w-4xl mx-auto pt-2 pb-20 space-y-3 text-right select-none" dir="rtl">
      {/* Top card: which challenge, the hearts, and the progress to the target */}
      <header className={`${SOLO_CARD} p-3 space-y-2.5`}>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleReturnHome}
            aria-label="العودة للرئيسية"
            title="العودة للرئيسية"
            className="w-9 h-9 rounded-full hover:bg-[#f5f5f4] dark:hover:bg-obsidian-800 text-[#1c1917] dark:text-regalGold-100 flex items-center justify-center shrink-0 cursor-pointer active:scale-95 transition-all"
          >
            <ArrowRight className="w-5 h-5" aria-hidden="true" />
          </button>
          <span aria-hidden="true" className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-[#fef3c7] text-[#92400e] dark:bg-obsidian-800 dark:text-amber-300">
            <Gift className="w-5 h-5" />
          </span>
          <div className="flex-1 min-w-0">
            <h1 className={`text-[15px] font-medium ${SOLO_TEXT}`}>تحدي الهدية اليومية</h1>
            <p className={`text-xs mt-0.5 ${SOLO_MUTED}`}>{categoryTitle}</p>
          </div>

          {/* Lives */}
          <div role="img" aria-label={`القلوب المتبقية: ${toArabicIndic(Math.max(0, lives))}`} className="flex items-center gap-1 shrink-0">
            {Array.from({ length: maxLives }).map((_, idx) => (
              <motion.span
                key={idx}
                animate={idx === heartLostIndex
                  ? { scale: [1, 1.4, 0.8, 1], rotate: [0, -15, 15, 0] }
                  : { scale: 1, rotate: 0 }}
                transition={{ duration: 0.4 }}
              >
                <Heart
                  aria-hidden="true"
                  className={`w-5 h-5 transition-colors ${idx < lives
                    ? 'fill-[#dc2626] text-[#dc2626]'
                    : 'fill-transparent text-[#d6d3d1] dark:text-obsidian-700'}`}
                />
              </motion.span>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <div className={`flex items-center justify-between gap-2 text-xs ${SOLO_MUTED}`}>
            <span>{toArabicIndic(correctAnswers)} من {toArabicIndic(target)} إجابات صحيحة</span>
            <span className="tabular-nums">{toArabicIndic(progressPercentage)}٪</span>
          </div>
          <div className="h-1.5 rounded-full bg-[#f5f5f4] dark:bg-obsidian-800 overflow-hidden" aria-hidden="true">
            <motion.div
              className="h-full rounded-full bg-[#064e3b] dark:bg-emerald-500"
              initial={{ width: 0 }}
              animate={{ width: `${progressPercentage}%` }}
              transition={{ duration: 0.35, ease: 'easeOut' }}
            />
          </div>
        </div>
      </header>

      <AnimatePresence mode="wait">
        {gameStatus === 'playing' && currentQuestion && (
          <motion.div
            key={questionIndex}
            initial={{ opacity: 0, x: 15 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -15 }}
            transition={{ duration: 0.25 }}
          >
            <IslamicQuestion
              label={`السؤال ${toArabicIndic(questionIndex + 1)}`}
              question={currentQuestion.question}
              options={currentQuestion.options}
              selected={selectedOption}
              revealed={isAnswerChecked}
              isRight={(option) => option === currentQuestion.answer}
              onSelect={(i) => handleSelectOption(currentQuestion.options[i])}
              aside={<HubBadge tone="amber">متبقي للفوز: {toArabicIndic(Math.max(0, target - correctAnswers))}</HubBadge>}
            />
          </motion.div>
        )}

        {/* The target is reached: the gift */}
        {gameStatus === 'won' && (
          <motion.div
            key="won"
            initial={{ scale: 0.97, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.97, opacity: 0 }}
            className={`${SOLO_CARD} p-5 sm:p-6 text-center space-y-4`}
          >
            <div className="w-24 h-24 sm:w-28 sm:h-28 mx-auto">
              <Lottie
                src={dollarCoinsChestAnimation}
                loop={false}
                autoplay={true}
                className="w-full h-full object-contain"
              />
            </div>
            <div>
              <HubBadge>
                <Trophy className="w-3.5 h-3.5" aria-hidden="true" />
                <span>اكتمل التحدي بنجاح! ما شاء الله</span>
              </HubBadge>
              <h2 className={`text-xl font-bold mt-2 ${SOLO_TEXT}`}>مبارك! فتحت صندوق الهدية اليومية</h2>
              <p className={`text-sm mt-1 ${SOLO_MUTED}`}>
                أجبت على {toArabicIndic(target)} أسئلة بنجاح في {categoryTitle}
                {attemptsCount > 1 ? ` (المحاولة ${toArabicIndic(attemptsCount)})` : ' (من المحاولة الأولى)'}
              </p>
            </div>
            <div className={`p-3 rounded-2xl border-[0.5px] text-sm font-bold ${SOLO_RIGHT_BOX}`}>
              مكافأتك المستحقة: +{toArabicIndic(rewardPoints)} نقطة
            </div>
            <button type="button" onClick={handleClaimRewardAndExit} className={SOLO_PRIMARY_BUTTON}>
              <Gift className="w-4 h-4" aria-hidden="true" />
              <span>استلام المكافأة والعودة للرئيسية</span>
            </button>
          </motion.div>
        )}

        {/* No hearts left */}
        {gameStatus === 'lost' && (
          <motion.div
            key="lost"
            initial={{ scale: 0.97, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.97, opacity: 0 }}
            className={`${SOLO_CARD} p-5 sm:p-6 text-center space-y-4`}
          >
            <span aria-hidden="true" className="w-14 h-14 mx-auto rounded-2xl flex items-center justify-center bg-[#fee2e2] text-[#b91c1c] dark:bg-rose-500/15 dark:text-rose-300">
              <Heart className="w-7 h-7" />
            </span>
            <div>
              <h2 className={`text-xl font-bold ${SOLO_TEXT}`}>لقد استنفدت محاولاتك!</h2>
              <p className={`text-sm mt-1 ${SOLO_MUTED}`}>
                حققت {toArabicIndic(correctAnswers)} من {toArabicIndic(target)} إجابات صحيحة قبل نفاد القلوب.
              </p>
              <p className={`text-xs mt-1 ${SOLO_MUTED}`}>لا تقلق، يمكنك إعادة المحاولة فوراً وفتح الصندوق!</p>
            </div>
            <HubBadge tone="amber">
              المحاولة القادمة ({toArabicIndic(attemptsCount + 1)}): جائزتها {toArabicIndic(calculateDecayingPoints(attemptsCount + 1))} نقطة
            </HubBadge>
            <div className="flex flex-col sm:flex-row gap-2">
              <button type="button" onClick={handleRestart} className={SOLO_PRIMARY_BUTTON}>
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                <span>حاول مرة أخرى</span>
              </button>
              <button type="button" onClick={handleReturnHome} className={SOLO_SECONDARY_BUTTON}>
                <Home className="w-4 h-4" aria-hidden="true" />
                <span>العودة للرئيسية</span>
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default DailyChestChallengePage;
