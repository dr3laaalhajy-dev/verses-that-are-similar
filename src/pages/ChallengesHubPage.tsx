import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, ChartColumn, Gauge, GraduationCap, Radio, RotateCcw, Target, Timer } from 'lucide-react';
import { View } from '../types/challenges';
import { useApp } from '../contexts/AppContext';
import { router } from '../services/router';
import { GuideButton } from '../components/guide/GuideModal';
import { challengesGuide } from '../content/guide/challenges';
import { getSpeedQuestionDuration } from '../utils/challengeHelpers';

import { HubScreen, HubHeader, HubGroupLabel, HubGroup, HubRow, HubBadge } from '../components/hub/HubList';
import { CityCard, GroupChallengeCard } from '../components/hub/MainCards';
import { learningWindow } from '../lib/learningWindow';

/** Speed challenge time per question: easy .. hard (the game's own rule). */
const SPEED_MIN_SECONDS = getSpeedQuestionDuration({ level: 'easy' });
const SPEED_MAX_SECONDS = getSpeedQuestionDuration({ level: 'hard' });

export interface ChallengesHubPageProps {
  setView: (view: View) => void;
  incompleteChallenge: any;
  setChallengeMode: (mode: any) => void;
  setCurrentChallengeIndex: (index: number) => void;
  dailyCompleted: boolean;
  setIsSpeedMode: (isSpeed: boolean) => void;
  systemSettings: {
    hideAudioChallenge?: boolean;
    hideGroupChallenge?: boolean;
    [key: string]: any;
  };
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
  setIsSpeedMode,
  systemSettings,
  userId,
  activeRunningRoom,
  handleResumeActiveRoom
}) => {
  const app = useApp();

  // 1. حالة التحقق من الغرفة الجماعية النشطة (Active Room Rejoin)
  const [queriedActiveRoom, setQueriedActiveRoom] = useState<any | null>(null);

  useEffect(() => {
    if (systemSettings?.hideGroupChallenge) {
      setQueriedActiveRoom(null);
      return;
    }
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
  }, [userId, app?.playerUsername, app?.playerName, systemSettings?.hideGroupChallenge]);

  const effectiveActiveRoom = systemSettings?.hideGroupChallenge ? null : (activeRunningRoom || app?.activeRunningRoom || queriedActiveRoom);
  const effectiveResumeRoom = handleResumeActiveRoom || app?.handleResumeActiveRoom;
  // التحقق الشرطي من وجود تحدٍ غير مكتمل قابل للاستئناف
  const showIncompleteAlert = incompleteChallenge && (!dailyCompleted || incompleteChallenge.mode !== 'daily');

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
          <GuideButton topic={challengesGuide({ group: !systemSettings.hideGroupChallenge, city: !systemSettings.hideCity })} />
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

        {/* The two main things of the app (the founder may hide either) */}
        <div className="mt-4 space-y-3">
          {!systemSettings.hideGroupChallenge && <GroupChallengeCard onOpen={() => setView('group_join')} />}
          {!systemSettings.hideCity && <CityCard onOpen={() => setView('city')} />}
        </div>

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

        <HubGroupLabel>تقدّمي</HubGroupLabel>
        <HubGroup>
          <HubRow
            id="level"
            icon={<Gauge className="w-5 h-5" />}
            bg="#d1fae5"
            color="#065f46"
            title="مستواي في الحفظ"
            sub="أضعف سورك وأقواها، من إجاباتك في التحديات"
            onClick={() => learningWindow.open('level')}
          />
          <HubRow
            id="week"
            icon={<ChartColumn className="w-5 h-5" />}
            bg="#dbeafe"
            color="#1e3a8a"
            title="ملخص أسبوعي"
            sub="أسئلتك وصفحاتك كل يوم، مع صورة للمشاركة"
            onClick={() => learningWindow.open('week')}
          />
        </HubGroup>
      </HubScreen>
    </motion.div>
  );
};

export default ChallengesHubPage;
