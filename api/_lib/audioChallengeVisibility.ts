import { supabaseAdmin } from './supabaseAdmin.js';

/**
 * Global visibility flag of the audio challenge (`system_settings.hideAudioChallenge`, row id = 1),
 * switched by the founder in the admin dashboard. Visible unless the row says otherwise, and
 * visible when the read fails.
 */
export const AUDIO_HIDDEN = {
  message: 'هذا التحدي غير متاح حالياً',
  error: 'هذا التحدي غير متاح حالياً',
  code: 'AUDIO_CHALLENGE_HIDDEN',
} as const;

export async function readHideAudioChallenge(db: any = supabaseAdmin): Promise<boolean> {
  try {
    const { data } = await db.from('system_settings').select('*').eq('id', 1).maybeSingle();
    return Boolean(data?.hideAudioChallenge ?? data?.hide_audio_challenge);
  } catch {
    return false;
  }
}

/** STANDARD is the stored name of an audio question or mode (old rows: AUDIO). */
export function isAudioType(type: unknown): boolean {
  const t = String(type ?? '').toUpperCase();
  return t === 'STANDARD' || t === 'AUDIO';
}

/**
 * True when a room is, or includes, audio. The questions' own types decide when they are all known;
 * otherwise the room's mode does (a room created with no mode is stored as STANDARD).
 */
export function includesAudio(gameMode: unknown, gameModes: unknown, questions: unknown): boolean {
  const list = Array.isArray(questions) ? questions : [];
  if (list.length > 0 && list.every((q: any) => q && typeof q === 'object' && q.type)) {
    return list.some((q: any) => isAudioType(q.type));
  }
  return isAudioType(gameMode) ||
    (Array.isArray(gameModes) && gameModes.some(isAudioType)) ||
    list.some((q: any) => q && typeof q === 'object' && isAudioType(q.type));
}
