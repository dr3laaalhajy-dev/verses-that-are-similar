import React from 'react';
import { motion } from 'framer-motion';
import { CheckCircle2, XCircle, Clock, EyeOff, LogOut, Zap, ArrowLeft, Check, Users, Sparkles, BarChart3, Flag } from 'lucide-react';
import type { SyncRoundState, RevealPlayerResult } from '../../../api/_lib/roundReveal';
import { REVEAL_DURATION_MS } from '../../../api/_lib/roundReveal';
import { renderQuranText } from '../../utils/quranUtils';
import { PlayerAvatar } from '../common/PlayerAvatar';

export interface RoundRevealCardProps {
  roundState: SyncRoundState;
  currentUserId: string | number | null;
  playerName: string | null;
  playerUsername: string | null;
  isHost: boolean;
  isLastQuestion: boolean;
  participants: any[];
  playersProgress: Record<string, any>;
  revealSecondsLeft: number;
  isSubmittingReady: boolean;
  onReadyClick: () => void;
  onHostAdvanceClick: () => void;
}

const STATUS_BADGE: Record<RevealPlayerResult['status'], { label: string; cls: string; icon: React.ReactNode }> = {
  correct: {
    label: 'إجابة صحيحة',
    cls: 'bg-[#d1fae5] text-[#065f46] border-[#a7f3d0] dark:bg-holyEmerald-500/15 dark:text-holyEmerald-300 dark:border-holyEmerald-500/30',
    icon: <CheckCircle2 className="w-3.5 h-3.5 text-[#065f46] dark:text-holyEmerald-400 shrink-0" />,
  },
  wrong: {
    label: 'إجابة خاطئة',
    cls: 'bg-[#fee2e2] text-[#b91c1c] border-[#fecaca] dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
    icon: <XCircle className="w-3.5 h-3.5 text-[#b91c1c] dark:text-rose-400 shrink-0" />,
  },
  skipped: {
    label: 'لم يُجب',
    cls: 'bg-[#f5f5f4] text-[#57534e] border-[#e7e0cc] dark:bg-obsidian-800 dark:text-regalGold-300/75 dark:border-regalGold-500/20',
    icon: <Clock className="w-3.5 h-3.5 text-[#78716c] dark:text-regalGold-300/70 shrink-0" />,
  },
  away: {
    label: 'غادر الشاشة',
    cls: 'bg-[#fef3c7] text-[#92400e] border-[#fde68a] dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
    icon: <EyeOff className="w-3.5 h-3.5 text-[#b45309] dark:text-amber-400 shrink-0" />,
  },
  withdrawn: {
    label: 'منسحب',
    cls: 'bg-[#f5f5f4] text-[#78716c] border-[#e7e0cc] dark:bg-obsidian-800 dark:text-regalGold-300/60 dark:border-regalGold-500/20',
    icon: <LogOut className="w-3.5 h-3.5 text-[#78716c] dark:text-regalGold-300/60 shrink-0" />,
  },
};

function getBareRankClass(idx: number): string {
  if (idx === 0) return 'text-2xl sm:text-3xl font-black text-amber-500 dark:text-amber-400';
  if (idx === 1) return 'text-lg sm:text-xl font-extrabold text-slate-400 dark:text-zinc-300';
  if (idx === 2) return 'text-base sm:text-lg font-bold text-amber-700 dark:text-amber-600';
  return 'text-xs font-semibold text-[#78716c] dark:text-regalGold-300/75';
}

