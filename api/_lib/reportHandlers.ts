/**
 * Who answered a report and who reviewed it, for the founder alone, like the activity log. Used by the three lists of reports.
 * Nobody else gets these fields: not the other admins, and never the player ("بلاغاتي" is playerSafety.ts, and the notification says "الإدارة").
 * Only what is saved with the report. Without it, or when that admin's account was deleted, no name is sent: nothing is guessed.
 */
import { supabaseAdmin } from './supabaseAdmin.js';
import { formatActorPhrase, type AdminActorLike } from './adminActivity.js';

export interface ReportHandlers { repliedBy?: string; /** Left out when it is the one who answered. */ reviewedBy?: string }

const none = (): ReportHandlers => ({});

export async function reportHandlers(viewer: { role?: string | null }, rows: any[]): Promise<(row: any) => ReportHandlers> {
  if (viewer.role !== 'FOUNDER') return none;
  const ids = [...new Set(rows.flatMap((r) => [r.replied_by, r.reviewed_by]).map(Number).filter((id) => id > 0))];
  if (!ids.length) return none;
  try {
    const { data, error } = await supabaseAdmin.from('admins').select('id, name, username, role').in('id', ids);
    if (error) throw error;
    const admins = new Map<number, string>((data || []).map((a: any) => [Number(a.id), formatActorPhrase(a)]));
    return (row) => {
      const repliedBy = admins.get(Number(row.replied_by));
      const reviewedBy = Number(row.replied_by) === Number(row.reviewed_by) ? undefined : admins.get(Number(row.reviewed_by));
      return { ...(repliedBy ? { repliedBy } : {}), ...(reviewedBy ? { reviewedBy } : {}) };
    };
  } catch {
    // The reports are read without the names too
    console.error('[reports] the names of the admins were not read');
    return none;
  }
}

/** The same fields right after this admin closed a report. */
export const handledNow = (admin: AdminActorLike, replied: boolean): ReportHandlers =>
  (admin.role === 'FOUNDER' ? { [replied ? 'repliedBy' : 'reviewedBy']: formatActorPhrase(admin) } : {});
