/**
 * Player app rating & feedback submission (SQL: supabase/hotfix/14-app-ratings.sql).
 * Served by api/settings.ts?target=app-rating (no new top-level function):
 *   POST { rating: 1..5, note?: string }
 * Always authenticated via the player's session token (requirePlayer): the acting player is
 * the session's player, never a body field. Re-rating replaces the player's previous row.
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { handleCors } from './cors.js';
import { supabaseAdmin } from './supabaseAdmin.js';
import { requirePlayer } from './playerSession.js';

export const APP_RATING_NOTE_MAX = 500;

export const APP_RATING_MSG = {
  badRating: 'يرجى اختيار تقييم من 1 إلى 5 نجوم',
  noteTooLong: `الملاحظة يجب ألا تزيد على ${APP_RATING_NOTE_MAX} حرفاً`,
  saved: 'وصل تقييمك وملاحظاتك للإدارة، شكراً لمشاركتك',
  failed: 'تعذر إرسال التقييم حالياً، حاول مرة أخرى',
} as const;

export function parseRatingStars(value: unknown): number | null {
  const n = typeof value === 'number' ? value : typeof value === 'string' && /^[1-5]$/.test(value.trim()) ? Number(value) : NaN;
  return Number.isInteger(n) && n >= 1 && n <= 5 ? n : null;
}

export function cleanRatingNote(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.replace(/\r\n/g, '\n').trim();
  return trimmed ? trimmed : null;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (handleCors(req, res)) return;

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const session = await requirePlayer(req, res);
  if (!session) return;

  const rawBody =
    typeof req.body === 'string'
      ? (() => {
          try {
            return JSON.parse(req.body);
          } catch {
            return {};
          }
        })()
      : req.body;

  const rating = parseRatingStars(rawBody?.rating);
  if (!rating) {
    return res.status(400).json({ error: APP_RATING_MSG.badRating });
  }

  const note = cleanRatingNote(rawBody?.note);
  if (note && note.length > APP_RATING_NOTE_MAX) {
    return res.status(400).json({ error: APP_RATING_MSG.noteTooLong });
  }

  try {
    const nowIso = new Date().toISOString();
    const rowPayload = {
      player_id: session.playerId,
      rating,
      note,
      status: 'new',
      updated_at: nowIso,
      reviewed_at: null,
      reviewed_by: null,
    };
    let { error } = await supabaseAdmin
      .from('app_ratings')
      .upsert(rowPayload, { onConflict: 'player_id' });

    // Fallback if the table exists without the unique constraint on player_id (42P10).
    if (error && String(error.code || '') === '42P10') {
      const { data: existing, error: selErr } = await supabaseAdmin
        .from('app_ratings')
        .select('id')
        .eq('player_id', session.playerId)
        .limit(1)
        .maybeSingle();
      if (!selErr) {
        if (existing?.id) {
          ({ error } = await supabaseAdmin
            .from('app_ratings')
            .update({
              rating,
              note,
              status: 'new',
              updated_at: nowIso,
              reviewed_at: null,
              reviewed_by: null,
            })
            .eq('id', existing.id));
        } else {
          ({ error } = await supabaseAdmin.from('app_ratings').insert(rowPayload));
        }
      }
    }

    if (error) {
      const code = String(error.code || 'unknown');
      if (code === 'PGRST205' || code === '42P01') {
        console.error(`[appRating] save failed (code ${code}): public.app_ratings missing (run supabase/hotfix/14-app-ratings.sql)`);
      } else {
        console.error(`[appRating] save failed (code ${code})`);
      }
      return res.status(500).json({ error: APP_RATING_MSG.failed });
    }

    return res.status(200).json({
      success: true,
      message: APP_RATING_MSG.saved,
      rating,
      note,
    });
  } catch {
    console.error('[appRating] save failed (exception)');
    return res.status(500).json({ error: APP_RATING_MSG.failed });
  }
}
