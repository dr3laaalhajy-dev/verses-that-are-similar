import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { appAlert, appConfirm } from '../lib/appDialog';
import { supabase } from '../services/supabase';
import { sendRoomBroadcast } from '../lib/roomChannel';
import { startRoomResync, ROOM_SAFETY_POLL_MS } from '../lib/roomSync';
import {
  UNIQUE_VIOLATION,
  buildWhoAmIList,
  decideNextStep,
  guardedWrite,
  isRoomFinished,
  latestRound,
  nextHostAbsentSince,
  presencePlayerIds,
  resolveWhoAmILeader,
  savedQuestionIds,
  scoreWhoAmI,
  totalRoundsFor,
  pointsForPhase,
  answerNeedsFullName,
  blocksSingleWord,
  whoAmIDisplayName,
  isSkippedAnswer,
  scoreAnswerText,
  phaseAt,
  editWhoAmIAnswer,
  WHO_AM_I_SKIP_TEXT,
  canApproveAnswer,
  FULL_NAME_HINT,
  FULL_NAME_REQUIRED_MESSAGE,
  shouldAutoStartFirstRound,
  firstRoundStep,
  whoAnswered,
} from '../lib/whoAmI';
import { router } from '../services/router';
import { motion } from 'framer-motion';
import { Users, Zap, Coins } from 'lucide-react';
import { RoomSettingsMenu, RoomPlayerAvatar, RoomBottomBar } from './room/RoomGameChrome';
import GroupResultsBoard from './GroupResultsBoard';
import { QuestionReportButton } from './challenge/QuestionReport';
import { reportableWhoAmI } from '../lib/questionReports';
import { learningStore } from '../lib/learning';

const PHASE_SECONDS = 20;
const TOTAL_SECONDS = 40;
// Points by hint: WHO_AM_I_POINTS in src/lib/whoAmI.ts (first hint 2, second 1).

export interface Player {
  id: string;
  name: string;
  score?: number;
}

export interface WhoAmIGameProps {
  roomId: string;
  currentUser: { id: string; name: string };
  /** Old name-based host flag: used only when the numeric ids below are missing. */
  isLeader: boolean;
  leaderId?: string;
  /** This player's numeric id (players.id). With hostId it decides the leader. */
  playerId?: string | number | null;
  /** rooms.player1Id: the host, who always leads while present. */
  hostId?: string | number | null;
  /** rooms.status when the game opens: a finished room shows the results at once. */
  roomStatus?: string;
  players: Player[];
  category?: string;
  categoriesConfig?: Array<{ category: string; count: number }>;
  totalRounds?: number;
  onExit?: () => void;
  onCancelRoom?: () => void;
  onWithdraw?: () => void;
  /** The room's latest reaction (rooms.lastReaction), for the reactions button in the bottom bar. */
  incomingReaction?: any;
  /** The other players (players.id), for "إبلاغ" on the results. */
  reportPlayers?: Array<{ id: number; name: string; username: string }>;
}

