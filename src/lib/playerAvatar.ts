/**
 * The browser's only read of "avatarId" (09-avatar-id.sql): a small separate query, so the
 * other players reads stay as they are. If the column does not exist yet (09 not run) or the
 * read fails, the answer is null and the first letter is shown.
 */
import { supabase } from '../services/supabase';
import { isValidAvatarId } from '../../api/_lib/avatars';

export async function fetchPlayerAvatarId(playerId: unknown): Promise<string | null> {
  const id = Number(playerId);
  if (!Number.isInteger(id) || id <= 0) return null;
  try {
    const { data, error } = await supabase
      .from('players')
      .select('avatarId')
      .eq('id', id)
      .maybeSingle();
    if (error || !data) return null;
    const value = (data as any).avatarId;
    return isValidAvatarId(value) ? value : null;
  } catch {
    return null;
  }
}
