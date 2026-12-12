import React, { useEffect, useState, useMemo, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { RotateCcw } from 'lucide-react';
import { View } from '../types/challenges';
import WhoAmIGame from '../components/WhoAmIGame';
import GroupResultsBoard from '../components/GroupResultsBoard';
import { LiveReactionsOverlay } from '../components/LiveReactionsOverlay';
import { useApp } from '../contexts/AppContext';
import { supabase } from '../services/supabase';
import { joinRoomChannel } from '../lib/roomChannel';
import { savedRoomRewards, sortRoomResultPlayers } from '../lib/roomResults';
import { roomQuestionsAllowRewards } from '../../api/_lib/roomRanking';
import { GroupGuideButton } from '../components/GroupGuideModal';
import { PlayerAvatar } from '../components/common/PlayerAvatar';

export interface GroupGameResultsPageProps {
  room: any;
  playerUsername: string | null;
  playerName: string | null;
  setRoom: (room: any) => void;
  setView: (view: View) => void;
  onCancelRoom?: () => void;
  onWithdraw?: () => void;
}

/** After a failed "play again", the button stays disabled this long (no rapid re-presses). */
export const PLAY_AGAIN_COOLDOWN_MS = 3000;

export const GroupGameResultsPage: React.FC<GroupGameResultsPageProps> = ({
  room,
  playerUsername,
  playerName,
  setRoom,
  setView,
  onCancelRoom,
  onWithdraw
}) => {
  const app = useApp();

  // Order of the server (saved rank), the same shared rule for the rest (src/lib/roomResults.ts)
  const sortedPlayers = React.useMemo(() => {
    return sortRoomResultPlayers((room?.participants || [])
      .map((p: any) => {
        const prog = room?.playersProgress?.[p.id] || {};
        const totalQ = room?.questionCount || 1;
        const isAbandoned = Boolean(
          prog.isAbandoned ||
          prog.status === 'abandoned' ||
          prog.isResigned ||
          prog.isDisqualified ||
          prog.hasLeft
        );
        const correctCount = isAbandoned ? 0 : (prog.correctCount || 0);
        const accuracy = isAbandoned ? 0 : (prog.accuracy ?? Math.round((correctCount / totalQ) * 100));
        const score = isAbandoned ? 0 : (prog.finalTotalScore ?? prog.score ?? 0);
        const basePoints = isAbandoned ? 0 : (prog.basePoints ?? (correctCount * 1));
        const bonusPoints = isAbandoned ? 0 : (prog.bonusPoints || 0);
        const speedBonusCount = isAbandoned ? 0 : (prog.speedBonusCount || 0);
        const completionBonus = isAbandoned ? 0 : (prog.completionBonus || 0);
        const accuracyBonus = isAbandoned ? 0 : (prog.accuracyBonus || 0);
        const isFinished = !isAbandoned && !!prog.finishTime;
        // Place and rewards decided by the server (api/1v1.ts applyRoomTrophies).
        const { earnedTrophies, rankBonus, balanceBonus } = savedRoomRewards({ ...prog, isAbandoned });

        return {
          ...p,
          isAbandoned,
          rank: isAbandoned ? null : (typeof prog.rank === 'number' ? prog.rank : null),
          earnedTrophies,
          rankBonus,
          balanceBonus,
          cupNeedsAccuracy: !isAbandoned && prog.cupNeedsAccuracy === true,
          isEligibleForBonus: !isAbandoned && prog.isEligibleForBonus === true,
          finishTime: prog.finishTime,
          score,
          basePoints,
          bonusPoints,
          speedBonusCount,
          completionBonus,
          accuracyBonus,
          correctCount,
          accuracy,
          isFinished
        };
      }));
  }, [room?.participants, room?.playersProgress, room?.questionCount]);

  // The server saves it: 6 or more players who finished every question.
  const isEligibleForBonus = sortedPlayers.some((p: any) => p.isEligibleForBonus === true);
  // Fewer than 10 questions: no cup / bonus (server rule), a note on the card instead.
  const tooFewQuestionsForCups = !roomQuestionsAllowRewards(room);

  // Smart Verification for Daily Mystery Gift & Rank-based Rewards sync
  useEffect(() => {
    // "Who am I?" rooms have no playersProgress scores: ranking them here would give the first
    // participant a trophy that was never won. Their rewards are not decided on this device.
    const isWhoAmIRoom = room?.gameMode === 'WHO_AM_I';
    if (isWhoAmIRoom) return;
    if (room?.status === 'FINISHED' || room?.status === 'completed') {
      app?.recordDailyGiftRoomMatch?.();

      if (room?.id) {
        const sessionKey = `group_rewards_applied_${room.id}`;
        if (!sessionStorage.getItem(sessionKey)) {
          sessionStorage.setItem(sessionKey, 'true');

          const myIndex = sortedPlayers.findIndex((p: any) =>
            (playerName && p.name === playerName) ||
            (playerUsername && p.username === playerUsername) ||
            (p.id && String(p.id) === String(app?.playerId))
          );

          if (myIndex !== -1 && !sortedPlayers[myIndex].isAbandoned) {
            // Exactly what the server gave (cup to all tied at the top; with 6+ finishers 30/20/10 plus
            // the speed, first finish and mastery bonuses). syncLeaderboard then sets the server's balance.
            const { earnedTrophies: earnedTrophy, balancePoints: bonusPoints } = savedRoomRewards(sortedPlayers[myIndex]);

            if (earnedTrophy > 0 && typeof app?.setCups === 'function') {
              app.setCups((prev: number) => {
                const updated = (prev || 0) + earnedTrophy;
                localStorage.setItem('quran_total_cups', updated.toString());
                localStorage.setItem('quran_cups', updated.toString());
                return updated;
              });
            }
            if (bonusPoints > 0 && typeof app?.setTotalPoints === 'function') {
              app.setTotalPoints((prev: number) => {
                const updated = (prev || 0) + bonusPoints;
                localStorage.setItem('quran_total_points', updated.toString());
                return updated;
              });
            }
          }

          app?.syncLeaderboard?.();
        }
      }
    }
  }, [room?.status, room?.id, room?.gameMode, app, playerName, playerUsername, sortedPlayers]);

  // Rematch / Play Again States
  const [playAgainUsers, setPlayAgainUsers] = useState<any[]>(() => {
    return room?.playAgainUsers || room?.playersProgress?.__rematch?.playAgainUsers || [];
  });
  const [nextRoomId, setNextRoomId] = useState<string | null>(() => {
    return room?.nextRoomId || room?.playersProgress?.__rematch?.nextRoomId || null;
  });
  const [isWaitingForRematch, setIsWaitingForRematch] = useState(false);
  const isWaitingForRematchRef = useRef(false);
  // A "play again" request of this player is on its way (see handlePlayAgain).
  const rematchInFlightRef = useRef(false);
  const hasNavigatedRef = useRef(false);

  useEffect(() => {
    isWaitingForRematchRef.current = isWaitingForRematch;
  }, [isWaitingForRematch]);

  // Sync state if room prop updates with rematch info
  useEffect(() => {
    const list = room?.playAgainUsers || room?.playersProgress?.__rematch?.playAgainUsers;
    if (Array.isArray(list) && list.length > 0) {
      setPlayAgainUsers(list);
    }
    const nId = room?.nextRoomId || room?.playersProgress?.__rematch?.nextRoomId;
    if (nId) {
      setNextRoomId(nId);
    }
  }, [room?.playAgainUsers, room?.playersProgress, room?.nextRoomId]);

  // دالة موحدة للتوجيه والانضمام للغرفة الجديدة بأمان وبدون تكرار
  const navigateToRematchRoom = async (targetRoomId: string) => {
    if (!targetRoomId || hasNavigatedRef.current) return;
    hasNavigatedRef.current = true;
    setIsWaitingForRematch(true);

    try {
      if (app?.handleJoinV1) {
        await app.handleJoinV1(targetRoomId);
      } else {
        const res = await fetch('/api/1v1', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'join',
            roomId: targetRoomId,
            player2Id: playerUsername || playerName
          })
        });
        const data = await res.json();
        if (res.ok && data) {
          setRoom(data);
          localStorage.setItem('activeRoomId', String(targetRoomId));
          setView('group_waiting');
        }
      }
    } catch (err) {
      console.error('[Rematch] Error navigating to room:', err);
      hasNavigatedRef.current = false;
      setIsWaitingForRematch(false);
    }
  };

  // 3. المستمع اللحظي (Realtime Listener - الحل السحري لمنع الـ Race Condition)
  useEffect(() => {
    if (!room?.id) return;

    const onRematchDiscovered = (incomingNextRoomId: string, users?: any[]) => {
      if (!incomingNextRoomId) return;
      setNextRoomId(incomingNextRoomId);
      if (Array.isArray(users) && users.length > 0) {
        setPlayAgainUsers(users);
      }

      // إذا كان اللاعب الحالي قد ضغط مسبقاً على الزر (isWaitingForRematch === true) يتم نقله فوراً
      // Not while our own request is on its way: the server's answer places this player (a second,
      // parallel join could overwrite the room's player list).
      if (isWaitingForRematchRef.current && !hasNavigatedRef.current && !rematchInFlightRef.current) {
        navigateToRematchRoom(incomingNextRoomId);
      }
    };

    const onRematchData = (data: any) => {
      if (data?.playAgainUsers) setPlayAgainUsers(data.playAgainUsers);
      if (data?.nextRoomId) onRematchDiscovered(data.nextRoomId, data.playAgainUsers);
    };

    // Shared room channel (one per room for all pages; see lib/roomChannel).
    return joinRoomChannel(supabase, room.id, {
      onBroadcast: (event: string, message: any) => {
        if (event === 'play_again_updated' || event === 'rematch_created') {
          onRematchData(message?.payload || message);
        }
      },
      onRoomChange: (change: any) => {
        const newDoc = change?.new;
        if (!newDoc) return;
        const rematchInfo = newDoc.playersProgress?.__rematch || {};
        const incomingId = newDoc.nextRoomId || rematchInfo.nextRoomId;
        const incomingUsers = newDoc.playAgainUsers || rematchInfo.playAgainUsers;
        if (incomingUsers) setPlayAgainUsers(incomingUsers);
        if (incomingId) onRematchDiscovered(incomingId, incomingUsers);
      },
    });
  }, [room?.id]);

  const isCurrentUserInPlayAgain = playAgainUsers.some(
    (u: any) =>
      (playerName && u.name === playerName) ||
      (playerUsername && u.username === playerUsername) ||
      (app?.playerId && String(u.id) === String(app.playerId))
  );

  // دالة النقر على 'العب مرة أخرى'
  // One request per press, never two: the lock is a ref (set before React re-renders, so a double
  // tap cannot send a second request). The server joins the play-again room or creates it (only
  // one player can create it) and waits while it is being created; on failure the button stays
  // disabled for PLAY_AGAIN_COOLDOWN_MS.
  const handlePlayAgain = async () => {
    if (rematchInFlightRef.current || hasNavigatedRef.current || !room?.id) return;
    rematchInFlightRef.current = true;
    isWaitingForRematchRef.current = true;
    setIsWaitingForRematch(true);
    const startedAt = Date.now();
    let arrived = false;

    try {
      const res = await fetch('/api/1v1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'rematch',
          roomId: room.id,
          playerId: app?.playerId || playerUsername || playerName,
          playerName: playerName || playerUsername
        })
      });

      const data = await res.json().catch(() => null);
      if (data && data.success && data.nextRoomId) {
        setNextRoomId(data.nextRoomId);
        if (data.playAgainUsers) {
          setPlayAgainUsers(data.playAgainUsers);
        }

        if (data.room) {
          hasNavigatedRef.current = true;
          setRoom(data.room);
          localStorage.setItem('activeRoomId', String(data.room.id));
          setView('group_waiting');
        } else {
          await navigateToRematchRoom(data.nextRoomId);
        }
        arrived = true;
      }
    } catch (err) {
      console.error('[Rematch] Error initiating rematch:', err);
    } finally {
      if (!arrived) {
        const wait = Math.max(0, PLAY_AGAIN_COOLDOWN_MS - (Date.now() - startedAt));
        setTimeout(() => {
          rematchInFlightRef.current = false;
          isWaitingForRematchRef.current = false;
          setIsWaitingForRematch(false);
        }, wait);
      }
    }
  };

  if (room?.gameMode === 'WHO_AM_I') {
    return (
      <motion.div
        key="group_who_am_i"
        // opacity only: a transform here would trap the full-screen (position: fixed) game inside
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="w-full max-w-2xl mx-auto py-4 sm:py-6 px-3 sm:px-4 min-h-[60vh]"
      >
        {/* WhoAmIGame draws its own green frame / results card (same look as the challenges). */}
        <div className="w-full">
          <WhoAmIGame
            roomId={room.id}
            currentUser={{ id: String(playerUsername || playerName), name: playerName || 'لاعب' }}
            isLeader={Boolean(
              (room?.player1Id && (room.player1Id === playerUsername || room.player1Id === playerName || (room.player1 && (room.player1.name === playerName || room.player1.username === playerUsername)))) ||
              (room?.hostName && playerName && room.hostName === playerName) ||
              (room?.hostUsername && playerUsername && room.hostUsername.toLowerCase() === playerUsername.toLowerCase())
            )}
            leaderId={String(room?.player1Id || room?.hostUsername || room?.hostName || '')}
            playerId={app?.playerId ?? null}
            hostId={room?.player1Id ?? null}
            roomStatus={room?.status}
            players={(room.participants || []).map((p: any) => ({
              id: String(p.username || p.name || p.id),
              name: p.name || p.username || 'لاعب'
            }))}
            category={room.categoryFilter || room.category || 'الصحابة'}
            categoriesConfig={Array.isArray(room.surahFilters) && room.surahFilters.length > 0 && room.surahFilters[0]?.category ? room.surahFilters : (room.categories_config || undefined)}
            totalRounds={room.questionCount || 10}
            onExit={() => {
              setRoom(null);
              setView('home');
            }}
            onCancelRoom={onCancelRoom}
            onWithdraw={onWithdraw}
            incomingReaction={room.lastReaction || room.playersProgress?.__lastReaction}
          />
        </div>
      </motion.div>
    );
  }

  return (
    <motion.div
      key="group_results"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="flex flex-col gap-6 max-w-3xl mx-auto py-6 md:py-8 px-4 min-h-[60vh]"
    >
      <AnimatePresence>
        {room?.status === 'FINISHED' || room?.status === 'completed' ? (
          <GroupResultsBoard
            mode="race"
            players={sortedPlayers}
            questionCount={room?.questionCount || 0}
            isEligibleForBonus={isEligibleForBonus}
            tooFewQuestionsForCups={tooFewQuestionsForCups}
            isMe={(p: any) => p.name === playerName || (p.username && p.username === playerUsername)}
            onOpenProfile={(p: any) => app.handleOpenPlayerProfile(p)}
          >
            <div className="flex flex-col items-center gap-3 w-full max-w-md mx-auto">
              <GroupGuideButton />
              <div className="flex flex-col sm:flex-row items-center justify-center gap-3 w-full">
                {/* Rematch / Play Again Button */}
                <button
                  onClick={handlePlayAgain}
                  disabled={isWaitingForRematch}
                  className={`w-full sm:w-auto flex-1 px-6 py-3.5 rounded-2xl font-black text-sm md:text-base flex items-center justify-center gap-2 shadow-lg transition-all active:scale-95 cursor-pointer ${
                    isWaitingForRematch
                      ? 'bg-emerald-700/60 text-white cursor-wait opacity-80'
                      : nextRoomId && !isCurrentUserInPlayAgain
                        ? 'bg-gradient-to-r from-amber-500 to-orange-500 hover:brightness-105 text-white ring-2 ring-amber-300 animate-pulse'
                        : 'bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-700 hover:brightness-105 text-white'
                  }`}
                >
                  <RotateCcw className={`w-4 h-4 md:w-5 md:h-5 ${isWaitingForRematch ? 'animate-spin' : ''}`} />
                  <span>
                    {isWaitingForRematch
                      ? 'جارٍ الانضمام…'
                      : nextRoomId && !isCurrentUserInPlayAgain
                        ? 'انضم للتحدي الجديد 🚀'
                        : isCurrentUserInPlayAgain
                          ? 'الانتقال للغرفة الجديدة 🔄'
                          : 'العب مرة أخرى 🔄'}
                  </span>
                </button>

                {/* Return Home Button */}
                <button
                  onClick={() => {
                    setRoom(null);
                    localStorage.removeItem('activeRoomId');
                    setView('home');
                  }}
                  className="w-full sm:w-auto px-6 py-3.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-2xl font-bold text-sm md:text-base shadow-xs transition-all cursor-pointer"
                >
                  العودة للرئيسية
                </button>
              </div>

              {/* Avatars Row of Ready Players */}
              {playAgainUsers.length > 0 && (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-800 dark:text-emerald-200 font-bold"
                >
                  {/* Avatars Stack */}
                  <div className="flex items-center -space-x-1.5 space-x-reverse">
                    {playAgainUsers.slice(0, 5).map((u: any, i: number) => {
                      return (
                        <div
                          key={u.id || i}
                          className="w-6 h-6 rounded-full overflow-hidden bg-emerald-600 border-2 border-white text-white text-[10px] font-black flex items-center justify-center shadow-xs"
                          title={u.name}
                        >
                          <PlayerAvatar avatarId={u.avatarId} name={u.name} upper={false} />
                        </div>
                      );
                    })}
                  </div>

                  <span>
                    {playAgainUsers.length === 1
                      ? `${playAgainUsers[0].name} مستعد للعب مرة أخرى!`
                      : playAgainUsers.length === 2
                        ? `${playAgainUsers[0].name} و ${playAgainUsers[1].name} مستعدان للعب!`
                        : `${playAgainUsers[0].name} و ${playAgainUsers[1].name} و ${playAgainUsers.length - 2} آخرين مستعدون للعب! 🔥`}
                  </span>
                </motion.div>
              )}
            </div>
          </GroupResultsBoard>
        ) : (
          <div className="flex flex-col items-center justify-center p-5 md:p-6 bg-slate-50 min-h-[45vh] rounded-2xl md:rounded-3xl">
            <h2 className="text-2xl md:text-3xl font-black text-brand-emerald mb-2">أنهيت التحدي! 🎉</h2>
            <p className="text-slate-500 font-bold mb-4 text-xs md:text-sm">راقب نتائج أصدقائك مباشرة...</p>
            <GroupGuideButton className="mb-5" />

            <div className="w-full max-w-md bg-white rounded-2xl shadow-lg border border-slate-100 overflow-hidden">
              {/* قائمة اللاعبين الحية */}
              {(room?.participants || [])
                .map((p: any) => {
                  const prog = room?.playersProgress?.[p.id] || {};
                  const isAbandoned = Boolean(
                    prog.isAbandoned ||
                    prog.status === 'abandoned' ||
                    prog.isResigned ||
                    prog.isDisqualified ||
                    prog.hasLeft
                  );
                  return {
                    ...p,
                    isAbandoned,
                    score: isAbandoned ? 0 : (prog.score || 0),
                    hasFinished: !isAbandoned && !!prog.finishTime
                  };
                })
                .sort((a: any, b: any) => {
                  if (a.isAbandoned !== b.isAbandoned) return a.isAbandoned ? 1 : -1;
                  return b.score - a.score;
                })
                .map((player: any, index: number) => {
                  const isMe = (player.name === playerName || (player.username && player.username === playerUsername));
                  return (
                    <div key={player.id} className={`flex items-center justify-between p-3.5 border-b border-slate-50 last:border-0 ${isMe ? 'bg-emerald-50/50' : ''}`}>
                      <div className="flex items-center gap-3">
                        <span className="font-black text-slate-300 w-5 text-sm">{player.isAbandoned ? '✕' : index + 1}</span>
                        <span className={`font-black text-sm ${player.isAbandoned ? 'text-slate-400 line-through' : isMe ? 'text-brand-emerald' : 'text-slate-700'}`}>
                          {player.name} {isMe && '(أنت)'}
                        </span>
                      </div>

                      <div className="flex items-center gap-4">
                        <span className={`font-black tabular-nums text-sm ${player.isAbandoned ? 'text-slate-400' : 'text-brand-emerald'}`}>
                          {player.score} نقطة
                        </span>
                        {/* حالة اللاعب: انسحب أم أنهى أم لا يزال في التحدي */}
                        {player.isAbandoned ? (
                          <span className="text-[9px] bg-red-100 text-red-600 px-2 py-0.5 rounded-md font-black">انسحب (مستبعد)</span>
                        ) : player.hasFinished ? (
                          <span className="text-[9px] bg-slate-100 text-slate-500 px-2 py-0.5 rounded-md font-black uppercase">أنهى</span>
                        ) : (
                          <span className="text-[9px] bg-orange-100 text-orange-600 px-2 py-0.5 rounded-md font-black uppercase flex items-center gap-1 animate-pulse">
                            <div className="w-1 h-1 bg-orange-500 rounded-full animate-ping" />
                            في التحدي...
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
            </div>

            <p className="mt-8 text-slate-400 font-bold text-xs md:text-sm">سيتم عرض النتائج النهائية فور انتهاء الجميع</p>
          </div>
        )}
      </AnimatePresence>

      {/* Live Reactions in Group Game Results / Waiting Screen */}
      {room && (
        <LiveReactionsOverlay
          roomId={room.id}
          playerId={playerUsername || playerName || undefined}
          playerName={playerName || undefined}
          incomingReaction={room.lastReaction || room.playersProgress?.__lastReaction}
        />
      )}
    </motion.div>
  );
};

export default GroupGameResultsPage;

