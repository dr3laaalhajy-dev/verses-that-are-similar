import React, { useEffect } from 'react';
import { motion } from 'framer-motion';
import { Trophy, Users, Star, Crown } from 'lucide-react';
import { StateFlame, StreakFlame } from '../components/StreakFlame';
import { playerFlame, type FlameState } from '../lib/streakWeek';
import { getTodayStreakDay } from '../utils/streakManager';
import { PlayerAvatar } from '../components/common/PlayerAvatar';
import { GuideButton } from '../components/guide/GuideModal';

export interface LeaderboardPageProps {
  setShowCosmeticStore?: (show: boolean) => void;
  syncLeaderboard: () => void;
  isSyncing: boolean;
  totalUsersCount: number;
  leaderboard: any[];
  playerName: string | null;
  userLeaderboardRank: number | null;
  streak: number;
  userAchievement: any;
  achievementStyles: any;
  equippedNameColor?: string;
  equippedTitle?: string;
  onOpenPlayerProfile?: (player: any) => void;
}

const toArabicIndic = (num: number | string): string => {
  const digits = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
  return String(num).replace(/\d/g, (d) => digits[Number(d)] ?? d);
};

const FLAME_WORDS: Record<FlameState, string> = { lit: 'حلّ تحدي اليوم', fading: 'لم يحلّ تحدي اليوم بعد', broken: 'انقطعت', out: 'بلا ستريك' };

const getPlayerAchievement = (p: any) => {
  if (p?.activeFrame === 'seerah' || p?.activeFrame === 'general') return p.activeFrame;
  if (p?.activeFrame === 'none' || p?.activeFrame === null || p?.activeFrame === '') return 'none';
  if (p?.activeFrame === undefined && p?.seerahCompleted) return 'seerah';
  if (p?.activeFrame === undefined && p?.generalCompleted) return 'general';
  return 'none';
};

