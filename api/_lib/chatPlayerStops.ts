/**
 * What of the chat is stopped for one player, for the page of the player in the dashboard. Part of /api/admin?action=reports, for who handles
 * the reports. The stops themselves are those of the reports: chatImageAdmin.ts (images and voice) and chatAgeAdmin.ts (the whole chat).
 *   GET view=player-stops&playerId=
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { ageState, forgetAge } from './chatAge.js';
import { ageLock, type AgeLock } from './chatAgeAdmin.js';
import { imageStops, type ImageStop } from './chatImageEvidence.js';
import { positive } from './support.js';

/** images: of the images and the voice together. chat: of everything, by an admin or by the player's own "no". */
export interface PlayerStops { images: ImageStop | null; chat: AgeLock | null }

export async function handlePlayerStops(req: VercelRequest, res: VercelResponse) {
  const id = positive(req.query.playerId);
  if (!id || id >= 2 ** 31) return res.status(400).json({ message: 'طلب غير صالح' });
  res.setHeader('Cache-Control', 'no-store');
  try {
    forgetAge(id);
    const [stops, age] = await Promise.all([imageStops([id]), ageState(id)]);
    const state: PlayerStops = { images: stops.get(id) ?? null, chat: ageLock(age) ?? null };
    return res.status(200).json(state);
  } catch (e: any) {
    console.error(`[admin/reports] the stops of a player were not read (${String(e?.message).slice(0, 20)})`);
    return res.status(503).json({ message: 'تعذر تحميل حالة الشات، حاول مرة أخرى' });
  }
}