export default function WhoAmIGame({
  roomId,
  currentUser,
  isLeader,
  leaderId,
  playerId,
  hostId,
  roomStatus,
  players,
  category = 'الصحابة',
  categoriesConfig,
  totalRounds = 10,
  onExit,
  onCancelRoom,
  onWithdraw,
  incomingReaction,
  reportPlayers,
}: WhoAmIGameProps) {
  const [rounds, setRounds] = useState<any[]>([]);
  const [answers, setAnswers] = useState<any[]>([]);
  /** "اكتب الاسم الكامل": one word typed for an answer of several words (nothing was sent). */
  const [fullNameMsg, setFullNameMsg] = useState('');
  /** "تعديل الإجابة" is open: the box shows my answer again and the send replaces it. */
  const [editing, setEditing] = useState(false);
  const [editError, setEditError] = useState('');
  const [subs, setSubs] = useState<any[]>([]);
  const [question, setQuestion] = useState<any>(null);
  const [offset, setOffset] = useState(0); // فرق الساعة بين الجهاز والخادم
  const [now, setNow] = useState(Date.now());
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [isReconnecting, setIsReconnecting] = useState(false);
  const [isRoomCompleted, setIsRoomCompleted] = useState(() => isRoomFinished(roomStatus));
  const [onlinePlayerIds, setOnlinePlayerIds] = useState<Set<string>>(new Set());
  // Numeric player ids in presence (decides the leader) and whether presence answered yet.
  const [presencePlayers, setPresencePlayers] = useState<Set<string>>(new Set());
  const [presenceSynced, setPresenceSynced] = useState(false);
  const [hostAbsentSince, setHostAbsentSince] = useState<number | null>(null);
  // The room as the database has it (status, saved question list, question count).
  const [roomRow, setRoomRow] = useState<any>(null);
  const revealingRef = useRef<string | null>(null);
  const advancingRoundRef = useRef<string | null>(null);
  const finishingRef = useRef<string | null>(null);
  const questionListRef = useRef<string[] | null>(null);
  /** The questions this device showed, for the report list on the results screen. */
  const shownQuestionsRef = useRef(new Map<string, any>());

  // No automatic withdrawal when the player leaves the screen (owner's decision); the manual
  // withdraw button (onWithdraw) is unchanged.

  const round = latestRound(rounds);
  const roundId = round?.id;

  // Pure WebSocket Presence Tracking for "Who Am I" challenge driven directly by Supabase Realtime join, leave, and sync events
  useEffect(() => {
    if (!roomId) return;
    const channelName = `who_am_i_presence_${roomId}`;
    const presenceCh = supabase.channel(channelName);

    const syncPresence = () => {
      try {
        const state = presenceCh.presenceState();
        const online = new Set<string>();
        Object.values(state).forEach((presences: any) => {
          if (Array.isArray(presences)) {
            presences.forEach((p: any) => {
              if (p.id) online.add(String(p.id).trim().toLowerCase());
              if (p.userId) online.add(String(p.userId).trim().toLowerCase());
              if (p.name) online.add(String(p.name).trim().toLowerCase());
            });
          }
        });
        setOnlinePlayerIds(online);
        setPresencePlayers(presencePlayerIds(state));
        setPresenceSynced(true);
      } catch (e) {
        console.warn('[WhoAmIGame Presence sync error]:', e);
      }
    };

    presenceCh
      .on('presence', { event: 'sync' },  syncPresence)
      .on('presence', { event: 'join' },  syncPresence)
      .on('presence', { event: 'leave' }, syncPresence)
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          try {
            await presenceCh.track({
              id: currentUser.id,
              userId: currentUser.id,
              playerId: playerId === undefined || playerId === null ? '' : String(playerId),
              name: currentUser.name,
              joinedAt: new Date().toISOString(),
            });
          } catch (_) {}
        }
      });

    return () => {
      try {
        supabase.removeChannel(presenceCh);
      } catch (_) {}
    };
  }, [roomId, currentUser.id, currentUser.name, playerId]);

  // ---------- تحميل البيانات ----------
  // Reads the game's real state. Returns null when the rounds could not be read (nothing is
  // replaced by an empty list then).
  const refresh = useCallback(async (): Promise<{ rounds: any[]; room: any } | null> => {
    try {
      const [r, a, s, rm] = await Promise.all([
        supabase.from('who_am_i_rounds').select('*').eq('room_id', roomId).order('round_no'),
        supabase.from('who_am_i_answers').select('*').eq('room_id', roomId),
        supabase.from('who_am_i_submissions').select('*').eq('room_id', roomId),
        supabase.from('rooms').select('status, challengeIds, questionCount').eq('id', roomId).maybeSingle(),
      ]);
      if (!a.error) setAnswers(a.data || []);
      if (!s.error) setSubs(s.data || []);
      const room = rm && !rm.error ? rm.data : null;
      if (room) {
        setRoomRow(room);
        if (isRoomFinished(room.status)) setIsRoomCompleted(true);
      }
      if (r.error) return null;
      setRounds(r.data || []);
      return { rounds: r.data || [], room };
    } catch (err) {
      console.error('[WhoAmIGame] Refresh error:', err);
      return null;
    }
  }, [roomId]);

  useEffect(() => {
    (async () => {
      try {
        const t0 = Date.now();
        const { data, error } = await supabase.rpc('server_now');
        const t1 = Date.now();
        if (data && !error) setOffset(new Date(data).getTime() - (t0 + t1) / 2);
      } catch (e) {
        console.warn('[WhoAmIGame] server_now fallback:', e);
      }
    })();
    refresh();

    const filter = `room_id=eq.${roomId}`;
    const channelName = `who-am-i-${roomId}`;
    const existingChannel = supabase.getChannels().find(c => c.topic === `realtime:${channelName}`);
    if (existingChannel) {
      try {
        supabase.removeChannel(existingChannel);
      } catch (_) {}
    }

    const channel = supabase
      .channel(channelName)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'rooms', filter: `id=eq.${roomId}` }, (payload: any) => {
        if (payload?.new?.status === 'completed' || payload?.new?.status === 'FINISHED') {
          setIsRoomCompleted(true);
          router.push('/challenge/results');
        }
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'Room', filter: `id=eq.${roomId}` }, (payload: any) => {
        if (payload?.new?.status === 'completed' || payload?.new?.status === 'FINISHED') {
          setIsRoomCompleted(true);
          router.push('/challenge/results');
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'who_am_i_rounds', filter }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'who_am_i_answers', filter }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'who_am_i_submissions', filter }, refresh)
      .on('broadcast', { event: 'room_completed' }, () => {
        setIsRoomCompleted(true);
        router.push('/challenge/results');
      })
      .subscribe((status, err) => {
        if (err) console.error('[WhoAmIGame Realtime Error]:', err);
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          setIsReconnecting(true);
        } else if (status === 'SUBSCRIBED') {
          setIsReconnecting(false);
        }
      });

    const handleOffline = () => setIsReconnecting(true);
    const handleOnline = () => {
      setIsReconnecting(false);
      refresh();
    };
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);

    return () => {
      supabase.removeChannel(channel);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [roomId, refresh]);

  // Safety net for missed realtime events: read again every ROOM_SAFETY_POLL_MS, when the tab is
  // visible again, and when the network / app comes back.
  useEffect(
    () => startRoomResync({ onResync: () => { refresh(); }, intervalMs: ROOM_SAFETY_POLL_MS }),
    [refresh]
  );

  // السؤال الحالي
  useEffect(() => {
    if (!round?.question_id) {
      setQuestion(null);
      return;
    }
    supabase
      .from('who_am_i_questions')
      .select('*')
      .eq('id', round.question_id)
      .single()
      .then(({ data, error }) => {
        if (error) console.error('[WhoAmIGame] Error loading question:', error);
        if (data?.id && !isRoomCompleted) shownQuestionsRef.current.set(String(data.id), data);
        setQuestion(data);
      });
    setInput('');
  }, [round?.question_id]);

  // مؤقت
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);

  // ---------- الحسابات ----------
  const elapsed = round ? Math.max(0, (now + offset - Date.parse(round.started_at)) / 1000) : 0;
  const phase = elapsed < PHASE_SECONDS ? 1 : 2;
  const timeUp = elapsed >= TOTAL_SECONDS;
  const revealed = round?.status === 'revealed';
  const remaining = Math.max(0, Math.ceil((phase === 1 ? PHASE_SECONDS : TOTAL_SECONDS) - elapsed));

  const roundSubs = useMemo(() => subs.filter((s) => s.round_id === roundId), [subs, roundId]);
  const roundAnswers = useMemo(() => answers.filter((a) => a.round_id === roundId), [answers, roundId]);
  useEffect(() => {
    setFullNameMsg('');
    setEditing(false);
    setEditError('');
  }, [roundId]);
  const myAnswer = roundAnswers.find((a) => String(a.user_id) === String(currentUser.id));
  const iSubmitted = !!myAnswer || roundSubs.some((s) => String(s.user_id) === String(currentUser.id));
  // The answer box: before my first answer, or while editing it (never after the reveal / time).
  const canType = !revealed && !timeUp && (!iSubmitted || (editing && !!myAnswer));
  useEffect(() => {
    if (revealed || timeUp) setEditing(false); // the edit closes at the reveal, for everyone
  }, [revealed, timeUp]);

  // Points of revealed rounds, read from the answers as they are now (a VAR approval after the
  // reveal counts, also on the final results).
  const scores = useMemo(() => scoreWhoAmI(answers, rounds, players), [answers, rounds, players]);

  const finished = isRoomCompleted;

  // ---------- تتبع الاتصال وتخطي غير المتصلين وتدوير القيادة ----------
  const isPlayerOnline = useCallback(
    (p: Player) => {
      if (onlinePlayerIds.size === 0) return true; // إذا لم تكتمل المزامنة بعد نعتبره متصلاً
      const pId = String(p.id).trim().toLowerCase();
      const pName = (p.name || '').trim().toLowerCase();
      return onlinePlayerIds.has(pId) || onlinePlayerIds.has(pName);
    },
    [onlinePlayerIds]
  );

  // قائمة اللاعبين النشطين المتواجدين حالياً
  const activeOnlinePlayers = useMemo(() => {
    const list = players.filter(isPlayerOnline);
    return list.length > 0 ? list : players;
  }, [players, isPlayerOnline]);

  // ---------- القائد: المضيف (rooms.player1Id) بالرقم دائمًا. بديل واحد فقط بعد غياب فعلي ----------
  const hostOnline = hostId !== undefined && hostId !== null && presencePlayers.has(String(hostId));
  useEffect(() => {
    setHostAbsentSince((prev) => nextHostAbsentSince(prev, { synced: presenceSynced, hostOnline, now: Date.now() }));
  }, [presenceSynced, hostOnline]);
  const hasNumericIds =
    playerId !== undefined && playerId !== null && String(playerId) !== '' &&
    hostId !== undefined && hostId !== null && String(hostId) !== '';
  const leader = resolveWhoAmILeader({ myPlayerId: playerId, hostId, onlinePlayerIds: presencePlayers, hostAbsentSince, now });
  // Room data without numeric ids (old screens): keep the old name-based flag.
  const isEffectiveLeader = hasNumericIds ? leader.isLeader : isLeader;
  const isSubstitute = hasNumericIds && leader.isSubstitute;

  // Rounds of the game: the saved list's length, else the room's question count.
  const totalForUi = totalRoundsFor(
    savedQuestionIds(roomRow?.challengeIds, roomId) ?? questionListRef.current,
    roomRow?.questionCount ?? totalRounds,
    totalRounds
  );
  const isLastRound = (Number(round?.round_no) || 0) >= totalForUi;

  // احتساب إجابات اللاعبين المتصلين فقط (Auto-Skip Offline)
  const activeSubsCount = useMemo(() => {
    return roundSubs.filter((s) =>
      activeOnlinePlayers.some(
        (p) =>
          String(p.id).toLowerCase() === String(s.user_id).toLowerCase() ||
          (p.name && s.player_name && p.name.toLowerCase() === s.player_name.toLowerCase())
      )
    ).length;
  }, [roundSubs, activeOnlinePlayers]);

  const allIn = activeOnlinePlayers.length > 0 && activeSubsCount >= activeOnlinePlayers.length;

  // ---------- الكشف التلقائي: القائد فقط (المضيف، أو البديل أثناء غياب المضيف) ----------
  useEffect(() => {
    if (!isEffectiveLeader || !round || round.status !== 'active') return;
    if ((allIn || timeUp) && revealingRef.current !== round.id) {
      const delay = isSubstitute ? 2500 : 500;
      const timer = setTimeout(() => {
        guardedWrite(
          revealingRef,
          round.id,
          () => supabase.from('who_am_i_rounds').update({ status: 'revealed' }).eq('id', round.id).eq('status', 'active'),
          refresh
        );
      }, delay);
      return () => clearTimeout(timer);
    }
  }, [isEffectiveLeader, isSubstitute, round, allIn, timeUp, refresh]);

  // ---------- الانتقال: المضيف ينقل يدويًا (زر). البديل تلقائيًا فقط أثناء غياب المضيف ----------
  useEffect(() => {
    if (!isSubstitute || !round || round.status !== 'revealed') return;
    const timer = setTimeout(() => {
      goNext(true); // the substitute may also end the game (the host is away)
    }, 5500);
    return () => clearTimeout(timer);
  }, [round?.id, round?.status, isSubstitute]);

  // ---------- الإجراءات ----------
  /** Random questions of the chosen categories only (the leader calls this once per game). */
  const pickQuestionIds = async (max: number): Promise<string[]> => {
    const cats = categoriesConfig && categoriesConfig.length > 0 ? categoriesConfig : [{ category, count: max }];
    try {
      const res = await fetch('/api/who-am-i', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'get-mixed-questions', categories_config: cats }),
      });
      const d = await res.json();
      if (Array.isArray(d.questions) && d.questions.length > 0) return d.questions.map((q: any) => q.id);
    } catch (err) {
      console.warn('[WhoAmIGame] API get-mixed-questions fallback:', err);
    }
    // Fallback: Supabase directly, still only the chosen categories.
    const picked: string[] = [];
    for (const item of cats) {
      const { data } = await supabase.from('who_am_i_questions').select('id').eq('category', item.category);
      const shuffled = [...(data || [])].sort(() => Math.random() - 0.5);
      picked.push(...shuffled.slice(0, Math.max(1, Number(item.count) || 1)).map((q: any) => q.id));
    }
    return picked.sort(() => Math.random() - 0.5);
  };

  /**
   * The room's question list in round order. Chosen once by the leader and saved in the room
   * (rooms.challengeIds), so every device creates round N with the same question.
   */
  const ensureQuestionList = async (room: any): Promise<string[]> => {
    const saved = savedQuestionIds(room?.challengeIds, roomId);
    if (saved && saved.length > 0) {
      questionListRef.current = saved;
      return saved;
    }
    if (questionListRef.current && questionListRef.current.length > 0) return questionListRef.current;
    const max = Math.floor(Number(room?.questionCount)) || totalRounds;
    const list = buildWhoAmIList(roomId, await pickQuestionIds(max), max);
    const ids = list.map((q) => q.questionId);
    if (ids.length === 0) return ids;
    questionListRef.current = ids;
    try {
      const res = await fetch('/api/1v1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'update-settings', roomId, updatePayload: { challengeIds: list } }),
      });
      if (!res.ok) console.warn('[WhoAmIGame] question list not saved:', res.status);
    } catch (err) {
      console.warn('[WhoAmIGame] question list not saved:', err);
    }
    return ids;
  };

  /** Ends the game for everyone (rooms.status = completed) and shows the results. */
  const finishGame = async () => {
    const ok = await guardedWrite(
      finishingRef,
      'finish',
      async () => {
        const [main] = await Promise.allSettled([
          supabase.from('rooms').update({ status: 'completed' }).eq('id', roomId),
          supabase.from('Room').update({ status: 'completed' }).eq('id', roomId),
        ]);
        return main.status === 'fulfilled' ? main.value : { error: main.reason ?? new Error('update failed') };
      },
      refresh
    );
    if (!ok) return;
    // No subscribe / remove of the shared room channel just to send one message.
    sendRoomBroadcast(supabase, roomId, 'room_completed', { roomId });
    setIsRoomCompleted(true);
    router.push('/challenge/results');
  };

  /**
   * Goes to the next question, decided from the database (refresh first, the highest round_no):
   * the next round with its saved question, or the end when none is left.
   * `firstOnly` (automatic start): creates round 1 only, never a later round.
   * Returns false only when the round could not be written (or there is no question).
   */
  const goNext = async (allowFinish = false, firstOnly = false): Promise<boolean> => {
    const fresh = await refresh();
    if (!fresh || isRoomFinished(fresh.room?.status)) return true;
    const latest = latestRound(fresh.rounds);
    if (firstOnly && latest) return true; // a round exists already: read it, create nothing
    if (latest && latest.status === 'active') return true; // the round is still running
    const ids = await ensureQuestionList(fresh.room);
    const done = Number(latest?.round_no) || 0;
    if (ids.length === 0 && done === 0) {
      if (!firstOnly) await appAlert('لا توجد أسئلة متاحة في الفئات المختارة', { tone: 'warning', title: 'لا توجد أسئلة' });
      return false;
    }
    const total = totalRoundsFor(ids, fresh.room?.questionCount ?? totalRounds, totalRounds);
    const step = firstOnly ? firstRoundStep(null, total, ids) : decideNextStep(done, total, ids);
    if (step.kind === 'exists') return true;
    if (step.kind === 'end') {
      // The host ends only with "إنهاء التحدي وعرض النتائج" (time to approve answers first); the
      // state was just read again, so that button shows now. Only the substitute ends here.
      if (allowFinish) await finishGame();
      return true;
    }
    const key = `round-${step.roundNo}`;
    if (advancingRoundRef.current === key) return true; // this device is already writing it
    return guardedWrite(
      advancingRoundRef,
      key,
      () => supabase.from('who_am_i_rounds').insert({ room_id: roomId, question_id: step.questionId, round_no: step.roundNo }),
      refresh,
      [UNIQUE_VIOLATION] // another device created this round first: same question, nothing lost
    );
  };

  /** Last resort for the leader: end the game now. */
  const endNow = async () => {
    const confirmed = await appConfirm('إنهاء التحدي الآن وعرض النتائج؟', {
      title: 'إنهاء التحدي',
      tone: 'warning',
      confirmLabel: 'إنهاء التحدي',
      cancelLabel: 'متابعة اللعب',
    });
    if (confirmed) finishGame();
  };

  /**
   * Sends my answer, or replaces it while editing. `skip` = "لا أعرف": an empty answer that counts
   * as answered with 0 points, with no full-name warning.
   */
  const submit = async (skip = false) => {
    const text = skip ? WHO_AM_I_SKIP_TEXT : input.trim();
    if ((!skip && !text) || !canType || !round || !question || busy) return;
    // One word that is not accepted automatically (name of several words): the warning the first
    // time (nothing is sent, the try is not used, the text stays); pressing again sends it.
    if (!skip && blocksSingleWord(text, question.answer, Boolean(fullNameMsg))) {
      setFullNameMsg(FULL_NAME_REQUIRED_MESSAGE);
      return;
    }
    setFullNameMsg('');
    setEditError('');
    setBusy(true);
    const nowMs = Date.now() + offset;

    if (editing && myAnswer) {
      // Replace my answer (UPDATE, never a new row): the "أجاب" count stays the same. The round is
      // read again at write time, and the points are those of the hint of this moment.
      const res = await editWhoAmIAnswer(supabase, {
        roundId: round.id,
        userId: currentUser.id,
        text,
        storedAnswer: question.answer,
        nowMs,
        phaseSeconds: PHASE_SECONDS,
      });
      if (!res.ok) {
        console.error('[WhoAmIGame] Edit refused:', res.reason);
        setEditError(res.reason === 'revealed' ? 'انتهت الجولة: لا يمكن تعديل الإجابة بعد الكشف' : 'تعذر حفظ التعديل، حاول مرة أخرى');
      } else {
        setEditing(false);
        setInput('');
      }
      setBusy(false);
      refresh();
      return;
    }

    const row = scoreAnswerText(text, question.answer, phaseAt(round, nowMs, PHASE_SECONDS));
    const { error } = await supabase.from('who_am_i_answers').insert({
      room_id: roomId,
      round_id: round.id,
      user_id: currentUser.id,
      player_name: currentUser.name,
      answer_text: row.answer_text,
      phase: row.phase,
      is_correct: row.is_correct,
      points: row.points,
    });
    if (error) console.error('[WhoAmIGame] Error inserting answer:', error);
    else if (!skip) learningStore.answered({ right: Boolean(row.is_correct), surahs: [] });

    // Fallback insertion for submissions table
    try {
      await supabase.from('who_am_i_submissions').insert({
        round_id: round.id,
        room_id: roomId,
        user_id: currentUser.id,
        player_name: currentUser.name,
      });
    } catch (_) {}

    setInput('');
    setBusy(false);
    refresh();
  };

  /** "تعديل الإجابة": my answer goes back in the box (only before the reveal). */
  const startEdit = () => {
    if (!myAnswer || revealed || timeUp) return;
    setInput(isSkippedAnswer(myAnswer) ? '' : String(myAnswer.answer_text ?? ''));
    setFullNameMsg('');
    setEditError('');
    setEditing(true);
  };

  // نظام VAR: اعتماد الإجابة (للقائد فقط)
  const override = async (a: any) => {
    if (!isEffectiveLeader || !question) return;
    // Only close spelling (MIN_SIMILARITY); the leader's own answer too.
    const check = canApproveAnswer({ answer: a, storedAnswer: question.answer });
    if (!check.allowed) return;
    // The approval keeps the points of the hint the answer was sent at (2 first, 1 second).
    const pts = pointsForPhase(a.phase);
    const { error } = await supabase
      .from('who_am_i_answers')
      .update({ is_correct: true, points: pts, overridden: true })
      .eq('id', a.id);
    if (error) console.error('[WhoAmIGame] Error in VAR override:', error);
    refresh();
  };

  // ---------- البدء التلقائي ----------
  // As soon as the room has started, the leader's device creates round 1 by itself (no second
  // "ابدأ التحدي" button). Once per page; the database keeps one round 1 (UNIQUE(room_id,
  // round_no) + guardedWrite). A failure shows "إعادة المحاولة" only.
  const autoStartAttemptedRef = useRef(false);
  const [startFailed, setStartFailed] = useState(false);
  const startFirstRound = async () => {
    setStartFailed(false);
    const ok = await goNext(false, true);
    if (!ok) setStartFailed(true);
  };
  useEffect(() => {
    if (
      !shouldAutoStartFirstRound({
        isLeader: isEffectiveLeader,
        hasRound: Boolean(round),
        finished,
        attempted: autoStartAttemptedRef.current,
      })
    ) return;
    autoStartAttemptedRef.current = true;
    startFirstRound();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEffectiveLeader, round, finished]);

  // ---------- الواجهة ----------
  // Full screen like the room challenge (ChallengeGamePage): no app bars (MainLayout +
  // src/lib/immersiveView.ts), green gradient with the Islamic pattern, a thin dark top bar
  // (settings menu with "الانسحاب من التحدي", question number, who answered, my points), the white
  // question card in a scroll area, and the dark bottom bar (players + reactions button).
  // Shared pieces: src/components/room/RoomGameChrome.tsx.
  const myScore = scores.find((p) => String(p.id) === String(currentUser.id))?.score || 0;
  const isRoomHost = hasNumericIds ? leader.isHost : isLeader;
  const substituteNotice = isSubstitute && (
    <div className="w-full rounded-xl border border-amber-300 bg-amber-100 px-3 py-1.5 text-center text-xs font-black text-amber-900">
      أنت تدير التحدي حالياً لأن القائد غير متصل
    </div>
  );

  if (finished) {
    const playedRounds = rounds.filter((r) => r?.status === 'revealed').length;
    return (
      <div className="w-full" dir="rtl" data-testid="who-am-i-results">
        <GroupResultsBoard
          mode="who_am_i"
          title="النتيجة النهائية"
          players={scores.map((p) => ({ ...p, correctCount: p.correct }))}
          questionCount={playedRounds || totalForUi}
          isMe={(p: any) => String(p.id) === String(currentUser.id)}
          headerAction={<QuestionReportButton questions={reportableWhoAmI(rounds, shownQuestionsRef.current)} players={reportPlayers} roomId={roomId} />}
        >
          {onExit && (
            <div className="flex flex-col items-center gap-3 w-full max-w-md mx-auto">
              <button
                onClick={onExit}
                className="w-full sm:w-auto px-6 py-3.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-2xl font-bold text-sm md:text-base shadow-xs transition-all cursor-pointer"
              >
                خروج
              </button>
            </div>
          )}
        </GroupResultsBoard>
      </div>
    );
  }

  const answeredIds = whoAnswered(subs, answers, roundId);
  const answeredCount = round ? answeredIds.size : 0;
  const barPct = !round ? 0 : revealed ? 100 : Math.min(100, (elapsed / TOTAL_SECONDS) * 100);

  const topBar = (
    <header className="shrink-0 min-h-11 sm:min-h-12 px-3 sm:px-4 pt-[env(safe-area-inset-top,0px)] flex items-center justify-between gap-2 border-b border-white/15 bg-emerald-950/40 backdrop-blur-md relative z-30">
      <div className="flex items-center gap-2">
        <RoomSettingsMenu isHost={isRoomHost} onResign={() => onWithdraw?.()} onCancelRoom={onCancelRoom} />
        <span className="text-xs sm:text-sm font-black text-white tabular-nums">
          {round ? (
            <>
              سؤال {Number(round.round_no) || 1}
              <span className="text-slate-400 font-bold text-[10px] sm:text-xs">/{totalForUi}</span>
            </>
          ) : (
            'من أنا؟'
          )}
        </span>
      </div>

      {round && !revealed && (
        <span
          data-testid="who-am-i-timer"
          className={`px-3 py-0.5 rounded-full border text-xs font-black tabular-nums ${
            phase === 1 ? 'bg-white/10 border-white/20 text-white' : 'bg-amber-500/20 border-amber-300/60 text-amber-200'
          }`}
        >
          <Zap className="w-3 h-3 inline-block align-middle" aria-hidden="true" /> {remaining}ث
        </span>
      )}

      <div className="flex items-center gap-2">
        <div className="flex items-center gap-1 text-[11px] font-bold text-slate-300 bg-white/10 px-2 py-0.5 rounded-full border border-white/10">
          <Users className="w-3 h-3 text-slate-400" />
          <span className="tabular-nums" data-testid="who-am-i-answered">{answeredCount}/{players.length || 1}</span>
        </div>
        <div className="flex items-center gap-1 bg-amber-500/15 border border-amber-400/30 px-2 py-0.5 rounded-full text-xs font-black text-amber-300">
          <Coins className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span className="tabular-nums">{myScore}</span>
        </div>
      </div>
    </header>
  );

  // Bottom bar: who answered THIS round, from the current answers / submissions (live data).
  const bottomBar = (
    <RoomBottomBar roomId={roomId} playerId={currentUser.id} playerName={currentUser.name} incomingReaction={incomingReaction}>
      {players.map((p) => {
        const pIdStr = String(p.id);
        const ans = roundAnswers.find((a) => String(a.user_id) === pIdStr);
        const isMe = pIdStr === String(currentUser.id);
        const hasAns = answeredIds.has(pIdStr);
        return (
          <RoomPlayerAvatar
            key={pIdStr}
            name={p.name}
            avatarId={(p as any).avatarId}
            isMe={isMe}
            isWithdrawn={false}
            hasAns={hasAns}
            isAnsCorrect={Boolean(revealed && ans?.is_correct)}
            isAway={!isMe && !hasAns && onlinePlayerIds.size > 0 && !isPlayerOnline(p)}
            resultHidden={!revealed}
          />
        );
      })}
    </RoomBottomBar>
  );

  if (!round) {
    return (
      <WhoAmIScreen topBar={topBar} bottomBar={bottomBar}>
        {substituteNotice}
        <div className={CARD}>
          <h2 className="text-center text-lg sm:text-xl font-black text-brand-emerald">تحدي "من أنا؟"</h2>
          <p className="mt-1 text-sm font-bold text-slate-500 text-center">
            {category ? `الفئات المحددة: ${category}` : 'تحدي التلميحات المتدرجة'}
          </p>
          {isEffectiveLeader && startFailed ? (
            <div className="mt-4 flex flex-col items-center gap-2" data-testid="who-am-i-start-failed">
              <p className="text-sm font-black text-red-600">تعذّر بدء السؤال الأول</p>
              <button
                className="rounded-xl border border-brand-emerald/30 bg-brand-emerald/10 px-4 py-1.5 text-xs font-black text-brand-emerald active:scale-95 cursor-pointer"
                onClick={() => startFirstRound()}
              >
                إعادة المحاولة
              </button>
            </div>
          ) : (
            <p className="mt-4 text-center text-sm font-bold text-slate-500 animate-pulse">جارٍ تجهيز السؤال الأول...</p>
          )}
        </div>
      </WhoAmIScreen>
    );
  }

  return (
    <WhoAmIScreen
      topBar={topBar}
      progress={
        <div className="w-full h-1 bg-white/10 relative overflow-hidden shrink-0">
          <div
            className={`h-full transition-all duration-300 ${phase === 1 ? 'bg-emerald-300' : 'bg-amber-400'}`}
            style={{ width: `${barPct}%` }}
          />
        </div>
      }
      bottomBar={bottomBar}
    >
      {substituteNotice}
      {isEffectiveLeader && (
        <div className="flex w-full justify-end">
          <button
            className="rounded-xl border border-rose-300/40 bg-rose-500/20 px-3 py-1 text-xs font-black text-rose-100 hover:bg-rose-500/30 active:scale-95 transition-all cursor-pointer"
            onClick={endNow}
            title="إنهاء التحدي وعرض النتائج"
          >
            إنهاء التحدي
          </button>
        </div>
      )}

      <div className={CARD}>
        {question?.category && (
          <div className="mb-3 flex justify-start">
            <span className="rounded-full border border-brand-gold/30 bg-brand-gold/10 px-2.5 py-0.5 text-[11px] font-black text-amber-800">
              {question.category}
            </span>
          </div>
        )}

        {!question ? (
          <p className="py-8 text-center text-sm font-bold text-slate-500">جارٍ التحميل...</p>
        ) : (
          <>
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              className="mb-2.5 rounded-2xl border border-slate-200 bg-slate-50 p-3.5 sm:p-4 text-right"
            >
              <small className="text-[11px] font-black text-brand-emerald">التلميح الأول {!revealed && phase === 1 && '· نقطتان'}</small>
              <p className="mt-1.5 text-base sm:text-lg font-bold leading-loose text-slate-800 break-words">{question.hint_1}</p>
            </motion.div>
            {(phase === 2 || revealed) && (
              <motion.div
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                className="mb-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 sm:p-4 text-right dark:border-amber-400/30 dark:bg-amber-500/10"
              >
                <small className="text-[11px] font-black text-amber-700 dark:text-amber-300">التلميح الثاني · نقطة واحدة</small>
                <p className="mt-1.5 text-base sm:text-lg font-bold leading-loose text-slate-800 break-words">{question.hint_2}</p>
              </motion.div>
            )}

            {canType && (
              <div className="mt-3 flex flex-wrap gap-2">
                <input
                  value={input}
                  onChange={(e) => {
                    setInput(e.target.value);
                    if (fullNameMsg) setFullNameMsg('');
                  }}
                  onKeyDown={(e) => e.key === 'Enter' && submit()}
                  placeholder="اكتب إجابتك..."
                  autoFocus
                  className="min-w-0 flex-1 rounded-2xl border-2 border-slate-200 bg-white px-4 py-3 text-base font-bold text-slate-800 outline-none focus:border-brand-emerald"
                />
                <button className={PRIMARY_BTN} onClick={() => submit()} disabled={busy || !input.trim()}>
                  {editing ? 'حفظ التعديل' : 'إرسال'}
                </button>
                <button
                  className={SKIP_BTN}
                  onClick={() => submit(true)}
                  disabled={busy}
                  data-testid="who-am-i-skip"
                >
                  لا أعرف
                </button>
                {editing && (
                  <button className={SKIP_BTN} onClick={() => { setEditing(false); setInput(''); setFullNameMsg(''); }} disabled={busy}>
                    إلغاء
                  </button>
                )}
              </div>
            )}
            {canType && answerNeedsFullName(question.answer) && (
              <p className="mt-1.5 text-xs font-bold text-slate-500" data-testid="who-am-i-fullname-hint">{FULL_NAME_HINT}</p>
            )}
            {canType && fullNameMsg && (
              <p className="mt-1.5 text-sm font-black text-red-600" role="alert">{fullNameMsg}</p>
            )}
            {!revealed && iSubmitted && !editing && (
              <div className="mt-3 flex flex-wrap items-center justify-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-center text-sm font-black text-emerald-700 dark:bg-emerald-500/10">
                <span>✓ تم إرسال إجابتك، بانتظار البقية...</span>
                {myAnswer && !timeUp && (
                  <button className={SKIP_BTN} onClick={startEdit} data-testid="who-am-i-edit">
                    تعديل الإجابة
                  </button>
                )}
              </div>
            )}
            {!revealed && editError && (
              <p className="mt-1.5 text-sm font-black text-red-600" role="alert">{editError}</p>
            )}

            {/* After the reveal: everyone's answer (before it, the bottom bar shows who answered). */}
            {revealed && (
              <ul className="mt-3 grid gap-2">
                {players.map((p) => {
                  const pIdStr = String(p.id);
                  const ans = roundAnswers.find((a) => String(a.user_id) === pIdStr);
                  const isOnline = isPlayerOnline(p);
                  const away = onlinePlayerIds.size > 0 && !isOnline && (
                    <span title="خارج اللعبة" className="rounded border border-red-200 bg-red-50 px-1.5 text-[10px] font-bold text-red-500">
                      (خارج اللعبة)
                    </span>
                  );
                  // Nothing sent, or "لا أعرف" (an empty answer): shown as "لم يجب".
                  if (!ans || isSkippedAnswer(ans)) {
                    return (
                      <li key={p.id} className={`${ROW} border-slate-200 bg-slate-50 text-slate-500`}>
                        <span className="inline-flex items-center gap-1.5 font-bold">
                          {away}
                          <span>{p.name}</span>
                        </span>
                        <span className="ms-auto text-xs">{!isOnline ? 'خارج اللعبة' : 'لم يجب'}</span>
                      </li>
                    );
                  }
                  return (
                    <li
                      key={p.id}
                      className={`${ROW} ${
                        ans.is_correct
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10'
                          : 'border-rose-300 bg-rose-50 text-rose-800 dark:bg-rose-500/10'
                      }`}
                    >
                      <span className="inline-flex items-center gap-1.5 font-bold">
                        {away}
                        <span>{p.name}</span>
                      </span>
                      <span className="min-w-0 flex-1 break-words font-black">{ans.answer_text}</span>
                      <span className="font-black tabular-nums">{ans.points > 0 ? `+${ans.points}` : ''}</span>
                      {ans.overridden && (
                        <span className="rounded-md bg-brand-emerald px-1.5 py-0.5 text-[10px] font-black text-white">معتمدة من القائد</span>
                      )}
                      {/* Shown only for a close answer (MIN_SIMILARITY), any player's (the leader's own too). */}
                      {isEffectiveLeader &&
                        canApproveAnswer({ answer: ans, storedAnswer: question.answer }).allowed && (
                          <button
                            className="rounded-lg border border-rose-400 bg-white px-2.5 py-1 text-xs font-black text-rose-700 hover:bg-rose-50 active:scale-95 cursor-pointer"
                            onClick={() => override(ans)}
                          >
                            اعتماد الإجابة ✓
                          </button>
                        )}
                    </li>
                  );
                })}
              </ul>
            )}

            {revealed && (
              <>
                <p className="mt-4 rounded-2xl border border-brand-gold/30 bg-brand-gold/10 px-4 py-3 text-center text-base font-bold text-slate-700">
                  الإجابة الصحيحة: <b className="text-brand-emerald">{whoAmIDisplayName(question?.answer)}</b>
                </p>
                <Scoreboard scores={scores} meId={currentUser.id} />
                {isEffectiveLeader ? (
                  <div className="mt-4 flex justify-center">
                    <button className={PRIMARY_BTN} onClick={isLastRound ? () => finishGame() : () => goNext()}>
                      {isLastRound ? 'إنهاء التحدي وعرض النتائج' : 'السؤال التالي'}
                    </button>
                  </div>
                ) : isLastRound ? (
                  <p className="mt-3 text-center text-sm font-black text-amber-600">في انتظار القائد لإنهاء التحدي</p>
                ) : (
                  <p className="mt-3 text-center text-sm font-bold text-slate-500">بانتظار القائد للانتقال...</p>
                )}
              </>
            )}
          </>
        )}
      </div>

      {isReconnecting && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="max-w-[360px] rounded-3xl border border-slate-200 bg-white px-8 py-6 text-center shadow-xl">
            <div className="mx-auto mb-3 h-10 w-10 animate-spin rounded-full border-[3px] border-amber-100 border-t-amber-600" />
            <h3 className="mb-1.5 text-base font-black text-slate-800">جاري إعادة الاتصال...</h3>
            <p className="text-xs font-bold text-slate-500">انقطع الاتصال اللحظي، جاري المزامنة مع الغرفة...</p>
          </div>
        </div>
      )}
    </WhoAmIScreen>
  );
}

