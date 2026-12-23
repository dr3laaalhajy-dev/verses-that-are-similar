import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';

/** A private bucket of Supabase Storage. Its terms do not let the recording lie open in the repository. */
export const SOUND_BUCKET = 'game-sounds';
export const SOUND_FILE = 'stone_steps.wav';

/** GET /api/settings?target=sound: the footsteps on stone of the 3D scenes. Kept by the CDN for a month. */
export default async function gameSoundHandler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') return res.status(405).json({ message: 'Method Not Allowed' });
  const { data, error } = await supabaseAdmin.storage.from(SOUND_BUCKET).download(SOUND_FILE);
  if (error || !data) {
    // Not uploaded yet: the scene goes on without this sound.
    res.setHeader('Cache-Control', 'no-store');
    return res.status(404).json({ message: 'Sound not found' });
  }
  res.setHeader('Content-Type', 'audio/wav');
  res.setHeader('Cache-Control', 'public, max-age=604800, s-maxage=2592000');
  res.statusCode = 200;
  res.end(Buffer.from(await data.arrayBuffer()));
}
