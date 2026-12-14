import { supabaseAdmin } from './supabaseAdmin.js';

const FALLBACK_TOKENS_ROW_ID = 7;
const MAX_FALLBACK_ENTRIES = 1000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface PlayerTokenBinding {
  playerId: number;
  token: string;
  platform: string;
  updatedAt: string;
}

export function isUuidString(value: unknown): boolean {
  return typeof value === 'string' && UUID_RE.test(value.trim());
}

function isMissingRelationOrColErr(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    code === '42703' ||
    code === 'PGRST204' ||
    msg.includes('player_device_tokens') ||
    msg.includes('does not exist') ||
    msg.includes('schema cache') ||
    msg.includes('column')
  );
}

async function readFallbackBindings(db: any = supabaseAdmin): Promise<PlayerTokenBinding[]> {
  try {
    const { data, error } = await db
      .from('system_settings')
      .select('*')
      .eq('id', FALLBACK_TOKENS_ROW_ID)
      .maybeSingle();
    if (error || !data) return [];
    const list =
      data?.version_control?.playerDeviceTokens ??
      data?.versionControl?.playerDeviceTokens;
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

async function writeFallbackBindings(entries: PlayerTokenBinding[], db: any = supabaseAdmin): Promise<void> {
  const trimmed = entries.slice(0, MAX_FALLBACK_ENTRIES);
  const payload = { playerDeviceTokens: trimmed };
  const nowIso = new Date().toISOString();

  let { error } = await db.from('system_settings').upsert(
    {
      id: FALLBACK_TOKENS_ROW_ID,
      version_control: payload,
      versionControl: payload,
      updated_at: nowIso,
    },
    { onConflict: 'id' }
  );

  if (error && isMissingRelationOrColErr(error)) {
    ({ error } = await db.from('system_settings').upsert(
      {
        id: FALLBACK_TOKENS_ROW_ID,
        version_control: payload,
        updated_at: nowIso,
      },
      { onConflict: 'id' }
    ));
  }

  if (error) {
    console.warn(`[playerDeviceTokens] fallback write warn (${String(error.code || 'err')})`);
  }
}

function isUuidFkOrSyntaxErr(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return code === '22P02' || code === '23503' || msg.includes('uuid') || msg.includes('foreign key');
}

export async function bindPlayerDeviceToken(
  params: {
    playerId: number | string;
    token: string;
    platform?: string;
    rawUserId?: string | null;
  },
  db: any = supabaseAdmin
): Promise<void> {
  const cleanToken = String(params.token || '').trim();
  if (!cleanToken) return;

  const numericId = Number(params.playerId);
  const cleanPlatform = String(params.platform || 'web').trim().slice(0, 32) || 'web';
  const rawUser = params.rawUserId && String(params.rawUserId).trim()
    ? String(params.rawUserId).trim()
    : (Number.isSafeInteger(numericId) && numericId > 0 ? String(numericId) : '');
  const nowIso = new Date().toISOString();

  // 1. Keep device_tokens updated for global broadcasts & legacy text environments;
  // if production Postgres rejects non-UUID user_id with 22P02/23503, retry with user_id = null.
  const upsertDeviceRow = async (userColValue: string | null) => {
    let { error } = await db.from('device_tokens').upsert(
      {
        user_id: userColValue,
        token: cleanToken,
        fcm_token: cleanToken,
        platform: cleanPlatform,
      },
      { onConflict: 'token' }
    );
    if (error && isMissingRelationOrColErr(error)) {
      ({ error } = await db.from('device_tokens').upsert(
        {
          user_id: userColValue,
          fcm_token: cleanToken,
          platform: cleanPlatform,
        },
        { onConflict: 'fcm_token' }
      ));
    }
    return error;
  };

  try {
    const firstUserVal = rawUser && rawUser !== 'guest_user' ? rawUser : null;
    if (firstUserVal) {
      await db.from('device_tokens').delete().eq('user_id', firstUserVal).neq('token', cleanToken);
      await db.from('device_tokens').delete().eq('user_id', firstUserVal).neq('fcm_token', cleanToken);
    }
    const firstErr = await upsertDeviceRow(firstUserVal);
    if (firstErr && firstUserVal !== null && isUuidFkOrSyntaxErr(firstErr)) {
      await upsertDeviceRow(null);
    }
  } catch {
    try {
      await upsertDeviceRow(null);
    } catch {
      // Non-fatal
    }
  }

  // 2. Bind player_id <-> token in player_device_tokens (or fallback row id = 7) for targeted pushes
  if (!Number.isSafeInteger(numericId) || numericId <= 0) return;

  try {
    await db
      .from('player_device_tokens')
      .delete()
      .eq('player_id', numericId)
      .eq('platform', cleanPlatform)
      .neq('token', cleanToken);

    const { error } = await db
      .from('player_device_tokens')
      .upsert(
        {
          player_id: numericId,
          token: cleanToken,
          platform: cleanPlatform,
          updated_at: nowIso,
        },
        { onConflict: 'token' }
      );

    if (!error) return;
    if (!isMissingRelationOrColErr(error)) {
      console.warn(`[playerDeviceTokens] upsert warning (${String(error.code || 'err')})`);
      return;
    }
  } catch {
    // Fall back below
  }

  // Fallback in system_settings (id = 7) when SQL 20 hasn't been applied yet
  const existing = await readFallbackBindings(db);
  const next = existing.filter(
    (entry) =>
      entry.token !== cleanToken &&
      !(Number(entry.playerId) === numericId && entry.platform === cleanPlatform)
  );
  next.unshift({
    playerId: numericId,
    token: cleanToken,
    platform: cleanPlatform,
    updatedAt: nowIso,
  });
  await writeFallbackBindings(next, db);
}

/**
 * Unregisters one or more FCM tokens across all token stores.
 */
export async function unbindPlayerDeviceTokens(tokens: ReadonlyArray<string>, db: any = supabaseAdmin): Promise<void> {
  const cleanList = [...new Set(tokens.map((t) => String(t || '').trim()).filter(Boolean))];
  if (cleanList.length === 0) return;

  try {
    await db.from('device_tokens').delete().in('token', cleanList);
  } catch {}
  try {
    await db.from('device_tokens').delete().in('fcm_token', cleanList);
  } catch {}

  try {
    const { error } = await db.from('player_device_tokens').delete().in('token', cleanList);
    if (!error) return;
  } catch {}

  const existing = await readFallbackBindings(db);
  if (existing.length > 0) {
    const drop = new Set(cleanList);
    const filtered = existing.filter((e) => !drop.has(e.token));
    if (filtered.length !== existing.length) {
      await writeFallbackBindings(filtered, db);
    }
  }
}

/**
 * Fetches deduplicated FCM tokens for specific targeted receiver IDs (numeric player IDs and/or UUIDs).
 */
export async function getTargetPlayerDeviceTokens(
  receiverIds: ReadonlyArray<string | number>,
  db: any = supabaseAdmin
): Promise<string[]> {
  const cleanIds = [...new Set(receiverIds.map((id) => String(id ?? '').trim()).filter(Boolean))];
  if (cleanIds.length === 0) return [];

  const numericIds = cleanIds
    .filter((id) => /^\d+$/.test(id))
    .map((id) => Number(id))
    .filter((n) => Number.isSafeInteger(n) && n > 0);
  const uuidIds = cleanIds.filter((id) => isUuidString(id));

  const tokenSet = new Set<string>();

  // 1. Lookup numeric player IDs from player_device_tokens (or fallback store)
  if (numericIds.length > 0) {
    let usedFallback = false;
    try {
      const { data, error } = await db
        .from('player_device_tokens')
        .select('player_id, token, updated_at')
        .in('player_id', numericIds)
        .order('updated_at', { ascending: false });

      if (!error && Array.isArray(data)) {
        for (const row of data) {
          const tok = String(row.token || '').trim();
          if (tok.length >= 20) tokenSet.add(tok);
        }
      } else if (isMissingRelationOrColErr(error)) {
        usedFallback = true;
      }
    } catch {
      usedFallback = true;
    }

    if (usedFallback) {
      const targetSet = new Set(numericIds);
      const fallback = await readFallbackBindings(db);
      for (const entry of fallback) {
        if (targetSet.has(Number(entry.playerId)) && String(entry.token || '').trim().length >= 20) {
          tokenSet.add(String(entry.token).trim());
        }
      }
    }
  }

  // 2. Lookup UUID IDs (only valid UUIDs!) safely from legacy device_tokens.user_id
  if (uuidIds.length > 0) {
    try {
      const { data, error } = await db
        .from('device_tokens')
        .select('token, fcm_token')
        .in('user_id', uuidIds)
        .order('created_at', { ascending: false });
      if (!error && Array.isArray(data)) {
        for (const row of data) {
          const tok = String(row.token || row.fcm_token || '').trim();
          if (tok.length >= 20) tokenSet.add(tok);
        }
      }
    } catch {
      // Non-fatal
    }
  }

  return Array.from(tokenSet);
}
