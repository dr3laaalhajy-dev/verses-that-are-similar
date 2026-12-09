import React from 'react';
import { motion } from 'framer-motion';
import { Trophy, Zap, Sparkles, Info } from 'lucide-react';
import { ROOM_CUP_ACCURACY_NOTE, ROOM_MIN_QUESTIONS_RESULTS_NOTE } from '../../api/_lib/roomRanking';

/**
 * The "اكتمل السباق!" results card, shared by group challenges and "من أنا؟".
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
          <span>الفائز 🥇</span>
        </span>
      )}
      <span className="bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-md flex items-center gap-1 border border-emerald-200">
        <span>💡 التلميح الأول: {p.firstHint || 0}</span>
      </span>
      <span className="bg-amber-50 text-amber-800 px-2 py-0.5 rounded-md flex items-center gap-1 border border-amber-200">
        <span>🔎 التلميح الثاني: {p.secondHint || 0}</span>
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
  title = 'اكتمل السباق!',
  children,
}) => {
  const isRace = mode === 'race';
  const noCupsRoom = isRace && tooFewQuestionsForCups;
  // A top-score player got no cup because of the 80% rule (saved by the server).
  const cupMissedForAccuracy = isRace && !noCupsRoom && players.some((p: any) => !p.isAbandoned && p.cupNeedsAccuracy === true);
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      className="glass p-6 md:p-8 rounded-3xl text-center border-brand-gold/20 shadow-xl relative overflow-hidden"
    >
      <div className="absolute inset-0 bg-brand-gold/5 animate-pulse" />
      <div className="relative z-10">
        <Trophy className="w-14 h-14 md:w-16 md:h-16 text-brand-gold mx-auto mb-4 drop-shadow-md" />
        <h2 className="text-2xl md:text-3xl font-black text-brand-emerald mb-3">{title}</h2>

        <div className="max-w-lg mx-auto space-y-3 mb-6 text-right">
          {players.map((p: any, idx: number) => {
            const rankBonus = isRace && !noCupsRoom && !p.isAbandoned ? Math.max(0, Number(p.rankBonus) || 0) : 0;
            const hasCup = isRace && !noCupsRoom && !p.isAbandoned && Number(p.earnedTrophies) > 0;
            const finalTotalPoints = p.score + rankBonus;

              return (
                <motion.div
                  key={p.id}
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: idx * 0.1 }}
                  className={`flex flex-col gap-2 p-3.5 md:p-4 rounded-2xl border transition-all ${
                    p.isAbandoned
                      ? 'bg-red-50/50 border-red-200/60 opacity-80'
                      : idx === 0
                        ? 'bg-gradient-to-r from-amber-50 to-orange-50/60 border-amber-300 shadow-md ring-2 ring-amber-400/20'
                        : 'bg-white border-slate-200/80 shadow-xs'
                  }${!isRace && idx === 0 ? ' dark:from-amber-500/20 dark:to-orange-500/10' : ''}`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <div className={`w-8 h-8 rounded-xl flex items-center justify-center font-black text-sm ${
                        p.isAbandoned
                          ? 'bg-red-100 text-red-600 font-bold text-xs'
                          : idx === 0 ? 'bg-amber-500 text-white shadow-xs' : idx === 1 ? 'bg-slate-300 text-slate-700' : idx === 2 ? 'bg-amber-700 text-white' : 'bg-slate-100 text-slate-500'
                      }`}>
                        {p.isAbandoned ? '✕' : idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : idx + 1}
                      </div>
                      <div
                        onClick={() => onOpenProfile?.(p)}
                        className="flex flex-col items-start cursor-pointer hover:opacity-80 transition-opacity"
                        title="عرض الملف الشخصي"
                      >
                        <span className="font-black text-slate-800 text-sm flex items-center gap-1.5">
                          {p.name} {isMe(p) && '(أنت)'}
                          {(isRace ? hasCup : idx === 0 && !p.isAbandoned) && (
                            <span className="text-amber-500" title="الفائز بالمركز الأول">🏆</span>
                          )}
                        </span>
                        <div className="flex items-center gap-2 text-[10px] text-slate-400 font-bold">
                          {p.isAbandoned ? (
                            <span className="text-red-500 font-black">مستبعد (انسحب من التحدي)</span>
                          ) : (
                            <>
                              <span>{p.correctCount}/{questionCount} صحيحة</span>
                              {/* "من أنا؟": the hints are in the badges below */}
                              {isRace && (
                                <>
                                  <span>•</span>
                                  <span className={`font-black ${p.accuracy >= 90 ? 'text-emerald-600' : p.accuracy >= 70 ? 'text-amber-600' : 'text-slate-500'}`}>
                                    دقة {p.accuracy}%
                                  </span>
                                </>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="text-left flex flex-col items-end">
                      <span className={`text-sm md:text-base font-black px-2.5 py-0.5 rounded-lg border ${
                        p.isAbandoned
                          ? 'text-red-500 bg-red-100/50 border-red-200'
                          : idx === 0
                            ? 'text-amber-800 bg-amber-100/80 border-amber-300 shadow-xs'
                            : idx === 1
                              ? 'text-slate-800 bg-slate-100 border-slate-300'
                              : idx === 2
                                ? 'text-amber-900 bg-amber-100/60 border-amber-200'
                                : 'text-brand-emerald bg-brand-emerald/10 border-brand-emerald/20'
                      }`}>
                        {finalTotalPoints} نقطة
                      </span>
                      {isRace && !p.isAbandoned && (
                        <span className="text-[10px] text-slate-400 font-bold mt-0.5">
                          الأساسية: {p.score} {rankBonus > 0 && <span className="text-amber-600 font-black"> • بونص المركز: +{rankBonus}</span>}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Bonus Badges Breakdown / Disqualification Notice */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100 text-[10px] font-black">
                    {p.isAbandoned ? (
                      <span className="bg-red-100 text-red-700 px-2 py-0.5 rounded-md flex items-center gap-1 border border-red-200 shadow-xs">
                        <span>🚫 حرمان تام من الجوائز (0 كؤوس و 0 نقاط)</span>
                      </span>
                    ) : !isRace ? (
                      <WhoAmIBadges p={p} isWinner={idx === 0} />
                    ) : (
                      <>
                        {/* Cup given by the server (everyone tied at the top score) */}
                        {hasCup && (
                          <span className="bg-amber-100 text-amber-900 px-2.5 py-0.5 rounded-md flex items-center gap-1 border border-amber-300 shadow-xs font-black">
                            <Trophy className="w-3.5 h-3.5 text-amber-600 fill-amber-600" />
                            <span>+1 كأس الفوز 🏆</span>
                          </span>
                        )}

                        {/* Rank bonus given by the server (6+ finishers: places 1 / 2 / 3) */}
                        {rankBonus > 0 && (
                          <>
                            {idx === 0 && (
                              <span className="bg-amber-100 text-amber-900 px-2 py-0.5 rounded-md flex items-center gap-1 border border-amber-300 shadow-xs">
                                <span>🥇 +{rankBonus} نقطة بونص المركز الأول</span>
                              </span>
                            )}
                            {idx === 1 && (
                              <span className="bg-slate-100 text-slate-800 px-2 py-0.5 rounded-md flex items-center gap-1 border border-slate-300 shadow-xs">
                                <span>🥈 +{rankBonus} نقطة بونص المركز الثاني</span>
                              </span>
                            )}
                            {idx === 2 && (
                              <span className="bg-amber-50 text-amber-900 px-2 py-0.5 rounded-md flex items-center gap-1 border border-amber-200 shadow-xs">
                                <span>🥉 +{rankBonus} نقطة بونص المركز الثالث</span>
                              </span>
                            )}
                          </>
                        )}
                      {p.bonusPoints > 0 && (
                        <span className="bg-amber-100 text-amber-900 px-2 py-0.5 rounded-md flex items-center gap-1 border border-amber-300 shadow-xs">
                          <span>🎁 +{p.bonusPoints} بونص سور إضافية</span>
                        </span>
                      )}
                      {p.speedBonusCount > 0 && (
                        <span className="bg-amber-100 text-amber-800 px-2 py-0.5 rounded-md flex items-center gap-1 border border-amber-200">
                          <Zap className="w-3 h-3 text-amber-600 fill-amber-600" />
                          <span>+{p.speedBonusCount} بونص سرعة</span>
                        </span>
                      )}
                      {p.completionBonus > 0 && (
                        <span className="bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-md flex items-center gap-1 border border-emerald-200">
                          <span>🏆 +{p.completionBonus} إنهاء أول مشروط (دقة &gt; 70%)</span>
                        </span>
                      )}
                      {p.accuracyBonus > 0 && (
                        <span className="bg-purple-100 text-purple-800 px-2 py-0.5 rounded-md flex items-center gap-1 border border-purple-200">
                          <span>🎯 +{p.accuracyBonus} تمكن فائق (دقة &gt; 90%)</span>
                        </span>
                      )}
                    </>
                  )}
                </div>
              </motion.div>
            );
          })}
        </div>

        {/* Fewer than 10 questions: no cup at all */}
        {noCupsRoom && (
          <div data-testid="room-min-questions-note" className="max-w-lg mx-auto mb-6 p-3 rounded-2xl bg-slate-500/10 border border-slate-400/25 text-xs text-slate-700 dark:text-slate-200 font-bold flex items-center justify-center gap-2 text-center">
            <Info className="w-4 h-4 text-slate-500 shrink-0" />
            <span>{ROOM_MIN_QUESTIONS_RESULTS_NOTE}</span>
          </div>
        )}

        {cupMissedForAccuracy && (
          <div data-testid="room-cup-accuracy-note" className="max-w-lg mx-auto mb-6 p-3 rounded-2xl bg-slate-500/10 border border-slate-400/25 text-xs text-slate-700 dark:text-slate-200 font-bold flex items-center justify-center gap-2 text-center">
            <Info className="w-4 h-4 text-slate-500 shrink-0" />
            <span>{ROOM_CUP_ACCURACY_NOTE}</span>
          </div>
        )}

        {/* Anti-Farming UI Notice when players count is 5 or less */}
        {isRace && !noCupsRoom && !isEligibleForBonus && (
          <div className="max-w-lg mx-auto mb-6 p-3 rounded-2xl bg-amber-500/10 border border-amber-400/25 text-xs text-amber-800 dark:text-amber-200 font-bold flex items-center justify-center gap-2 text-center">
            <Sparkles className="w-4 h-4 text-amber-500 shrink-0" />
            <span>التحديات التي تضم أكثر من 5 لاعبين تمنح نقاطاً إضافية للمراكز الأولى!</span>
          </div>
        )}
              {children}
            </div>
          </motion.div>
  );
};

export default GroupResultsBoard;
