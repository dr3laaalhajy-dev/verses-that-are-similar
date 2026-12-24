import React from 'react';
import { motion } from 'framer-motion';
import { Trophy, Zap, Coins, Info, Lightbulb, Search, Ban, Medal, Gift, Target } from 'lucide-react';
import { ROOM_CUP_ACCURACY_NOTE, ROOM_MIN_QUESTIONS_RESULTS_NOTE } from '../../api/_lib/roomRanking';

/**
 * The "النتائج النهائية" results card (Settings-aligned design), shared by group challenges and "من أنا؟".
 *
 * - mode 'race' (group challenges): the cup and the rank bonus each player was given by the server
 *   (p.earnedTrophies, p.rankBonus: cup to everyone tied at the top, 30/20/10 with 6+ finishers),
 *   speed / completion / accuracy badges, anti-farming notice.
 * - mode 'who_am_i': ranking, points, correct answers, how many at the first / second hint and
 *   how many the leader approved. The winner gets a medal shown only: no "+1 كأس" and no bonus,
 *   because "من أنا؟" rewards are not granted by the server yet.
 *
 * Display only: it decides nothing and writes nothing.
 */
export type GroupResultsMode = 'race' | 'who_am_i';

export interface GroupResultsBoardProps {
  mode: GroupResultsMode;
  /** Players already ranked (first = winner). */
  players: any[];
  /** Questions of the game ("x/N صحيحة"). */
  questionCount: number;
  /** Rank bonus applies (race only: more than 5 players). */
  isEligibleForBonus?: boolean;
  /** Race only: the room has fewer than 10 questions, so no cup and no bonus (a note is shown). */
  tooFewQuestionsForCups?: boolean;
  /** This device's player ("(أنت)"). */
  isMe: (p: any) => boolean;
  onOpenProfile?: (p: any) => void;
  title?: string;
  /** Hide the inner card title bar when an outer HubHeader already displays the title. */
  hideHeader?: boolean;
  /** Small button at the end of the title bar. */
  headerAction?: React.ReactNode;
  /** Buttons under the ranking (play again, home, exit...). */
  children?: React.ReactNode;
}

/** "من أنا؟" details of one player: winner medal (shape only), hints, leader approvals. */
function WhoAmIBadges({ p, isWinner }: { p: any; isWinner: boolean }) {
  return (
    <>
      {isWinner && (
        <span data-testid="who-am-i-winner" className="bg-amber-100 text-amber-900 px-2.5 py-0.5 rounded-md flex items-center gap-1 border border-amber-300 shadow-xs font-black">
          <Trophy className="w-3.5 h-3.5 text-amber-600 fill-amber-600" />
          <span>الفائز</span>
        </span>
      )}
      <span className="bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-md flex items-center gap-1 border border-emerald-200">
        <Lightbulb className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>التلميح الأول: {p.firstHint || 0}</span>
      </span>
      <span className="bg-amber-50 text-amber-800 px-2 py-0.5 rounded-md flex items-center gap-1 border border-amber-200">
        <Search className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>التلميح الثاني: {p.secondHint || 0}</span>
      </span>
      {(p.approved || 0) > 0 && (
        <span className="bg-sky-100 text-sky-800 px-2 py-0.5 rounded-md flex items-center gap-1 border border-sky-200">
          <span>✓ معتمدة من القائد: {p.approved}</span>
        </span>
      )}
      {(p.noAnswer || 0) > 0 && (
        <span data-testid="who-am-i-no-answer" className="bg-slate-100 text-slate-600 px-2 py-0.5 rounded-md flex items-center gap-1 border border-slate-200">
          <span>لم يجب: {p.noAnswer}</span>
        </span>
      )}
    </>
  );
}

