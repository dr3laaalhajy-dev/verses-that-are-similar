import { supabaseAdmin } from './supabaseAdmin.js';

const FALLBACK_PREFS_ROW_ID = 8;
const MAX_FALLBACK_PREFS_ENTRIES = 1000;
const FALLBACK_TOKENS_ROW_ID = 7;
const FALLBACK_PRESENCE_ROW_ID = 9;

export type NotificationPreferenceCategory = 'adhkar' | 'occasions' | 'streak' | 'friends' | 'all';

export interface PlayerNotificationPrefs {
  playerId: number;
  notificationsEnabled: boolean;
  adhkarEnabled: boolean;
  occasionsEnabled: boolean;
  streakEnabled: boolean;
  friendsEnabled: boolean;
  updatedAt: string;
}

function isMissingTableOrColErr(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    code === '42703' ||
    code === 'PGRST204' ||
    msg.includes('player_notification_prefs') ||
    msg.includes('does not exist') ||
    msg.includes('schema cache') ||
    msg.includes('column')
  );
}

async function readFallbackPrefs(db: any = supabaseAdmin): Promise<PlayerNotificationPrefs[]> {
  try {
    const { data, error } = await db
      .from('system_settings')
      .select('*')
      .eq('id', FALLBACK_PREFS_ROW_ID)
      .maybeSingle();
    if (error || !data) return [];
    const list =
      data?.version_control?.playerNotificationPrefs ??
      data?.versionControl?.playerNotificationPrefs;
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

async function writeFallbackPrefs(entries: PlayerNotificationPrefs[], db: any = supabaseAdmin): Promise<void> {
  const payload = { playerNotificationPrefs: entries.slice(0, MAX_FALLBACK_PREFS_ENTRIES) };
  const nowIso = new Date().toISOString();

  let { error } = await db.from('system_settings').upsert(
    {
      id: FALLBACK_PREFS_ROW_ID,
      version_control: payload,
      versionControl: payload,
      updated_at: nowIso,
    },
    { onConflict: 'id' }
  );

  if (error && isMissingTableOrColErr(error)) {
    await db.from('system_settings').upsert(
      {
        id: FALLBACK_PREFS_ROW_ID,
        version_control: payload,
        updated_at: nowIso,
      },
      { onConflict: 'id' }
    );
  }
}

export async function savePlayerNotificationPrefs(
  params: {
    playerId: number;
    notificationsEnabled?: boolean;
    adhkarEnabled?: boolean;
    occasionsEnabled?: boolean;
    streakEnabled?: boolean;
    friendsEnabled?: boolean;
  },
  db: any = supabaseAdmin
): Promise<void> {
  const numericId = Number(params.playerId);
  if (!Number.isSafeInteger(numericId) || numericId <= 0) return;

  const clean: PlayerNotificationPrefs = {
    playerId: numericId,
    notificationsEnabled: params.notificationsEnabled !== false,
    adhkarEnabled: params.adhkarEnabled !== false,
    occasionsEnabled: params.occasionsEnabled !== false,
    streakEnabled: params.streakEnabled !== false,
    friendsEnabled: params.friendsEnabled !== false,
    updatedAt: new Date().toISOString(),
  };

  let useFallback = false;
  try {
    const { error } = await db
      .from('player_notification_prefs')
      .upsert(
        {
          player_id: clean.playerId,
          notifications_enabled: clean.notificationsEnabled,
          adhkar_enabled: clean.adhkarEnabled,
          occasions_enabled: clean.occasionsEnabled,
          streak_enabled: clean.streakEnabled,
          friends_enabled: clean.friendsEnabled,
          updated_at: clean.updatedAt,
        },
        { onConflict: 'player_id' }
      );
    if (!error) return;
    if (isMissingTableOrColErr(error)) useFallback = true;
  } catch {
    useFallback = true;
  }

  if (!useFallback) return;

  const existing = await readFallbackPrefs(db);
  const next = existing.filter((entry) => Number(entry.playerId) !== numericId);
  next.unshift(clean);
  await writeFallbackPrefs(next, db);
}

export async function getOptedOutPlayerIds(
  category: NotificationPreferenceCategory,
  db: any = supabaseAdmin
): Promise<Set<number>> {
  const optedOut = new Set<number>();

  let rows: Array<{
    playerId: number;
    notificationsEnabled: boolean;
    adhkarEnabled: boolean;
    occasionsEnabled: boolean;
    streakEnabled: boolean;
    friendsEnabled: boolean;
  }> = [];
  let useFallback = false;

  try {
    const { data, error } = await db
      .from('player_notification_prefs')
      .select('player_id, notifications_enabled, adhkar_enabled, occasions_enabled, streak_enabled, friends_enabled');

    if (!error && Array.isArray(data)) {
      rows = data.map((r: any) => ({
        playerId: Number(r.player_id),
        notificationsEnabled: r.notifications_enabled !== false,
        adhkarEnabled: r.adhkar_enabled !== false,
        occasionsEnabled: r.occasions_enabled !== false,
        streakEnabled: r.streak_enabled !== false,
        friendsEnabled: r.friends_enabled !== false,
      }));
    } else if (isMissingTableOrColErr(error)) {
      useFallback = true;
    }
  } catch {
    useFallback = true;
  }

  if (useFallback) {
    const fb = await readFallbackPrefs(db);
    rows = fb.map((r: any) => ({
      playerId: Number(r.playerId),
      notificationsEnabled: r.notificationsEnabled !== false,
      adhkarEnabled: r.adhkarEnabled !== false,
      occasionsEnabled: r.occasionsEnabled !== false,
      streakEnabled: r.streakEnabled !== false,
      friendsEnabled: r.friendsEnabled !== false,
    }));
  }

  for (const r of rows) {
    if (!Number.isSafeInteger(r.playerId) || r.playerId <= 0) continue;
    const isOut =
      !r.notificationsEnabled ||
      (category === 'adhkar' && !r.adhkarEnabled) ||
      (category === 'occasions' && !r.occasionsEnabled) ||
      (category === 'streak' && !r.streakEnabled) ||
      (category === 'friends' && !r.friendsEnabled);
    if (isOut) optedOut.add(r.playerId);
  }

  return optedOut;
}

/**
 * Excludes FCM tokens owned by any player who opted out of `category` (or notifications overall).
 */
export async function filterTokensByNotificationPreference(
  tokens: ReadonlyArray<string>,
  category: NotificationPreferenceCategory,
  db: any = supabaseAdmin
): Promise<string[]> {
  if (tokens.length === 0) return [];

  const optedOutPlayers = await getOptedOutPlayerIds(category, db);
  if (optedOutPlayers.size === 0) return [...tokens];

  const excludedTokens = new Set<string>();
  const optedOutList = Array.from(optedOutPlayers);
  let useFallback = false;

  try {
    const { data, error } = await db
      .from('player_device_tokens')
      .select('player_id, token')
      .in('player_id', optedOutList);
    if (!error && Array.isArray(data)) {
      for (const row of data) {
        if (row?.token) excludedTokens.add(String(row.token).trim());
      }
    } else {
      useFallback = true;
    }
  } catch {
    useFallback = true;
  }

  if (useFallback) {
    try {
      const { data } = await db
        .from('system_settings')
        .select('*')
        .eq('id', FALLBACK_TOKENS_ROW_ID)
        .maybeSingle();
      const list = data?.version_control?.playerDeviceTokens ?? data?.versionControl?.playerDeviceTokens;
      if (Array.isArray(list)) {
        for (const entry of list) {
          if (optedOutPlayers.has(Number(entry.playerId)) && entry?.token) {
            excludedTokens.add(String(entry.token).trim());
          }
        }
      }
    } catch {}
  }

  if (excludedTokens.size === 0) return [...tokens];
  return tokens.filter((t) => !excludedTokens.has(t));
}

async function readFallbackHiddenPresenceIds(db: any = supabaseAdmin): Promise<number[]> {
  try {
    const { data, error } = await db
      .from('system_settings')
      .select('*')
      .eq('id', FALLBACK_PRESENCE_ROW_ID)
      .maybeSingle();
    if (error || !data) return [];
    const list =
      data?.version_control?.hiddenPresencePlayerIds ??
      data?.versionControl?.hiddenPresencePlayerIds;
    return Array.isArray(list) ? list.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0) : [];
  } catch {
    return [];
  }
}

async function writeFallbackHiddenPresenceIds(ids: number[], db: any = supabaseAdmin): Promise<void> {
  const payload = { hiddenPresencePlayerIds: ids.slice(0, MAX_FALLBACK_PREFS_ENTRIES) };
  const nowIso = new Date().toISOString();

  const { error } = await db.from('system_settings').upsert(
    {
      id: FALLBACK_PRESENCE_ROW_ID,
      version_control: payload,
      versionControl: payload,
      updated_at: nowIso,
    },
    { onConflict: 'id' }
  );

  if (error && isMissingTableOrColErr(error)) {
    await db.from('system_settings').upsert(
      {
        id: FALLBACK_PRESENCE_ROW_ID,
        version_control: payload,
        updated_at: nowIso,
      },
      { onConflict: 'id' }
    );
  }
}

export async function savePlayerPresencePref(
  playerId: number,
  presenceEnabled: boolean,
  db: any = supabaseAdmin
): Promise<void> {
  const numericId = Number(playerId);
  if (!Number.isSafeInteger(numericId) || numericId <= 0) return;

  const cleanEnabled = presenceEnabled !== false;
  let useFallback = false;

  try {
    const { error } = await db
      .from('player_notification_prefs')
      .upsert(
        {
          player_id: numericId,
          presence_enabled: cleanEnabled,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'player_id' }
      );
    if (!error) return;
    if (isMissingTableOrColErr(error)) useFallback = true;
  } catch {
    useFallback = true;
  }

  if (!useFallback) return;

  const existing = await readFallbackHiddenPresenceIds(db);
  const filtered = existing.filter((id) => id !== numericId);
  if (!cleanEnabled) {
    filtered.unshift(numericId);
  }
  await writeFallbackHiddenPresenceIds(filtered, db);
}

/** Which of these players hide that they are online. Throws when it cannot be read: the caller then takes them as hidden. */
export async function hiddenPresenceAmong(players: number[], db: any = supabaseAdmin): Promise<Set<number>> {
  const ids = [...new Set(players)];
  if (ids.length === 0) return new Set();
  const { data, error } = await db.from('player_notification_prefs').select('player_id, presence_enabled').in('player_id', ids);
  if (!error && Array.isArray(data)) return new Set(data.filter((r: any) => r.presence_enabled === false).map((r: any) => Number(r.player_id)));
  if (!isMissingTableOrColErr(error)) throw new Error(String(error?.code || 'db'));
  const saved = new Set(await readFallbackHiddenPresenceIds(db));
  return new Set(ids.filter((id) => saved.has(id)));
}

export async function getHiddenPresencePlayerIds(db: any = supabaseAdmin): Promise<Set<number>> {
  const hidden = new Set<number>();
  let useFallback = false;

  try {
    const { data, error } = await db
      .from('player_notification_prefs')
      .select('player_id')
      .eq('presence_enabled', false);

    if (!error && Array.isArray(data)) {
      for (const row of data) {
        const id = Number(row?.player_id);
        if (Number.isSafeInteger(id) && id > 0) hidden.add(id);
      }
      return hidden;
    }
    if (isMissingTableOrColErr(error)) useFallback = true;
  } catch {
    useFallback = true;
  }

  if (useFallback) {
    const ids = await readFallbackHiddenPresenceIds(db);
    for (const id of ids) hidden.add(id);
  }

  return hidden;
}