export const LeaderboardPage: React.FC<LeaderboardPageProps> = ({
  syncLeaderboard,
  isSyncing,
  totalUsersCount,
  leaderboard,
  playerName,
  userLeaderboardRank,
  streak,
  userAchievement,
  achievementStyles,
  equippedNameColor,
  onOpenPlayerProfile
}) => {
  useEffect(() => {
    syncLeaderboard();
  }, [syncLeaderboard]);

  const today = getTodayStreakDay();
  const topTen = leaderboard.slice(0, 10);
  const topThree = topTen.slice(0, 3);
  const restPlayers = topTen.slice(3);

  const renderRankBadge = (index: number, showNumberForFirst = false) => {
    if (index === 0) {
      return (
        <span className="h-7 sm:h-8 min-w-[28px] sm:min-w-[32px] px-1.5 rounded-[10px] bg-[#fef3c7] dark:bg-amber-500/20 border-[0.5px] border-[#fde68a] dark:border-amber-400/30 text-[#92400e] dark:text-amber-300 inline-flex items-center justify-center gap-1 font-bold text-xs tabular-nums shrink-0">
          <Crown className="w-3.5 h-3.5" aria-hidden="true" />
          {showNumberForFirst && <span>١</span>}
        </span>
      );
    }
    if (index === 1) {
      return (
        <span className="w-7 h-7 sm:w-8 sm:h-8 rounded-[10px] bg-[#f5f5f4] dark:bg-obsidian-800 border-[0.5px] border-[#d6d3d1] dark:border-regalGold-500/20 text-[#57534e] dark:text-regalGold-200 flex items-center justify-center font-bold text-xs tabular-nums shrink-0">
          ٢
        </span>
      );
    }
    if (index === 2) {
      return (
        <span className="w-7 h-7 sm:w-8 sm:h-8 rounded-[10px] bg-[#ffedd5] dark:bg-orange-500/15 border-[0.5px] border-[#fed7aa] dark:border-orange-400/25 text-[#9a3412] dark:text-orange-300 flex items-center justify-center font-bold text-xs tabular-nums shrink-0">
          ٣
        </span>
      );
    }
    return (
      <span className="w-7 h-7 sm:w-8 sm:h-8 rounded-[10px] bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#78716c] dark:text-regalGold-300/80 flex items-center justify-center font-bold text-xs tabular-nums shrink-0">
        {toArabicIndic(index + 1)}
      </span>
    );
  };

  const renderAvatarWithFrame = (player: any, isCurrentPlayer: boolean, size: 'md' | 'lg' | 'xl' = 'md') => {
    const achievement = isCurrentPlayer
      ? (userAchievement && userAchievement !== 'none' ? userAchievement : 'none')
      : getPlayerAchievement(player);
    const style = (achievementStyles && achievementStyles[achievement]) || { className: '' };
    const isPlayerElite = achievement !== 'none';

    const outerSize =
      size === 'xl'
        ? 'w-10 h-10 sm:w-16 sm:h-16'
        : size === 'lg'
        ? 'w-10 h-10 sm:w-13 sm:h-13'
        : 'w-9 h-9 sm:w-10 sm:h-10';
    const innerSize =
      size === 'xl'
        ? 'w-8 h-8 sm:w-14 sm:h-14'
        : size === 'lg'
        ? 'w-8 h-8 sm:w-11 sm:h-11'
        : 'w-7 h-7 sm:w-8 sm:h-8';

    return (
      <div className={`relative shrink-0 flex items-center justify-center ${outerSize}`}>
        <div
          className={`relative z-10 ${innerSize} rounded-full overflow-hidden flex items-center justify-center text-white font-bold text-xs sm:text-sm bg-[#064e3b] dark:bg-holyEmerald-600 border border-[#e7e0cc] dark:border-regalGold-500/30`}
        >
          <PlayerAvatar avatarId={player.avatarId} name={player.name} fallback="" />
        </div>

        {isPlayerElite && (
          achievement === 'seerah' ? (
            <div className="absolute -inset-1 rounded-full pointer-events-none z-20 bg-[url('/golden_seerah_achievement_frame.webp')] bg-center bg-no-repeat bg-contain scale-110" />
          ) : achievement === 'general' ? (
            <div className="absolute -inset-1 rounded-full pointer-events-none z-20 bg-[url('/golden_general_achievement_frame.webp')] bg-center bg-no-repeat bg-contain scale-110" />
          ) : (
            <div className={`absolute -inset-0.5 rounded-full pointer-events-none z-0 ${style?.className || ''}`} />
          )
        )}

        {isPlayerElite && style?.icon && (
          <div className="absolute -bottom-1 -left-1 z-30 flex h-3.5 w-3.5 sm:h-4 sm:w-4 items-center justify-center bg-transparent drop-shadow">
            {typeof style.icon === 'string' && style.icon.startsWith('/') ? (
              <img src={style.icon} className="w-full h-full object-contain" alt="" />
            ) : (
              <div className="flex items-center justify-center text-[8px] w-full h-full">
                {style.icon}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderMetricPills = (points: number, trophies: number, flame: { days: number; state: FlameState }, compact = false) => (
    <div className={`flex items-center gap-1 sm:gap-1.5 shrink-0 ${compact ? 'justify-center' : ''}`}>
      <span
        title="النقاط الإجمالية"
        className="inline-flex items-center gap-0.5 sm:gap-1 px-1.5 py-0.5 sm:px-2 sm:py-1 rounded-[7px] sm:rounded-[9px] bg-[#fef3c7] dark:bg-amber-500/15 border-[0.5px] border-[#fde68a] dark:border-amber-500/25 text-[#92400e] dark:text-amber-300"
      >
        <Star className="w-2.5 h-2.5 sm:w-3 sm:h-3 fill-current shrink-0" aria-hidden="true" />
        <span className="font-bold text-[10px] sm:text-xs tabular-nums">{points}</span>
      </span>

      <span
        title="عدد الكؤوس من التحديات الجماعية"
        className="inline-flex items-center gap-0.5 sm:gap-1 px-1.5 py-0.5 sm:px-2 sm:py-1 rounded-[7px] sm:rounded-[9px] bg-[#fef9c3] dark:bg-yellow-500/15 border-[0.5px] border-[#fde047] dark:border-yellow-500/25 text-[#854d0e] dark:text-yellow-300"
      >
        <Trophy className="w-2.5 h-2.5 sm:w-3 sm:h-3 shrink-0" aria-hidden="true" />
        <span className="font-bold text-[10px] sm:text-xs tabular-nums">{trophies}</span>
      </span>

      <span
        title={`أيام حل التحدي اليومي المتتالية، ${FLAME_WORDS[flame.state]}`}
        data-leader-flame={flame.state}
        className={`inline-flex items-center gap-0.5 sm:gap-1 px-1.5 py-0.5 sm:px-2 sm:py-1 rounded-[7px] sm:rounded-[9px] border-[0.5px] ${
          flame.state === 'lit'
            ? 'bg-[#ffedd5] dark:bg-orange-500/15 border-[#fed7aa] dark:border-orange-500/25 text-[#9a3412] dark:text-orange-300'
            : 'bg-[#faf8f2] dark:bg-obsidian-850 border-[#e7e0cc] dark:border-regalGold-500/20 text-[#78716c] dark:text-regalGold-300/75'
        }`}
      >
        <StateFlame state={flame.state} className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
        <span className="font-bold text-[10px] sm:text-xs tabular-nums">{flame.days}</span>
        <span className="sr-only">{FLAME_WORDS[flame.state]}</span>
      </span>
    </div>
  );

  const getPlayerTextMeta = (player: any, isCurrentPlayer: boolean) => {
    const achievement = isCurrentPlayer
      ? (userAchievement && userAchievement !== 'none' ? userAchievement : 'none')
      : getPlayerAchievement(player);
    const style = (achievementStyles && achievementStyles[achievement]) || { className: '' };
    const isPlayerElite = achievement !== 'none';
    const customColor = isCurrentPlayer ? equippedNameColor : player.equippedNameColor;
    return { style, isPlayerElite, customColor };
  };

  const rankLabel =
    userLeaderboardRank === 1
      ? 'الأول'
      : userLeaderboardRank === 2
      ? 'الثاني'
      : userLeaderboardRank === 3
      ? 'الثالث'
      : userLeaderboardRank !== null
      ? `#${userLeaderboardRank}`
      : 'غير مصنف بعد';

  return (
    <motion.div
      key="scores"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -12 }}
      className="w-full max-w-3xl mx-auto pt-2.5 pb-28 sm:pb-36 px-1 sm:px-2 text-right text-[#1c1917] dark:text-regalGold-100 space-y-3"
      dir="rtl"
    >
      {/* 1. Settings-Aligned Compact Header Card */}
      <div className="bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 px-3 py-2.5 sm:px-4 sm:py-3">
        <div className="flex items-center justify-between gap-2 flex-nowrap">
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-[10px] sm:rounded-[11px] bg-[#fef3c7] dark:bg-amber-500/15 border-[0.5px] border-[#fde68a] dark:border-amber-400/25 text-[#92400e] dark:text-amber-300 flex items-center justify-center shrink-0">
              <Trophy className="w-4 h-4 sm:w-[18px] sm:h-[18px]" aria-hidden="true" />
            </div>
            <h2 className="text-[15px] sm:text-lg font-bold text-[#1c1917] dark:text-regalGold-100 whitespace-nowrap truncate">
              لوحة المتصدرين
            </h2>
          </div>

          <div className="flex items-center shrink-0">
            <GuideButton topicId="points" />
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 mt-2 pt-1.5 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
          <p className="text-[11px] sm:text-xs text-[#78716c] dark:text-regalGold-300/75 leading-relaxed">
            الترتيب العام لأفضل المتنافسين في متين
          </p>
          <span className="inline-flex items-center text-[10px] sm:text-[11px] font-medium px-1.5 sm:px-2 py-0.5 rounded-md sm:rounded-lg bg-[#fef3c7] dark:bg-amber-500/15 text-[#92400e] dark:text-amber-300 whitespace-nowrap shrink-0">
            أفضل ١٠ متصدرين
          </span>
        </div>
      </div>

      {/* 2. Summary & Legend Grouped Card */}
      <div className="bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 overflow-hidden divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15">
        <div className="px-3 py-2 sm:px-4 sm:py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[11px] sm:text-xs text-[#78716c] dark:text-regalGold-300/80">
            <span className="w-6 h-6 sm:w-7 sm:h-7 rounded-[8px] sm:rounded-[9px] bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-300 flex items-center justify-center shrink-0">
              <Users className="w-3.5 h-3.5" aria-hidden="true" />
            </span>
            <span>
              المتنافسون:{' '}
              <strong className="font-bold text-[#1c1917] dark:text-regalGold-100 tabular-nums">
                {totalUsersCount || leaderboard.length}
              </strong>{' '}
              مستخدم
            </span>
          </div>

          {playerName && (
            <div className="inline-flex items-center gap-1.5 px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-[9px] bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[11px] flex-wrap">
              <span className="text-[#78716c] dark:text-regalGold-300/75">
                حسابك: <strong className="font-bold text-[#1c1917] dark:text-regalGold-100">{playerName}</strong>
              </span>
              <span className="text-[#d6d3d1] dark:text-regalGold-500/30">•</span>
              <span className="font-bold text-[#065f46] dark:text-holyEmerald-300">
                ترتيبك: {rankLabel}
              </span>
            </div>
          )}
        </div>

        <div className="px-3 py-1.5 sm:px-4 bg-[#faf8f2]/70 dark:bg-obsidian-850/60 flex items-center justify-between gap-2 text-[10px] sm:text-[11px]">
          <span className="text-[#78716c] dark:text-regalGold-300/75 font-medium shrink-0">مؤشرات الترتيب:</span>
          <div className="flex items-center gap-1 sm:gap-1.5">
            <span className="inline-flex items-center gap-1 px-1.5 sm:px-2 py-0.5 rounded-[7px] bg-[#fef3c7] dark:bg-amber-500/15 text-[#92400e] dark:text-amber-300 font-medium">
              <Star className="w-2.5 h-2.5 sm:w-3 sm:h-3 fill-current" aria-hidden="true" />
              <span>النقاط</span>
            </span>
            <span className="inline-flex items-center gap-1 px-1.5 sm:px-2 py-0.5 rounded-[7px] bg-[#fef9c3] dark:bg-yellow-500/15 text-[#854d0e] dark:text-yellow-300 font-medium">
              <Trophy className="w-2.5 h-2.5 sm:w-3 sm:h-3" aria-hidden="true" />
              <span>الكؤوس</span>
            </span>
            <span
              title="عدد الشعلات / أيام حل التحدي اليومي المتتالية"
              className="inline-flex items-center gap-1 px-1.5 sm:px-2 py-0.5 rounded-[7px] bg-[#ffedd5] dark:bg-orange-500/15 text-[#9a3412] dark:text-orange-300 font-medium"
            >
              <StreakFlame className="w-2.5 h-2.5 sm:w-3 sm:h-3 fill-current" aria-hidden="true" />
              <span>الشعلات</span>
            </span>
          </div>
        </div>
      </div>

      {/* 3. Quranic Verse above Top 3 */}
      <p className="text-center quran-text text-sm sm:text-base text-[#78716c] dark:text-regalGold-300/80 pt-0.5 leading-relaxed">
        ﴿وَفِي ذَٰلِكَ فَلْيَتَنَافَسِ الْمُتَنَافِسُونَ﴾
      </p>

      {/* 4. Leaderboard Content */}
      {isSyncing && leaderboard.length === 0 ? (
        <div className="text-center py-10 bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20">
          <div className="w-8 h-8 border-2 border-[#064e3b] dark:border-holyEmerald-400 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-[#78716c] dark:text-regalGold-300/80 font-medium text-xs sm:text-sm">
            جاري جلب قائمة الأبطال والمتصدرين...
          </p>
        </div>
      ) : leaderboard.length === 0 ? (
        <div className="text-center py-10 bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20">
          <Trophy className="w-9 h-9 text-[#a8a29e] dark:text-regalGold-300/50 mx-auto mb-2.5" aria-hidden="true" />
          <p className="text-[#78716c] dark:text-regalGold-300/80 font-medium text-xs sm:text-sm">
            كن أول من يسجل اسمه ويتصدر القائمة!
          </p>
        </div>
      ) : (
        <div className="space-y-3.5">
          {/* Podium Section: Top 3 (compact horizontal rows on mobile; on iPad/Desktop RTL: #2 Right, #1 Larger Center, #3 Left) */}
          <div>
            <div className="text-xs text-[#78716c] dark:text-regalGold-300/75 mb-1.5 mx-1.5">
              المراكز الأولى
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_1.15fr_1fr] sm:items-end gap-2 sm:gap-3">
              {topThree.map((player: any, index) => {
                const isCurrentPlayer = Boolean(
                  playerName &&
                  player?.name &&
                  player.name.trim().toLowerCase() === playerName.trim().toLowerCase()
                );
                const playerTotalPoints = player.totalPoints ?? player.points ?? 0;
                const playerTrophies = player.trophiesCount ?? player.cups ?? 0;
                const flame = playerFlame(player.streakCount ?? player.streak ?? (isCurrentPlayer ? streak : 0), player.lastStreakDay, today);
                const { style, isPlayerElite, customColor } = getPlayerTextMeta(player, isCurrentPlayer);

                // RTL grid placement on sm+ (iPad / Desktop): Col 1 = Right (#2), Col 2 = Center (#1 larger), Col 3 = Left (#3)
                const podiumPlacementClass =
                  topThree.length >= 2
                    ? index === 0
                      ? 'sm:col-start-2 sm:row-start-1'
                      : index === 1
                      ? 'sm:col-start-1 sm:row-start-1'
                      : 'sm:col-start-3 sm:row-start-1'
                    : 'sm:col-start-2 sm:row-start-1';

                return (
                  <motion.button
                    type="button"
                    key={`${player.name}-${index}`}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: index * 0.04 }}
                    onClick={() => onOpenPlayerProfile?.(player)}
                    className={`relative w-full text-right sm:text-center rounded-[16px] sm:rounded-[18px] border-[0.5px] px-3 py-2 transition-colors cursor-pointer flex flex-row sm:flex-col items-center justify-between gap-2 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 focus-visible:outline-2 focus-visible:outline-[#064e3b] focus-visible:outline-offset-2 ${podiumPlacementClass} ${
                      index === 0
                        ? 'sm:px-4 sm:pt-5 sm:pb-4 sm:min-h-[224px] bg-[#fffdf7] dark:bg-obsidian-900 border-[#d97706]/45 dark:border-amber-500/40 shadow-xs'
                        : 'sm:px-3.5 sm:pt-4 sm:pb-3.5 sm:min-h-[196px] bg-white dark:bg-obsidian-900 border-[#e7e0cc] dark:border-regalGold-500/20'
                    } ${
                      isCurrentPlayer
                        ? 'ring-1 ring-inset ring-[#065f46]/50 dark:ring-holyEmerald-400/50 bg-[#d1fae5]/20 dark:bg-holyEmerald-500/10'
                        : ''
                    }`}
                  >
                    {/* Desktop/iPad Top Corner Rank Number */}
                    <div className="hidden sm:flex absolute top-2.5 right-2.5 z-10">
                      {renderRankBadge(index, true)}
                    </div>

                    {/* Right/Center Identity Block */}
                    <div className="flex flex-row sm:flex-col items-center gap-2 sm:gap-2 min-w-0 flex-1 w-full sm:justify-center sm:pt-2">
                      <div className="flex items-center gap-1.5 sm:justify-center shrink-0">
                        <span className="sm:hidden">{renderRankBadge(index, true)}</span>
                        {renderAvatarWithFrame(player, isCurrentPlayer, index === 0 ? 'xl' : 'lg')}
                      </div>

                      <div className="min-w-0 text-right sm:text-center w-full">
                        <div className="flex items-center sm:justify-center gap-1 flex-wrap">
                          <span
                            className={`font-bold leading-snug truncate max-w-[115px] sm:max-w-[175px] ${
                              index === 0 ? 'text-xs sm:text-[15px]' : 'text-xs sm:text-sm'
                            } ${
                              isPlayerElite && !customColor
                                ? `text-transparent bg-clip-text bg-gradient-to-r ${style.textColor}`
                                : 'text-[#1c1917] dark:text-regalGold-100'
                            }`}
                            style={customColor ? { color: customColor } : undefined}
                          >
                            {player.name}
                          </span>
                          {isCurrentPlayer && (
                            <span className="text-[9px] sm:text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-[#064e3b] dark:bg-holyEmerald-600 text-white shrink-0">
                              أنت
                            </span>
                          )}
                        </div>
                        {player.username && (
                          <div className="text-[10px] sm:text-[11px] text-[#a8a29e] dark:text-regalGold-300/60 truncate mt-0.5">
                            @{player.username.replace(/^@+/, '')}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Metrics */}
                    <div className="sm:pt-2 sm:mt-auto sm:w-full sm:border-t-[0.5px] sm:border-[#efeae0] sm:dark:border-regalGold-500/15 flex justify-end sm:justify-center shrink-0">
                      {renderMetricPills(playerTotalPoints, playerTrophies, flame, true)}
                    </div>
                  </motion.button>
                );
              })}
            </div>
          </div>

          {/* Ranks 4 - 10 as a Settings Grouped List */}
          {restPlayers.length > 0 && (
            <div>
              <div className="text-xs text-[#78716c] dark:text-regalGold-300/75 mb-1.5 mx-1.5">
                بقية المتصدرين
              </div>
              <div className="bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 overflow-hidden divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15">
                {restPlayers.map((player: any, offsetIndex) => {
                  const index = offsetIndex + 3;
                  const isCurrentPlayer = Boolean(
                    playerName &&
                    player?.name &&
                    player.name.trim().toLowerCase() === playerName.trim().toLowerCase()
                  );
                  const playerTotalPoints = player.totalPoints ?? player.points ?? 0;
                  const playerTrophies = player.trophiesCount ?? player.cups ?? 0;
                  const flame = playerFlame(player.streakCount ?? player.streak ?? (isCurrentPlayer ? streak : 0), player.lastStreakDay, today);
                  const { style, isPlayerElite, customColor } = getPlayerTextMeta(player, isCurrentPlayer);

                  return (
                    <motion.button
                      type="button"
                      key={`${player.name}-${index}`}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ delay: Math.min(index * 0.025, 0.25) }}
                      onClick={() => onOpenPlayerProfile?.(player)}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 sm:px-4 sm:py-2.5 text-right transition-colors cursor-pointer min-h-[48px] hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#064e3b] ${
                        isCurrentPlayer ? 'bg-[#d1fae5]/25 dark:bg-holyEmerald-500/10' : ''
                      }`}
                    >
                      <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
                        {renderRankBadge(index)}
                        {renderAvatarWithFrame(player, isCurrentPlayer, 'md')}

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                              className={`font-bold text-xs sm:text-[14px] leading-snug truncate ${
                                isPlayerElite && !customColor
                                  ? `text-transparent bg-clip-text bg-gradient-to-r ${style.textColor}`
                                  : 'text-[#1c1917] dark:text-regalGold-100'
                              }`}
                              style={customColor ? { color: customColor } : undefined}
                            >
                              {player.name}
                            </span>
                            {isCurrentPlayer && (
                              <span className="text-[9px] sm:text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-[#064e3b] dark:bg-holyEmerald-600 text-white shrink-0">
                                أنت
                              </span>
                            )}
                          </div>
                          {player.username && (
                            <div className="text-[10px] text-[#a8a29e] dark:text-regalGold-300/60 truncate">
                              @{player.username.replace(/^@+/, '')}
                            </div>
                          )}
                        </div>
                      </div>

                      {renderMetricPills(playerTotalPoints, playerTrophies, flame)}
                    </motion.button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </motion.div>
  );
};

export default LeaderboardPage;
