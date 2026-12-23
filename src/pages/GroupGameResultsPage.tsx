import React, { useEffect, useState, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { RotateCcw, Home } from 'lucide-react';
import { View } from '../types/challenges';
import WhoAmIGame from '../components/WhoAmIGame';
import GroupResultsBoard from '../components/GroupResultsBoard';
import { HubHeader } from '../components/hub/HubList';
import { LiveReactionsOverlay } from '../components/LiveReactionsOverlay';
import { useApp } from '../contexts/AppContext';
import { supabase } from '../services/supabase';
import { joinRoomChannel } from '../lib/roomChannel';
import { savedRoomRewards, sortRoomResultPlayers } from '../lib/roomResults';
import { roomQuestionsAllowRewards } from '../../api/_lib/roomRanking';
import { GroupGuideButton } from '../components/GroupGuideModal';
import { QuestionReportButton } from '../components/challenge/QuestionReport';
import { reportableShown, shownSession } from '../lib/questionReports';
import { reportablePlayers } from '../lib/playerBlocks';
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
  /** The players who were in this room, for "إبلاغ". */
  const otherPlayers = reportablePlayers(room?.participants, { id: app?.playerId, username: playerUsername, name: playerName });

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
            reportPlayers={otherPlayers}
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
      dir="rtl"
      className="w-full max-w-2xl mx-auto pt-3 pb-36 sm:pb-40 text-right flex flex-col gap-4"
    >
      <AnimatePresence>
        {room?.status === 'FINISHED' || room?.status === 'completed' ? (
          <>
            <HubHeader
              title="النتائج النهائية"
              sub="ترتيب المتسابقين والنقاط والمكافآت المكتسبة"
            >
              <div className="flex items-center gap-2 shrink-0">
                <QuestionReportButton
                  questions={reportableShown(app.shownQuestions, shownSession('normal', room?.id))}
                  players={otherPlayers}
                  roomId={room?.id}
                />
                <GroupGuideButton />
              </div>
            </HubHeader>

            <GroupResultsBoard
              mode="race"
              players={sortedPlayers}
              questionCount={room?.questionCount || 0}
              isEligibleForBonus={isEligibleForBonus}
              hideHeader
              tooFewQuestionsForCups={tooFewQuestionsForCups}
              isMe={(p: any) => p.name === playerName || (p.username && p.username === playerUsername)}
              onOpenProfile={(p: any) => app.handleOpenPlayerProfile(p)}
            >
              {(() => {
                const formatReadyPlayersText = (users: any[]) => {
                  const names = users.map((u: any) => u?.name || 'متسابق');
                  if (names.length === 1) {
                    return `${names[0]} مستعد للعب مرة أخرى`;
                  }
                  if (names.length === 2) {
                    return `${names[0]} و ${names[1]} مستعدون للعب مرة أخرى`;
                  }
                  return `${names[0]} و ${names[1]} وآخرون مستعدون للعب مرة أخرى`;
                };

                const hasPendingRematchToJoin = Boolean((nextRoomId || playAgainUsers.length > 0) && !isCurrentUserInPlayAgain);

                if (hasPendingRematchToJoin) {
                  return (
                    <div className="flex flex-col items-stretch gap-3 w-full">
                      <motion.div
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        data-rematch-callout-box
                        className="w-full rounded-2xl border border-[#064e3b]/25 dark:border-emerald-500/30 bg-[#ecfdf5]/75 dark:bg-emerald-950/25 p-3.5 sm:p-4 space-y-3 text-right"
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#064e3b] text-white text-xs font-bold">
                            انضم الآن
                          </span>
                          {playAgainUsers.length > 0 && (
                            <div className="flex items-center gap-2 min-w-0">
                              <div className="flex items-center -space-x-1.5 space-x-reverse shrink-0">
                                {playAgainUsers.slice(0, 3).map((u: any, i: number) => (
                                  <div
                                    key={u.id || i}
                                    className="w-6 h-6 rounded-full overflow-hidden bg-[#064e3b] border border-white dark:border-obsidian-900 text-white text-[10px] font-bold flex items-center justify-center"
                                    title={u.name}
                                  >
                                    <PlayerAvatar avatarId={u.avatarId} name={u.name} upper={false} />
                                  </div>
                                ))}
                              </div>
                              <span className="text-xs font-medium text-[#065f46] dark:text-emerald-300">
                                {formatReadyPlayersText(playAgainUsers)}
                              </span>
                            </div>
                          )}
                        </div>

                        <button
                          onClick={handlePlayAgain}
                          disabled={isWaitingForRematch}
                          className={`w-full px-5 py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition-all active:scale-98 cursor-pointer ${
                            isWaitingForRematch
                              ? 'bg-[#064e3b]/70 text-white cursor-wait opacity-80'
                              : 'bg-[#064e3b] hover:bg-[#065f46] text-white'
                          }`}
                        >
                          <RotateCcw className={`w-4 h-4 ${isWaitingForRematch ? 'animate-spin' : ''}`} />
                          <span>{isWaitingForRematch ? 'جارٍ الانضمام…' : 'انضم للتحدي الجديد'}</span>
                        </button>
                      </motion.div>

                      <button
                        onClick={() => {
                          setRoom(null);
                          localStorage.removeItem('activeRoomId');
                          setView('home');
                        }}
                        className="w-full px-5 py-3 bg-white dark:bg-obsidian-900 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 text-[#1c1917] dark:text-regalGold-100 rounded-xl border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 font-medium text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                      >
                        <Home className="w-4 h-4 text-[#065f46] dark:text-regalGold-300" />
                        <span>العودة للرئيسية</span>
                      </button>
                    </div>
                  );
                }

                return (
                  <div className="flex flex-col items-stretch gap-3 w-full">
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full">
                      {/* Rematch / Play Again Button */}
                      <button
                        onClick={handlePlayAgain}
                        disabled={isWaitingForRematch}
                        className={`w-full sm:flex-1 px-5 py-3.5 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition-all active:scale-98 cursor-pointer ${
                          isWaitingForRematch
                            ? 'bg-[#064e3b]/70 text-white cursor-wait opacity-80'
                            : 'bg-[#064e3b] hover:bg-[#065f46] text-white'
                        }`}
                      >
                        <RotateCcw className={`w-4 h-4 ${isWaitingForRematch ? 'animate-spin' : ''}`} />
                        <span>
                          {isWaitingForRematch
                            ? 'جارٍ الانضمام…'
                            : isCurrentUserInPlayAgain
                              ? 'الانتقال للغرفة الجديدة'
                              : 'العب مرة أخرى'}
                        </span>
                      </button>

                      {/* Return Home Button */}
                      <button
                        onClick={() => {
                          setRoom(null);
                          localStorage.removeItem('activeRoomId');
                          setView('home');
                        }}
                        className="w-full sm:w-auto px-5 py-3.5 bg-white dark:bg-obsidian-900 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 text-[#1c1917] dark:text-regalGold-100 rounded-xl border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 font-medium text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                      >
                        <Home className="w-4 h-4 text-[#065f46] dark:text-regalGold-300" />
                        <span>العودة للرئيسية</span>
                      </button>
                    </div>

                    {playAgainUsers.length > 0 && (
                      <motion.div
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="w-full flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-[14px] bg-[#d1fae5]/70 dark:bg-emerald-500/10 border-[0.5px] border-[#065f46]/20 dark:border-emerald-500/25 text-xs text-[#065f46] dark:text-emerald-300 font-medium"
                      >
                        <div className="flex items-center -space-x-1.5 space-x-reverse">
                          {playAgainUsers.slice(0, 3).map((u: any, i: number) => (
                            <div
                              key={u.id || i}
                              className="w-6 h-6 rounded-full overflow-hidden bg-[#064e3b] border border-white text-white text-[10px] font-bold flex items-center justify-center"
                              title={u.name}
                            >
                              <PlayerAvatar avatarId={u.avatarId} name={u.name} upper={false} />
                            </div>
                          ))}
                        </div>
                        <span>{formatReadyPlayersText(playAgainUsers)}</span>
                      </motion.div>
                    )}
                  </div>
                );
              })()}
            </GroupResultsBoard>
          </>
        ) : (
          <div className="flex flex-col gap-4">
            <HubHeader
              title="أنهيت التحدي! 🎉"
              sub="راقب نتائج أصدقائك مباشرة..."
            >
              <GroupGuideButton />
            </HubHeader>

            <div className="w-full bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 overflow-hidden divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15">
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
                    <div
                      key={player.id}
                      className={`flex items-center justify-between px-4 py-3.5 ${isMe ? 'bg-[#faf8f2] dark:bg-obsidian-850' : ''}`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-7 h-7 rounded-lg bg-[#f5f5f4] dark:bg-obsidian-800 text-[#78716c] dark:text-regalGold-300/75 text-xs font-bold flex items-center justify-center shrink-0">
                          {player.isAbandoned ? '✕' : index + 1}
                        </span>
                        <span className={`font-medium text-sm truncate ${
                          player.isAbandoned
                            ? 'text-[#a8a29e] line-through'
                            : isMe
                              ? 'text-[#065f46] dark:text-emerald-300 font-semibold'
                              : 'text-[#1c1917] dark:text-regalGold-100'
                        }`}>
                          {player.name} {isMe && '(أنت)'}
                        </span>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <span className={`font-bold tabular-nums text-xs sm:text-sm ${
                          player.isAbandoned
                            ? 'text-[#a8a29e]'
                            : 'text-[#065f46] dark:text-emerald-300'
                        }`}>
                          {player.score} نقطة
                        </span>
                        {/* حالة اللاعب: انسحب أم أنهى أم لا يزال في التحدي */}
                        {player.isAbandoned ? (
                          <span className="text-[11px] bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 px-2 py-0.5 rounded-lg font-medium">انسحب (مستبعد)</span>
                        ) : player.hasFinished ? (
                          <span className="text-[11px] bg-[#f5f5f4] dark:bg-obsidian-800 text-[#57534e] dark:text-regalGold-200 px-2 py-0.5 rounded-lg font-medium">أنهى</span>
                        ) : (
                          <span className="text-[11px] bg-[#fef3c7] dark:bg-amber-500/15 text-[#92400e] dark:text-amber-300 px-2 py-0.5 rounded-lg font-medium flex items-center gap-1.5 animate-pulse">
                            <span className="w-1.5 h-1.5 bg-[#d97706] rounded-full animate-ping" />
                            <span>في التحدي...</span>
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
            </div>

            <p className="text-center text-[#78716c] dark:text-regalGold-300/75 font-medium text-xs">
              سيتم عرض النتائج النهائية فور انتهاء الجميع
            </p>
          </div>
        )}
      </AnimatePresence>

      {/* Live Reactions: floating green button in the corner (same as waiting room & challenge) */}
      {room && typeof document !== 'undefined' && createPortal(
        <div data-results-reactions className="fixed left-4 z-40" style={{ bottom: 'calc(4.75rem + env(safe-area-inset-bottom))' }}>
          <LiveReactionsOverlay
            roomId={room.id}
            playerId={playerUsername || playerName || undefined}
            playerName={playerName || undefined}
            incomingReaction={room.lastReaction || room.playersProgress?.__lastReaction}
            variant="fab"
            align="left"
          />
        </div>,
        document.body
      )}
    </motion.div>
  );
};

export default GroupGameResultsPage;

