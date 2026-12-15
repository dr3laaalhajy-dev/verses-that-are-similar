import React, { useState, useEffect, useCallback } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, CalendarCheck, CheckCircle2, Clock, Compass, GraduationCap, Radio, RotateCcw, Target, Timer, Users } from 'lucide-react';
import { View } from '../types/challenges';
import { supabase } from '../services/supabase';
import { useApp } from '../contexts/AppContext';
import { router } from '../services/router';
import { GuideButton } from '../components/guide/GuideModal';
import { getSpeedQuestionDuration } from '../utils/challengeHelpers';

import { HubScreen, HubHeader, HubGroupLabel, HubGroup, HubRow, HubBadge } from '../components/hub/HubList';

/** Speed challenge time per question: easy .. hard (the game's own rule). */
const SPEED_MIN_SECONDS = getSpeedQuestionDuration({ level: 'easy' });
const SPEED_MAX_SECONDS = getSpeedQuestionDuration({ level: 'hard' });

export interface ChallengesHubPageProps {
  setView: (view: View) => void;
  incompleteChallenge: any;
  setChallengeMode: (mode: any) => void;
  setCurrentChallengeIndex: (index: number) => void;
  dailyCompleted: boolean;
  handleStartDaily: () => void;
  timeLeft: string;
  setIsSpeedMode: (isSpeed: boolean) => void;
  systemSettings: {
    hideAudioChallenge?: boolean;
    [key: string]: any;
  };
  dailyChallenge?: any;
  userId?: string | number | null;
  activeRunningRoom?: any;
  handleResumeActiveRoom?: (room: any) => void;
}