export const RoundRevealCard: React.FC<RoundRevealCardProps> = ({
  roundState,
  currentUserId,
  playerName,
  playerUsername,
  isHost,
  isLastQuestion,
  participants,
  playersProgress,
  revealSecondsLeft,
  isSubmittingReady,
  onReadyClick,
  onHostAdvanceClick,
}) => {
  const results = Array.isArray(roundState.results) ? roundState.results : [];
  const readySet = new Set((Array.isArray(roundState.readyIds) ? roundState.readyIds : []).map(String));

  // Resolve participant record cleanly (to match avatarId + numeric player ID)
  const findParticipant = (rId: number) =>
    (participants || []).find((p: any) => String(p.id) === String(rId));

  const meParticipant = (participants || []).find((p: any) =>
    (currentUserId != null && String(p.id) === String(currentUserId)) ||
    (playerUsername && p.username && p.username.toLowerCase() === playerUsername.toLowerCase()) ||
    (playerName && p.name === playerName)
  );
  const myIdStr = meParticipant?.id != null
    ? String(meParticipant.id)
    : (currentUserId != null ? String(currentUserId) : '');
  const iAmReady = Boolean(myIdStr && readySet.has(myIdStr));
  const myResult = results.find((r) => String(r.id) === myIdStr) || null;

  // Ready counts exclude withdrawn and offline players (same rule as server)
  const presentResults = results.filter((r) => {
    if (r.status === 'withdrawn') return false;
    const prog = playersProgress?.[String(r.id)];
    const part = findParticipant(r.id);
    const isOnline = prog ? prog.isOnline !== false : (part ? part.isOnline !== false : r.isOnline !== false);
    return isOnline;
  });
  const presentReadyCount = presentResults.filter((r) => readySet.has(String(r.id))).length;
  const totalPresentCount = Math.max(presentResults.length, 1);

  const totalSeconds = Math.round(REVEAL_DURATION_MS / 1000);
  const progressPct = Math.min(100, Math.max(0, (revealSecondsLeft / Math.max(1, totalSeconds)) * 100));
  const summary = roundState.correctSummary;

  return (
    <motion.div
      data-testid="round-reveal-card"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      className="w-full max-w-2xl mx-auto text-right space-y-3 text-[#1c1917] dark:text-regalGold-100"
      dir="rtl"
    >
      {/* 1. Header & Personal Round Summary Card (Settings-aligned surface) */}
      <div className="bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 overflow-hidden">
        {/* Top Countdown Bar */}
        <div className="w-full h-1 bg-[#f5f5f4] dark:bg-obsidian-800 overflow-hidden">
          <div
            className={`h-full transition-all duration-300 ${
              revealSecondsLeft <= 3 ? 'bg-[#dc2626]' : 'bg-[#064e3b] dark:bg-holyEmerald-500'
            }`}
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Title Row */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
          <div className="flex items-center gap-3 min-w-0">
            <span
              aria-hidden="true"
              className="w-9 h-9 rounded-xl bg-[#d1fae5] text-[#065f46] dark:bg-obsidian-800 dark:text-holyEmerald-300 flex items-center justify-center shrink-0"
            >
              {isLastQuestion ? <Flag className="w-4 h-4" /> : <BarChart3 className="w-4 h-4" />}
            </span>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-[#1c1917] dark:text-regalGold-100 truncate">
                {isLastQuestion
                  ? 'نتائج السؤال الأخير'
                  : `نتائج السؤال ${(roundState.questionIndex ?? 0) + 1}`}
              </h2>
              <p className="text-[11px] text-[#78716c] dark:text-regalGold-300/75">
                كشف الإجابة ونقاط الجولة الحالية
              </p>
            </div>
          </div>

          <div
            data-testid="reveal-countdown"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border-[0.5px] text-[11px] font-bold tabular-nums shrink-0 ${
              revealSecondsLeft <= 3
                ? 'bg-[#fee2e2] border-[#fecaca] text-[#b91c1c] dark:bg-rose-500/15 dark:border-rose-500/30 dark:text-rose-300 animate-pulse'
                : 'bg-[#fef3c7] border-[#fde68a] text-[#92400e] dark:bg-amber-500/15 dark:border-amber-500/30 dark:text-amber-300'
            }`}
          >
            <Clock className="w-3.5 h-3.5 shrink-0" />
            <span>
              {isLastQuestion ? `النتائج النهائية خلال ${revealSecondsLeft}ث` : `التالي خلال ${revealSecondsLeft}ث`}
            </span>
          </div>
        </div>

        {/* My Personal Round Result */}
        {myResult && (
          <div
            className={`flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs sm:text-sm font-bold ${
              myResult.status === 'correct'
                ? 'bg-[#ecfdf5]/75 dark:bg-holyEmerald-500/10 text-[#065f46] dark:text-holyEmerald-300'
                : myResult.status === 'away'
                ? 'bg-[#fef3c7]/60 dark:bg-amber-500/10 text-[#92400e] dark:text-amber-300'
                : myResult.status === 'skipped'
                ? 'bg-[#faf8f2] dark:bg-obsidian-850 text-[#57534e] dark:text-regalGold-300/80'
                : 'bg-[#fee2e2]/65 dark:bg-rose-500/10 text-[#b91c1c] dark:text-rose-300'
            }`}
          >
            <div className="flex items-center gap-2 flex-wrap">
              {STATUS_BADGE[myResult.status].icon}
              <span>
                {myResult.status === 'correct'
                  ? 'أحسنت! إجابتك صحيحة'
                  : myResult.status === 'away'
                  ? 'لم تُحتسب نقاط هذه الجولة لمغادرتك الشاشة'
                  : myResult.status === 'skipped'
                  ? 'انتهى وقت السؤال دون إجابة'
                  : 'حظاً أوفر في السؤال القادم'}
              </span>
              {myResult.earnedSpeedBonus && (
                <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-lg bg-[#fef3c7] border-[0.5px] border-[#fde68a] text-[#92400e] dark:bg-amber-500/15 dark:border-amber-500/30 dark:text-amber-300 text-[11px] font-bold">
                  <Zap className="w-3 h-3 text-amber-600 fill-amber-500" />
                  <span>الأسرع</span>
                </span>
              )}
            </div>
            <span className="tabular-nums font-bold px-2 py-0.5 rounded-lg bg-white/80 dark:bg-obsidian-900/70 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20">
              {myResult.questionPoints > 0 ? `+${myResult.questionPoints} نقطة` : '0 نقطة'}
            </span>
          </div>
        )}
      </div>

      {/* 2. Correct Answer Card (Settings-aligned surface) */}
      {summary && (
        <div className="bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-[#faf8f2] dark:bg-obsidian-850 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
            <span className="text-xs font-bold text-[#065f46] dark:text-holyEmerald-300 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#065f46] dark:text-holyEmerald-400" />
              <span>الإجابة الصحيحة</span>
            </span>
            {summary.metaText && (
              <span className="text-[11px] font-medium text-[#78716c] dark:text-regalGold-300/80 bg-white dark:bg-obsidian-900 px-2.5 py-0.5 rounded-lg border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20">
                {summary.metaText}
              </span>
            )}
          </div>

          <div className="p-4 space-y-2.5 text-right">
            {summary.prompt && (
              <p className="text-sm sm:text-base font-bold text-[#57534e] dark:text-regalGold-200/90 quran-text leading-relaxed">
                {renderQuranText(summary.prompt)}
              </p>
            )}

            {summary.kind === 'surah' && Array.isArray(summary.surahs) && summary.surahs.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {summary.surahs.map((s, idx) => (
                  <span
                    key={idx}
                    className="px-3 py-1 rounded-xl bg-[#064e3b] dark:bg-holyEmerald-600 text-white text-xs sm:text-sm font-bold"
                  >
                    سورة {s}
                  </span>
                ))}
                {Array.isArray(summary.bonusSurahs) && summary.bonusSurahs.length > 0 && (
                  <span className="text-[11px] font-bold text-[#92400e] dark:text-amber-300 bg-[#fef3c7] dark:bg-amber-500/15 border-[0.5px] border-[#fde68a] dark:border-amber-500/30 px-2.5 py-1 rounded-xl inline-flex items-center gap-1">
                    <Sparkles className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                    <span>بونص إضافي: {summary.bonusSurahs.join('، ')}</span>
                  </span>
                )}
              </div>
            )}

            {summary.kind === 'choice' && summary.correctText && (
              <div className="px-3.5 py-2.5 rounded-xl bg-[#ecfdf5] dark:bg-holyEmerald-500/10 border-[0.5px] border-[#a7f3d0] dark:border-holyEmerald-500/30 text-[#064e3b] dark:text-holyEmerald-200 font-bold text-base sm:text-lg quran-text leading-relaxed">
                {renderQuranText(summary.correctText)}
              </div>
            )}

            {summary.kind === 'audio' && Array.isArray(summary.verses) && summary.verses.length > 0 && (
              <ul className="space-y-1.5 pt-0.5">
                {summary.verses.map((v, idx) => (
                  <li key={idx} className="text-xs sm:text-sm font-bold text-[#064e3b] dark:text-regalGold-100 bg-[#faf8f2] dark:bg-obsidian-850 rounded-xl px-3 py-2 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 quran-text leading-relaxed">
                    {renderQuranText(v.text)}
                    {v.surah && (
                      <span className="text-[10px] text-[#78716c] dark:text-regalGold-300/75 mr-1.5 font-sans">
                        ({v.surah}{v.verseNumber ? `:${v.verseNumber}` : ''})
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* 3. Players Ranking & Actions Card (Settings-aligned grouped rows) */}
      <div className="bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 overflow-hidden">
        <div className="flex items-center justify-between px-4 py-2.5 bg-[#faf8f2] dark:bg-obsidian-850 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 text-xs text-[#78716c] dark:text-regalGold-300/75">
          <span className="font-medium">ترتيب اللاعبين (نقاط الإجابات)</span>
          <span className="inline-flex items-center gap-1 font-medium text-[#065f46] dark:text-holyEmerald-300 tabular-nums">
            <Users className="w-3.5 h-3.5" />
            <span>جاهز: {presentReadyCount}/{totalPresentCount}</span>
          </span>
        </div>

        <ul className="divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15 max-h-[34dvh] overflow-y-auto">
          {results.map((r, idx) => {
            const part = findParticipant(r.id);
            const isMe = String(r.id) === myIdStr;
            const isReady = readySet.has(String(r.id));
            const badge = STATUS_BADGE[r.status] || STATUS_BADGE.skipped;
            const prog = playersProgress?.[String(r.id)];
            const isOnline = prog ? prog.isOnline !== false : r.isOnline !== false;

            return (
              <motion.li
                layout
                key={r.id}
                className={`flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 transition-colors ${
                  isMe
                    ? 'bg-[#ecfdf5]/50 dark:bg-holyEmerald-500/10'
                    : idx === 0
                    ? 'bg-[#faf8f2]/75 dark:bg-obsidian-850/60'
                    : 'bg-white dark:bg-obsidian-900'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    data-rank={idx + 1}
                    className={`w-7 text-center shrink-0 tabular-nums leading-none ${getBareRankClass(idx)}`}
                  >
                    {idx + 1}
                  </span>
                  <div className="w-8 h-8 rounded-full overflow-hidden bg-[#064e3b] dark:bg-holyEmerald-600 text-white text-xs font-bold flex items-center justify-center shrink-0 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20">
                    <PlayerAvatar avatarId={part?.avatarId ?? null} name={r.name} upper={false} />
                  </div>
                  <div className="min-w-0 flex flex-wrap items-center gap-1.5">
                    <span className="text-xs sm:text-sm font-semibold text-[#1c1917] dark:text-regalGold-100 truncate max-w-[120px] sm:max-w-[170px]">
                      {r.name}
                    </span>
                    {isMe && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-[#d1fae5] text-[#065f46] dark:bg-holyEmerald-500/20 dark:text-holyEmerald-300">
                        أنت
                      </span>
                    )}
                    {!isOnline && r.status !== 'withdrawn' && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-[#fee2e2] text-[#b91c1c] dark:bg-rose-500/15 dark:text-rose-300">
                        غير متصل
                      </span>
                    )}
                    {r.earnedSpeedBonus && (
                      <span
                        title="أول إجابة صحيحة (تُحتسب مع مكافآت نهاية التحدي)"
                        className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-[#fef3c7] text-[#92400e] border-[0.5px] border-[#fde68a] dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30"
                      >
                        <Zap className="w-2.5 h-2.5 text-amber-600 fill-amber-500" />
                        <span>الأسرع</span>
                      </span>
                    )}
                    {Array.isArray(r.discoveredBonusSurahs) && r.discoveredBonusSurahs.length > 0 && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-[#fef3c7] text-[#92400e] border-[0.5px] border-[#fde68a] dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30">
                        +{r.discoveredBonusSurahs.join('، ')}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 ms-auto">
                  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border-[0.5px] text-[10px] font-bold ${badge.cls}`}>
                    {badge.icon}
                    <span>{badge.label}</span>
                  </span>

                  <span
                    className={`text-xs font-bold tabular-nums min-w-[24px] text-center ${
                      r.questionPoints > 0 ? 'text-[#065f46] dark:text-holyEmerald-300' : 'text-[#a8a29e] dark:text-regalGold-300/40'
                    }`}
                  >
                    {r.questionPoints > 0 ? `+${r.questionPoints}` : '0'}
                  </span>

                  <span className="px-2.5 py-1 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/25 text-[#1c1917] dark:text-regalGold-200 text-[11px] font-bold tabular-nums">
                    المجموع: {r.totalScore}
                  </span>

                  {isReady && (
                    <span
                      title="جاهز للسؤال التالي"
                      className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-[#064e3b] dark:bg-holyEmerald-600 text-white text-[10px] font-bold"
                    >
                      <Check className="w-3 h-3" />
                    </span>
                  )}
                </div>
              </motion.li>
            );
          })}
        </ul>

        {/* Footer Actions */}
        <div className="p-3.5 bg-[#faf8f2]/75 dark:bg-obsidian-850/60 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2">
          {isHost ? (
            <>
              <button
                type="button"
                data-testid="reveal-host-advance-btn"
                onClick={onHostAdvanceClick}
                disabled={isSubmittingReady}
                className="flex-1 py-2.5 px-4 rounded-xl bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 dark:hover:bg-holyEmerald-500 text-white font-bold text-sm transition-all active:scale-[0.99] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                <span>{isLastQuestion ? 'عرض النتائج النهائية الآن' : 'الانتقال للسؤال التالي الآن'}</span>
                <ArrowLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                data-testid="reveal-ready-btn"
                onClick={onReadyClick}
                disabled={iAmReady || isSubmittingReady}
                className={`py-2.5 px-4 rounded-xl border-[0.5px] font-bold text-xs sm:text-sm transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  iAmReady
                    ? 'bg-[#d1fae5] border-[#a7f3d0] text-[#065f46] dark:bg-holyEmerald-500/20 dark:border-holyEmerald-500/30 dark:text-holyEmerald-300 cursor-default'
                    : 'bg-white hover:bg-[#f5f5f4] border-[#e7e0cc] text-[#1c1917] dark:bg-obsidian-900 dark:hover:bg-obsidian-800 dark:border-regalGold-500/20 dark:text-regalGold-100 active:scale-[0.99]'
                }`}
              >
                <Check className="w-4 h-4" />
                <span>{iAmReady ? 'أنت جاهز' : 'جاهز'}</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              data-testid="reveal-ready-btn"
              onClick={onReadyClick}
              disabled={iAmReady || isSubmittingReady}
              className={`w-full py-2.5 px-4 rounded-xl font-bold text-sm transition-all flex items-center justify-center gap-2 ${
                iAmReady
                  ? 'bg-[#d1fae5] border-[0.5px] border-[#a7f3d0] text-[#065f46] dark:bg-holyEmerald-500/20 dark:border-holyEmerald-500/30 dark:text-holyEmerald-300 cursor-default'
                  : 'bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 dark:hover:bg-holyEmerald-500 text-white active:scale-[0.99] cursor-pointer'
              }`}
            >
              <Check className="w-4 h-4" />
              <span>
                {iAmReady
                  ? (isLastQuestion ? 'جاهز — بانتظار البقية لعرض النتائج...' : 'جاهز — بانتظار البقية للسؤال التالي...')
                  : (isLastQuestion ? 'جاهز لعرض النتائج النهائية' : 'جاهز للسؤال التالي')}
              </span>
            </button>
          )}
        </div>
      </div>
    </motion.div>
  );
};

export default RoundRevealCard;
