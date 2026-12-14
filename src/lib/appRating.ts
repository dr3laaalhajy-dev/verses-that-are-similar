/**
 * App rating and feedback submission on the client.
 * Server: api/settings.ts?target=app-rating (always with the player's session token,
 * which the /api fetch wrapper attaches automatically).
 */

export const APP_RATING_NOTE_MAX = 500;
export const APP_RATING_SENT_MESSAGE = 'وصل تقييمك وملاحظاتك للإدارة، شكراً لمشاركتك';
export const APP_RATING_NETWORK_ERROR = 'تعذر الاتصال بالخادم. حاول مرة أخرى.';

export interface AppRatingResult {
  ok: boolean;
  message: string;
}

export function cleanAppRatingNote(note: string): string {
  return String(note ?? '')
    .replace(/\r\n/g, '\n')
    .trim()
    .slice(0, APP_RATING_NOTE_MAX);
}

export async function submitAppRating(
  rating: number,
  note: string,
  fetchImpl: typeof fetch = fetch
): Promise<AppRatingResult> {
  const stars = Math.round(Number(rating));
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
    return { ok: false, message: 'يرجى اختيار تقييم من 1 إلى 5 نجوم' };
  }

  try {
    const res = await fetchImpl('/api/settings?target=app-rating', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        rating: stars,
        note: cleanAppRatingNote(note),
      }),
    });
    const data = await res.json().catch(() => ({}));
    const message =
      typeof data?.message === 'string'
        ? data.message
        : typeof data?.error === 'string'
          ? data.error
          : '';
    if (!res.ok) {
      if (res.status === 401 && !message) {
        return { ok: false, message: 'انتهت جلسة الدخول، يرجى إعادة تسجيل الدخول ثم المحاولة' };
      }
      return { ok: false, message: message || APP_RATING_NETWORK_ERROR };
    }
    return { ok: true, message: message || APP_RATING_SENT_MESSAGE };
  } catch {
    return { ok: false, message: APP_RATING_NETWORK_ERROR };
  }
}