export const ChallengesHubPage: React.FC<ChallengesHubPageProps> = ({
  setView,
  incompleteChallenge,
  setChallengeMode,
  setCurrentChallengeIndex,
  dailyCompleted,
  handleStartDaily,
  timeLeft,
  setIsSpeedMode,
  systemSettings,
  dailyChallenge,
  userId,
  activeRunningRoom,
  handleResumeActiveRoom
}) => {
  const app = useApp();

  // 1. حالة التحقق من الغرفة الجماعية النشطة (Active Room Rejoin)
  const [queriedActiveRoom, setQueriedActiveRoom] = useState<any | null>(null);

  useEffect(() => {
    let isMounted = true;
    const checkActiveRoom = async () => {
      const activeUser = userId || app?.playerUsername || app?.playerName ||
        localStorage.getItem('quran_player_username') ||
        localStorage.getItem('quran_player_name');
      if (!activeUser) return;

      try {
        const pIdParam = encodeURIComponent(String(activeUser));
        const res = await fetch(`/api/1v1?action=check-active&playerId=${pIdParam}`);
        const data = await res.json();
        if (isMounted && res.ok && data && data.id && (data.status === 'PLAYING' || data.status === 'WAITING' || data.status === 'active')) {
          const myId = String(userId || activeUser);
          const pProgress = data.playersProgress ? (data.playersProgress[myId] || Object.entries(data.playersProgress).find(([k, p]: [string, any]) => !k.startsWith('__') && p && typeof p === 'object' && (p.name === activeUser || p.username === activeUser))?.[1]) : null;
          if (pProgress && (pProgress.hasLeft || pProgress.isResigned || pProgress.isAbandoned || pProgress.status === 'abandoned' || pProgress.finishTime)) {
            setQueriedActiveRoom(null);
            return;
          }
          setQueriedActiveRoom(data);
        } else if (isMounted) {
          setQueriedActiveRoom(null);
        }
      } catch (err) {
        console.warn('[ChallengesHubPage] Error checking active room:', err);
      }
    };

    checkActiveRoom();
    return () => { isMounted = false; };
  }, [userId, app?.playerUsername, app?.playerName]);

  const effectiveActiveRoom = activeRunningRoom || app?.activeRunningRoom || queriedActiveRoom;
  const effectiveResumeRoom = handleResumeActiveRoom || app?.handleResumeActiveRoom;
  // 1. حالة التحقق من إتمام التحدي اليومي
  const [isDailyCompleted, setIsDailyCompleted] = useState<boolean>(() => {
    if (dailyCompleted) return true;
    try {
      const today = new Date().toISOString().split('T')[0];
      return localStorage.getItem('quran_daily_completed') === today;
    } catch {
      return false;
    }
  });

  // استعلام التحقق من إتمام التحدي من Supabase والتخزين المحلي
  const checkDailyCompletion = useCallback(async () => {
    const today = new Date().toISOString().split('T')[0];

    // أ. فحص سريع من الحالة والتخزين المحلي
    try {
      if (dailyCompleted || localStorage.getItem('quran_daily_completed') === today) {
        setIsDailyCompleted(true);
        // مسح التحدي اليومي غير المكتمل من التخزين إن وُجد
        const savedIncomplete = localStorage.getItem('quran_incomplete_challenge');
        if (savedIncomplete) {
          const parsed = JSON.parse(savedIncomplete);
          if (parsed.mode === 'daily') {
            localStorage.removeItem('quran_incomplete_challenge');
          }
        }
        return;
      }
    } catch {}

    // ب. التحقق من جدول اللاعبين (players.completedChallengeIds) والتخزين المحلي
    try {
      const activeUser = userId || 
                         localStorage.getItem('quran_player_id') || 
                         localStorage.getItem('quran_unique_player_id') || 
                         localStorage.getItem('quran_player_username') || 
                         localStorage.getItem('quran_player_name');

      if (!activeUser) return;

      const challengeId = dailyChallenge?.id;

      // 1. فحص التخزين المحلي للتحديات المكتملة
      if (challengeId) {
        const localCompleted = localStorage.getItem('quran_completed_challenges') || localStorage.getItem('quran_completed_ids');
        if (localCompleted) {
          try {
            const ids = JSON.parse(localCompleted);
            if (Array.isArray(ids) && ids.includes(challengeId)) {
              setIsDailyCompleted(true);
              localStorage.setItem('quran_daily_completed', today);
              return;
            }
          } catch {}
        }
      }

      // 2. فحص جدول players لقائمة completedChallengeIds
      const isNum = !isNaN(Number(activeUser)) && Number(activeUser) > 0;
      let query = supabase.from('players').select('completedChallengeIds');
      if (isNum) {
        query = query.or(`id.eq.${activeUser},uniquePlayerId.eq.${activeUser}`);
      } else {
        query = query.or(`uniquePlayerId.eq.${activeUser},username.eq.${activeUser},name.eq.${activeUser}`);
      }

      const { data: playerData, error: playerErr } = await query.limit(1).maybeSingle();

      if (!playerErr && playerData?.completedChallengeIds && Array.isArray(playerData.completedChallengeIds)) {
        if (challengeId && playerData.completedChallengeIds.includes(challengeId)) {
          setIsDailyCompleted(true);
          localStorage.setItem('quran_daily_completed', today);
          return;
        }
      }
    } catch (err) {
      console.error('[ChallengesHubPage] Safe catch verifying daily challenge completion:', err);
    }
  }, [dailyCompleted, userId, dailyChallenge]);

  // تحديث الحالة عند تغير الـ Prop
  useEffect(() => {
    if (dailyCompleted) {
      setIsDailyCompleted(true);
    } else {
      checkDailyCompletion();
    }
  }, [dailyCompleted, checkDailyCompletion]);

  // 3. إعادة جلب البيانات والتحقق عند العودة للشاشة وتركيز النافذة (Revalidation on Focus)
  useEffect(() => {
    const handleRevalidate = () => {
      checkDailyCompletion();
    };

    window.addEventListener('focus', handleRevalidate);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        handleRevalidate();
      }
    });

    handleRevalidate();

    return () => {
      window.removeEventListener('focus', handleRevalidate);
    };
  }, [checkDailyCompletion]);

  // التحقق الشرطي من وجود تحدٍ غير مكتمل قابل للاستئناف
  const showIncompleteAlert = incompleteChallenge && (!isDailyCompleted || incompleteChallenge.mode !== 'daily');

  const dailyDone = dailyCompleted || isDailyCompleted;

  const resumeActiveRoom = () => {
    const target = effectiveActiveRoom;
    if (!target) return;
    try {
      localStorage.setItem('activeRoomId', String(target.id));
    } catch (_) {}

    if (effectiveResumeRoom) {
      try { effectiveResumeRoom(target); } catch (_) {}
    } else if (app?.handleResumeActiveRoom) {
      try { app.handleResumeActiveRoom(target); } catch (_) {}
    } else if (app?.handleJoinV1) {
      try { app.handleJoinV1(target.id); } catch (_) {}
    }

    // Direct view switch guarantee
    if (target.status === 'WAITING') {
      setView('group_waiting');
    } else if (target.gameMode === 'WHO_AM_I' || target.challenge_type === 'who_am_i') {
      setView('group_game');
    } else {
      setView('challenge');
    }

    // Route push
    try {
      router.push(`/room/${target.id}`);
    } catch (_) {}
  };

  return (
    <motion.div
      key="challenges"
      initial={{ opacity: 0, y: 15 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.98 }}
    >
      <HubScreen>
        <HubHeader
          title="التحديات الإسلامية"
          sub="مسابقات قرآنية وثقافية لتثبيت الحفظ والمنافسة الشريفة"
        >
          <GuideButton topicId="solo" />
        </HubHeader>

        {/* 1. يوجد تحدٍ جماعي قيد التشغيل: العودة للتحدي */}
        {effectiveActiveRoom && (
          <div
            data-hub-banner="active-room"
            className="mt-4 p-3.5 rounded-[18px] bg-[#ecfdf5] dark:bg-obsidian-900 border-[0.5px] border-[#065f46]/25 dark:border-holyEmerald-500/30 flex items-center gap-3"
          >
            <span className="w-10 h-10 rounded-xl bg-[#065f46] text-white flex items-center justify-center shrink-0">
              <Radio className="w-5 h-5" />
            </span>
            <div className="flex-1 min-w-0">
              <b className="block text-sm font-medium text-[#1c1917] dark:text-regalGold-100">
                {effectiveActiveRoom.status === 'WAITING' ? 'غرفتك بانتظار المتسابقين' : 'لديك تحدٍ جماعي جارٍ الآن'}
              </b>
              <span className="block text-xs text-[#78716c] dark:text-regalGold-300/75 mt-0.5 truncate">
                {effectiveActiveRoom.name || 'غرفة التحدي الجماعي'}
              </span>
            </div>
            <button
              type="button"
              onClick={resumeActiveRoom}
              className="px-3.5 py-2 rounded-xl bg-[#064e3b] hover:bg-[#065f46] text-white text-xs font-medium flex items-center gap-1.5 shrink-0 cursor-pointer active:scale-95 transition-all"
            >
              <span>العودة للتحدي</span>
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* 2. لديك تحدٍ لم يكتمل بعد (يظهر فقط إذا لم يكتمل التحدي) */}
        {showIncompleteAlert && (
          <div
            data-hub-banner="incomplete"
            className="mt-4 p-3.5 rounded-[18px] bg-[#fffbeb] dark:bg-obsidian-900 border-[0.5px] border-[#f59e0b]/40 dark:border-amber-500/35 flex items-center gap-3"
          >
            <span className="w-10 h-10 rounded-xl bg-[#fef3c7] dark:bg-amber-500/15 text-[#b45309] dark:text-amber-300 flex items-center justify-center shrink-0">
              <RotateCcw className="w-5 h-5" />
            </span>
            <div className="flex-1 min-w-0">
              <b className="block text-sm font-medium text-[#1c1917] dark:text-regalGold-100">لديك تحدٍ لم يكتمل بعد</b>
              <span className="block text-xs text-[#78716c] dark:text-regalGold-300/75 mt-0.5">أكمل من حيث توقفت</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setChallengeMode(incompleteChallenge.mode);
                if (incompleteChallenge.mode === 'normal') {
                  setCurrentChallengeIndex(incompleteChallenge.index);
                }
                setView('challenge');
              }}
              className="px-3.5 py-2 rounded-xl bg-[#064e3b] hover:bg-[#065f46] text-white text-xs font-medium flex items-center gap-1.5 shrink-0 cursor-pointer active:scale-95 transition-all"
            >
              <span>متابعة</span>
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <HubGroupLabel>استكشاف ثلاثي الأبعاد</HubGroupLabel>
        <HubGroup>
          <HubRow
            id="city-explore"
            icon={<Compass className="w-5 h-5" />}
            bg="#d1fae5"
            color="#065f46"
            title="الدخول إلى المدينة"
            badge={<HubBadge tone="amber">ثلاثية الأبعاد · فردي</HubBadge>}
            sub="تجوّل بحرية في مدينة متين ثلاثية الأبعاد ومعالمها التراثية"
            trailing={
              <span className="px-3 py-1.5 rounded-xl bg-[#064e3b] group-hover:bg-[#065f46] text-white text-xs font-medium inline-flex items-center gap-1.5 shrink-0 transition-colors">
                <span>الدخول إلى المدينة</span>
                <ArrowLeft className="w-3.5 h-3.5" />
              </span>
            }
            onClick={() => {
              const isTouch =
                typeof window !== 'undefined' &&
                (window.matchMedia?.('(pointer: coarse)')?.matches ||
                  'ontouchstart' in window ||
                  (navigator.maxTouchPoints || 0) > 0 ||
                  /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent));
              if (isTouch) {
                try {
                  const el = document.documentElement as any;
                  const req = el.requestFullscreen || el.webkitRequestFullscreen;
                  if (typeof req === 'function') {
                    Promise.resolve(req.call(el)).catch(() => {});
                  }
                } catch {}
                try {
                  const orientation = screen.orientation as any;
                  if (orientation && typeof orientation.lock === 'function') {
                    Promise.resolve(orientation.lock('landscape')).catch(() => {});
                  }
                } catch {}
              }
              setView('city');
            }}
          />
        </HubGroup>

        <HubGroupLabel>اليوم</HubGroupLabel>
        <HubGroup>
          <HubRow
            id="daily"
            icon={dailyDone ? <CheckCircle2 className="w-5 h-5" /> : <CalendarCheck className="w-5 h-5" />}
            bg="#d1fae5"
            color="#065f46"
            title="التحدي اليومي"
            badge={dailyDone ? <HubBadge>تم اليوم</HubBadge> : <HubBadge tone="stone">كل 24 ساعة</HubBadge>}
            sub={
              dailyDone ? (
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  <span>الموعد القادم:</span>
                  <span className="tabular-nums font-medium text-[#065f46] dark:text-holyEmerald-300">{timeLeft || 'غداً'}</span>
                </span>
              ) : (
                'إكمال الآية اليومية لتثبيت حفظ الورد ومضاعفة نقاطك'
              )
            }
            disabled={dailyDone}
            onClick={handleStartDaily}
          />
        </HubGroup>

        <HubGroupLabel>مع الآخرين</HubGroupLabel>
        <HubGroup>
          <HubRow
            id="group"
            icon={<Users className="w-5 h-5" />}
            bg="#fef3c7"
            color="#b45309"
            title="التحدي الجماعي"
            badge={
              <HubBadge>
                <span className="w-1.5 h-1.5 rounded-full bg-[#10b981] animate-pulse" />
                مباشر
              </HubBadge>
            }
            sub="سباق مباشر في غرف خاصة وعامة في المتشابهات والمعلومات الإسلامية"
            onClick={() => setView('group_join')}
          />
        </HubGroup>

        <HubGroupLabel>تدرّب وحدك</HubGroupLabel>
        <HubGroup>
          <HubRow
            id="skills"
            icon={<Target className="w-5 h-5" />}
            bg="#ccfbf1"
            color="#0f766e"
            title="تحدي المهارات"
            badge={<HubBadge tone="stone">{systemSettings.hideAudioChallenge ? 'مهارتان' : '3 مهارات'}</HubBadge>}
            sub={
              systemSettings.hideAudioChallenge
                ? 'إكمال المتشابهات القرآنية، وتحديد اسم السورة الكريمة'
                : 'تلاوة صوتية بالذكاء الاصطناعي، أو إكمال المتشابهات، أو اسم السورة'
            }
            onClick={() => {
              setIsSpeedMode(false);
              setView('skills_menu');
            }}
          />
          <HubRow
            id="speed"
            icon={<Timer className="w-5 h-5" />}
            bg="#ffe4e6"
            color="#be123c"
            title="تحدي السرعة"
            badge={<HubBadge tone="stone">{SPEED_MIN_SECONDS}–{SPEED_MAX_SECONDS} ثانية للسؤال</HubBadge>}
            sub="اختبار سرعة البديهة واستحضار الآيات المتشابهة مع العداد"
            onClick={() => {
              setIsSpeedMode(true);
              setView('speed_menu');
            }}
          />
          <HubRow
            id="islamic-quiz"
            icon={<GraduationCap className="w-5 h-5" />}
            bg="#e0e7ff"
            color="#4338ca"
            title="تحدي معلومات إسلامية"
            badge={<HubBadge tone="stone">5,820 سؤال</HubBadge>}
            sub="أسئلة في العقيدة، الفقه، السيرة، التفسير، والتاريخ"
            onClick={() => setView('islamic_quiz')}
          />
        </HubGroup>
      </HubScreen>
    </motion.div>
  );
};

export default ChallengesHubPage;
