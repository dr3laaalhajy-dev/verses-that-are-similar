/**
 * "Last seen" room questions, kept in this device's localStorage (no server, no SQL).
 * The room creator's own history decides which questions come first: questions not seen
 * lately, then (only if the pool runs short) the ones seen longest ago.
 */
import { shuffled as shuffleList } from './shuffle';

export type SeenFamily = 'islamic' | 'audio' | 'complete' | 'surah';
export type SeenStore = Partial<Record<SeenFamily, string[]>>;

export const SEEN_STORAGE_KEY = 'quran_room_seen_v1';
/** Keys kept per question type (oldest dropped first). */
export const SEEN_PER_TYPE = 300;
/** At most this share of a pool counts as "seen", so a small pool never runs dry. */
export const SEEN_POOL_SHARE = 0.7;

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;
const defaultStorage = (): StorageLike | null => {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
};

/**
 * Stable key of a question: Islamic `category/topic/level#n` (sourceKey set when built),
 * generated `ayah:<surah>:<verse>` (sourceKey), database question `db:<id>`.
 */
export function seenKey(q: any): string | null {
  if (!q || typeof q !== 'object') return null;
  if (typeof q.sourceKey === 'string' && q.sourceKey) return q.sourceKey;
  const firstVerseId = q.verses?.[0]?.id;
  if (typeof firstVerseId === 'string' && firstVerseId.startsWith('gen-')) return null;
  const id = Number(q.id);
  if (!Number.isFinite(id) || id >= 990000) return null;
  return `db:${q.id}`;
}

/** Which history list a question belongs to. */
export function seenFamily(q: any): SeenFamily {
  const key = seenKey(q);
  if (key && !key.startsWith('db:') && !key.startsWith('ayah:')) return 'islamic';
  const t = String(q?.type || '').toUpperCase();
  if (t === 'SURAH') return 'surah';
  if (t === 'COMPLETION') return 'complete';
  return 'audio';
}

export function readSeenQuestions(storage: StorageLike | null = defaultStorage()): SeenStore {
  try {
    const raw = storage?.getItem(SEEN_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const out: SeenStore = {};
    for (const f of ['islamic', 'audio', 'complete', 'surah'] as SeenFamily[]) {
      if (Array.isArray(parsed?.[f])) out[f] = parsed[f].filter((k: any) => typeof k === 'string');
    }
    return out;
  } catch {
    return {};
  }
}

/** Adds the room's questions to the history (newest last), keeping the last SEEN_PER_TYPE per type. */
export function recordSeenQuestions(questions: any[], storage: StorageLike | null = defaultStorage()): SeenStore {
  const store = readSeenQuestions(storage);
  for (const q of Array.isArray(questions) ? questions : []) {
    const key = seenKey(q);
    if (!key) continue;
    const family = seenFamily(q);
    const list = (store[family] || []).filter((k) => k !== key);
    list.push(key);
    store[family] = list.slice(-SEEN_PER_TYPE);
  }
  try { storage?.setItem(SEEN_STORAGE_KEY, JSON.stringify(store)); } catch { /* storage full or blocked */ }
  return store;
}

/**
 * Picks `count` questions from `pool`: first those not seen lately (in random order), then, if
 * there are not enough, those seen longest ago. Only the most recent SEEN_POOL_SHARE of the pool
 * counts as seen.
 */
export function pickUnseen<T>(pool: readonly T[], count: number, seen: readonly string[] = [], keyOf: (q: T) => string | null = seenKey): T[] {
  const want = Math.max(0, Math.floor(count));
  const poolKeys = new Set<string>();
  for (const q of pool) { const k = keyOf(q); if (k) poolKeys.add(k); }
  const seenInPool = seen.filter((k) => poolKeys.has(k));
  const window = Math.floor(poolKeys.size * SEEN_POOL_SHARE);
  const recent = window > 0 ? seenInPool.slice(-window) : [];
  const recentSet = new Set(recent);

  const fresh = pool.filter((q) => { const k = keyOf(q); return !k || !recentSet.has(k); });
  const picked = shuffleList(fresh).slice(0, want);
  if (picked.length >= want) return picked;

  const byKey = new Map<string, T>();
  for (const q of pool) { const k = keyOf(q); if (k && recentSet.has(k) && !byKey.has(k)) byKey.set(k, q); }
  for (const k of recent) {
    if (picked.length >= want) break;
    const q = byKey.get(k);
    if (q !== undefined) picked.push(q);
  }
  return picked;
}