/** White rounded question card (same as the group challenge card). */
const CARD =
  'w-full rounded-3xl border border-white/80 bg-white p-4 sm:p-6 text-slate-800 shadow-2xl relative overflow-hidden';
/** Gold brand button (like the challenges' main buttons). */
/** Light secondary button ("لا أعرف", "تعديل الإجابة", "إلغاء"). */
const SKIP_BTN =
  'shrink-0 rounded-2xl border-2 border-slate-200 bg-white px-4 py-2.5 text-sm font-black text-slate-600 hover:bg-slate-50 active:scale-95 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
const PRIMARY_BTN =
  'shrink-0 rounded-2xl border-2 border-white bg-linear-to-r from-amber-400 via-brand-gold to-amber-500 px-5 py-3 text-sm sm:text-base font-black text-brand-emerald shadow-lg hover:brightness-105 active:scale-95 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
/** One player row. */
const ROW = 'flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-sm';

/**
 * Full screen like ChallengeGamePage's room view: fills the dynamic viewport (100dvh, so the
 * phone keyboard / browser bars are respected), fixed top and bottom bars, and ONLY the middle
 * scrolls (flex-1 + min-h-0 + overflow-y-auto): with both hints and the keyboard open, the
 * "إرسال" button can always be scrolled to. Safe areas: top bar and bottom bar paddings.
 */
