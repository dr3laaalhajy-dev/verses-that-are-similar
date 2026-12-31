import { supabaseAdmin } from './supabaseAdmin.js';

const ACTIVITY_FALLBACK_ROW_ID = 4;
const MAX_FALLBACK_ENTRIES = 250;
export const ACTIVITY_FETCH_LIMIT = 200;

export interface AdminActorLike {
  id?: number | null;
  player_id?: number | null;
  name?: string | null;
  username?: string | null;
  role?: string | null;
}

export interface ActivityDiffItem {
  field: string;
  label: string;
  from: string;
  to: string;
}

export interface AdminActivityEntry {
  id: number | string;
  actorAdminId: number | null;
  actorPlayerId: number | null;
  actorName: string;
  actorUsername: string;
  actorRole: string;
  action: string;
  summary: string;
  targetType: string | null;
  targetId: string | null;
  targetName: string | null;
  details: {
    changes?: ActivityDiffItem[];
    [key: string]: unknown;
  } | null;
  createdAt: string;
}

export function actorRoleArabic(role: unknown): string {
  if (role === 'FOUNDER') return 'المؤسس';
  if (role === 'CO_FOUNDER') return 'المساعد المؤسس';
  return 'المشرف';
}

export function actorDisplayName(actor: AdminActorLike | null | undefined): string {
  const name = String(actor?.name || '').trim();
  const uname = String(actor?.username || '').trim().replace(/^@+/, '');
  if (name) return name;
  if (uname && !/^player-\d+$/i.test(uname)) return `@${uname}`;
  return actor?.id != null ? `#${actor.id}` : 'غير معروف';
}

export function formatActorPhrase(actor: AdminActorLike | null | undefined): string {
  const roleLabel = actorRoleArabic(actor?.role);
  const name = actorDisplayName(actor);
  return `${roleLabel} ${name}`.trim();
}

export function challengeTypeArabic(type: unknown): string {
  if (type === 'COMPLETION') return 'تكملة الآية';
  if (type === 'SURAH') return 'اسم السورة';
  if (type === 'QUIZ') return 'الأسئلة الإسلامية';
  if (type === 'VIDEO') return 'المكتبة المرئية';
  return 'المتشابهات القرآنية';
}

export function isMissingActivityTable(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '');
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('admin_activity_logs') ||
    msg.includes('does not exist') ||
    msg.includes('schema cache')
  );
}

function isColumnErr(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '');
  return code === '42703' || code === 'PGRST204' || msg.includes('column') || msg.includes('schema cache');
}

