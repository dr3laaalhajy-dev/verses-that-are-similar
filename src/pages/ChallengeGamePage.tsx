import React, { useState, useEffect, useRef } from 'react';
import { canDeleteOptions } from '../lib/roomUi';
import { motion, AnimatePresence } from 'framer-motion';
import { Zap, Loader2, Users, AlertCircle, Trophy, CheckCircle2, XCircle, Plus, ShoppingBag, X, Snowflake, Scissors, Coins, Rocket } from 'lucide-react';
import { View } from '../types/challenges';
import { AudioChallengeUI } from '../components/challenge/AudioChallengeUI';
import { SurahChallengeUI } from '../components/challenge/SurahChallengeUI';
import { CompleteChallengeUI } from '../components/challenge/CompleteChallengeUI';
import { SoloAudioChallenge } from '../components/challenge/SoloAudioChallenge';
import { SoloSurahChallenge } from '../components/challenge/SoloSurahChallenge';
import { SoloCompleteChallenge } from '../components/challenge/SoloCompleteChallenge';
import { IslamicRoomQuestion, isIslamicQuestion } from '../components/challenge/IslamicQuestion';
import { SoloChallengeHeader, SoloHelpCount, SoloSheet, soloHelpClass } from '../components/challenge/soloUi';
import { HubGroup, HubRow } from '../components/hub/HubList';
import { RoomSettingsMenu, RoomPlayerAvatar, RoomBottomBar } from '../components/room/RoomGameChrome';
import { RoundRevealCard } from '../components/room/RoundRevealCard';
import { getRoundState, REVEAL_DURATION_MS } from '../../api/_lib/roundReveal';
import { levelOf } from '../../api/_lib/questionLevel';
import { useApp } from '../contexts/AppContext';
import { router } from '../services/router';
import { supabase } from '../services/supabase';
import { joinRoomChannel, sendRoomBroadcast } from '../lib/roomChannel';
import { useBackLayer } from '../lib/backLayers';
import { NO_DAILY_QUESTION } from '../services/completionBank';

export interface ChallengeGamePageProps {
  currentChallenge: any;
  setView: (view: View) => void;
  isSpeedMode: boolean;
  room: any;
  isFreezeActive: boolean;
  speedTimeLeft: number;
  freezeSecondsLeft: number;
  hasAnsweredCurrentQuestion: boolean;
  handleExecuteFreezeTime: () => void;
  freezeTimeCount: number;
  isPowerUpUsedThisQuestion: boolean;
  handleExecuteDeleteTwo: () => void;
  deleteTwoCount: number;
  eliminatedOptionIndices: number[];
  challengeMode: string;
  currentChallengeIndex: number;
  sessionCurrentIndex: number;
  challenges: any[];
  skillsType: any;
  setSkillsType: (type: any) => void;
  v1GameModes: any[];
  KEYWORD: string;
  totalPoints: number;
  handleSkip: () => void;
  isComplete: boolean;
  saveScore: (keyword: string, score: number) => void;
  score: number;
  updateStatsAfterWin: () => void;
  setChallengeMode: (mode: any) => void;
  isRoomLoading: boolean;
  systemSettings: any;
  targetVerses: any[];
  matchedIds: Set<string>;
  isListening: boolean;
  stopListening: () => void;
  startListening: () => void;
  keywordWordCount: number;
  wordStates: any;
  handlePromptNextChallenge: () => void;
  handleOpenTafsir: (surah: number, ayah: number, text: string) => void;
  surahInputs: string[];
  setSurahInputs: (inputs: string[]) => void;
  handleSubmitSurah: () => void;
  skillsFeedback: boolean;
  surahFeedbackData: any;
  skillsOptions: any[];
  selectedOption: any;
  handleOptionSelect: (option: any) => void;
  handleConfirmAnswer: () => void;
  skillsCorrectAnswer: any;
  setRoom: (room: any) => void;
  playerUsername: string | null;
  playerName: string | null;
  handleSurahInputChange?: (idx: number, val: string) => void;
}

