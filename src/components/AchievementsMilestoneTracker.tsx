"use client";

import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Award,
  Trophy,
  CheckCircle2,
  Lock,
  Download,
  Eye,
    Star,
  Check,
  ShieldCheck,
  ChevronLeft,
  BookOpen,
  Scale,
  BookMarked,
  ScrollText,
  Lightbulb,
  Landmark,
  PenLine,
  Zap
} from 'lucide-react';
import { StreakFlame } from './StreakFlame';
import { supabase } from '../services/supabase';
import { ChallengeCertificate } from './ChallengeCertificate';
import { CertificateModal } from './CertificateModal';
import { MilestoneItem } from '../services/milestoneProgressService';
import { useAchievements } from '../hooks/useAchievements';

/**
 * A lucide icon and a calm circle color per achievement. The service keeps its
 * emoji field for other screens; this page never shows it.
 */
const MILESTONE_ICONS: Record<string, { Icon: React.ElementType; bg: string; fg: string }> = {
  ayah_100: { Icon: BookOpen, bg: '#d1fae5', fg: '#065f46' },
  figh_quiz: { Icon: Scale, bg: '#dbeafe', fg: '#1e3a8a' },
  surah_50: { Icon: BookMarked, bg: '#d1fae5', fg: '#065f46' },
  seerah_60: { Icon: ScrollText, bg: '#fef3c7', fg: '#92400e' },
  akida_bank: { Icon: ShieldCheck, bg: '#ede9fe', fg: '#4c1d95' },
  hadith_100: { Icon: ScrollText, bg: '#fef3c7', fg: '#92400e' },
  tafseer_100: { Icon: Lightbulb, bg: '#ffedd5', fg: '#9a3412' },
  history_conquests: { Icon: Landmark, bg: '#f5f5f4', fg: '#57534e' },
  arabic_language: { Icon: PenLine, bg: '#dbeafe', fg: '#1e3a8a' },
  daily_streak_30: { Icon: StreakFlame, bg: '#ffedd5', fg: '#9a3412' },
  speed_1000: { Icon: Zap, bg: '#ede9fe', fg: '#4c1d95' },
};
const MILESTONE_ICON_FALLBACK = { Icon: Award, bg: '#fef3c7', fg: '#92400e' };

export type { MilestoneItem };

interface AchievementsMilestoneTrackerProps {
  playerName?: string | null;
  playerUsername?: string | null;
  totalPoints?: number;
  cups?: number;
  userCertificates?: { category: string; date: string; name: string }[];
  onOpenCertificateModal?: (milestone: MilestoneItem) => void;
}