export async function readFallbackLogs(db: any = supabaseAdmin): Promise<AdminActivityEntry[]> {
  try {
    const { data, error } = await db
      .from('system_settings')
      .select('*')
      .eq('id', ACTIVITY_FALLBACK_ROW_ID)
      .maybeSingle();
    if (error || !data) return [];
    const list =
      data?.version_control?.activityLogs ??
      data?.versionControl?.activityLogs;
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

async function writeFallbackLogs(entries: AdminActivityEntry[], db: any = supabaseAdmin): Promise<void> {
  const trimmed = entries.slice(0, MAX_FALLBACK_ENTRIES);
  const payload = { activityLogs: trimmed };
  const nowIso = new Date().toISOString();

  let { error } = await db.from('system_settings').upsert(
    {
      id: ACTIVITY_FALLBACK_ROW_ID,
      version_control: payload,
      versionControl: payload,
      updated_at: nowIso,
    },
    { onConflict: 'id' }
  );

  if (error && isColumnErr(error)) {
    ({ error } = await db.from('system_settings').upsert(
      {
        id: ACTIVITY_FALLBACK_ROW_ID,
        version_control: payload,
        updated_at: nowIso,
      },
      { onConflict: 'id' }
    ));
  }

  if (error && isColumnErr(error)) {
    ({ error } = await db.from('system_settings').upsert(
      {
        id: ACTIVITY_FALLBACK_ROW_ID,
        versionControl: payload,
        updatedAt: nowIso,
      },
      { onConflict: 'id' }
    ));
  }
}

export const ACTIVITY_COLUMNS = 'id, actor_admin_id, actor_player_id, actor_name, actor_username, actor_role, action, summary, target_type, target_id, target_name, details, created_at';

export function normalizeActivityRow(r: any): AdminActivityEntry {
  return {
    id: r.id ?? `${r.created_at}-${r.action}`,
    actorAdminId: r.actor_admin_id != null ? Number(r.actor_admin_id) : null,
    actorPlayerId: r.actor_player_id != null ? Number(r.actor_player_id) : null,
    actorName: String(r.actor_name || ''),
    actorUsername: String(r.actor_username || ''),
    actorRole: String(r.actor_role || 'ADMIN'),
    action: String(r.action || ''),
    summary: String(r.summary || ''),
    targetType: r.target_type ?? null,
    targetId: r.target_id != null ? String(r.target_id) : null,
    targetName: r.target_name ?? null,
    details: r.details && typeof r.details === 'object' ? r.details : null,
    createdAt: String(r.created_at || new Date().toISOString()),
  };
}

/**
 * Records an administrative action into `admin_activity_logs` (or `system_settings` fallback).
 * Never throws so the caller's main operation is unaffected.
 */
export async function logAdminActivity(
  db: any,
  input: {
    actor: AdminActorLike | null | undefined;
    action: string;
    summary: string;
    targetType?: string | null;
    targetId?: string | number | null;
    targetName?: string | null;
    details?: Record<string, unknown> | null;
  }
): Promise<void> {
  if (!db) return;
  const nowIso = new Date().toISOString();
  const actorName = actorDisplayName(input.actor);
  const rawUsername = String(input.actor?.username || '').trim().replace(/^@+/, '');
  const actorUsername = /^player-\d+$/i.test(rawUsername) ? '' : rawUsername;
  const actorRole = String(input.actor?.role || 'ADMIN');

  const dbRow = {
    actor_admin_id: input.actor?.id != null ? Number(input.actor.id) : null,
    actor_player_id: input.actor?.player_id != null ? Number(input.actor.player_id) : null,
    actor_name: actorName,
    actor_username: actorUsername,
    actor_role: actorRole,
    action: String(input.action || '').trim(),
    summary: String(input.summary || '').trim(),
    target_type: input.targetType ?? null,
    target_id: input.targetId != null ? String(input.targetId) : null,
    target_name: input.targetName ?? null,
    details: input.details ?? null,
    created_at: nowIso,
  };

  try {
    const { error } = await db.from('admin_activity_logs').insert(dbRow);
    if (!error) return;
    if (!isMissingActivityTable(error)) {
      console.error('[adminActivity] insert error:', error?.message || error?.code);
      return;
    }
  } catch {
    // Fallback below
  }

  try {
    const current = await readFallbackLogs(db);
    const entry = normalizeActivityRow({
      id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      ...dbRow,
    });
    await writeFallbackLogs([entry, ...current], db);
  } catch {
    // Silently ignore fallback errors
  }
}

/**
 * The newest activity logs, with optional actor role and search filter over those that were read.
 * actorAdminId and action are applied by the database: the newest of that admin, however much the others did since.
 * The panel reads page by page: adminActivityPage.ts.
 */
export async function fetchAdminActivityLogs(
  db: any = supabaseAdmin,
  options: { limit?: number; actorRole?: string; search?: string; actorAdminId?: number; action?: string } = {}
): Promise<AdminActivityEntry[]> {
  const limit = Math.max(1, Math.min(ACTIVITY_FETCH_LIMIT, Number(options.limit) || ACTIVITY_FETCH_LIMIT));
  let entries: AdminActivityEntry[] = [];

  try {
    let query = db.from('admin_activity_logs').select(ACTIVITY_COLUMNS);
    if (options.actorAdminId !== undefined) query = query.eq('actor_admin_id', options.actorAdminId);
    if (options.action) query = query.eq('action', options.action);
    const { data, error } = await query
      .order('created_at', { ascending: false })
      .limit(limit);

    if (!error && Array.isArray(data)) {
      entries = data.map(normalizeActivityRow);
    } else if (isMissingActivityTable(error)) {
      entries = await readFallbackLogs(db);
    }
  } catch {
    entries = await readFallbackLogs(db);
  }

  // Also merge any fallback logs if table only exists partially or during migration transition
  const roleFilter = String(options.actorRole || '').trim().toUpperCase();
  const q = String(options.search || '').trim().toLowerCase();

  return entries
    .filter((entry) => {
      if (roleFilter && roleFilter !== 'ALL' && entry.actorRole !== roleFilter) {
        return false;
      }
      if (q) {
        const hay = [
          entry.actorName,
          entry.actorUsername,
          actorRoleArabic(entry.actorRole),
          entry.summary,
          entry.targetName || '',
          entry.targetId || '',
          entry.action,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .slice(0, limit);
}
