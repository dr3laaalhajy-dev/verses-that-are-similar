import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  canApproveAnswer,
  FULL_NAME_HINT,
  FULL_NAME_REQUIRED_MESSAGE,
} from '../lib/whoAmI';
import { router } from '../services/router';
import { isAnswerCorrect } from '../utils/normalizeArabic';
import './WhoAmIGame.css';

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
}: WhoAmIGameProps) {
  const [rounds, setRounds] = useState<any[]>([]);
  const [answers, setAnswers] = useState<any[]>([]);
  /** "اكتب الاسم الكامل": one word typed for an answer of several words (nothing was sent). */
  const [fullNameMsg, setFullNameMsg] = useState('');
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
  useEffect(() => setFullNameMsg(''), [roundId]);
  const myAnswer = roundAnswers.find((a) => String(a.user_id) === String(currentUser.id));
  const iSubmitted = !!myAnswer || roundSubs.some((s) => String(s.user_id) === String(currentUser.id));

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
   * Starts the game or goes to the next question, decided from the database (refresh first, the
   * highest round_no): the next round with its saved question, or the end when none is left.
   */
  const goNext = async (allowFinish = false) => {
    const fresh = await refresh();
    if (!fresh || isRoomFinished(fresh.room?.status)) return;
    const latest = latestRound(fresh.rounds);
    if (latest && latest.status === 'active') return; // the round is still running
    const ids = await ensureQuestionList(fresh.room);
    const done = Number(latest?.round_no) || 0;
    if (ids.length === 0 && done === 0) {
      alert('لا توجد أسئلة متاحة في الفئات المختارة');
      return;
    }
    const step = decideNextStep(done, totalRoundsFor(ids, fresh.room?.questionCount ?? totalRounds, totalRounds), ids);
    if (step.kind === 'end') {
      // The host ends only with "إنهاء التحدي وعرض النتائج" (time to approve answers first); the
      // state was just read again, so that button shows now. Only the substitute ends here.
      if (allowFinish) await finishGame();
      return;
    }
    await guardedWrite(
      advancingRoundRef,
      `round-${step.roundNo}`,
      () => supabase.from('who_am_i_rounds').insert({ room_id: roomId, question_id: step.questionId, round_no: step.roundNo }),
      refresh,
      [UNIQUE_VIOLATION] // another device created this round first: same question, nothing lost
    );
  };

  /** Last resort for the leader: end the game now. */
  const endNow = () => {
    if (window.confirm('إنهاء التحدي الآن وعرض النتائج؟')) finishGame();
  };

  const submit = async () => {
    const text = input.trim();
    if (!text || iSubmitted || !round || !question || revealed || timeUp || busy) return;
    // One word for a name of several words: refused before sending, whatever the word (so a right
    // first name is never revealed). Nothing is sent, so the try is not used and the text stays.
    if (blocksSingleWord(text, question.answer)) {
      setFullNameMsg(FULL_NAME_REQUIRED_MESSAGE);
      return;
    }
    setFullNameMsg('');
    setBusy(true);
    const ph = (Date.now() + offset - Date.parse(round.started_at)) / 1000 < PHASE_SECONDS ? 1 : 2;
    const correct = isAnswerCorrect(text, question.answer);
    const pts = correct ? pointsForPhase(ph) : 0;

    const { error } = await supabase.from('who_am_i_answers').insert({
      room_id: roomId,
      round_id: round.id,
      user_id: currentUser.id,
      player_name: currentUser.name,
      answer_text: text,
      phase: ph,
      is_correct: correct,
      points: pts,
    });
    if (error) console.error('[WhoAmIGame] Error inserting answer:', error);

    // Fallback insertion for submissions table
    try {
      await supabase.from('who_am_i_submissions').insert({
        round_id: round.id,
        room_id: roomId,
        user_id: currentUser.id,
        player_name: currentUser.name,
      });
    } catch (_) {}

    setBusy(false);
    refresh();
  };

  // نظام VAR: اعتماد الإجابة (للقائد فقط)
  const override = async (a: any) => {
    if (!isEffectiveLeader || !question) return;
    // Only close spelling (MIN_SIMILARITY), never the leader's own answer.
    const check = canApproveAnswer({ answer: a, storedAnswer: question.answer, leaderUserId: currentUser.id });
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

  // ---------- الواجهة ----------
  if (!round) {
    return (
      <div className="wai" dir="rtl">
        <h2>🕵️ تحدي "من أنا؟"</h2>
        <p className="wai-muted" style={{ marginTop: 4, marginBottom: 12 }}>
          {category ? `الفئات المحددة: ${category}` : 'تحدي التلميحات المتدرجة'}
        </p>
        {isSubstitute && (
          <div style={{ backgroundColor: '#fef3c7', color: '#92400e', border: '1px solid #fde68a', padding: '6px 12px', borderRadius: '10px', fontSize: '12px', fontWeight: 900, marginBottom: '10px', textAlign: 'center' }}>
            👑 أنت تدير التحدي حالياً لأن القائد غير متصل
          </div>
        )}
        {isEffectiveLeader ? (
          <div style={{ display: 'flex', gap: '8px', justifyContent: 'center', marginTop: '12px' }}>
            <button className="wai-btn" onClick={() => goNext()}>
              ابدأ التحدي
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', marginTop: '12px' }}>
            <p className="wai-muted">بانتظار القائد لبدء التحدي...</p>
          </div>
        )}
      </div>
    );
  }

  if (finished) {
    return (
      <div className="wai" dir="rtl">
        <h2>🏆 النتيجة النهائية</h2>
        <Scoreboard scores={scores} meId={currentUser.id} />
        {onExit && (
          <button className="wai-btn" onClick={onExit} style={{ marginTop: 16 }}>
            خروج
          </button>
        )}
      </div>
    );
  }

  const barPct = revealed ? 100 : Math.min(100, (elapsed / TOTAL_SECONDS) * 100);

  return (
    <div className="wai" dir="rtl">
      {isSubstitute && (
        <div style={{ backgroundColor: '#fef3c7', color: '#92400e', border: '1px solid #fde68a', padding: '6px 12px', borderRadius: '10px', fontSize: '12px', fontWeight: 900, marginBottom: '10px', textAlign: 'center' }}>
          👑 أنت تدير التحدي حالياً لأن القائد غير متصل
        </div>
      )}
      <div className="wai-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span>
            السؤال {round.round_no} / {totalForUi}
          </span>
          {question?.category && (
            <span
              style={{
                fontSize: '11px',
                fontWeight: 900,
                padding: '2px 8px',
                borderRadius: '999px',
                backgroundColor: '#e0e7ff',
                color: '#3730a3',
                border: '1px solid #c7d2fe',
              }}
            >
              {question.category}
            </span>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          {!revealed && <span className={`wai-timer ph${phase}`}>{remaining}s</span>}
          {isEffectiveLeader && (
            <button className="wai-var" onClick={endNow} title="إنهاء التحدي وعرض النتائج">
              إنهاء التحدي
            </button>
          )}
        </div>
      </div>
      <div className="wai-bar">
        <div className={`wai-bar-fill ph${phase}`} style={{ width: `${barPct}%` }} />
      </div>

      {!question ? (
        <p className="wai-muted">جارٍ التحميل...</p>
      ) : (
        <>
          <div className="wai-hint">
            <small>التلميح الأول {!revealed && phase === 1 && '· نقطتان'}</small>
            <p>{question.hint_1}</p>
          </div>
          {(phase === 2 || revealed) && (
            <div className="wai-hint easy">
              <small>التلميح الثاني · نقطة واحدة</small>
              <p>{question.hint_2}</p>
            </div>
          )}

          {!revealed && !iSubmitted && !timeUp && (
            <div className="wai-input">
              <input
                value={input}
                onChange={(e) => {
                  setInput(e.target.value);
                  if (fullNameMsg) setFullNameMsg('');
                }}
                onKeyDown={(e) => e.key === 'Enter' && submit()}
                placeholder="اكتب إجابتك..."
                autoFocus
              />
              <button className="wai-btn" onClick={submit} disabled={busy || !input.trim()}>
                إرسال
              </button>
            </div>
          )}
          {!revealed && !iSubmitted && !timeUp && answerNeedsFullName(question.answer) && (
            <p className="wai-muted wai-fullname-hint">{FULL_NAME_HINT}</p>
          )}
          {!revealed && !iSubmitted && !timeUp && fullNameMsg && (
            <p className="wai-fullname-error" role="alert">{fullNameMsg}</p>
          )}
          {!revealed && iSubmitted && <p className="wai-muted">✓ تم إرسال إجابتك، بانتظار البقية...</p>}

          <ul className="wai-players">
            {players.map((p) => {
              const pIdStr = String(p.id);
              const sub = roundSubs.some((s) => String(s.user_id) === pIdStr);
              const ans = roundAnswers.find((a) => String(a.user_id) === pIdStr);
              const isOnline = isPlayerOnline(p);

              if (!revealed) {
                // حالة الإخفاء: اسم رمادي + (✓) بدون النص
                return (
                  <li key={p.id} className={`wai-player neutral ${sub ? 'done' : ''}`}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                      {onlinePlayerIds.size > 0 && !isOnline && (
                        <span title="خارج اللعبة" style={{ fontSize: '10px', fontWeight: 'bold', color: '#ef4444', background: '#fef2f2', padding: '1px 5px', borderRadius: '4px', border: '1px solid #fecaca' }}>
                          (خارج اللعبة)
                        </span>
                      )}
                      <span>{p.name}</span>
                    </span>
                    {!isOnline ? (
                      <span className="wai-muted" style={{ fontSize: '11px', color: '#94a3b8' }}>خارج اللعبة</span>
                    ) : sub ? (
                      <span className="tick">✓</span>
                    ) : null}
                  </li>
                );
              }
              // حالة الكشف
              if (!ans) {
                return (
                  <li key={p.id} className="wai-player neutral">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                      {onlinePlayerIds.size > 0 && !isOnline && (
                        <span title="خارج اللعبة" style={{ fontSize: '10px', fontWeight: 'bold', color: '#ef4444', background: '#fef2f2', padding: '1px 5px', borderRadius: '4px', border: '1px solid #fecaca' }}>
                          (خارج اللعبة)
                        </span>
                      )}
                      <span>{p.name}</span>
                    </span>
                    <span className="wai-muted">{!isOnline ? 'خارج اللعبة' : 'لم يجب'}</span>
                  </li>
                );
              }
              return (
                <li key={p.id} className={`wai-player ${ans.is_correct ? 'correct' : 'wrong'}`}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                    {onlinePlayerIds.size > 0 && !isOnline && (
                      <span title="خارج اللعبة" style={{ fontSize: '10px', fontWeight: 'bold', color: '#ef4444', background: '#fef2f2', padding: '1px 5px', borderRadius: '4px', border: '1px solid #fecaca' }}>
                        (خارج اللعبة)
                      </span>
                    )}
                    <span>{p.name}</span>
                  </span>
                  <span className="ans">{ans.answer_text}</span>
                  <span className="pts">{ans.points > 0 ? `+${ans.points}` : ''}</span>
                  {ans.overridden && <span className="badge">معتمدة من القائد</span>}
                  {/* Shown only for a close answer (MIN_SIMILARITY) of another player. */}
                  {isEffectiveLeader &&
                    canApproveAnswer({ answer: ans, storedAnswer: question.answer, leaderUserId: currentUser.id }).allowed && (
                      <button className="wai-var" onClick={() => override(ans)}>
                        اعتماد الإجابة ✓
                      </button>
                    )}
                </li>
              );
            })}
          </ul>

          {revealed && (
            <>
              <p className="wai-answer">
                الإجابة الصحيحة: <b>{(question?.answer || '').split('|')[0]}</b>
              </p>
              <Scoreboard scores={scores} meId={currentUser.id} />
              {isEffectiveLeader ? (
                <button className="wai-btn" onClick={isLastRound ? () => finishGame() : () => goNext()} style={{ marginTop: 16 }}>
                  {isLastRound ? 'إنهاء التحدي وعرض النتائج' : 'السؤال التالي'}
                </button>
              ) : (
                isLastRound ? (
                  <p className="wai-muted" style={{ fontWeight: 800, color: '#d97706', marginTop: 12 }}>
                    في انتظار القائد لإنهاء التحدي
                  </p>
                ) : (
                  <p className="wai-muted">بانتظار القائد للانتقال...</p>
                )
              )}
            </>
          )}
        </>
      )}

      {isReconnecting && (
        <div className="wai-reconnecting-overlay">
          <div className="wai-reconnecting-card">
            <div className="wai-reconnecting-spinner" />
            <h3 style={{ fontSize: '16px', fontWeight: 900, marginBottom: '6px' }}>جاري إعادة الاتصال...</h3>
            <p style={{ fontSize: '12px', color: '#64748b', fontWeight: 700 }}>انقطع الاتصال اللحظي، جاري المزامنة مع الغرفة...</p>
          </div>
        </div>
      )}
    </div>
  );
}

function Scoreboard({ scores, meId }: { scores: Array<Player & { score?: number; approved?: number }>; meId: string }) {
  return (
    <ol className="wai-score">
      {scores.map((p) => (
        <li key={p.id} className={String(p.id) === String(meId) ? 'me' : ''}>
          <span>
            {p.name}
            {(p.approved || 0) > 0 && <small className="wai-approved"> · {p.approved} معتمدة من القائد</small>}
          </span>
          <b>{p.score || 0}</b>
        </li>
      ))}
    </ol>
  );
}