export const AchievementsMilestoneTracker: React.FC<AchievementsMilestoneTrackerProps> = ({
  playerName,
  playerUsername,
  totalPoints = 0,
  cups = 0,
  userCertificates = [],
  onOpenCertificateModal
}) => {
  // 1. حظر التعديل: استخراج اسم اللاعب المعتمد من قاعدة البيانات / الحساب الرسمي
  const verifiedPlayerName = useMemo(() => {
    return (
      playerName ||
      (typeof window !== 'undefined' && (
        localStorage.getItem('quran_user_triple_name') ||
        localStorage.getItem('quran_player_name') ||
        localStorage.getItem('quran_user_name')
      )) ||
      'علاء'
    );
  }, [playerName]);

  // حالة فتح نافذة معاينة وتحميل الشهادة المعتمدة
  const [activeCertMilestone, setActiveCertMilestone] = useState<MilestoneItem | null>(null);

  // استخدام Hook الإنجازات الموحد (Single Source of Truth)
  const {
    milestones,
    completedCount,
    totalCount,
    completionPercent,
    loading: isLoadingProgress
  } = useAchievements({
    username: playerUsername,
    playerName: playerName,
    uniquePlayerId: typeof window !== 'undefined' ? (localStorage.getItem('quran_unique_player_id') || localStorage.getItem('quran_player_id')) : null,
    isSelf: true
  });

  // معالجة الضغط على زر معاينة وتحميل الشهادة
  const handleOpenCertificate = (milestone: MilestoneItem) => {
    if (onOpenCertificateModal) {
      onOpenCertificateModal(milestone);
    } else {
      setActiveCertMilestone(milestone);
    }
  };

  return (
    <div className="w-full space-y-2 text-right" dir="rtl">
      {/* Summary: title, one line, then done / percent / one thin bar in one row */}
      <div data-achievements-summary className="bg-white rounded-2xl border-[0.5px] border-[#e7e0cc] p-3.5">
        <div className="flex items-center gap-2">
          <h3 className="text-base font-black text-slate-800">شهاداتي</h3>
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 shrink-0">
            توثيق رسمي
          </span>
        </div>
        <p className="text-xs text-slate-500 font-medium mt-1 truncate">
          شهادات تُمنح بإتمام التحديات والمسابقات
        </p>
        <div className="flex items-center gap-2.5 mt-3 text-xs font-bold text-slate-500">
          <span className="shrink-0">
            المكتملة{' '}
            <span className="font-mono font-black text-emerald-700 text-sm" dir="ltr">
              {completedCount}/{totalCount}
            </span>
          </span>
          <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-emerald-500 to-amber-500 rounded-full transition-all duration-700"
              style={{ width: `${completionPercent}%` }}
            />
          </div>
          <span className="shrink-0">
            نسبة الختم{' '}
            <span className="font-mono font-black text-amber-700 text-sm" dir="ltr">{completionPercent}%</span>
          </span>
        </div>
      </div>

      {/* The achievements: one compact card each */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {milestones.map((milestone) => {
          const currentProgress = milestone.currentProgress;
          const isUnlocked = milestone.isCompleted;
          const percent = milestone.percent;
          const { Icon, bg, fg } = MILESTONE_ICONS[milestone.id] ?? MILESTONE_ICON_FALLBACK;

          return (
            <div
              key={milestone.id}
              data-milestone-card={milestone.id}
              className={`bg-white rounded-2xl p-3 flex items-start gap-3 ${
                isUnlocked ? 'border border-amber-300' : 'border-[0.5px] border-[#e7e0cc]'
              }`}
            >
              <span
                className="w-11 h-11 rounded-full flex items-center justify-center shrink-0"
                style={{ background: bg, color: fg }}
              >
                <Icon className="w-5 h-5" aria-hidden="true" />
              </span>

              <div className="flex-1 min-w-0">
                <div className="flex items-start justify-between gap-2">
                  <h4 className="text-[13px] font-black text-slate-800 leading-snug line-clamp-2">
                    {milestone.title}
                  </h4>
                  {isUnlocked ? (
                    <span className="inline-flex items-center gap-0.5 text-[10px] font-black bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded-full shrink-0">
                      <CheckCircle2 className="w-3 h-3" />
                      <span>مكتمل</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-0.5 text-[10px] font-bold bg-slate-100 text-slate-500 px-1.5 py-0.5 rounded-full shrink-0">
                      <Lock className="w-3 h-3" />
                      <span>قيد القفل</span>
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-400 font-medium mt-0.5 truncate">{milestone.scope}</p>

                {/* Thin bar and the count in one row */}
                <div className="flex items-center gap-2 mt-2">
                  <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        isUnlocked ? 'bg-gradient-to-r from-emerald-500 to-amber-500' : 'bg-slate-400'
                      }`}
                      style={{ width: `${percent}%` }}
                    />
                  </div>
                  <span
                    className={`text-[11px] font-mono shrink-0 ${isUnlocked ? 'text-emerald-700 font-black' : 'text-slate-500 font-bold'}`}
                    dir="ltr"
                  >
                    {currentProgress}/{milestone.target}
                  </span>
                </div>

                {/* Only a finished achievement has a button: view and download */}
                {isUnlocked && (
                  <button
                    type="button"
                    onClick={() => handleOpenCertificate(milestone)}
                    className="mt-2 w-full py-1.5 px-3 rounded-lg bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 active:scale-98 text-white font-black text-[11px] transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>معاينة وتحميل الشهادة</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* ========================================================= */}
      {/* نافذة معاينة وتحميل الشهادة المعتمدة (CertificateModal) */}
      {/* ========================================================= */}
      {activeCertMilestone && (() => {
        const matchingCert = userCertificates.find((c: any) =>
          (activeCertMilestone.id === 'seerah_60' && c.category === 'seerah') ||
          (activeCertMilestone.id === 'figh_quiz' && c.category === 'general') ||
          c.category === activeCertMilestone.category ||
          (c as any).id === activeCertMilestone.id
        );
        const modalScore = (matchingCert as any)?.score || (activeCertMilestone as any).score || '100%';

        return (
          <CertificateModal
            isOpen={Boolean(activeCertMilestone)}
            onClose={() => setActiveCertMilestone(null)}
            playerName={verifiedPlayerName}
            challengeName={activeCertMilestone.title}
            score={modalScore}
            surahOrJuz={activeCertMilestone.scope}
            certificateId={`MTN-${activeCertMilestone.id.toUpperCase()}-${Math.floor(100000 + Math.random() * 900000)}`}
          />
        );
      })()}
    </div>
  );
};

export default AchievementsMilestoneTracker;
