import { choiceCorrectText, questionKind, surahAnswerLists } from './answerJudge.js';
import { isWhoAmIRoom } from './roomRanking.js';

export const REVEAL_DURATION_MS = 20_000;

export type RoundPhase = 'QUESTION' | 'REVEAL';

export type RevealPlayerStatus = 'correct' | 'wrong' | 'skipped' | 'away' | 'withdrawn';

export interface RevealPlayerResult {
  id: number;
  name: string;
  status: RevealPlayerStatus;
  isCorrect: boolean;
  questionPoints: number;
  basePoints: number;
  bonusPoints: number;
  earnedSpeedBonus: boolean;
  totalScore: number;
  discoveredBonusSurahs?: string[];
  isOnline?: boolean;
}

export interface RevealCorrectSummary {
  kind: 'choice' | 'surah' | 'audio';
  prompt: string;
  correctText?: string;
  surahs?: string[];
  bonusSurahs?: string[];
  verses?: { text: string; surah?: string; verseNumber?: number }[];
  metaText?: string;
}

export interface SyncRoundState {
  phase: RoundPhase;
  questionIndex: number;
  revealStartedAt?: number;
  revealEndsAt?: number;
  readyIds?: string[];
  correctSummary?: RevealCorrectSummary;
  results?: RevealPlayerResult[];
}

const isPlayerKey = (key: string): boolean => !String(key).startsWith('__') && key !== '_firstCorrectUserId';

const isActiveEntry = (p: any): boolean =>
  Boolean(p && typeof p === 'object' && !p.hasLeft && !p.isResigned && !p.isAbandoned && p.status !== 'abandoned');

export function getRoundState(room: any): SyncRoundState | null {
  const rs = (room?.playersProgress as any)?.__roundState ?? room?.roundState;
  if (!rs || typeof rs !== 'object' || Array.isArray(rs)) return null;
  if (rs.phase !== 'QUESTION' && rs.phase !== 'REVEAL') return null;
  return rs as SyncRoundState;
}

export function usesRoundReveal(room: any): boolean {
  if (!room || room.transitionMode === 'ASYNC' || isWhoAmIRoom(room)) return false;
  return Boolean(getRoundState(room));
}

export function isRevealPhaseActive(room: any): boolean {
  const rs = getRoundState(room);
  return Boolean(room && room.transitionMode !== 'ASYNC' && !isWhoAmIRoom(room) && rs?.phase === 'REVEAL');
}

export function isRevealExpired(roundState: SyncRoundState | null, now: number = Date.now()): boolean {
  if (!roundState || roundState.phase !== 'REVEAL') return false;
  const endsAt = Number(roundState.revealEndsAt) || 0;
  return endsAt > 0 && now >= endsAt;
}

export function areAllOnlineRevealPlayersReady(room: any): boolean {
  const rs = getRoundState(room);
  if (!rs || rs.phase !== 'REVEAL') return false;
  const readySet = new Set((Array.isArray(rs.readyIds) ? rs.readyIds : []).map(String));
  const progress = (room?.playersProgress as any) || {};
  const onlineActive = Object.entries(progress).filter(
    ([k, p]: [string, any]) => isPlayerKey(k) && isActiveEntry(p) && p.isOnline !== false
  );
  if (onlineActive.length === 0) return false;
  return onlineActive.every(([id]) => readySet.has(String(id)));
}

/**
 * Strips correctness/point fields from other players' answers during QUESTION phase
 * so neither Realtime broadcasts nor polling reveal opponents' verdicts before REVEAL.
 */
export function maskCurrentAnswersForQuestion(
  answers: Record<string, any>,
  viewerId?: string | number | null
): Record<string, any> {
  const viewerKey = viewerId !== undefined && viewerId !== null && String(viewerId).trim() !== ''
    ? String(viewerId).trim()
    : null;
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(answers || {})) {
    if (!isPlayerKey(k) || !v || typeof v !== 'object') continue;
    if (viewerKey && k === viewerKey) {
      out[k] = v;
    } else {
      out[k] = {
        playerId: v.playerId,
        name: v.name,
        questionIndex: v.questionIndex,
        timestamp: v.timestamp,
        answered: true,
      };
    }
  }
  return out;
}