function WhoAmIScreen({
  topBar,
  progress,
  bottomBar,
  children,
}: {
  topBar: React.ReactNode;
  progress?: React.ReactNode;
  bottomBar: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div
      data-testid="who-am-i-screen"
      dir="rtl"
      className="gamified-game-theme fixed inset-0 z-40 bg-gradient-to-br from-teal-800 via-emerald-700 to-green-900 text-white flex flex-col h-[100dvh] max-h-[100dvh] overflow-hidden"
    >
      <div
        className="absolute inset-0 bg-[url('/islamic_pattern.webp')] bg-repeat opacity-[0.07] pointer-events-none mix-blend-overlay z-0"
        aria-hidden="true"
      />
      {topBar}
      {progress}
      <div data-testid="who-am-i-scroll" className="flex-1 min-h-0 overflow-y-auto overscroll-contain w-full relative z-10">
        <div className="min-h-full flex flex-col justify-center items-center gap-2.5 px-2 sm:px-4 py-2 pb-4 w-full max-w-2xl mx-auto">
          {children}
        </div>
      </div>
      {bottomBar}
    </div>
  );
}

function Scoreboard({ scores, meId }: { scores: Array<Player & { score?: number; approved?: number }>; meId: string }) {
  return (
    <ol className="mt-3 divide-y divide-dashed divide-slate-200 rounded-2xl border border-slate-200 px-4">
      {scores.map((p, i) => (
        <li
          key={p.id}
          className={`flex items-center justify-between gap-2 py-2 text-sm ${String(p.id) === String(meId) ? 'font-black text-brand-emerald' : 'font-bold text-slate-700'}`}
        >
          <span>
            {i + 1}. {p.name}
            {(p.approved || 0) > 0 && <small className="font-bold text-amber-700"> · {p.approved} معتمدة من القائد</small>}
          </span>
          <b className="tabular-nums">{p.score || 0}</b>
        </li>
      ))}
    </ol>
  );
}