export const ChallengeGamePage: React.FC<ChallengeGamePageProps> = ({
  currentChallenge,
  setView,
  isSpeedMode,
  room,
  isFreezeActive,
  speedTimeLeft,
  freezeSecondsLeft,
  hasAnsweredCurrentQuestion,
  handleExecuteFreezeTime,
  freezeTimeCount,
  isPowerUpUsedThisQuestion,
  handleExecuteDeleteTwo,
  deleteTwoCount,
  eliminatedOptionIndices,
  challengeMode,
  currentChallengeIndex,
  sessionCurrentIndex,
  challenges,
  skillsType,
  setSkillsType,
  v1GameModes,
  KEYWORD,
  totalPoints,
  handleSkip,
  isComplete,
  saveScore,
  score,
  updateStatsAfterWin,
  setChallengeMode,
  isRoomLoading,
  systemSettings,
  targetVerses,
  matchedIds,
  isListening,
  stopListening,
  startListening,
  keywordWordCount,
  wordStates,
  handlePromptNextChallenge,
  handleOpenTafsir,
  surahInputs,
  setSurahInputs,
  handleSubmitSurah,
  skillsFeedback,
  surahFeedbackData,
  skillsOptions,
  selectedOption,
  handleOptionSelect,
  handleConfirmAnswer,
  skillsCorrectAnswer,
  setRoom,
  playerUsername,
  playerName,
  handleSurahInputChange
}) => {
  const app = useApp();
  const powerups = app?.powerups || { freeze: freezeTimeCount || 0, fiftyFifty: deleteTwoCount || 0 };
  const buyPowerup = app?.buyPowerup || ((_type: 'freeze' | 'fiftyFifty') => false);
  const isPurchasingPowerup = !!app?.isPurchasingPowerup;
  const appRef = useRef(app);
  useEffect(() => {
    appRef.current = app;
  });
  const [isEndingRoom, setIsEndingRoom] = useState(false);
  const [isStoreModalOpen, setIsStoreModalOpen] = useState(false);
  // In a room only: the solo store is a SoloSheet, which has its own.
  useBackLayer(isStoreModalOpen && Boolean(room), () => setIsStoreModalOpen(false));
  const isMultiplayer = Boolean(room?.id || (room as any)?.room_code || room?.host_id || (room as any)?.participants?.length);

  // No automatic withdrawal when the player leaves the screen or loses the connection (owner's
  // decision). Only the question during which the page stayed hidden longer than
  // AWAY_NO_SCORE_MS scores zero (AppContext + server). Manual withdraw and kick are unchanged.

  const currentUserId = playerUsername || playerName;
  const isHost = Boolean(
    (room?.host_id && String(currentUserId) === String(room.host_id)) ||
    (room?.player1Id && (String(currentUserId) === String(room.player1Id) || String(currentUserId) === String(room.player1?.id))) ||
    (room?.hostName && playerName && room.hostName === playerName) ||
    (room?.hostUsername && playerUsername && room.hostUsername.toLowerCase() === playerUsername.toLowerCase()) ||
    (room?.player1?.name && playerName && room.player1.name === playerName) ||
    (room?.player1?.username && playerUsername && room.player1.username.toLowerCase() === playerUsername.toLowerCase())
  );

  // Supabase Presence: online IDs tracked in AppContext
  const roomPresenceOnlineIds: Set<string | number> = (app as any)?.roomPresenceOnlineIds || new Set();

  // Host migration: if original host is offline, first online non-host participant acts as effective host
  const presenceReady = roomPresenceOnlineIds.size > 0;
  const participants = room?.participants || [];

  const isParticipantOnlineFn = (p: any): boolean => {
    const isMe = p.name === playerName || p.username === playerUsername || String(p.id) === String(currentUserId);
    if (isMe) return true;
    if (p.isOnline === false) return false;
    if (!presenceReady) return true;
    return (
      (p.id != null && roomPresenceOnlineIds.has(String(p.id))) ||
      (p.name && roomPresenceOnlineIds.has(String(p.name).trim().toLowerCase())) ||
      (p.username && roomPresenceOnlineIds.has(String(p.username).trim().toLowerCase().replace(/^@+/, '')))
    );
  };

  const hostParticipant = participants.find((p: any) =>
    String(p.id) === String(room?.player1Id) ||
    (p.name && room?.player1?.name && p.name === room.player1.name) ||
    (p.username && room?.player1?.username && p.username === room.player1.username)
  );
  const hostIsOffline = presenceReady && hostParticipant ? !isParticipantOnlineFn(hostParticipant) : false;

  const onlineNonHostParticipants = participants.filter((p: any) =>
    !( String(p.id) === String(room?.player1Id) ||
       (p.name && room?.player1?.name && p.name === room.player1.name) ||
       (p.username && room?.player1?.username && p.username === room.player1.username) ) &&
    isParticipantOnlineFn(p)
  );
  const amIFirstOnline = Boolean(
    onlineNonHostParticipants[0] && (
      onlineNonHostParticipants[0].name === playerName ||
      onlineNonHostParticipants[0].username === playerUsername
    )
  );

  // isEffectiveHost = original host OR (host offline AND I am first online non-host)
  const isEffectiveHost = isHost || (hostIsOffline && amIFirstOnline);

  const isWhoAmI = Boolean(
    room?.gameMode === 'WHO_AM_I' ||
    room?.challenge_type === 'who_am_i' ||
    room?.challengeType === 'who_am_i' ||
    skillsType === 'who_am_i' ||
    (Array.isArray(v1GameModes) && v1GameModes.includes('who_am_i'))
  );

  const totalQuestions = room?.questionCount || challenges.length || room?.challenges?.length || 5;
  // ASYNC: this player's own question (the room itself stays on its first one).
  const isAsyncRoom = room?.transitionMode === 'ASYNC';
  const currentQuestionIdx = isAsyncRoom ? currentChallengeIndex : (room?.currentQuestionIndex ?? currentChallengeIndex);
  const isLastQuestion = currentQuestionIdx >= totalQuestions - 1;
  const roundState = getRoundState(room);
  const usesRevealMode = Boolean(room && room.transitionMode !== 'ASYNC' && !isWhoAmI && roundState);
  const isSyncRevealPhase = Boolean(
    usesRevealMode && roundState?.phase === 'REVEAL' && roundState.questionIndex === currentQuestionIdx
  );
  const [revealSecondsLeft, setRevealSecondsLeft] = useState<number>(Math.round(REVEAL_DURATION_MS / 1000));
  const [isSubmittingReady, setIsSubmittingReady] = useState(false);
  const revealExpireAskedRef = useRef<number | null>(null);

  // Track advancing question state to avoid race conditions or double requests
  const advancingQuestionRef = useRef<number | null>(null);

  // Active participants in room (only excluding those who explicitly resigned / left / abandoned)
  // Window blur, tab switching, and temporary backgrounding NEVER disqualify or drop players.
  // The countdown timer and speed metrics naturally handle pace without kicking users.
  const activeParticipants = participants.filter((p: any) => {
    const pProg = room?.playersProgress ? room.playersProgress[String(p.id)] : null;
    const isWithdrawn = Boolean(
      p.hasLeft || (pProg && pProg.hasLeft) ||
      p.isResigned || (pProg && pProg.isResigned) ||
      p.isAbandoned || (pProg && pProg.isAbandoned) ||
      p.status === 'abandoned' || (pProg && pProg.status === 'abandoned')
    );
    return !isWithdrawn;
  });

  const activeCount = activeParticipants.length;
  const currentAnswers = room?.currentAnswers || {};
  const validAnswersCount = activeParticipants.filter((p: any) => {
    const pId = String(p.id);
    const ans = currentAnswers[pId] || currentAnswers[p.username] || currentAnswers[p.name];
    const hasCurrentAnswer = Boolean(ans && (ans.questionIndex === undefined || ans.questionIndex === currentQuestionIdx));
    const pProg = room?.playersProgress ? (room.playersProgress[pId] || room.playersProgress[p.username] || room.playersProgress[p.name]) : null;
    const hasProgressAnswer = Boolean(pProg && ((pProg.playerCurrentQuestionIndex !== undefined && pProg.playerCurrentQuestionIndex > currentQuestionIdx) || (isLastQuestion && pProg.progress === 100)));
    const isMe = String(p.id) === String(currentUserId) || p.username === playerUsername || p.name === playerName;
    const hasLocalAnswer = isMe && Boolean(hasAnsweredCurrentQuestion || skillsFeedback);
    return hasCurrentAnswer || hasProgressAnswer || hasLocalAnswer;
  }).length;

  const hasAllAnswered = activeCount > 0 && validAnswersCount >= activeCount;

  // Supabase Realtime Listener for room events:
  // Listens to status completion, question advancements, and player answers
  useEffect(() => {
    if (!room?.id) return;

    const handleRoomFinish = () => {
      app?.recordDailyGiftRoomMatch?.();
      router.push('/challenge/results');
      setView('group_game');
    };

    const handleRoomUpdate = (updated: any) => {
      if (!updated) return;
      if (updated.status === 'completed' || updated.status === 'FINISHED') {
        handleRoomFinish();
        return;
      }
      // Merge into the current room only; never bring back a room the player has left.
      setRoom((prev: any) => prev ? ({ ...prev, ...updated }) : prev);
      if (updated.currentQuestionIndex !== undefined && updated.currentQuestionIndex > currentQuestionIdx) {
        advancingQuestionRef.current = null;
        app?.resetQuestionUIState?.(updated.currentQuestionIndex, updated);
      }
    };

    // Shared room channel (one per room for all pages; never removed under another page's feet).
    return joinRoomChannel(supabase, room.id, {
      onRoomChange: (change: any) => {
        if (change?.eventType && change.eventType !== 'UPDATE') return;
        handleRoomUpdate(change?.new);
      },
      onBroadcast: (event: string, payload: any) => {
        if (event === 'round_reveal' || event === 'reveal_ready') {
          const revData = payload?.payload || payload;
          if (revData?.roundState) {
            setRoom((prev: any) => {
              if (!prev) return prev;
              return {
                ...prev,
                ...(revData.currentAnswers ? { currentAnswers: revData.currentAnswers } : {}),
                playersProgress: {
                  ...(revData.playersProgress || prev.playersProgress || {}),
                  __roundState: revData.roundState,
                },
                roundState: revData.roundState,
              };
            });
          }
        } else if (event === 'room_completed') {
          handleRoomFinish();
        } else if (event === 'question_advanced') {
          const advData = payload?.payload || payload;
          if (advData?.isFinished || advData?.room?.status === 'FINISHED' || advData?.room?.status === 'completed') {
            handleRoomFinish();
            return;
          }
          const nextQ = advData?.currentQuestionIndex;
          if (nextQ !== undefined && nextQ > currentQuestionIdx) {
            advancingQuestionRef.current = null;
            app?.resetQuestionUIState?.(nextQ, advData?.room);
            if (advData?.room) {
              setRoom(advData.room);
            }
          }
        } else if (event === 'player_answered') {
          const ansData = payload?.payload || payload;
          if (ansData?.currentAnswers) {
            setRoom((prev: any) => prev ? ({
              ...prev,
              currentAnswers: ansData.currentAnswers,
              playersProgress: ansData.playersProgress || prev.playersProgress
            }) : prev);
          }
        }
      },
    });
  }, [room?.id, setView, app, currentQuestionIdx, setRoom]);

  const handleEndRoom = async () => {
    if (isEndingRoom || !room?.id) return;
    setIsEndingRoom(true);

    try {
      const res = await fetch('/api/1v1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'end-room',
          roomId: room.id,
          playerId: playerUsername || playerName
        })
      });
      const data = await res.json();
      if (res.status === 409) {
        // The server refused: not everyone answered and the question's time is not over. Stay on
        // the question; the room's real state comes back via realtime / resync.
        if (data?.room) setRoom(data.room);
        finishTriggeredRef.current = null;
        setIsEndingRoom(false);
        return;
      }
      if (data && (data.id || data.status)) {
        setRoom(data);
        if (data.status === 'PLAYING' && getRoundState(data)?.phase === 'REVEAL') {
          setIsEndingRoom(false);
          return;
        }
      }
    } catch (e) {
      console.error('[ChallengeGamePage] Error calling end-room:', e);
    }

    try {
      await Promise.allSettled([
        supabase.from('rooms').update({ status: 'completed' }).eq('id', room.id),
        supabase.from('Room').update({ status: 'completed' }).eq('id', room.id)
      ]);
    } catch (sbErr) {
      console.warn('[ChallengeGamePage] Supabase rooms update warning:', sbErr);
    }

    // Tell everyone, without subscribing / removing the shared room channel.
    sendRoomBroadcast(supabase, room.id, 'room_completed', { roomId: room.id, status: 'completed' });

    appRef.current?.recordDailyGiftRoomMatch?.();
    router.push('/challenge/results');
    setView('group_game');
  };

  // ── Unified Question Transition & Finalization Logic ──
  // Triggers when all active participants have completed their answer for the current question
  const isTransitioningRef = useRef<boolean>(false);
  const finishTriggeredRef = useRef<number | null>(null);

  useEffect(() => {
    isTransitioningRef.current = false;
    finishTriggeredRef.current = null;
    revealExpireAskedRef.current = null;
    setIsSubmittingReady(false);
  }, [room?.id, currentQuestionIdx]);

  const applyAdvanceResponse = (data: any) => {
    if (!data || !data.id) return;
    setRoom(data);
    if (data.status === 'completed' || data.status === 'FINISHED') {
      appRef.current?.recordDailyGiftRoomMatch?.();
      router.push('/challenge/results');
      setView('group_game');
      return;
    }
    if (typeof data.currentQuestionIndex === 'number' && data.currentQuestionIndex > currentQuestionIdx) {
      advancingQuestionRef.current = null;
      isTransitioningRef.current = false;
      appRef.current?.resetQuestionUIState?.(data.currentQuestionIndex, data);
    }
  };

  const handleRevealReady = async (forceAdvance: boolean) => {
    if (!room?.id || isSubmittingReady) return;
    setIsSubmittingReady(true);
    try {
      const res = await fetch('/api/1v1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'reveal-ready',
          roomId: room.id,
          playerId: playerUsername || playerName,
          questionIndex: currentQuestionIdx,
          forceAdvance,
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data) applyAdvanceResponse(data);
    } catch (err) {
      console.error('[ChallengeGamePage] Error sending reveal-ready:', err);
    } finally {
      setIsSubmittingReady(false);
    }
  };

  // Reveal Phase Countdown (10 seconds server clock -> asks server to advance when expired)
  useEffect(() => {
    if (!isSyncRevealPhase || !roundState?.revealEndsAt || !room?.id) return;
    const endsAt = Number(roundState.revealEndsAt) || 0;
    const updateCountdown = () => {
      const leftMs = endsAt - Date.now();
      setRevealSecondsLeft(Math.max(0, Math.ceil(leftMs / 1000)));
      if (leftMs <= -350 && revealExpireAskedRef.current !== currentQuestionIdx) {
        revealExpireAskedRef.current = currentQuestionIdx;
        fetch('/api/1v1', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: isLastQuestion ? 'end-room' : 'advance-question',
            roomId: room.id,
            playerId: playerUsername || playerName,
            questionIndex: currentQuestionIdx,
          }),
        })
          .then(r => (r.ok ? r.json() : null))
          .then(data => {
            if (data) applyAdvanceResponse(data);
          })
          .catch(() => {});
      }
    };
    updateCountdown();
    const timer = setInterval(updateCountdown, 250);
    return () => clearInterval(timer);
  }, [isSyncRevealPhase, roundState?.revealEndsAt, room?.id, currentQuestionIdx, isLastQuestion, playerUsername, playerName]);

  useEffect(() => {
    if (!room?.id || (room.status !== 'PLAYING' && room.status !== 'completed' && room.status !== 'FINISHED') || isWhoAmI) {
      return;
    }

    if (room.status === 'completed' || room.status === 'FINISHED') {
      appRef.current?.recordDailyGiftRoomMatch?.();
      router.push('/challenge/results');
      setView('group_game');
      return;
    }

    // ASYNC: each player moves alone, and the server ends the room with the last player's last answer.
    // Asking it to move the room sent every player back and counted their answers twice.
    if (isAsyncRoom) return;

    if (isSyncRevealPhase) return;
    if (!hasAllAnswered) return;

    if (isLastQuestion) {
      // هذا هو السؤال الأخير: يجب إنهاء التحدي وتوجيه الجميع لشاشة النتيجة
      if (finishTriggeredRef.current === currentQuestionIdx) return;
      finishTriggeredRef.current = currentQuestionIdx;

      const delay = isEffectiveHost ? 1200 : 2000;
      const timer = setTimeout(() => {
        handleEndRoom();
      }, delay);
      return () => clearTimeout(timer);
    } else {
      // الانتقال للسؤال التالي بشكل طبيعي
      if (advancingQuestionRef.current === currentQuestionIdx || isTransitioningRef.current) return;
      const delay = isEffectiveHost ? 1000 : 2000;
      const timer = setTimeout(async () => {
        if (advancingQuestionRef.current === currentQuestionIdx || isTransitioningRef.current) return;
        advancingQuestionRef.current = currentQuestionIdx;
        isTransitioningRef.current = true;

        try {
          const res = await fetch('/api/1v1', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'advance-question',
              roomId: room.id,
              playerId: playerUsername || playerName,
              questionIndex: currentQuestionIdx
            })
          });
          const data = await res.json();
          if (data) {
            if (data.status === 'completed' || data.status === 'FINISHED' || data.currentQuestionIndex >= totalQuestions) {
              handleEndRoom();
            } else if (data.currentQuestionIndex > currentQuestionIdx) {
              advancingQuestionRef.current = null;
              isTransitioningRef.current = false;
              appRef.current?.resetQuestionUIState?.(data.currentQuestionIndex, data);
              setRoom(data);
              sendRoomBroadcast(supabase, room.id, 'question_advanced', {
                roomId: room.id,
                currentQuestionIndex: data.currentQuestionIndex,
                isFinished: false,
                room: data
              });
            } else {
              if (getRoundState(data)?.phase === 'REVEAL') {
                setRoom(data);
              }
              advancingQuestionRef.current = null;
              isTransitioningRef.current = false;
            }
          }
        } catch (err) {
          console.error('[ChallengeGamePage] Error auto-advancing question:', err);
          advancingQuestionRef.current = null;
          isTransitioningRef.current = false;
        }
      }, delay);

      return () => clearTimeout(timer);
    }
  }, [hasAllAnswered, isSyncRevealPhase, room?.id, room?.status, isAsyncRoom, isLastQuestion, isEffectiveHost, currentQuestionIdx, isWhoAmI, playerUsername, playerName, totalQuestions, setRoom, setView, router]);
  // The daily challenge with no stored question: say so. It opens by itself once one arrives.
  if (!currentChallenge && challengeMode === 'daily') {
    return (
      <div className="flex flex-col items-center justify-center py-32 px-4 text-center" dir="rtl">
        <p className="mb-5 max-w-sm font-bold text-[#44403c] dark:text-regalGold-200">{NO_DAILY_QUESTION}</p>
        <button
          type="button"
          onClick={() => {
            setChallengeMode('normal');
            setView('home');
          }}
          className="px-6 py-3 rounded-2xl bg-[#064e3b] hover:bg-[#065f46] text-white text-sm font-medium cursor-pointer"
        >
          العودة للرئيسية
        </button>
      </div>
    );
  }

  if (!currentChallenge) {
    return (
      <div className="flex flex-col items-center justify-center py-40">
        <div className="w-12 h-12 border-4 border-brand-emerald border-t-transparent rounded-full animate-spin mb-6" />
        <p className="text-brand-emerald font-black animate-pulse">جاري التحميل...</p>
      </div>
    );
  }

  if (currentChallenge && !currentChallenge.verseText && !currentChallenge.text) {
    return (
      <div style={{ padding: '40px', backgroundColor: '#fee', color: '#c00', direction: 'ltr', zIndex: 9999, position: 'relative', borderRadius: '2rem', margin: '40px auto', maxWidth: '800px' }} className="glass border-red-200 shadow-2xl">
        <h3 className="text-2xl font-black mb-4">Debug: Missing Verse Data</h3>
        <p className="mb-4 font-bold text-slate-700">The currentChallenge object exists but lacks 'verseText' or 'text' keys.</p>
        <pre className="bg-white/80 p-6 rounded-xl overflow-auto max-h-[400px] border border-red-100 shadow-inner text-sm">{JSON.stringify(currentChallenge, null, 2)}</pre>
        <button onClick={() => setView('home')} className="mt-8 px-8 py-4 bg-red-600 text-white rounded-2xl font-black shadow-lg hover:bg-red-700 transition-all">العودة للرئيسية (Back to Home)</button>
      </div>
    );
  }

  const hasActiveTimer = Boolean(
    isSpeedMode ||
    (room && Number(room.timePerQuestion || 0) > 0) ||
    Boolean((room as any)?.hasTimer)
  );

  const isManualInputOrAudio = Boolean(
    skillsType === 'surah' ||
    skillsType === 'who_am_i' ||
    skillsType === 'audio' ||
    room?.gameMode === 'surah' ||
    room?.gameMode === 'who_am_i' ||
    (currentChallenge as any)?.type === 'SURAH'
  );

  const hasMultipleChoiceOptions = !isManualInputOrAudio && Boolean(
    skillsType === 'complete' ||
    challengeMode === 'daily' ||
    (Array.isArray(skillsOptions) && skillsOptions.length > 2) ||
    (Array.isArray(currentChallenge?.options) && currentChallenge.options.length > 2)
  );

  const showPowerUpsStore = hasActiveTimer || hasMultipleChoiceOptions;

  // Solo and daily have their own look (settings style); the rooms keep theirs.
  const AudioQuestion = isMultiplayer ? AudioChallengeUI : SoloAudioChallenge;
  const SurahQuestion = isMultiplayer ? SurahChallengeUI : SoloSurahChallenge;
  const CompleteQuestion = isMultiplayer
    ? (isIslamicQuestion(currentChallenge) ? IslamicRoomQuestion : CompleteChallengeUI)
    : SoloCompleteChallenge;

  const renderChallengeMainContent = (isMultiplayerLayout = false) => {
    if (isRoomLoading) {
      return (
        <div className={`flex flex-col items-center justify-center ${isMultiplayerLayout ? 'py-10 bg-white/5 border-white/10 text-white' : 'py-28 bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100'} rounded-3xl p-6 border shadow-xs text-center w-full max-w-md`}>
          <div className="w-10 h-10 border-4 border-brand-emerald border-t-transparent rounded-full animate-spin mb-3" />
          <h3 className="text-sm md:text-base font-black mb-1">
            جاري استعادة بيانات الغرفة ونوع التحدي...
          </h3>
          <p className="text-xs text-slate-400 font-bold">
            يرجى الانتظار لحظات لمزامنة الجولة الحالية
          </p>
        </div>
      );
    }

    if (skillsType === 'audio' && (isMultiplayer || !systemSettings.hideAudioChallenge) && challengeMode !== 'daily') {
      return (
        <AudioQuestion
          targetVerses={targetVerses}
          matchedIds={matchedIds}
          isListening={isListening}
          onToggleListening={isListening ? stopListening : startListening}
          keyword={KEYWORD}
          keywordWordCount={keywordWordCount}
          wordStates={wordStates}
          onSkip={handleSkip}
          isComplete={isComplete}
          challengeMode={challengeMode}
          saveScore={saveScore}
          KEYWORD={KEYWORD}
          score={score}
          updateStatsAfterWin={updateStatsAfterWin}
          handlePromptNextChallenge={handlePromptNextChallenge}
          onViewTafsir={handleOpenTafsir}
          isRoom={!!room}
          isHost={isEffectiveHost}
          isLastQuestion={isLastQuestion}
          onEndRoom={handleEndRoom}
          isEndingRoom={isEndingRoom}
        />
      );
    }

    if (skillsType === 'surah' && !systemSettings.hideSurahChallenge && challengeMode !== 'daily') {
      return (
        <SurahQuestion
          verseText={KEYWORD}
          inputs={surahInputs}
          onInputChange={(idx: number, val: string) => {
            if (isMultiplayer) {
              if (app?.handleSurahInputChangeBonus) {
                app.handleSurahInputChangeBonus(idx, val);
              } else if (handleSurahInputChange) {
                handleSurahInputChange(idx, val);
              } else if (app?.handleSurahInputChange) {
                app.handleSurahInputChange(idx, val);
              }
            } else {
              if (app?.handleSurahInputChangeSingle) {
                app.handleSurahInputChangeSingle(idx, val);
              } else if (handleSurahInputChange) {
                handleSurahInputChange(idx, val);
              } else {
                const newInputs = [...surahInputs];
                newInputs[idx] = val;
                setSurahInputs(newInputs);
              }
            }
          }}
          onSubmit={handleSubmitSurah}
          feedback={skillsFeedback}
          onSkip={handleSkip}
          isComplete={isComplete}
          challengeMode={challengeMode}
          saveScore={saveScore}
          KEYWORD={KEYWORD}
          score={score}
          updateStatsAfterWin={updateStatsAfterWin}
          handlePromptNextChallenge={handlePromptNextChallenge}
          onViewTafsir={handleOpenTafsir}
          currentChallenge={currentChallenge}
          surahFeedbackData={surahFeedbackData}
          isRoom={isMultiplayer}
          isMultiplayer={isMultiplayer}
          isHost={isEffectiveHost}
          isLastQuestion={isLastQuestion}
          onEndRoom={handleEndRoom}
          isEndingRoom={isEndingRoom}
          hasBonusField={app?.hasBonusField}
          bonusInput={app?.surahBonusInput}
          onBonusInputChange={app?.handleSurahBonusInputChange}
        />
      );
    }

    if ((skillsType === 'complete' && !systemSettings.hideCompletionChallenge) || challengeMode === 'daily') {
      return (
        <CompleteQuestion
          verseText={KEYWORD}
          options={skillsOptions || []}
          selectedOption={selectedOption}
          onOptionSelect={handleOptionSelect}
          onConfirm={handleConfirmAnswer}
          feedback={skillsFeedback}
          correctText={skillsCorrectAnswer || currentChallenge?.correctText}
          onSkip={challengeMode !== 'daily' ? handleSkip : undefined}
          isComplete={isComplete}
          challengeMode={challengeMode}
          saveScore={saveScore}
          KEYWORD={KEYWORD}
          score={score}
          updateStatsAfterWin={updateStatsAfterWin}
          handlePromptNextChallenge={handlePromptNextChallenge}
          onViewTafsir={handleOpenTafsir}
          currentChallenge={currentChallenge}
          eliminatedIndices={eliminatedOptionIndices}
          isRoom={!!room}
          isHost={isEffectiveHost}
          isLastQuestion={isLastQuestion}
          onEndRoom={handleEndRoom}
          isEndingRoom={isEndingRoom}
          onFinishDaily={() => {
            setChallengeMode('normal');
            setView('home');
          }}
        />
      );
    }

    return (
      <div className={`flex flex-col items-center justify-center py-12 text-center rounded-3xl p-6 border shadow-sm max-w-md mx-auto ${isMultiplayerLayout ? 'bg-white/5 border-white/10 text-white' : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100'}`}>
        <div className="w-12 h-12 rounded-2xl bg-amber-500/20 text-amber-500 flex items-center justify-center mb-3">
          <AlertCircle className="w-6 h-6" />
        </div>
        <h3 className="text-base font-black mb-1">حدث خطأ في مزامنة الغرفة</h3>
        <p className="text-xs text-slate-400 font-bold mb-5 leading-relaxed">
          تعذر تحديد نوع التحدي للغرفة أو تم تعطيل هذا التحدي في إعدادات التطبيق.
        </p>
        <button
          type="button"
          onClick={() => {
            setRoom(null);
            setSkillsType(null);
            localStorage.removeItem('activeRoomId');
            setView('group_join');
          }}
          className="px-6 py-2.5 rounded-2xl bg-brand-emerald text-white text-xs font-black shadow-md hover:bg-brand-emerald/90 transition-all cursor-pointer"
        >
          العودة لقائمة الغرف
        </button>
      </div>
    );
  };

  // ═══════════════════════════════════════════════════════════════════
  // 1. DEDICATED MULTIPLAYER VIEW: Mobile-First, Scroll-Free, Compact
  // ═══════════════════════════════════════════════════════════════════
  if (isMultiplayer) {
    return (
      <div
        key="group_challenge_game"
        className="gamified-game-theme fixed inset-0 z-40 bg-gradient-to-br from-teal-800 via-emerald-700 to-green-900 text-white flex flex-col h-[100dvh] max-h-[100dvh] overflow-hidden select-none"
        dir="rtl"
      >
        {/* Islamic Pattern Background with 7% Opacity */}
        <div
          className="absolute inset-0 bg-[url('/islamic_pattern.webp')] bg-repeat opacity-[0.07] pointer-events-none mix-blend-overlay z-0"
          aria-hidden="true"
        />

        {/* 1. Compact Top Header */}
        <header className="shrink-0 h-11 sm:h-12 px-3 sm:px-4 flex items-center justify-between border-b border-white/15 bg-emerald-950/40 backdrop-blur-md relative z-30 pt-[env(safe-area-inset-top,0px)]">
          {/* Right: Settings/More Menu + Question Counter */}
          <div className="flex items-center gap-2">
            <RoomSettingsMenu
              isHost={isHost}
              onResign={() => app.setIsResignModalOpen(true)}
              onCancelRoom={() => app.setIsCancelRoomModalOpen(true)}
            />

            {/* Question Number */}
            <span className="text-xs sm:text-sm font-black text-white tabular-nums">
              سؤال {currentQuestionIdx + 1}
              <span className="text-slate-400 font-bold text-[10px] sm:text-xs">/{totalQuestions}</span>
            </span>
          </div>

          {/* Center: Timer Pill */}
          {hasActiveTimer && !isSyncRevealPhase && (
            <div className="flex items-center">
              <div
                className={`px-3 py-0.5 rounded-full border flex items-center gap-1.5 text-xs font-black tabular-nums transition-all ${
                  isFreezeActive
                    ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-300 ring-1 ring-cyan-400/40 animate-pulse'
                    : speedTimeLeft <= 5
                    ? 'bg-rose-500/20 border-rose-400 text-rose-300 ring-1 ring-rose-400/50 animate-bounce'
                    : 'bg-white/10 border-white/20 text-white'
                }`}
              >
                {isFreezeActive ? <Snowflake className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /> : <Zap className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                <span>{isFreezeActive ? `مجمّد (${freezeSecondsLeft}ث)` : `${speedTimeLeft}ث`}</span>
              </div>
            </div>
          )}

          {/* Left: Deduplicated Answered Indicator & Points Balance */}
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 bg-amber-500/15 border border-amber-400/30 px-2 py-0.5 rounded-full text-xs font-black text-amber-300">
              <Coins className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="tabular-nums">{totalPoints}</span>
            </div>

            <div className="flex items-center gap-1 text-[11px] font-bold text-slate-300 bg-white/10 px-2 py-0.5 rounded-full border border-white/10">
              <Users className="w-3 h-3 text-slate-400" />
              <span className="tabular-nums">{validAnswersCount}/{activeCount || 1}</span>
            </div>
          </div>
        </header>

        {/* Thin Animated Time / Progress Bar */}
        {hasActiveTimer && !isSyncRevealPhase && (
          <div className="w-full h-1 bg-white/10 relative overflow-hidden shrink-0">
            <motion.div
              className={`h-full transition-all duration-300 ${
                isFreezeActive
                  ? 'bg-cyan-400'
                  : speedTimeLeft <= 5
                  ? 'bg-rose-500'
                  : 'bg-gradient-to-r from-emerald-400 to-teal-400'
              }`}
              style={{
                width: `${Math.min(100, Math.max(0, (speedTimeLeft / (room.timePerQuestion || 15)) * 100))}%`
              }}
            />
          </div>
        )}

        {/* Discreet Waiting Indicator after answer */}
        {!isSyncRevealPhase && room && room.transitionMode !== 'ASYNC' && hasAnsweredCurrentQuestion && (
          <div className="shrink-0 text-center py-1 relative z-20">
            <span className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-emerald-500/25 text-emerald-200 border border-emerald-400/30 text-[11px] font-black animate-pulse shadow-sm">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300" />
              <span>
                {hasAllAnswered && isLastQuestion
                  ? 'اكتملت إجابات الجميع • جاري عرض النتائج...'
                  : 'تم تسجيل إجابتك • بانتظار باقي اللاعبين...'}
              </span>
            </span>
          </div>
        )}

        {/* Quick Inventory HUD & Store FAB Trigger */}
        {showPowerUpsStore && !isSyncRevealPhase && (
          <div className="flex items-center justify-center gap-2 py-1 shrink-0">
            {hasActiveTimer && (
              <button
                type="button"
                onClick={handleExecuteFreezeTime}
                disabled={isPowerUpUsedThisQuestion || isFreezeActive || hasAnsweredCurrentQuestion || (powerups.freeze || 0) <= 0}
                title="تجميد الوقت لمدة 10 ثوانٍ"
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-xs font-black shadow-xs transition-all active:scale-95 cursor-pointer ${
                  isFreezeActive
                    ? 'bg-cyan-500/30 text-cyan-200 border-cyan-400 ring-2 ring-cyan-300 animate-pulse'
                    : (powerups.freeze || 0) > 0
                    ? 'bg-cyan-950/80 hover:bg-cyan-900/90 text-cyan-300 border-cyan-500/50'
                    : 'bg-slate-800/50 text-slate-500 border-slate-700 opacity-50 cursor-not-allowed'
                }`}
              >
                <Snowflake className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>تجميد</span>
                <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                  (powerups.freeze || 0) > 0 ? 'bg-cyan-500 text-white' : 'bg-slate-700 text-slate-400'
                }`}>
                  {powerups.freeze || 0}
                </span>
              </button>
            )}

            {hasMultipleChoiceOptions && (
              <button
                type="button"
                onClick={handleExecuteDeleteTwo}
                disabled={isPowerUpUsedThisQuestion || hasAnsweredCurrentQuestion || eliminatedOptionIndices.length > 0 || (powerups.fiftyFifty || 0) <= 0 || !canDeleteOptions(skillsOptions, currentChallenge?.options)}
                title="حذف إجابتين (50/50)"
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-xs font-black shadow-xs transition-all active:scale-95 cursor-pointer ${
                  eliminatedOptionIndices.length > 0
                    ? 'bg-amber-500/30 text-amber-200 border-amber-400 ring-2 ring-amber-300'
                    : (powerups.fiftyFifty || 0) > 0
                    ? 'bg-amber-950/80 hover:bg-amber-900/90 text-amber-300 border-amber-500/50'
                    : 'bg-slate-800/50 text-slate-500 border-slate-700 opacity-50 cursor-not-allowed'
                }`}
              >
                <Scissors className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>حذف 2</span>
                <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                  (powerups.fiftyFifty || 0) > 0 ? 'bg-amber-500 text-white' : 'bg-slate-700 text-slate-400'
                }`}>
                  {powerups.fiftyFifty || 0}
                </span>
              </button>
            )}

            {/* Store Modal Button */}
            <button
              type="button"
              onClick={() => setIsStoreModalOpen(true)}
              title="متجر وسائل المساعدة"
              className="flex items-center gap-1 px-2.5 py-1 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-400/30 text-xs font-black transition-all active:scale-95 cursor-pointer"
            >
              <ShoppingBag className="w-3.5 h-3.5 text-amber-400" />
              <span>المتجر</span>
            </button>
          </div>
        )}

        {/* 2. Middle Content Area: Question & Options. Scrolls when the question is taller than the
            screen (long text, many items, phone keyboard open); short questions stay centred.
            It used to be overflow-hidden + justify-center: the confirm button was cut off. */}
        <div data-testid="room-question-scroll" className="flex-1 min-h-0 overflow-y-auto overscroll-contain w-full relative z-10">
          <div className="min-h-full flex flex-col justify-center items-center px-2 sm:px-4 py-1 pb-4 w-full max-w-2xl mx-auto">
            {isSyncRevealPhase && roundState ? (
              <RoundRevealCard
                roundState={roundState}
                currentUserId={currentUserId}
                playerName={playerName}
                playerUsername={playerUsername}
                isHost={isEffectiveHost}
                isLastQuestion={isLastQuestion}
                participants={participants}
                playersProgress={room?.playersProgress || {}}
                revealSecondsLeft={revealSecondsLeft}
                isSubmittingReady={isSubmittingReady}
                onReadyClick={() => handleRevealReady(false)}
                onHostAdvanceClick={() => handleRevealReady(true)}
              />
            ) : (
              renderChallengeMainContent(true)
            )}
          </div>
        </div>

        {/* 3. Bottom Area: Compact Player Status Row + Reactions FAB */}
        <RoomBottomBar
          roomId={room.id}
          playerId={playerUsername || playerName || undefined}
          playerName={playerName || undefined}
          incomingReaction={room.lastReaction || room.playersProgress?.__lastReaction}
        >
          {(room.participants || []).map((p: any) => {
            const pId = String(p.id);
            const ans = room.currentAnswers?.[pId] || room.currentAnswers?.[p.username] || room.currentAnswers?.[p.name];
            const isMe = p.name === playerName || p.username === playerUsername || pId === String(currentUserId);
            const hasAns = Boolean(ans && (ans.questionIndex === undefined || ans.questionIndex === currentQuestionIdx));
            const isAnsCorrect = hasAns && Boolean(ans.isCorrect);
            const pProg = room?.playersProgress ? (room.playersProgress[pId] || room.playersProgress[p.username] || room.playersProgress[p.name]) : null;
            const isWithdrawn = Boolean(
              p.hasLeft || (pProg && pProg.hasLeft) ||
              p.isResigned || (pProg && pProg.isResigned) ||
              p.isAbandoned || (pProg && pProg.isAbandoned) ||
              p.status === 'abandoned' || (pProg && pProg.status === 'abandoned')
            );

            // Away (page hidden / app in background): only a label, never a penalty.
            const isAway = !isMe && !isWithdrawn && !hasAns && pProg?.isOnline === false;

            return (
              <RoomPlayerAvatar
                key={pId}
                name={p.name || p.username}
                avatarId={p.avatarId}
                isMe={isMe}
                isWithdrawn={isWithdrawn}
                hasAns={hasAns}
                isAnsCorrect={isAnsCorrect}
                isAway={isAway}
                resultHidden={usesRevealMode && !isSyncRevealPhase}
              />              );
          })}
        </RoomBottomBar>

        {/* Store Modal */}
        <AnimatePresence>
          {isStoreModalOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-md">
              <motion.div
                initial={{ opacity: 0, scale: 0.9, y: 15 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.9, y: 15 }}
                className="bg-slate-900 border border-white/15 rounded-3xl p-5 max-w-sm w-full shadow-2xl relative space-y-4"
                dir="rtl"
              >
                <div className="flex items-center justify-between pb-2 border-b border-white/10">
                  <div className="flex items-center gap-2 text-sm font-black text-amber-300">
                    <ShoppingBag className="w-4 h-4 text-amber-400" />
                    <span>متجر وسائل المساعدة</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsStoreModalOpen(false)}
                    className="w-7 h-7 rounded-full bg-white/10 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex items-center justify-between bg-amber-500/10 border border-amber-400/20 px-3 py-2 rounded-xl text-xs font-bold text-amber-200">
                  <span>رصيدك الحالي:</span>
                  <span className="font-black text-sm flex items-center gap-1"><Coins className="w-4 h-4 shrink-0" aria-hidden="true" /> {totalPoints} نقطة</span>
                </div>

                <div className="space-y-2.5">
                  {hasActiveTimer && (
                    <div className="flex items-center justify-between p-3 rounded-2xl bg-white/5 border border-white/10">
                      <div className="flex items-center gap-2.5">
                        <Snowflake className="w-6 h-6 shrink-0 text-sky-300" aria-hidden="true" />
                        <div className="text-right">
                          <div className="text-xs font-black text-white">تجميد الوقت (10ث)</div>
                          <div className="text-[10px] text-cyan-300 font-bold">مخزونك: {powerups.freeze || 0}</div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => buyPowerup('freeze')}
                        disabled={totalPoints < 30 || isPurchasingPowerup}
                        className={`px-3 py-1.5 rounded-xl text-xs font-black flex items-center gap-1 transition-all cursor-pointer ${
                          totalPoints >= 30 && !isPurchasingPowerup
                            ? 'bg-cyan-500 text-white hover:bg-cyan-400 active:scale-95 shadow-md'
                            : 'bg-slate-800 text-slate-500 opacity-50 cursor-not-allowed'
                        }`}
                      >
                        {isPurchasingPowerup ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Plus className="w-3.5 h-3.5" />
                        )}
                        <span>30ن</span>
                      </button>
                    </div>
                  )}

                  {hasMultipleChoiceOptions && (
                    <div className="flex items-center justify-between p-3 rounded-2xl bg-white/5 border border-white/10">
                      <div className="flex items-center gap-2.5">
                        <Scissors className="w-6 h-6 shrink-0 text-rose-300" aria-hidden="true" />
                        <div className="text-right">
                          <div className="text-xs font-black text-white">حذف إجابتين (50/50)</div>
                          <div className="text-[10px] text-amber-300 font-bold">مخزونك: {powerups.fiftyFifty || 0}</div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => buyPowerup('fiftyFifty')}
                        disabled={totalPoints < 50 || isPurchasingPowerup}
                        className={`px-3 py-1.5 rounded-xl text-xs font-black flex items-center gap-1 transition-all cursor-pointer ${
                          totalPoints >= 50 && !isPurchasingPowerup
                            ? 'bg-amber-500 text-white hover:bg-amber-400 active:scale-95 shadow-md'
                            : 'bg-slate-800 text-slate-500 opacity-50 cursor-not-allowed'
                        }`}
                      >
                        {isPurchasingPowerup ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Plus className="w-3.5 h-3.5" />
                        )}
                        <span>50ن</span>
                      </button>
                    </div>
                  )}
                </div>

                <p className="text-[10px] text-slate-400 text-center leading-relaxed">
                  جميع الأدوات المشتراة تُحفظ في رصيدك ويمكنك استخدامها فوراً من الأزرار السريعة.
                </p>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

      </div>
    );
  }

  // ═══════════════════════════════════════════════════════════════════
  // 2. SOLO / DAILY CHALLENGE VIEW
  // ═══════════════════════════════════════════════════════════════════
  return (
    <div key="game" dir="rtl" className="w-full max-w-4xl mx-auto pt-2 pb-20 space-y-3 text-right">
      {/* Multiplayer Real-time Question Counter & Speed Bonus Indicator */}
      {room && room.transitionMode !== 'ASYNC' && (
        <motion.div
          initial={{ opacity: 0, y: -5 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex flex-col sm:flex-row items-center justify-between gap-2.5 p-3 md:p-3.5 bg-linear-to-r from-slate-900/90 to-slate-800/90 text-white rounded-2xl border border-white/10 shadow-lg mb-4 text-xs font-bold"
        >
          <div className="flex items-center gap-2">
            <span className="relative flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
            </span>
            <span className="text-white font-black text-xs md:text-sm">
              أجاب {room.answeredCount ?? 0} من {room.onlineParticipantsCount ?? room.totalParticipants ?? room.participants?.length ?? 1} لاعبين
            </span>
          </div>

          <div className="flex items-center gap-1.5 bg-amber-500/20 text-amber-300 px-3 py-1 rounded-xl border border-amber-400/30 text-[11px] font-black">
            <Zap className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />
            <span>أول إجابة صحيحة تنال بونص سرعة (+1)</span>
          </div>
        </motion.div>
      )}

      {room && room.transitionMode === 'ASYNC' && (
        <motion.div
          initial={{ opacity: 0, y: -5 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex items-center justify-between gap-2.5 p-3 md:p-3.5 bg-linear-to-r from-slate-900/90 to-slate-800/90 text-white rounded-2xl border border-white/10 shadow-lg mb-4 text-xs font-bold"
        >
          <div className="flex items-center gap-2">
            <Rocket className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="text-white font-black text-xs md:text-sm">
              سباق فردي سريع (أجب بأقصى سرعة ودقة!)
            </span>
          </div>

          <div className="flex items-center gap-1.5 bg-amber-500/20 text-amber-300 px-3 py-1 rounded-xl border border-amber-400/30 text-[11px] font-black">
            <Zap className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />
            <span>أول إجابة صحيحة تنال بونص سرعة (+1)</span>
          </div>
        </motion.div>
      )}

      {/* Multiplayer Waiting State after answering - Placed ABOVE the question (Only in SYNC mode) */}
      {room && room.transitionMode !== 'ASYNC' && hasAnsweredCurrentQuestion && (
        <motion.div
          initial={{ opacity: 0, scale: 0.98, y: -6 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          className="mb-4 p-3.5 md:p-4 rounded-2xl bg-linear-to-r from-amber-50 via-orange-50/80 to-amber-50 border-2 border-amber-300 shadow-md text-center space-y-2"
        >
          <div className="flex items-center justify-center gap-2.5">
            <div className="w-7 h-7 bg-amber-500 text-white rounded-xl flex items-center justify-center shadow-xs shrink-0">
              <Loader2 className="w-4 h-4 animate-spin" />
            </div>
            <h4 className="text-sm md:text-base font-black text-amber-900">
              تم تسجيل إجابتك بنجاح، بانتظار باقي المتسابقين...
            </h4>
          </div>
          <p className="text-[11px] md:text-xs text-amber-700 font-bold max-w-lg mx-auto leading-relaxed">
            سينتقل الجميع تلقائياً إلى السؤال التالي فور اكتمال إجابات اللاعبين أو انتهاء وقت السؤال.
          </p>
          <div className="inline-flex items-center gap-2 bg-white px-3.5 py-1 rounded-full border border-amber-200 text-[11px] font-black text-amber-800 shadow-xs">
            <Users className="w-3.5 h-3.5 text-amber-600" />
            <span>أجاب ({room.answeredCount ?? 0} من {room.onlineParticipantsCount ?? room.totalParticipants ?? room.participants?.length ?? 1})</span>
          </div>
        </motion.div>
      )}

      <SoloChallengeHeader
        mode={challengeMode === 'daily' ? 'complete' : skillsType}
        title={challengeMode === 'daily'
          ? 'التحدي اليومي: إكمال الآية'
          : (room?.gameMode === 'ISLAMIC' || v1GameModes.includes('islamic'))
            ? 'تحدي معلومات إسلامية'
            : skillsType === 'audio' ? 'تحدي التلاوة' : skillsType === 'surah' ? 'تحدي السور' : 'تحدي الإكمال'}
        index={challengeMode === 'daily' ? 0 : currentChallengeIndex}
        total={challengeMode === 'daily' ? 1 : (challenges.length > 50 ? 20 : Math.max(challenges.length, 1))}
        points={totalPoints || 0}
        level={currentChallenge && !isIslamicQuestion(currentChallenge) ? levelOf(currentChallenge) : undefined}
        timer={isSpeedMode || (room && (room.timePerQuestion || 0) > 0)
          ? { seconds: speedTimeLeft, frozen: isFreezeActive, frozenSeconds: freezeSecondsLeft }
          : null}
        onSkip={challengeMode !== 'daily' && !isComplete ? handleSkip : undefined}
      >
        {hasActiveTimer && (
          <button
            type="button"
            onClick={handleExecuteFreezeTime}
            disabled={isPowerUpUsedThisQuestion || isFreezeActive || hasAnsweredCurrentQuestion}
            title={(powerups.freeze || 0) <= 0 ? 'رصيدك صفر، قم بالشراء من المتجر' : 'تجميد الوقت لمدة 10 ثوانٍ'}
            className={soloHelpClass(isFreezeActive)}
          >
            <Snowflake className="w-4 h-4 text-[#0369a1] dark:text-sky-300" aria-hidden="true" />
            <span>تجميد<span className="hidden md:inline"> الوقت</span></span>
            <SoloHelpCount count={powerups.freeze || 0} />
          </button>
        )}
        {hasMultipleChoiceOptions && (
          <button
            type="button"
            onClick={handleExecuteDeleteTwo}
            disabled={
              isPowerUpUsedThisQuestion ||
              hasAnsweredCurrentQuestion ||
              eliminatedOptionIndices.length > 0 ||
              !canDeleteOptions(skillsOptions, currentChallenge?.options)
            }
            title={(powerups.fiftyFifty || 0) <= 0 ? 'رصيدك صفر، قم بالشراء من المتجر' : 'حذف إجابتين خاطئتين'}
            className={soloHelpClass(eliminatedOptionIndices.length > 0)}
          >
            <Scissors className="w-4 h-4 text-[#92400e] dark:text-amber-300" aria-hidden="true" />
            <span>حذف <span className="md:hidden">2</span><span className="hidden md:inline">إجابتين</span></span>
            <SoloHelpCount count={powerups.fiftyFifty || 0} />
          </button>
        )}
        {showPowerUpsStore && (
          <button
            type="button"
            data-solo-store
            onClick={() => setIsStoreModalOpen(true)}
            aria-label="متجر المساعدات"
            title="متجر المساعدات"
            className={soloHelpClass(false)}
          >
            <ShoppingBag className="w-4 h-4 text-[#065f46] dark:text-emerald-300" aria-hidden="true" />
            <span className="hidden md:inline">المتجر</span>
          </button>
        )}
      </SoloChallengeHeader>

      {renderChallengeMainContent(false)}

      {/* Store: buy help and keep it for later (opened from the store button in the top card) */}
      {showPowerUpsStore && isStoreModalOpen && (
        <SoloSheet title="متجر المساعدات" icon={<ShoppingBag className="w-4 h-4" />} onClose={() => setIsStoreModalOpen(false)}>
          <p className="text-xs text-[#78716c] dark:text-regalGold-300/75 mb-2.5">رصيدك {totalPoints} نقطة. ما تشتريه يبقى محفوظاً لك.</p>
          <HubGroup>
            {([
              hasActiveTimer && { type: 'freeze', title: 'تجميد الوقت', cost: 30, owned: powerups.freeze || 0, sub: 'يوقف المؤقت 10 ثوانٍ', icon: <Snowflake className="w-5 h-5" />, bg: '#e0f2fe', color: '#0369a1' },
              hasMultipleChoiceOptions && { type: 'fiftyFifty', title: 'حذف إجابتين', cost: 50, owned: powerups.fiftyFifty || 0, sub: 'يحذف إجابتين خاطئتين', icon: <Scissors className="w-5 h-5" />, bg: '#fef3c7', color: '#92400e' },
            ] as const).map((item) => item && (
              <HubRow
                key={item.type}
                id={`store-${item.type}`}
                as="div"
                disabled
                icon={item.icon}
                bg={item.bg}
                color={item.color}
                title={item.title}
                sub={<>{item.sub} · <span className="whitespace-nowrap">لديك {item.owned}</span></>}
                trailing={(
                  <button
                    type="button"
                    onClick={() => buyPowerup(item.type)}
                    disabled={totalPoints < item.cost || isPurchasingPowerup}
                    className="h-9 px-3 rounded-xl text-xs font-medium bg-[#064e3b] hover:bg-[#065f46] text-white flex items-center gap-1.5 shrink-0 cursor-pointer active:scale-95 transition-all disabled:bg-[#e7e5e4] disabled:text-[#78716c] dark:disabled:bg-obsidian-800 dark:disabled:text-regalGold-300/60 disabled:cursor-not-allowed"
                  >
                    {isPurchasingPowerup
                      ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      : <Plus className="w-3.5 h-3.5" aria-hidden="true" />}
                    <span>شراء بـ {item.cost} نقطة</span>
                  </button>
                )}
              />
            ))}
          </HubGroup>
        </SoloSheet>
      )}

    </div>
  );
};

export default ChallengeGamePage;