export function extractCorrectSummary(question: any, room?: any): RevealCorrectSummary {
  const kind = questionKind(question, room);
  const prompt = String(question?.verseText || question?.keyword || question?.text || '').trim();
  const versesList = Array.isArray(question?.verses) ? question.verses : [];
  const firstVerse = versesList[0];
  const metaParts: string[] = [];
  if (firstVerse?.surah) metaParts.push(`سورة ${firstVerse.surah}`);
  if (firstVerse?.juz) metaParts.push(`الجزء ${firstVerse.juz}`);
  const metaText = metaParts.length > 0 ? metaParts.join(' • ') : undefined;

  if (kind === 'surah') {
    const { required, bonus } = surahAnswerLists(question, room);
    return {
      kind,
      prompt,
      surahs: required,
      // No metaText: its first place may be in another juz than the room's.
      ...(bonus.length > 0 ? { bonusSurahs: bonus } : {}),
    };
  }

  if (kind === 'audio') {
    return {
      kind,
      prompt,
      verses: versesList.slice(0, 6).map((v: any) => ({
        text: String(v?.text || ''),
        ...(v?.surah ? { surah: String(v.surah) } : {}),
        ...(v?.verse_number !== undefined ? { verseNumber: Number(v.verse_number) } : {}),
      })),
      metaText,
    };
  }

  return {
    kind,
    prompt,
    correctText: choiceCorrectText(question) || '',
    metaText,
  };
}

export function buildRevealResults(
  updatedProgress: Record<string, any>,
  completeAnswers: Record<string, any>
): RevealPlayerResult[] {
  const rows: RevealPlayerResult[] = [];

  for (const [pIdStr, pData] of Object.entries(updatedProgress || {})) {
    if (!isPlayerKey(pIdStr) || !pData || typeof pData !== 'object' || Array.isArray(pData)) continue;
    const id = parseInt(pIdStr, 10);
    if (!Number.isFinite(id)) continue;

    const withdrawn = !isActiveEntry(pData);
    const ans = completeAnswers?.[pIdStr];
    const isAway = Boolean(ans?.away);
    const isDefaulted = Boolean(ans?.isDefaulted || !ans);

    let status: RevealPlayerStatus;
    if (withdrawn) {
      status = 'withdrawn';
    } else if (isAway) {
      status = 'away';
    } else if (isDefaulted) {
      status = 'skipped';
    } else if (ans.isCorrect) {
      status = 'correct';
    } else {
      status = 'wrong';
    }

    const totalScore = (Number(pData.basePoints) || 0) + (Number(pData.bonusPoints) || 0);
    const questionPoints = withdrawn ? 0 : (Number(pData.lastRoundPoints) || 0);
    const qBase = withdrawn ? 0 : (Number(ans?.basePoints ?? (ans?.isCorrect ? 1 : 0)) || 0);
    const qBonus = withdrawn ? 0 : (Number(ans?.bonusPoints) || 0);

    rows.push({
      id,
      name: String(pData.name || ans?.name || 'متسابق'),
      status,
      isCorrect: status === 'correct',
      questionPoints,
      basePoints: qBase,
      bonusPoints: qBonus,
      earnedSpeedBonus: Boolean(!withdrawn && pData.lastRoundBonus),
      totalScore,
      ...(Array.isArray(ans?.discoveredBonusSurahs) && ans.discoveredBonusSurahs.length > 0
        ? { discoveredBonusSurahs: ans.discoveredBonusSurahs }
        : {}),
      isOnline: pData.isOnline !== false,
    });
  }

  rows.sort((a, b) => {
    // Active players first, withdrawn players at bottom
    if ((a.status === 'withdrawn') !== (b.status === 'withdrawn')) {
      return a.status === 'withdrawn' ? 1 : -1;
    }
    if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
    if (b.questionPoints !== a.questionPoints) return b.questionPoints - a.questionPoints;
    if (a.earnedSpeedBonus !== b.earnedSpeedBonus) return b.earnedSpeedBonus ? -1 : 1;
    return a.id - b.id;
  });

  return rows;
}
