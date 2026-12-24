import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X, UserPlus, UserCheck, Award, BookOpen, Trophy,
  Star, Copy, Check, Shield, UserRound, UserMinus, Loader2, CheckCircle2, Lock, Flag, Ban, Clock, MessageCircle
} from 'lucide-react';
import { StreakFlame } from '../StreakFlame';
import { CertificateModal } from '../CertificateModal';
import { CompletedAchievement } from '../../services/milestoneProgressService';
import { useAchievements } from '../../hooks/useAchievements';
import { supabase } from '../../services/supabase';
import { PlayerAvatar } from '../common/PlayerAvatar';
import { fetchPlayerAvatarId } from '../../lib/playerAvatar';
import { badgeStreak, withShownStreak, withStreakColumnsFallback } from '../../utils/streakDay';
import { useApp, toast } from '../../contexts/AppContext';
import { isBlockedPlayer, type BlockedPlayer } from '../../lib/playerBlocks';
import { BlockSheet, ReportSheet } from './PlayerSafetySheets';
import { appConfirm } from '../../lib/appDialog';
import { chatStore, useChat } from '../../lib/chatStore';

export interface PublicProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  targetPlayer: {
    id?: number;
    name?: string;
    username?: string | null;
    uniquePlayerId?: string | null;
  } | null;
  currentViewer: {
    id?: number;
    name?: string | null;
    username?: string | null;
    uniquePlayerId?: string | null;
  } | null;
  onFriendshipStatusChange?: () => void;
}

