import React from 'react';
import { motion } from 'framer-motion';
import { CheckCircle2, XCircle, Clock, EyeOff, LogOut, Zap, ArrowLeft, Check, Users, Sparkles } from 'lucide-react';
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
    cls: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />,
  },
  wrong: {
    label: 'إجابة خاطئة',
    cls: 'bg-rose-100 text-rose-800 border-rose-200',
    icon: <XCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />,
  },
  skipped: {
    label: 'لم يُجب',
    cls: 'bg-slate-100 text-slate-600 border-slate-200',
    icon: <Clock className="w-3.5 h-3.5 text-slate-500 shrink-0" />,
  },
  away: {
    label: 'غادر الشاشة',
    cls: 'bg-amber-100 text-amber-800 border-amber-200',
    icon: <EyeOff className="w-3.5 h-3.5 text-amber-600 shrink-0" />,
  },
  withdrawn: {
    label: 'منسحب',
    cls: 'bg-slate-100 text-slate-500 border-slate-200',
    icon: <LogOut className="w-3.5 h-3.5 text-slate-400 shrink-0" />,
  },
};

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
      initial={{ opacity: 0, y: 12, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.25 }}
      className="w-full max-w-2xl mx-auto bg-white/95 backdrop-blur-md rounded-3xl border border-white/80 shadow-2xl overflow-hidden text-slate-800"
      dir="rtl"
    >
      {/* Top Countdown Bar */}
      <div className="w-full h-1.5 bg-slate-100 overflow-hidden">
        <div
          className={`h-full transition-all duration-300 ${
            revealSecondsLeft <= 3 ? 'bg-rose-500' : 'bg-gradient-to-l from-amber-400 to-emerald-500'
          }`}
          style={{ width: `${progressPct}%` }}
        />
      </div>

      <div className="p-4 sm:p-6 space-y-4">
        {/* Header Row */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-brand-emerald text-xs sm:text-sm font-black">
              {isLastQuestion
                ? '🏁 نتائج السؤال الأخير'
                : `📊 نتائج السؤال ${(roundState.questionIndex ?? 0) + 1}`}
            </span>
          </div>

          <div
            data-testid="reveal-countdown"
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-black tabular-nums ${
              revealSecondsLeft <= 3
                ? 'bg-rose-50 border-rose-300 text-rose-700 animate-pulse'
                : 'bg-amber-50 border-amber-200 text-amber-800'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>
              {isLastQuestion ? `النتائج النهائية خلال ${revealSecondsLeft}ث` : `التالي خلال ${revealSecondsLeft}ث`}
            </span>
          </div>
        </div>

        {/* My Personal Round Result */}
        {myResult && (
          <div
            className={`flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl border text-xs sm:text-sm font-black ${
              myResult.status === 'correct'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : myResult.status === 'away'
                ? 'bg-amber-50 border-amber-200 text-amber-800'
                : myResult.status === 'skipped'
                ? 'bg-slate-50 border-slate-200 text-slate-700'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            <div className="flex items-center gap-2">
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
                <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-amber-400/25 border border-amber-400/50 text-amber-900 text-[11px] font-black">
                  <Zap className="w-3 h-3 text-amber-600 fill-amber-500" />
                  <span>الأسرع</span>
                </span>
              )}
            </div>
            <span className="tabular-nums font-black">
              {myResult.questionPoints > 0 ? `+${myResult.questionPoints} نقطة` : '0 نقطة'}
            </span>
          </div>
        )}

        {/* Correct Answer Card */}
        {summary && (
          <div className="rounded-2xl border border-emerald-200/80 bg-gradient-to-br from-emerald-50/80 via-white to-amber-50/40 p-3.5 sm:p-4 text-right space-y-2 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-black text-brand-emerald flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                <span>الإجابة الصحيحة</span>
              </span>
              {summary.metaText && (
                <span className="text-[11px] font-bold text-slate-500 bg-white/80 px-2 py-0.5 rounded-full border border-slate-200/70">
                  {summary.metaText}
                </span>
              )}
            </div>

            {summary.prompt && (
              <p className="text-sm sm:text-base font-bold text-slate-600 quran-text leading-relaxed">
                {renderQuranText(summary.prompt)}
              </p>
            )}

            {summary.kind === 'surah' && Array.isArray(summary.surahs) && summary.surahs.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {summary.surahs.map((s, idx) => (
                  <span
                    key={idx}
                    className="px-3 py-1 rounded-xl bg-emerald-600 text-white text-xs sm:text-sm font-black shadow-xs"
                  >
                    سورة {s}
                  </span>
                ))}
                {Array.isArray(summary.bonusSurahs) && summary.bonusSurahs.length > 0 && (
                  <span className="text-[11px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-xl inline-flex items-center gap-1">
                    <Sparkles className="w-3 h-3 text-amber-500" />
                    <span>بونص إضافي: {summary.bonusSurahs.join('، ')}</span>
                  </span>
                )}
              </div>
            )}

            {summary.kind === 'choice' && summary.correctText && (
              <div className="px-3.5 py-2 rounded-xl bg-emerald-600/10 border border-emerald-300 text-brand-emerald font-black text-base sm:text-lg quran-text leading-relaxed">
                {renderQuranText(summary.correctText)}
              </div>
            )}

            {summary.kind === 'audio' && Array.isArray(summary.verses) && summary.verses.length > 0 && (
              <ul className="space-y-1.5 pt-1">
                {summary.verses.map((v, idx) => (
                  <li key={idx} className="text-xs sm:text-sm font-bold text-emerald-900 bg-white/80 rounded-xl px-3 py-1.5 border border-emerald-100 quran-text leading-relaxed">
                    {renderQuranText(v.text)}
                    {v.surah && (
                      <span className="text-[10px] text-slate-500 mr-1.5 font-sans">
                        ({v.surah}{v.verseNumber ? `:${v.verseNumber}` : ''})
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* Players Round Breakdown & Cumulative Total */}
        <div className="space-y-2">
          <div className="flex items-center justify-between px-1 text-[11px] font-black text-slate-500">
            <span>ترتيب اللاعبين (نقاط الإجابات)</span>
            <span className="inline-flex items-center gap-1">
              <Users className="w-3.5 h-3.5" />
              <span>جاهز: {presentReadyCount}/{totalPresentCount}</span>
            </span>
          </div>

          <ul className="space-y-1.5 max-h-[34dvh] overflow-y-auto pr-0.5">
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
                  className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-2xl border transition-colors ${
                    isMe
                      ? 'bg-emerald-50/90 border-emerald-300 ring-1 ring-emerald-200'
                      : 'bg-slate-50/80 border-slate-200/80'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-5 h-5 rounded-full bg-slate-200/80 text-slate-700 text-[11px] font-black flex items-center justify-center shrink-0 tabular-nums">
                      {idx + 1}
                    </span>
                    <div className="w-7 h-7 rounded-full overflow-hidden bg-emerald-700 text-white text-xs font-black flex items-center justify-center shrink-0 relative">
                      <PlayerAvatar avatarId={part?.avatarId ?? null} name={r.name} upper={false} />
                    </div>
                    <div className="min-w-0 flex flex-wrap items-center gap-1.5">
                      <span className="text-xs sm:text-sm font-black text-slate-800 truncate max-w-[120px] sm:max-w-[170px]">
                        {r.name}
                      </span>
                      {isMe && (
                        <span className="text-[10px] font-black px-1.5 py-0.2 rounded-md bg-brand-emerald text-white">
                          أنت
                        </span>
                      )}
                      {!isOnline && r.status !== 'withdrawn' && (
                        <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-md bg-amber-100 text-amber-800">
                          غير متصل
                        </span>
                      )}
                      {r.earnedSpeedBonus && (
                        <span
                          title="أول إجابة صحيحة (تُحتسب مع مكافآت نهاية التحدي)"
                          className="inline-flex items-center gap-0.5 text-[10px] font-black px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300"
                        >
                          <Zap className="w-2.5 h-2.5 text-amber-600 fill-amber-500" />
                          <span>الأسرع</span>
                        </span>
                      )}
                      {Array.isArray(r.discoveredBonusSurahs) && r.discoveredBonusSurahs.length > 0 && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
                          +{r.discoveredBonusSurahs.join('، ')}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 ms-auto">
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[10px] font-black ${badge.cls}`}>
                      {badge.icon}
                      <span>{badge.label}</span>
                    </span>

                    <span
                      className={`text-xs font-black tabular-nums min-w-[26px] text-center ${
                        r.questionPoints > 0 ? 'text-emerald-700' : 'text-slate-400'
                      }`}
                    >
                      {r.questionPoints > 0 ? `+${r.questionPoints}` : '0'}
                    </span>

                    <span className="px-2.5 py-1 rounded-xl bg-slate-900 text-amber-300 text-[11px] font-black tabular-nums">
                      المجموع: {r.totalScore}
                    </span>

                    {isReady && (
                      <span
                        title="جاهز للسؤال التالي"
                        className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-black"
                      >
                        <Check className="w-3 h-3" />
                      </span>
                    )}
                  </div>
                </motion.li>
              );
            })}
          </ul>
        </div>

        {/* Footer Actions */}
        <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
          {isHost ? (
            <>
              <button
                type="button"
                data-testid="reveal-host-advance-btn"
                onClick={onHostAdvanceClick}
                disabled={isSubmittingReady}
                className="flex-1 py-2.5 px-4 rounded-2xl bg-brand-emerald hover:bg-emerald-800 text-white font-black text-sm shadow-md shadow-emerald-900/15 transition-all active:scale-98 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                <span>{isLastQuestion ? 'عرض النتائج النهائية الآن' : 'الانتقال للسؤال التالي الآن'}</span>
                <ArrowLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                data-testid="reveal-ready-btn"
                onClick={onReadyClick}
                disabled={iAmReady || isSubmittingReady}
                className={`py-2.5 px-4 rounded-2xl border font-black text-xs sm:text-sm transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  iAmReady
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-700 cursor-default'
                    : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700 active:scale-98'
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
              className={`w-full py-2.5 px-4 rounded-2xl font-black text-sm transition-all flex items-center justify-center gap-2 ${
                iAmReady
                  ? 'bg-emerald-50 border-2 border-emerald-300 text-emerald-700 cursor-default'
                  : 'bg-brand-emerald hover:bg-emerald-800 text-white shadow-md shadow-emerald-900/15 active:scale-98 cursor-pointer'
              }`}
            >
              <Check className="w-4 h-4" />
              <span>
                {iAmReady
                  ? (isLastQuestion ? '✓ جاهز — بانتظار البقية لعرض النتائج...' : '✓ جاهز — بانتظار البقية للسؤال التالي...')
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