export const GroupResultsBoard: React.FC<GroupResultsBoardProps> = ({
  mode,
  players,
  questionCount,
  isEligibleForBonus = false,
  tooFewQuestionsForCups = false,
  isMe,
  onOpenProfile,
  title = 'النتائج النهائية',
  hideHeader = false,
  headerAction,
  children,
}) => {
  const isRace = mode === 'race';
  const noCupsRoom = isRace && tooFewQuestionsForCups;
  // A top-score player got no cup because of the 80% rule (saved by the server).
  const cupMissedForAccuracy = isRace && !noCupsRoom && players.some((p: any) => !p.isAbandoned && p.cupNeedsAccuracy === true);
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      dir="rtl"
      className="w-full text-right space-y-4"
    >
      <div className="bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 overflow-hidden">
        {!hideHeader && (
          <div className="flex items-center gap-3 px-4 py-3.5 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
            <span
              aria-hidden="true"
              className="w-10 h-10 rounded-xl bg-[#fef3c7] text-[#b45309] dark:bg-obsidian-800 dark:text-regalGold-300 flex items-center justify-center shrink-0"
            >
              <Trophy className="w-5 h-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-lg sm:text-xl font-bold text-[#1c1917] dark:text-regalGold-100">{title}</h2>
              <p className="text-xs text-[#78716c] dark:text-regalGold-300/75 mt-0.5">
                ترتيب المتسابقين ({players.length})
              </p>
            </div>
            {headerAction}
          </div>
        )}

        {hideHeader && (
          <div className="flex items-center justify-between px-4 py-2.5 bg-[#faf8f2] dark:bg-obsidian-850 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 text-xs text-[#78716c] dark:text-regalGold-300/75">
            <span className="font-medium">ترتيب المتسابقين ({players.length})</span>
            <span className="inline-flex items-center gap-1 text-[#b45309] dark:text-regalGold-300 font-medium">
              <Trophy className="w-3.5 h-3.5" />
              <span>{questionCount} {questionCount === 1 ? 'سؤال' : 'أسئلة'}</span>
            </span>
          </div>
        )}

        <div className="divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15">
          {players.map((p: any, idx: number) => {
            const rankBonus = isRace && !noCupsRoom && !p.isAbandoned ? Math.max(0, Number(p.rankBonus) || 0) : 0;
            const hasCup = isRace && !noCupsRoom && !p.isAbandoned && Number(p.earnedTrophies) > 0;
            const finalTotalPoints = p.score + rankBonus;

            return (
              <motion.div
                key={p.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.06 }}
                className={`flex flex-col gap-2.5 px-4 py-3.5 transition-colors ${
                  p.isAbandoned
                    ? 'bg-rose-50/40 dark:bg-rose-500/5 opacity-75'
                    : idx === 0
                      ? 'bg-[#faf8f2] dark:bg-obsidian-850/90'
                      : 'bg-white dark:bg-obsidian-900'
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      data-rank={p.isAbandoned ? 'abandoned' : idx + 1}
                      className={`w-9 text-center shrink-0 tabular-nums leading-none ${
                        p.isAbandoned
                          ? 'text-sm font-bold text-rose-600 dark:text-rose-400'
                          : idx === 0
                            ? 'text-3xl sm:text-4xl font-black text-amber-500 dark:text-amber-400'
                            : idx === 1
                              ? 'text-xl sm:text-2xl font-extrabold text-slate-400 dark:text-zinc-300'
                              : idx === 2
                                ? 'text-base sm:text-lg font-bold text-amber-700 dark:text-amber-600'
                                : 'text-xs font-semibold text-[#78716c] dark:text-regalGold-300/75'
                      }`}
                    >
                      {p.isAbandoned ? '✕' : idx + 1}
                    </span>
                    <div
                      onClick={() => onOpenProfile?.(p)}
                      className="flex flex-col items-start cursor-pointer hover:opacity-80 transition-opacity min-w-0"
                      title="عرض الملف الشخصي"
                    >
                      <span className="font-semibold text-[#1c1917] dark:text-regalGold-100 text-[15px] flex items-center gap-1.5 flex-wrap">
                        <span className="truncate">{p.name}</span>
                        {isMe(p) && <span className="text-xs text-[#065f46] dark:text-emerald-300 font-medium">(أنت)</span>}
                        {(isRace ? hasCup : idx === 0 && !p.isAbandoned) && (
                          <span className="text-amber-500" title="الفائز بالمركز الأول"><Trophy className="w-4 h-4 shrink-0" aria-hidden="true" /></span>
                        )}
                      </span>
                      <div className="flex items-center gap-2 text-[11px] text-[#78716c] dark:text-regalGold-300/75 mt-0.5">
                        {p.isAbandoned ? (
                          <span className="text-rose-600 dark:text-rose-300 font-medium">مستبعد (انسحب من التحدي)</span>
                        ) : (
                          <>
                            <span>{p.correctCount}/{questionCount} صحيحة</span>
                            {/* "من أنا؟": the hints are in the badges below */}
                            {isRace && (
                              <>
                                <span>•</span>
                                <span className={`font-medium ${p.accuracy >= 90 ? 'text-[#065f46] dark:text-emerald-300' : p.accuracy >= 70 ? 'text-[#b45309] dark:text-amber-300' : 'text-[#78716c] dark:text-regalGold-300/75'}`}>
                                  دقة {p.accuracy}%
                                </span>
                              </>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="text-left flex flex-col items-end shrink-0">
                    <span
                      className={`text-xs sm:text-sm font-bold px-2.5 py-1 rounded-lg tabular-nums ${
                        p.isAbandoned
                          ? 'text-rose-700 bg-rose-100/80 dark:bg-rose-500/15 dark:text-rose-300'
                          : idx === 0
                            ? 'text-[#065f46] bg-[#d1fae5] dark:bg-emerald-500/15 dark:text-emerald-300'
                            : 'text-[#1c1917] bg-[#f5f5f4] dark:bg-obsidian-800 dark:text-regalGold-100'
                      }`}
                    >
                      {finalTotalPoints} نقطة
                    </span>
                    {isRace && !p.isAbandoned && (
                      <span className="text-[11px] text-[#78716c] dark:text-regalGold-300/75 mt-1 tabular-nums">
                        الأساسية: {p.score}{' '}
                        {rankBonus > 0 && (
                          <span className="text-[#b45309] dark:text-amber-300 font-medium"> • بونص المركز: +{rankBonus}</span>
                        )}
                      </span>
                    )}
                  </div>
                </div>

                {/* Bonus Badges Breakdown / Disqualification Notice */}
                <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 text-[11px] font-medium">
                  {p.isAbandoned ? (
                    <span className="bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 px-2.5 py-0.5 rounded-lg flex items-center gap-1 border-[0.5px] border-rose-200 dark:border-rose-500/25">
                      <Ban className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>حرمان تام من الجوائز (0 كؤوس و 0 نقاط)</span>
                    </span>
                  ) : !isRace ? (
                    <WhoAmIBadges p={p} isWinner={idx === 0} />
                  ) : (
                    <>
                      {/* Cup given by the server (everyone tied at the top score) */}
                      {hasCup && (
                        <span className="bg-[#fef3c7] dark:bg-amber-500/15 text-[#92400e] dark:text-amber-300 px-2.5 py-0.5 rounded-lg flex items-center gap-1 border-[0.5px] border-amber-300/70 dark:border-amber-500/30 font-semibold">
                          <Trophy className="w-3.5 h-3.5 text-[#b45309] dark:text-amber-300" />
                          <span>+1 كأس الفوز</span>
                        </span>
                      )}

                      {/* Rank bonus given by the server (6+ finishers: places 1 / 2 / 3) */}
                      {rankBonus > 0 && (
                        <>
                          {idx === 0 && (
                            <span className="bg-[#fef3c7] dark:bg-amber-500/15 text-[#92400e] dark:text-amber-300 px-2 py-0.5 rounded-lg flex items-center gap-1">
                              <Medal className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>+{rankBonus} نقطة بونص المركز الأول</span>
                            </span>
                          )}
                          {idx === 1 && (
                            <span className="bg-[#f5f5f4] dark:bg-obsidian-800 text-[#44403c] dark:text-regalGold-200 px-2 py-0.5 rounded-lg flex items-center gap-1">
                              <Medal className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>+{rankBonus} نقطة بونص المركز الثاني</span>
                            </span>
                          )}
                          {idx === 2 && (
                            <span className="bg-[#ffedd5] dark:bg-orange-500/15 text-[#9a3412] dark:text-orange-300 px-2 py-0.5 rounded-lg flex items-center gap-1">
                              <Medal className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>+{rankBonus} نقطة بونص المركز الثالث</span>
                            </span>
                          )}
                        </>
                      )}
                      {p.bonusPoints > 0 && (
                        <span className="bg-[#fef3c7] dark:bg-amber-500/15 text-[#92400e] dark:text-amber-300 px-2 py-0.5 rounded-lg flex items-center gap-1">
                          <Gift className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>+{p.bonusPoints} بونص سور إضافية</span>
                        </span>
                      )}
                      {p.speedBonusCount > 0 && (
                        <span className="bg-[#fef3c7] dark:bg-amber-500/15 text-[#92400e] dark:text-amber-300 px-2 py-0.5 rounded-lg flex items-center gap-1">
                          <Zap className="w-3 h-3 text-[#b45309] dark:text-amber-300" />
                          <span>+{p.speedBonusCount} بونص سرعة</span>
                        </span>
                      )}
                      {p.completionBonus > 0 && (
                        <span className="bg-[#d1fae5] dark:bg-emerald-500/15 text-[#065f46] dark:text-emerald-300 px-2 py-0.5 rounded-lg flex items-center gap-1">
                          <Trophy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>+{p.completionBonus} إنهاء أول مشروط (دقة &gt; 70%)</span>
                        </span>
                      )}
                      {p.accuracyBonus > 0 && (
                        <span className="bg-purple-50 dark:bg-purple-500/15 text-purple-800 dark:text-purple-300 px-2 py-0.5 rounded-lg flex items-center gap-1">
                          <Target className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>+{p.accuracyBonus} تمكن فائق (دقة &gt; 90%)</span>
                        </span>
                      )}
                    </>
                  )}
                </div>
              </motion.div>
            );
          })}
        </div>
      </div>

      {/* Fewer than 10 questions: no cup at all */}
      {noCupsRoom && (
        <div
          data-testid="room-min-questions-note"
          className="px-4 py-3 rounded-[16px] bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-xs text-[#57534e] dark:text-regalGold-200 font-medium flex items-center gap-2.5 text-right"
        >
          <Info className="w-4 h-4 text-[#78716c] dark:text-regalGold-300 shrink-0" />
          <span>{ROOM_MIN_QUESTIONS_RESULTS_NOTE}</span>
        </div>
      )}

      {cupMissedForAccuracy && (
        <div
          data-testid="room-cup-accuracy-note"
          className="px-4 py-3 rounded-[16px] bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-xs text-[#57534e] dark:text-regalGold-200 font-medium flex items-center gap-2.5 text-right"
        >
          <Info className="w-4 h-4 text-[#78716c] dark:text-regalGold-300 shrink-0" />
          <span>{ROOM_CUP_ACCURACY_NOTE}</span>
        </div>
      )}

      {/* Anti-Farming UI Notice when players count is 5 or less */}
      {isRace && !noCupsRoom && !isEligibleForBonus && (
        <div className="px-4 py-3 rounded-[16px] bg-[#fffbeb] dark:bg-obsidian-900 border-[0.5px] border-[#f59e0b]/40 dark:border-amber-500/35 text-xs text-[#92400e] dark:text-amber-300 font-medium flex items-center gap-2.5 text-right">
          <Coins className="w-4 h-4 text-[#b45309] dark:text-amber-300 shrink-0" />
          <span>التحديات التي تضم أكثر من 5 لاعبين تمنح نقاطاً إضافية للمراكز الأولى!</span>
        </div>
      )}

      {children}
    </motion.div>
  );
};

export default GroupResultsBoard;