export const PublicProfileModal: React.FC<PublicProfileModalProps> = ({
  isOpen,
  onClose,
  targetPlayer,
  currentViewer,
  onFriendshipStatusChange
}) => {
  const [profileData, setProfileData] = useState<any>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [actionLoading, setActionLoading] = useState<boolean>(false);
  const [copiedId, setCopiedId] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedCertificate, setSelectedCertificate] = useState<any>(null);
  // Report and block (other players only): which sheet is open over the card.
  const [safetySheet, setSafetySheet] = useState<'report' | 'block' | null>(null);
  const app = useApp();
  const canChat = useChat().visible;
  const blockedPlayers: BlockedPlayer[] = app?.blockedPlayers || [];
  useEffect(() => { if (!isOpen) setSafetySheet(null); }, [isOpen]);

  // Body scroll lock when modal is open
  useEffect(() => {
    if (isOpen) {
      document.body.classList.add('overflow-hidden');
    } else {
      document.body.classList.remove('overflow-hidden');
    }
    return () => {
      document.body.classList.remove('overflow-hidden');
    };
  }, [isOpen]);

  // تحديد ما إذا كان الملف المعروض هو حساب المستخدم الحالي نفسه
  const isSelf = Boolean(
    profileData?.isSelf ||
    (currentViewer?.username && targetPlayer?.username && currentViewer.username.toLowerCase() === targetPlayer.username.toLowerCase()) ||
    (currentViewer?.uniquePlayerId && targetPlayer?.uniquePlayerId && currentViewer.uniquePlayerId.toLowerCase() === targetPlayer.uniquePlayerId.toLowerCase()) ||
    (currentViewer?.id && targetPlayer?.id && currentViewer.id === targetPlayer.id)
  );

  // استخدام Hook الإنجازات الموحد (Single Source of Truth) المشترك بين الإعدادات والملف الشخصي
  const {
    completedAchievements: earnedCertificates,
    loading: achievementsLoading,
    refresh: refreshAchievements
  } = useAchievements(
    isOpen && targetPlayer
      ? {
          userId: targetPlayer.id,
          username: targetPlayer.username,
          playerName: targetPlayer.name,
          uniquePlayerId: targetPlayer.uniquePlayerId,
          isSelf
        }
      : null
  );

  const fetchProfile = async () => {
    if (!targetPlayer) return;
    setLoading(true);
    setError(null);

    try {
      const targetParam = targetPlayer.id || targetPlayer.uniquePlayerId || targetPlayer.username || targetPlayer.name;
      const viewerParam = currentViewer?.id || currentViewer?.uniquePlayerId || currentViewer?.username || currentViewer?.name || '';

      if (!targetParam) {
        throw new Error('بيانات اللاعب غير متوفرة');
      }

      let fetchedPlayer: any = null;
      let fetchedCertificates: any[] = [];
      let fetchedWird: any = null;
      let fetchedKhatma: any = null;
      let friendshipStatus = (targetPlayer as any).status || 'NONE';
      let friendshipId = null;

      // 1. Direct Supabase Query (Reliable everywhere: Android WebView, iOS, and Web)
      try {
        const orParts: string[] = [];
        if (targetPlayer.id && /^\d+$/.test(String(targetPlayer.id))) orParts.push(`id.eq.${targetPlayer.id}`);
        if (targetPlayer.uniquePlayerId) orParts.push(`uniquePlayerId.eq.${targetPlayer.uniquePlayerId}`);
        if (targetPlayer.username) orParts.push(`username.eq.${targetPlayer.username}`);
        if (targetPlayer.name) orParts.push(`name.eq.${targetPlayer.name}`);

        if (orParts.length > 0) {
          // "lastStreakDay" / "bestStreak" (08 SQL) when the database has them; else the old select.
          const { data: dbData, error: dbErr } = await withStreakColumnsFallback(
            () => supabase
              .from('players')
              .select('id, name, username, uniquePlayerId, points, cups, streak, lastStreakDay, bestStreak, activeFrame, equippedNameColor, seerahCompleted, generalCompleted, quranCompleted, completedChallengeIds, createdAt')
              .or(orParts.join(','))
              .limit(1)
              .maybeSingle(),
            () => supabase
              .from('players')
              .select('id, name, username, uniquePlayerId, points, cups, streak, activeFrame, equippedNameColor, seerahCompleted, generalCompleted, quranCompleted, completedChallengeIds, createdAt')
              .or(orParts.join(','))
              .limit(1)
              .maybeSingle()
          );

          if (!dbErr && dbData) {
            // A broken streak (a whole day missed) shows as 0.
            fetchedPlayer = withShownStreak(dbData);
          }

          // Fetch dynamic certificates from certificates table
          try {
            const certIdentifiers = [
              targetPlayer.uniquePlayerId,
              targetPlayer.id ? String(targetPlayer.id) : null,
              targetPlayer.username,
              targetPlayer.name,
              fetchedPlayer?.uniquePlayerId,
              fetchedPlayer?.id ? String(fetchedPlayer.id) : null,
              fetchedPlayer?.username,
              fetchedPlayer?.name
            ].filter(Boolean) as string[];

            if (certIdentifiers.length > 0) {
              const { data: certRows } = await supabase
                .from('certificates')
                .select('category, score, title, serial, total_correct, total_questions')
                .in('user_id', certIdentifiers);

              if (certRows && certRows.length > 0) {
                fetchedCertificates = certRows;
              }
            }
          } catch (_) {}
        }
      } catch (sbErr) {
        console.warn('[PublicProfileModal] Supabase direct query notice:', sbErr);
      }

      // 2. Fetch friendship status & API profile if reachable
      try {
        const res = await fetch(`/api/friends?action=profile&targetId=${encodeURIComponent(String(targetParam))}&viewerId=${encodeURIComponent(String(viewerParam))}`);
        if (res.ok) {
          const data = await res.json();
          if (data?.player) {
            fetchedPlayer = { ...fetchedPlayer, ...data.player };
          }
          if (data?.earnedCertificates) {
            fetchedCertificates = data.earnedCertificates;
          }
          if (data?.wird) {
            fetchedWird = data.wird;
          }
          if (data?.khatma) {
            fetchedKhatma = data.khatma;
          }
          if (data?.friendshipStatus) {
            friendshipStatus = data.friendshipStatus;
          }
          if (data?.friendshipId) {
            friendshipId = data.friendshipId;
          }
        }
      } catch (apiErr) {
        console.warn('[PublicProfileModal] Profile API fallback to direct data:', apiErr);
      }

      // Preset picture: the profile API sends it; else one small direct read (null if 09 SQL not run).
      if (fetchedPlayer && fetchedPlayer.avatarId === undefined) {
        fetchedPlayer = { ...fetchedPlayer, avatarId: (await fetchPlayerAvatarId(fetchedPlayer.id)) ?? (targetPlayer as any).avatarId ?? null };
      }

      // Merge and set profile data
      const finalPlayer = fetchedPlayer || {
        id: targetPlayer.id,
        name: targetPlayer.name || 'لاعب',
        username: targetPlayer.username || null,
        uniquePlayerId: targetPlayer.uniquePlayerId || null,
        points: (targetPlayer as any).points || (targetPlayer as any).totalPoints || 0,
        cups: (targetPlayer as any).cups || (targetPlayer as any).trophiesCount || 0,
        streak: (targetPlayer as any).streak || (targetPlayer as any).streakCount || 0,
        activeFrame: (targetPlayer as any).activeFrame || null,
        equippedNameColor: (targetPlayer as any).equippedNameColor || null,
        seerahCompleted: (targetPlayer as any).seerahCompleted || false,
        generalCompleted: (targetPlayer as any).generalCompleted || false,
        quranCompleted: (targetPlayer as any).quranCompleted || false,
        completedChallengeIds: (targetPlayer as any).completedChallengeIds || [],
        createdAt: (targetPlayer as any).createdAt || (targetPlayer as any).since || new Date().toISOString()
      };

      setProfileData({
        player: finalPlayer,
        wird: fetchedWird,
        khatma: fetchedKhatma,
        earnedCertificates: fetchedCertificates,
        friendshipStatus,
        friendshipId,
        isSelf
      });
    } catch (err: any) {
      console.warn('Error fetching public profile, utilizing targetPlayer fallback:', err);
      // Fallback gracefully to targetPlayer data so modal never breaks
      setProfileData({
        player: {
          id: targetPlayer.id,
          name: targetPlayer.name || 'لاعب',
          username: targetPlayer.username || null,
          uniquePlayerId: targetPlayer.uniquePlayerId || null,
          points: (targetPlayer as any).points || (targetPlayer as any).totalPoints || 0,
          cups: (targetPlayer as any).cups || (targetPlayer as any).trophiesCount || 0,
          streak: (targetPlayer as any).streak || (targetPlayer as any).streakCount || 0,
          activeFrame: (targetPlayer as any).activeFrame || null,
          equippedNameColor: (targetPlayer as any).equippedNameColor || null,
          seerahCompleted: (targetPlayer as any).seerahCompleted || false,
          generalCompleted: (targetPlayer as any).generalCompleted || false,
          quranCompleted: (targetPlayer as any).quranCompleted || false,
          completedChallengeIds: (targetPlayer as any).completedChallengeIds || [],
          createdAt: (targetPlayer as any).createdAt || (targetPlayer as any).since || new Date().toISOString()
        },
        wird: null,
        friendshipStatus: (targetPlayer as any).status || 'ACCEPTED',
        isSelf: false
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && targetPlayer) {
      fetchProfile();
      refreshAchievements();
    } else {
      setProfileData(null);
      setSelectedCertificate(null);
    }
  }, [isOpen, targetPlayer]);

  const handleCopyId = () => {
    const idToCopy = profileData?.player?.uniquePlayerId || targetPlayer?.uniquePlayerId;
    if (idToCopy) {
      navigator.clipboard.writeText(idToCopy);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 2000);
    }
  };

  const handleSendFriendRequest = async () => {
    if (!currentViewer || !profileData?.player) return;
    setActionLoading(true);
    try {
      const requesterId = currentViewer.uniquePlayerId || currentViewer.username || currentViewer.name;
      const targetId = profileData.player.uniquePlayerId || profileData.player.username || profileData.player.name;

      const res = await fetch('/api/friends', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'send-request',
          requesterId,
          targetId
        })
      });
      const data = await res.json();
      if (res.ok) {
        setProfileData((prev: any) => ({
          ...prev,
          friendshipStatus: data.status || 'PENDING_SENT'
        }));
        if (onFriendshipStatusChange) onFriendshipStatusChange();
      } else {
        toast.error(data?.error || 'تعذر تنفيذ الطلب');
      }
    } catch (e) {
      console.error('Error sending friend request:', e);
    } finally {
      setActionLoading(false);
    }
  };

  const handleRespondRequest = async (response: 'ACCEPT' | 'DECLINE') => {
    if (!currentViewer || !profileData?.player) return;
    setActionLoading(true);
    try {
      const res = await fetch('/api/friends', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'respond-request',
          viewerId: currentViewer.uniquePlayerId || currentViewer.username || currentViewer.name,
          friendshipId: profileData.friendshipId,
          requesterId: profileData.player.id,
          response
        })
      });
      const data = await res.json();
      if (res.ok) {
        setProfileData((prev: any) => ({
          ...prev,
          friendshipStatus: data.status || (response === 'ACCEPT' ? 'ACCEPTED' : 'NONE')
        }));
        if (onFriendshipStatusChange) onFriendshipStatusChange();
      } else {
        toast.error(data?.error || 'تعذر تنفيذ الطلب');
      }
    } catch (e) {
      console.error('Error responding to friend request:', e);
    } finally {
      setActionLoading(false);
    }
  };

  const handleRemoveFriend = async () => {
    if (!currentViewer || !profileData?.player) return;
    const confirmed = await appConfirm('هل أنت متأكد من رغبتك في إزالة الصداقة؟', {
      title: 'إزالة الصداقة',
      tone: 'danger',
      confirmLabel: 'إزالة الصداقة',
      cancelLabel: 'إلغاء',
    });
    if (!confirmed) return;

    setActionLoading(true);
    try {
      const res = await fetch('/api/friends', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'remove-friend',
          viewerId: currentViewer.uniquePlayerId || currentViewer.username || currentViewer.name,
          friendId: profileData.player.id
        })
      });
      if (res.ok) {
        setProfileData((prev: any) => ({
          ...prev,
          friendshipStatus: 'NONE'
        }));
        if (onFriendshipStatusChange) onFriendshipStatusChange();
      } else {
        const data = await res.json().catch(() => null);
        toast.error(data?.error || 'تعذر تنفيذ الطلب');
      }
    } catch (e) {
      console.error('Error removing friend:', e);
    } finally {
      setActionLoading(false);
    }
  };

  // Derive all certificates earned by the target player
  const displayedCertificates: CompletedAchievement[] = useMemo(() => {
    const list: CompletedAchievement[] = [];
    const seenIds = new Set<string>();

    const addCert = (c: any) => {
      if (!c || !c.id || seenIds.has(c.id)) return;
      seenIds.add(c.id);
      list.push(c);
    };

    const p = profileData?.player || targetPlayer;
    if (p) {
      const serialSuffix = p.uniquePlayerId || p.username || (p.id ? String(p.id) : 'CERT');

      // 1. Seerah Quiz Certificate (completed or activeFrame is seerah)
      if (p.seerahCompleted || p.activeFrame === 'seerah') {
        const foundSeerah = (profileData?.earnedCertificates || []).find((c: any) => c.category === 'seerah' || c.id === 'seerah_60');
        let seerahScore = foundSeerah?.score;
        if (!seerahScore && isSelf && typeof window !== 'undefined') {
          try {
            const localCerts = JSON.parse(localStorage.getItem('quran_user_certificates') || '[]');
            seerahScore = localCerts.find((c: any) => c.category === 'seerah')?.score;
          } catch (_) {}
        }

        addCert({
          id: 'seerah_60',
          title: 'إتمام 60 سؤالاً في السيرة النبوية الشريفة',
          category: 'السيرة النبوية',
          scope: 'العهد المكي والمدني والغزوات',
          score: seerahScore || '100%',
          icon: '📜',
          rank: 'عالم بالسيرة النبوية',
          target: 60,
          userProgress: 60,
          targetGoal: 60,
          serial: `MTN-SEERAH_60-${serialSuffix}`
        });
      }

      // 2. Fiqh & General Islamic Knowledge Certificate (completed or activeFrame is general)
      if (p.generalCompleted || p.activeFrame === 'general') {
        const foundGeneral = (profileData?.earnedCertificates || []).find((c: any) => c.category === 'general' || c.id === 'figh_quiz');
        let generalScore = foundGeneral?.score;
        if (!generalScore && isSelf && typeof window !== 'undefined') {
          try {
            const localCerts = JSON.parse(localStorage.getItem('quran_user_certificates') || '[]');
            generalScore = localCerts.find((c: any) => c.category === 'general')?.score;
          } catch (_) {}
        }

        addCert({
          id: 'figh_quiz',
          title: 'ختم مسابقة الفقه والمعلومات الإسلامية',
          category: 'الفقه الإسلامي',
          scope: 'العبادات والمعاملات',
          score: generalScore || '100%',
          icon: '⚖️',
          rank: 'فقيه متقن ومتميز',
          target: 100,
          userProgress: 100,
          targetGoal: 100,
          serial: `MTN-FIGH_QUIZ-${serialSuffix}`
        });
      }

      // 3. Quran Challenges Certificate (100 questions completed)
      const completedIds = Array.isArray(p.completedChallengeIds) ? p.completedChallengeIds : [];
      if (p.quranCompleted || completedIds.length >= 100) {
        addCert({
          id: 'ayah_100',
          title: 'إتمام 100 سؤال في تحدي إكمال الآية',
          category: 'علوم القرآن',
          scope: 'كامل القرآن الكريم',
          score: '100%',
          icon: '📖',
          rank: 'حافظ متقن',
          target: 100,
          userProgress: Math.max(100, completedIds.length),
          targetGoal: 100,
          serial: `MTN-AYAH_100-${serialSuffix}`
        });
      }

      // 4. Daily Streak (30 days): from the best streak ever, so the badge stays after a break.
      const bestStreak = badgeStreak(p);
      if (bestStreak >= 30) {
        addCert({
          id: 'daily_streak_30',
          title: 'سلسلة 30 يوماً متتالية في التحدي اليومي',
          category: 'المثابرة والهمة',
          scope: 'الشهر القرآني المبارك',
          score: `${bestStreak} يوماً`,
          icon: '🔥',
          rank: 'فارس المداومة',
          target: 30,
          userProgress: bestStreak,
          targetGoal: 30,
          serial: `MTN-DAILY_STREAK_30-${serialSuffix}`
        });
      }

      // 5. Speed Challenge (1000 points)
      if ((p.points || 0) >= 1000) {
        addCert({
          id: 'speed_1000',
          title: 'المركز الأول و1000 نقطة في تحدي السرعة',
          category: 'تحديات الصدارة',
          scope: 'سرعة البديهة في المتشابهات',
          score: `${p.points} نقطة`,
          icon: '⚡',
          rank: 'سريع البديهة المتقن',
          target: 1000,
          userProgress: p.points,
          targetGoal: 1000,
          serial: `MTN-SPEED_1000-${serialSuffix}`
        });
      }
    }

    // Include any certificates derived from useAchievements hook
    (earnedCertificates || []).forEach(addCert);

    // Include any certificates returned by profileData
    (profileData?.earnedCertificates || []).forEach(addCert);

    return list;
  }, [earnedCertificates, profileData, targetPlayer]);

  if (!isOpen) return null;

  const player = profileData?.player || targetPlayer;
  const wird = profileData?.wird;
  const khatma = profileData?.khatma;
  const friendshipStatus = profileData?.friendshipStatus || 'NONE';
  const activeFrame = player?.activeFrame;
  const safetyTargetId = Number(player?.id ?? targetPlayer?.id);
  const canReportOrBlock = !isSelf && !loading && Number.isSafeInteger(safetyTargetId) && safetyTargetId > 0;
  const isTargetBlocked = canReportOrBlock && isBlockedPlayer({ id: safetyTargetId, username: player?.username, uniquePlayerId: player?.uniquePlayerId }, blockedPlayers);
  const onBlockChanged = (nowBlocked: boolean) => {
    if (nowBlocked) {
      // The server removed the friendship and pending requests between them.
      app?.setBlockedPlayers?.((prev: BlockedPlayer[]) => [
        ...prev.filter((b) => b.id !== safetyTargetId),
        { id: safetyTargetId, name: player?.name || '', username: player?.username || '', uniquePlayerId: player?.uniquePlayerId || null },
      ]);
      setProfileData((prev: any) => (prev ? { ...prev, friendshipStatus: 'NONE', friendshipId: null } : prev));
    } else {
      app?.setBlockedPlayers?.((prev: BlockedPlayer[]) => prev.filter((b) => b.id !== safetyTargetId));
    }
    void app?.refreshBlockedPlayers?.();
    if (onFriendshipStatusChange) onFriendshipStatusChange();
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/50 backdrop-blur-xs overflow-y-auto" dir="rtl">
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 12 }}
          className="relative w-full max-w-md bg-[#fdfbf7] dark:bg-obsidian-950 rounded-[20px] shadow-xl border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/25 overflow-hidden flex flex-col max-h-[90dvh] text-[#1c1917] dark:text-regalGold-100"
        >
          {/* 1. Settings-Aligned Top Header Bar */}
          <div className="px-4 py-3 bg-white dark:bg-obsidian-900 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-[10px] bg-[#d1fae5] text-[#065f46] dark:bg-holyEmerald-500/15 dark:text-holyEmerald-300 flex items-center justify-center shrink-0">
                <UserRound className="w-4 h-4" aria-hidden="true" />
              </div>
              <span className="text-sm sm:text-base font-bold text-[#1c1917] dark:text-regalGold-100 truncate">
                الملف الشخصي للاعب
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق الملف الشخصي"
              className="w-8 h-8 rounded-full bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#78716c] dark:text-regalGold-200 hover:text-[#1c1917] flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* 2. Scrollable Settings-Style Body */}
          <div className="p-3.5 sm:p-4 overflow-y-auto space-y-3 flex-1">
            {/* Player Identity Card (matching SettingsMenu Profile Card) */}
            <div className="bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 p-4 flex flex-col items-center text-center">
              <div className="relative w-20 h-20 sm:w-22 sm:h-22 flex items-center justify-center mb-2.5">
                <div className="w-[72px] h-[72px] sm:w-20 sm:h-20 rounded-full bg-[#064e3b] dark:bg-holyEmerald-600 text-white font-bold text-2xl sm:text-3xl flex items-center justify-center border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/30 relative overflow-hidden">
                  <PlayerAvatar avatarId={player?.avatarId ?? (targetPlayer as any)?.avatarId} name={player?.name} />
                </div>

                {/* Achievement Frame Overlay */}
                {activeFrame === 'seerah' ? (
                  <div className="absolute inset-0 rounded-full pointer-events-none bg-[url('/golden_seerah_achievement_frame.webp')] bg-center bg-no-repeat bg-contain scale-110" />
                ) : activeFrame === 'general' ? (
                  <div className="absolute inset-0 rounded-full pointer-events-none bg-[url('/golden_general_achievement_frame.webp')] bg-center bg-no-repeat bg-contain scale-110" />
                ) : null}
              </div>

              <h3
                className="text-lg sm:text-xl font-bold text-[#1c1917] dark:text-regalGold-100 leading-tight"
                style={player?.equippedNameColor ? { color: player.equippedNameColor } : undefined}
              >
                {player?.name || 'لاعب'}
              </h3>

              {player?.uniquePlayerId && (
                <button
                  type="button"
                  onClick={handleCopyId}
                  title="انقر لنسخ المعرّف"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 mt-2 rounded-[9px] bg-[#fef3c7] dark:bg-amber-500/15 border-[0.5px] border-[#fde68a] dark:border-amber-500/25 text-[#92400e] dark:text-amber-300 font-mono font-bold text-[11px] hover:brightness-95 transition-all cursor-pointer"
                >
                  <span>ID: {player.uniquePlayerId}</span>
                  {copiedId ? (
                    <Check className="w-3.5 h-3.5 text-[#065f46] dark:text-holyEmerald-400" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                </button>
              )}
            </div>

            {loading ? (
              <div className="py-10 text-center bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20">
                <Loader2 className="w-7 h-7 animate-spin mx-auto text-[#064e3b] dark:text-holyEmerald-400 mb-2" />
                <p className="text-xs text-[#78716c] dark:text-regalGold-300/75 font-medium">جاري تحميل إحصائيات اللاعب...</p>
              </div>
            ) : error && !player ? (
              <div className="p-3 bg-[#fee2e2] dark:bg-rose-500/15 border-[0.5px] border-[#fecaca] text-[#b91c1c] dark:text-rose-300 text-xs rounded-[14px] text-center font-bold">
                {error}
              </div>
            ) : (
              <>
                {/* 3. Compact 3-Metric Tiles */}
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="p-2.5 sm:p-3 rounded-[16px] bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 flex flex-col items-center justify-center">
                    <span className="w-7 h-7 rounded-[9px] bg-[#fef3c7] dark:bg-amber-500/15 text-[#92400e] dark:text-amber-300 flex items-center justify-center mb-1.5">
                      <Star className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                    </span>
                    <span className="text-lg sm:text-xl font-bold text-[#1c1917] dark:text-regalGold-100 tabular-nums leading-none">
                      {player?.points || 0}
                    </span>
                    <span className="text-[11px] font-medium text-[#78716c] dark:text-regalGold-300/75 mt-1">
                      النقاط
                    </span>
                  </div>

                  <div className="p-2.5 sm:p-3 rounded-[16px] bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 flex flex-col items-center justify-center">
                    <span className="w-7 h-7 rounded-[9px] bg-[#fef9c3] dark:bg-yellow-500/15 text-[#854d0e] dark:text-yellow-300 flex items-center justify-center mb-1.5">
                      <Trophy className="w-3.5 h-3.5" aria-hidden="true" />
                    </span>
                    <span className="text-lg sm:text-xl font-bold text-[#1c1917] dark:text-regalGold-100 tabular-nums leading-none">
                      {player?.cups || 0}
                    </span>
                    <span className="text-[11px] font-medium text-[#78716c] dark:text-regalGold-300/75 mt-1">
                      الكؤوس
                    </span>
                  </div>

                  <div className="p-2.5 sm:p-3 rounded-[16px] bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 flex flex-col items-center justify-center">
                    <span className="w-7 h-7 rounded-[9px] bg-[#ffedd5] dark:bg-orange-500/15 text-[#9a3412] dark:text-orange-300 flex items-center justify-center mb-1.5">
                      <StreakFlame className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                    </span>
                    <span className="text-lg sm:text-xl font-bold text-[#1c1917] dark:text-regalGold-100 tabular-nums leading-none">
                      {player?.streak || 0}
                    </span>
                    <span className="text-[11px] font-medium text-[#78716c] dark:text-regalGold-300/75 mt-1">
                      الشعلة
                    </span>
                  </div>
                </div>

                {/* 4. Certificates Card */}
                <div className="bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-[#1c1917] dark:text-regalGold-100">
                      <span className="w-7 h-7 rounded-[9px] bg-[#fef3c7] dark:bg-amber-500/15 text-[#92400e] dark:text-amber-300 flex items-center justify-center shrink-0">
                        <Award className="w-4 h-4" aria-hidden="true" />
                      </span>
                      <span>شهادات وإنجازات اللاعب</span>
                    </div>
                    {displayedCertificates.length > 0 && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-[#fef3c7] text-[#92400e] dark:bg-amber-500/15 dark:text-amber-300 tabular-nums">
                        {displayedCertificates.length} معتمدة
                      </span>
                    )}
                  </div>

                  {displayedCertificates.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      {displayedCertificates.map((cert) => (
                        <button
                          key={cert.id}
                          type="button"
                          onClick={() => setSelectedCertificate(cert)}
                          className="p-2.5 rounded-[12px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 bg-[#faf8f2] dark:bg-obsidian-850 hover:border-[#065f46]/50 text-[#1c1917] dark:text-regalGold-100 transition-colors text-right flex items-center justify-between gap-2 active:scale-[0.99] cursor-pointer group"
                          title="اضغط لعرض الشهادة بالحجم الكامل والتحميل"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="w-8 h-8 rounded-[9px] bg-[#fef3c7] dark:bg-amber-500/15 text-[#92400e] dark:text-amber-300 flex items-center justify-center shrink-0">
                              <Award className="w-4 h-4" aria-hidden="true" />
                            </span>
                            <div className="min-w-0">
                              <div className="font-bold text-[11px] leading-tight text-[#1c1917] dark:text-regalGold-100 truncate">
                                {cert.title}
                              </div>
                              <div className="text-[10px] font-medium text-[#065f46] dark:text-holyEmerald-400 flex items-center gap-1 mt-0.5">
                                <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                                <span>مُجاز ومُعتمد رسمياً</span>
                              </div>
                            </div>
                          </div>
                          <span className="text-[10px] font-bold font-mono text-[#92400e] dark:text-amber-300 bg-[#fef3c7] dark:bg-amber-500/15 px-2 py-0.5 rounded-md shrink-0 tabular-nums">
                            {cert.score || '100%'}
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="p-3 rounded-[12px] border border-dashed border-[#e7e0cc] dark:border-regalGold-500/20 text-center bg-[#faf8f2] dark:bg-obsidian-850">
                      <Lock className="w-4 h-4 text-[#a8a29e] mx-auto mb-1" aria-hidden="true" />
                      <p className="text-xs font-bold text-[#1c1917] dark:text-regalGold-200">
                        لم يحصل اللاعب على شهادات معتمدة بعد
                      </p>
                      <p className="text-[10px] text-[#78716c] dark:text-regalGold-300/70 mt-0.5">
                        تُمنح تلقائياً فور إتمام أي من المسابقات القرآنية بنسبة 100%
                      </p>
                    </div>
                  )}
                </div>

                {/* 5. Khatma & Wird Grouped Card */}
                <div className="bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 overflow-hidden divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15">
                  {/* Khatma */}
                  <div className="p-3.5 space-y-2" data-testid="profile-khatma">
                    <div className="flex items-center gap-2 text-xs font-bold text-[#1c1917] dark:text-regalGold-100">
                      <span className="w-7 h-7 rounded-[9px] bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-300 flex items-center justify-center shrink-0">
                        <BookOpen className="w-4 h-4" aria-hidden="true" />
                      </span>
                      <span>ختمة التلاوة</span>
                    </div>
                    {khatma ? (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-xs text-[#78716c] dark:text-regalGold-300/80">
                          <span>الصفحات المقروءة: <strong className="font-bold text-[#065f46] dark:text-holyEmerald-300 tabular-nums">{khatma.pagesRead}</strong> من {khatma.totalPages}</span>
                          <span className="text-[11px] tabular-nums">الختمات المكتملة: <strong className="font-bold text-[#1c1917] dark:text-regalGold-100">{khatma.completedCount}</strong></span>
                        </div>
                        <div className="w-full bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/15 h-2 rounded-full overflow-hidden">
                          <div
                            className="bg-[#064e3b] dark:bg-holyEmerald-500 h-full rounded-full transition-all duration-500"
                            style={{ width: `${khatma.percentage}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-[#78716c] dark:text-regalGold-300/75">
                          <span>نسبة الإنجاز في الختمة الحالية</span>
                          <span className="font-bold text-[#1c1917] dark:text-regalGold-100 font-mono tabular-nums">{khatma.percentage}%</span>
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs text-[#78716c] dark:text-regalGold-300/70">لا يوجد تقدّم مسجّل في الختمة بعد</p>
                    )}
                  </div>

                  {/* Daily Wird */}
                  <div className="p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-bold text-[#1c1917] dark:text-regalGold-100">
                        <span className="w-7 h-7 rounded-[9px] bg-[#dbeafe] dark:bg-sky-500/15 text-[#1e3a8a] dark:text-sky-300 flex items-center justify-center shrink-0">
                          <BookOpen className="w-4 h-4" aria-hidden="true" />
                        </span>
                        <span>الورد القرآني اليومي</span>
                      </div>
                      {wird?.isActive && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-[#d1fae5] text-[#065f46] dark:bg-holyEmerald-500/15 dark:text-holyEmerald-300">
                          ورد نشط
                        </span>
                      )}
                    </div>

                    {wird?.hasWird ? (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-xs text-[#78716c] dark:text-regalGold-300/80">
                          <span>السورة الحالية: <strong className="font-bold text-[#065f46] dark:text-holyEmerald-300">{wird.currentSurah}</strong></span>
                          <span className="text-[11px] tabular-nums">الصفحة {wird.currentPage} من 604</span>
                        </div>

                        <div className="w-full bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/15 h-2 rounded-full overflow-hidden">
                          <div
                            className="bg-[#064e3b] dark:bg-holyEmerald-500 h-full rounded-full transition-all duration-500"
                            style={{ width: `${wird.completionPercentage}%` }}
                          />
                        </div>

                        <div className="flex items-center justify-between text-[11px] text-[#78716c] dark:text-regalGold-300/75">
                          <span>موضع جدول الورد</span>
                          <span className="font-bold text-[#1c1917] dark:text-regalGold-100 font-mono tabular-nums">{wird.completionPercentage}%</span>
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs text-[#78716c] dark:text-regalGold-300/70">
                        اللاعب لم يقم بتفعيل الورد القرآني بعد
                      </p>
                    )}
                  </div>
                </div>

                {/* Friendship Action Buttons: Proportional, responsive & balanced */}
                <div className="pt-0.5">
                  {isTargetBlocked ? (
                    <div data-profile-blocked className="w-full py-2.5 px-4 bg-[#faf8f2] dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 rounded-[12px] text-center text-xs font-bold text-[#78716c] dark:text-regalGold-200 flex items-center justify-center gap-1.5">
                      <Ban className="w-4 h-4 text-[#b91c1c]" />
                      <span>حظرت هذا اللاعب</span>
                    </div>
                  ) : isSelf ? (
                    <div className="w-full py-2.5 px-4 bg-[#d1fae5]/60 dark:bg-holyEmerald-500/15 border-[0.5px] border-[#065f46]/20 dark:border-holyEmerald-400/25 rounded-[12px] text-center text-xs font-bold text-[#065f46] dark:text-holyEmerald-300 flex items-center justify-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>هذا حسابك الشخصي</span>
                    </div>
                  ) : friendshipStatus === 'ACCEPTED' ? (
                    <div className="flex items-center gap-2">
                      <div className="flex-1 py-2.5 bg-[#d1fae5]/60 dark:bg-holyEmerald-500/15 border-[0.5px] border-[#065f46]/20 dark:border-holyEmerald-400/25 rounded-[12px] text-center text-xs font-bold text-[#065f46] dark:text-holyEmerald-300 flex items-center justify-center gap-1.5">
                        <UserCheck className="w-4 h-4" />
                        <span>أنتم أصدقاء</span>
                      </div>
                      {canChat && (
                        <button
                          type="button"
                          onClick={() => chatStore.openThread(player)}
                          className="flex-1 py-2.5 bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white rounded-[12px] text-xs font-bold transition-colors active:scale-[0.98] flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <MessageCircle className="w-4 h-4" aria-hidden="true" />
                          <span>مراسلة</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleRemoveFriend}
                        disabled={actionLoading}
                        title="إلغاء الصداقة"
                        className="p-2.5 rounded-[12px] border-[0.5px] border-[#fecaca] bg-[#fee2e2]/60 text-[#b91c1c] hover:bg-[#fee2e2] dark:bg-rose-500/15 dark:border-rose-500/25 dark:text-rose-300 transition-colors cursor-pointer shrink-0"
                      >
                        <UserMinus className="w-4 h-4" />
                      </button>
                    </div>
                  ) : friendshipStatus === 'PENDING_SENT' ? (
                    <div className="w-full py-2.5 bg-[#fef3c7] dark:bg-amber-500/15 border-[0.5px] border-[#fde68a] dark:border-amber-500/25 rounded-[12px] text-center text-xs font-bold text-[#92400e] dark:text-amber-300 flex items-center justify-center gap-1.5">
                      <Clock className="w-4 h-4" />
                      <span>تم إرسال طلب الصداقة</span>
                    </div>
                  ) : friendshipStatus === 'PENDING_RECEIVED' ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleRespondRequest('ACCEPT')}
                        disabled={actionLoading}
                        className="flex-1 py-2.5 bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white rounded-[12px] text-xs font-bold transition-colors active:scale-[0.98] flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <UserCheck className="w-4 h-4" />
                        <span>قبول الصداقة</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRespondRequest('DECLINE')}
                        disabled={actionLoading}
                        className="py-2.5 px-4 bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#78716c] dark:text-regalGold-200 rounded-[12px] text-xs font-bold transition-colors cursor-pointer"
                      >
                        رفض
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={handleSendFriendRequest}
                      disabled={actionLoading}
                      className="w-full py-2.5 bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white rounded-[12px] text-xs sm:text-sm font-bold transition-colors active:scale-[0.98] flex items-center justify-center gap-2 cursor-pointer"
                    >
                      {actionLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
                      <span>إضافة كصديق</span>
                    </button>
                  )}
                  {canReportOrBlock && (
                    <div className="flex items-center justify-center gap-2 mt-2" data-profile-safety>
                      <button
                        type="button"
                        onClick={() => setSafetySheet('report')}
                        className="flex-1 py-2 rounded-[12px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 bg-white dark:bg-obsidian-900 text-[#78716c] dark:text-regalGold-200 hover:bg-[#faf8f2] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Flag className="w-3.5 h-3.5" />
                        <span>إبلاغ</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setSafetySheet('block')}
                        className="flex-1 py-2 rounded-[12px] border-[0.5px] border-[#fecaca] dark:border-rose-500/25 bg-[#fee2e2]/40 dark:bg-rose-500/10 text-[#b91c1c] dark:text-rose-300 hover:bg-[#fee2e2] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        <span>{isTargetBlocked ? 'إلغاء الحظر' : 'حظر'}</span>
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
          {canReportOrBlock && safetySheet === 'report' && (
            <ReportSheet
              target={{ id: safetyTargetId, name: player?.name, username: player?.username }}
              onClose={() => setSafetySheet(null)}
            />
          )}
          {canReportOrBlock && safetySheet === 'block' && (
            <BlockSheet
              target={{ id: safetyTargetId, name: player?.name, username: player?.username }}
              isBlocked={isTargetBlocked}
              onClose={() => setSafetySheet(null)}
              onChanged={onBlockChanged}
            />
          )}
        </motion.div>

        {/* النافذة المنبثقة المستقلة لعرض الشهادة بكامل فخامتها (CertificateModal) */}
        {selectedCertificate && (
          <CertificateModal
            isOpen={Boolean(selectedCertificate)}
            onClose={() => setSelectedCertificate(null)}
            playerName={player?.name || targetPlayer?.name || 'فارس القرآن'}
            challengeName={selectedCertificate.title}
            score={selectedCertificate.score || '100%'}
            surahOrJuz={selectedCertificate.scope}
            certificateId={selectedCertificate.serial}
          />
        )}
      </div>
    </AnimatePresence>
  );
};

export default PublicProfileModal;

