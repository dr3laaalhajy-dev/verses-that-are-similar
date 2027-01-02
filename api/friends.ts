import type { VercelRequest, VercelResponse } from '@vercel/node';
import { handleCors } from './_lib/cors.js';
import { getOrGenerateUniquePlayerId } from './_lib/uniquePlayerId.js';
import { supabaseAdmin } from './_lib/supabaseAdmin.js';
import { isUsableLookupValue, escapeLikePattern, searchContains } from './_lib/playerSecurity.js';
import { FORBIDDEN_BODY, enforcePlayerActor, getActingPlayer, identifierMatchesPlayer, isEmptyClaim, rejectUnlistedAction, type ActorSpec } from './_lib/playerAuth.js';
import { extractBearerToken, requirePlayer } from './_lib/playerSession.js';
import { badgeStreak, selectWithStreakColumns, withShownStreak } from './_lib/playerStreak.js';
import { attachAvatarIds } from './_lib/playerAvatar.js';
import { isValidAvatarId } from './_lib/avatars.js';
import { cleanBatch, cleanLearning, isEmptyLearning } from './_lib/learningRules.js';
import { streakDayOf } from './_lib/streakDay.js';
import { decideKhatmaPages, khatmaSummary, utcDay, type KhatmaRow } from './_lib/khatma.js';
import { SAFETY_ACTIONS, handleSafetyAction, isBlockedBetween, MSG as SAFETY_MSG } from './_lib/playerSafety.js';
import { QUESTION_REPORT_ACTIONS, handleQuestionReport } from './_lib/questionReports.js';
import { CHAT_ACTIONS, handleChatAction } from './_lib/chat.js';
import { CHAT_AGE_ACTIONS } from './_lib/chatAge.js';
import { handleChatAgeAction } from './_lib/chatAgeAnswer.js';
import { CHAT_VOICE_ACTIONS, handleChatVoiceAction, voiceBeside } from './_lib/chatVoice.js';
import { CHAT_IMAGE_ACTIONS, handleChatImageAction, imagesBeside } from './_lib/chatImages.js';
import { forwardToGroup } from './_lib/groupMessageActions.js';
import { GROUP_ACTIONS, groupsBeside, handleGroupAction } from './_lib/groups.js';
import { ROOM_CARD_ACTIONS, handleRoomCardAction } from './_lib/roomCards.js';
import { SUGGESTION_ACTIONS, handleFriendSuggestions } from './_lib/friendSuggestions.js';
import { SUPPORT_ACTIONS, handleSupportAction } from './_lib/support.js';
import { getPendingDeletion, getPendingDeletionPlayerIds } from './_lib/scheduledDeletion.js';
import {
  notifyFriendRequestAccepted,
  notifyFriendRequestReceived,
} from './_lib/friendNotifications.js';
import { PRIVACY_ACTIONS, handlePrivacyAction } from './_lib/chatPrivacy.js';
import { readPrivacyOn } from './_lib/chatSwitches.js';
import { hiddenPresenceAmong } from './_lib/notificationPrefs.js';

// Actions that act on behalf of a player (playerTokenMode `enforce`): the acting player comes from
// the token and these fields (naming the actor, never the other player) must match it.
export const ACTOR_SPECS: Record<string, ActorSpec> = {
  'send-request': { fields: { requesterId: 'id' } },
  'respond-request': { fields: { viewerId: 'id' } },
  'remove-friend': { fields: { viewerId: 'id' } },
  list: { fields: { viewerId: 'id' } },
  // Khatma progress is always the token's player (playerId is replaced by the token's id).
  'khatma-progress': { fields: { playerId: 'id' } },
  'learning-progress': { fields: { playerId: 'id' } },
};

// Actions that need no player token. Anything not here and not in ACTOR_SPECS is refused when
// playerTokenMode is `enforce` (default deny).
export const PUBLIC_ACTIONS: ReadonlySet<string> = new Set(['search', 'profile']);

/**
 * Friendship changes and the field that names the acting player. Whatever playerTokenMode says, that
 * player is the token's: an id in the body is only a claim, and could accept a friendship for another.
 */
const FRIENDSHIP_CHANGES: Record<string, string> = {
  'send-request': 'requesterId',
  'respond-request': 'viewerId',
  'remove-friend': 'viewerId',
};
const FRIENDS_AUTH_MESSAGE = 'سجّل الدخول من جديد أو حدّث التطبيق لإدارة أصدقائك';

// Surah metadata lookup helper for Quran page (1-604)
const SURAH_PAGES: Array<{ number: number; name: string; startPage: number; endPage: number }> = [
  { number: 1, name: "الفاتحة", startPage: 1, endPage: 1 },
  { number: 2, name: "البقرة", startPage: 2, endPage: 49 },
  { number: 3, name: "آل عمران", startPage: 50, endPage: 76 },
  { number: 4, name: "النساء", startPage: 77, endPage: 106 },
  { number: 5, name: "المائدة", startPage: 106, endPage: 127 },
  { number: 6, name: "الأنعام", startPage: 128, endPage: 150 },
  { number: 7, name: "الأعراف", startPage: 151, endPage: 176 },
  { number: 8, name: "الأنفال", startPage: 177, endPage: 186 },
  { number: 9, name: "التوبة", startPage: 187, endPage: 207 },
  { number: 10, name: "يونس", startPage: 208, endPage: 221 },
  { number: 11, name: "هود", startPage: 221, endPage: 235 },
  { number: 12, name: "يوسف", startPage: 235, endPage: 248 },
  { number: 13, name: "الرعد", startPage: 249, endPage: 255 },
  { number: 14, name: "إبراهيم", startPage: 255, endPage: 261 },
  { number: 15, name: "الحجر", startPage: 262, endPage: 267 },
  { number: 16, name: "النحل", startPage: 267, endPage: 281 },
  { number: 17, name: "الإسراء", startPage: 282, endPage: 293 },
  { number: 18, name: "الكهف", startPage: 293, endPage: 304 },
  { number: 19, name: "مريم", startPage: 305, endPage: 312 },
  { number: 20, name: "طه", startPage: 312, endPage: 321 },
  { number: 21, name: "الأنبياء", startPage: 322, endPage: 331 },
  { number: 22, name: "الحج", startPage: 332, endPage: 341 },
  { number: 23, name: "المؤمنون", startPage: 342, endPage: 349 },
  { number: 24, name: "النور", startPage: 350, endPage: 359 },
  { number: 25, name: "الفرقان", startPage: 359, endPage: 366 },
  { number: 26, name: "الشعراء", startPage: 367, endPage: 376 },
  { number: 27, name: "النمل", startPage: 377, endPage: 385 },
  { number: 28, name: "القصص", startPage: 385, endPage: 396 },
  { number: 29, name: "العنكبوت", startPage: 396, endPage: 404 },
  { number: 30, name: "الروم", startPage: 404, endPage: 410 },
  { number: 31, name: "لقمان", startPage: 411, endPage: 414 },
  { number: 32, name: "السجدة", startPage: 415, endPage: 417 },
  { number: 33, name: "الأحزاب", startPage: 418, endPage: 427 },
  { number: 34, name: "سبأ", startPage: 428, endPage: 434 },
  { number: 35, name: "فاطر", startPage: 434, endPage: 440 },
  { number: 36, name: "يس", startPage: 440, endPage: 445 },
  { number: 37, name: "الصافات", startPage: 446, endPage: 452 },
  { number: 38, name: "ص", startPage: 453, endPage: 458 },
  { number: 39, name: "الزمر", startPage: 458, endPage: 467 },
  { number: 40, name: "غافر", startPage: 467, endPage: 476 },
  { number: 41, name: "فصلت", startPage: 477, endPage: 482 },
  { number: 42, name: "الشورى", startPage: 483, endPage: 489 },
  { number: 43, name: "الزخرف", startPage: 489, endPage: 495 },
  { number: 44, name: "الدخان", startPage: 496, endPage: 498 },
  { number: 45, name: "الجاثية", startPage: 499, endPage: 502 },
  { number: 46, name: "الأحقاف", startPage: 502, endPage: 506 },
  { number: 47, name: "محمد", startPage: 507, endPage: 510 },
  { number: 48, name: "الفتح", startPage: 511, endPage: 515 },
  { number: 49, name: "الحجرات", startPage: 515, endPage: 517 },
  { number: 50, name: "ق", startPage: 518, endPage: 520 },
  { number: 51, name: "الذاريات", startPage: 520, endPage: 523 },
  { number: 52, name: "الطور", startPage: 523, endPage: 525 },
  { number: 53, name: "النجم", startPage: 526, endPage: 528 },
  { number: 54, name: "القمر", startPage: 528, endPage: 531 },
  { number: 55, name: "الرحمن", startPage: 531, endPage: 534 },
  { number: 56, name: "الواقعة", startPage: 534, endPage: 537 },
  { number: 57, name: "الحديد", startPage: 537, endPage: 541 },
  { number: 58, name: "المجادلة", startPage: 542, endPage: 545 },
  { number: 59, name: "الحشر", startPage: 545, endPage: 548 },
  { number: 60, name: "الممتحنة", startPage: 549, endPage: 551 },
  { number: 61, name: "الصف", startPage: 551, endPage: 552 },
  { number: 62, name: "الجمعة", startPage: 553, endPage: 554 },
  { number: 63, name: "المنافقون", startPage: 554, endPage: 555 },
  { number: 64, name: "التغابن", startPage: 556, endPage: 557 },
  { number: 65, name: "الطلاق", startPage: 558, endPage: 559 },
  { number: 66, name: "التحريم", startPage: 560, endPage: 561 },
  { number: 67, name: "الملك", startPage: 562, endPage: 564 },
  { number: 68, name: "القلم", startPage: 564, endPage: 566 },
  { number: 69, name: "الحاقة", startPage: 566, endPage: 568 },
  { number: 70, name: "المعارج", startPage: 568, endPage: 570 },
  { number: 71, name: "نوح", startPage: 570, endPage: 571 },
  { number: 72, name: "الجن", startPage: 572, endPage: 573 },
  { number: 73, name: "المزمل", startPage: 574, endPage: 575 },
  { number: 74, name: "المدثر", startPage: 575, endPage: 577 },
  { number: 75, name: "القيامة", startPage: 577, endPage: 578 },
  { number: 76, name: "الإنسان", startPage: 578, endPage: 580 },
  { number: 77, name: "المرسلات", startPage: 580, endPage: 581 },
  { number: 78, name: "النبأ", startPage: 582, endPage: 583 },
  { number: 79, name: "النازعات", startPage: 583, endPage: 584 },
  { number: 80, name: "عبس", startPage: 585, endPage: 586 },
  { number: 81, name: "التكوير", startPage: 586, endPage: 586 },
  { number: 82, name: "الانفطار", startPage: 587, endPage: 587 },
  { number: 83, name: "المطففين", startPage: 587, endPage: 589 },
  { number: 84, name: "الانشقاق", startPage: 589, endPage: 590 },
  { number: 85, name: "البروج", startPage: 590, endPage: 591 },
  { number: 86, name: "الطارق", startPage: 591, endPage: 591 },
  { number: 87, name: "الأعلى", startPage: 591, endPage: 592 },
  { number: 88, name: "الغاشية", startPage: 592, endPage: 593 },
  { number: 89, name: "الفجر", startPage: 593, endPage: 594 },
  { number: 90, name: "البلد", startPage: 594, endPage: 595 },
  { number: 91, name: "الشمس", startPage: 595, endPage: 595 },
  { number: 92, name: "الليل", startPage: 595, endPage: 596 },
  { number: 93, name: "الضحى", startPage: 596, endPage: 596 },
  { number: 94, name: "الشرح", startPage: 596, endPage: 596 },
  { number: 95, name: "التين", startPage: 596, endPage: 597 },
  { number: 96, name: "العلق", startPage: 597, endPage: 597 },
  { number: 97, name: "القدر", startPage: 598, endPage: 598 },
  { number: 98, name: "البينة", startPage: 598, endPage: 599 },
  { number: 99, name: "الزلزلة", startPage: 599, endPage: 599 },
  { number: 100, name: "العاديات", startPage: 599, endPage: 600 },
  { number: 101, name: "القارعة", startPage: 600, endPage: 600 },
  { number: 102, name: "التكاثر", startPage: 600, endPage: 600 },
  { number: 103, name: "العصر", startPage: 601, endPage: 601 },
  { number: 104, name: "الهمزة", startPage: 601, endPage: 601 },
  { number: 105, name: "الفيل", startPage: 601, endPage: 601 },
  { number: 106, name: "قريش", startPage: 602, endPage: 602 },
  { number: 107, name: "الماعون", startPage: 602, endPage: 602 },
  { number: 108, name: "الكوثر", startPage: 602, endPage: 602 },
  { number: 109, name: "الكافرون", startPage: 603, endPage: 603 },
  { number: 110, name: "النصر", startPage: 603, endPage: 603 },
  { number: 111, name: "المسد", startPage: 603, endPage: 603 },
  { number: 112, name: "الإخلاص", startPage: 604, endPage: 604 },
  { number: 113, name: "الفلق", startPage: 604, endPage: 604 },
  { number: 114, name: "الناس", startPage: 604, endPage: 604 },
];

function getSurahFromPage(page: number): string {
  const p = Math.max(1, Math.min(604, page));
  const found = SURAH_PAGES.find(s => p >= s.startPage && p <= s.endPage);
  return found ? found.name : "الفاتحة";
}

async function resolvePlayer(identifier?: string | number): Promise<any | null> {
  if (!identifier) return null;
  const str = String(identifier).trim();
  if (!str || str === 'undefined' || str === 'null') return null;

  const cleanU = str.replace(/^@+/, '');
  const numId = Number(str);

  // 1. By Numeric ID
  if (Number.isInteger(numId) && numId > 0) {
    const { data } = await supabaseAdmin.from('players').select('*').eq('id', numId).maybeSingle();
    if (data) return data;
  }

  // 2. By Unique Player ID (MT-XXXX)
  if (/^MT-[A-Z0-9]{4}$/i.test(str)) {
    const { data } = await supabaseAdmin.from('players').select('*').ilike('uniquePlayerId', str).maybeSingle();
    if (data) return data;
  }

  // 3. By Username (exact, then legacy "@username") — separate .eq() lookups, no string-built .or()
  if (cleanU) {
    const { data: byUser } = await supabaseAdmin
      .from('players')
      .select('*')
      .eq('username', cleanU)
      .limit(1)
      .maybeSingle();
    if (byUser) return byUser;

    const { data: byAtUser } = await supabaseAdmin
      .from('players')
      .select('*')
      .eq('username', `@${cleanU}`)
      .limit(1)
      .maybeSingle();
    if (byAtUser) return byAtUser;
  }

  // 4. By Name (case-insensitive exact, wildcards escaped so they match literally)
  if (isUsableLookupValue(str)) {
    const { data: byName } = await supabaseAdmin
      .from('players')
      .select('*')
      .ilike('name', escapeLikePattern(str))
      .limit(1)
      .maybeSingle();
    if (byName) return byName;
  }

  return null;
}

/** Who hides being online, for the apps that work it out themselves. Not there once the server does (SQL 60 and its switch), nor when the switch was not read. Setting not read: hidden. */
async function hiddenFlagOf(players: number[]): Promise<(id: unknown) => { hideOnlineStatus?: boolean }> {
  const [byServer, hiddenPresenceIds] = await Promise.all([readPrivacyOn(), hiddenPresenceAmong(players).catch(() => new Set(players))]);
  return (id) => (byServer !== false ? {} : { hideOnlineStatus: hiddenPresenceIds.has(Number(id)) });
}

/**
 * Puts the token's player in the body's acting field. False: the refusal was sent. Without a token the
 * answer is a message only (no tokenRequired): the app does not sign the player out for it.
 */
async function actAsTokenPlayer(req: VercelRequest, res: VercelResponse, field: string): Promise<boolean> {
  if (!extractBearerToken(req)) {
    res.status(401).json({ code: 'FRIENDS_AUTH_REQUIRED', error: FRIENDS_AUTH_MESSAGE });
    return false;
  }
  const session = await requirePlayer(req, res);
  if (!session) return false;
  const claim = req.body?.[field];
  if (!isEmptyClaim(claim) && String(claim).trim() !== String(session.playerId)) {
    const me = await resolvePlayer(session.playerId);
    // A name nobody has today is this player's old one, kept on the device: not a refusal.
    const claimed = identifierMatchesPlayer(claim, me) ? me : await resolvePlayer(claim);
    if (claimed && Number(claimed.id) !== session.playerId) {
      res.status(403).json({ ...FORBIDDEN_BODY, error: FRIENDS_AUTH_MESSAGE });
      return false;
    }
  }
  req.body = { ...(req.body || {}), [field]: session.playerId };
  return true;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (handleCors(req, res)) return;

  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

  const action = (req.query.action || req.body?.action || 'list') as string;

  // Report and block (api/_lib/playerSafety.ts): always with the player's session.
  if (SAFETY_ACTIONS.has(action)) return handleSafetyAction(action, req, res);
  // Report a mistake in a question (api/_lib/questionReports.ts): same rule.
  if (QUESTION_REPORT_ACTIONS.has(action)) return handleQuestionReport(req, res);
  // Chat between friends (api/_lib/chat.ts): same rule, and hidden until its switch is on.
  // With the list of the chats go the groups, in the same request (groupsBeside in api/_lib/groups.ts), and whether the
  // images and the voice messages are shown (imagesBeside in api/_lib/chatImages.ts, voiceBeside in chatVoice.ts). A message
  // can be forwarded to a group (forwardToGroup).
  if (CHAT_ACTIONS.has(action)) return handleChatAction(action, req, res, async (me) => Object.assign({}, ...(await Promise.all([groupsBeside(me, req.query.groups === '1'), imagesBeside(me), voiceBeside(me)]))), forwardToGroup);
  // "Are you 13 or older?", yes or no, once (api/_lib/chatAge.ts): all the routes of the chat, its images, the cards and the groups refuse before it.
  if (CHAT_AGE_ACTIONS.has(action)) return handleChatAgeAction(action, req, res);
  // Its images (api/_lib/chatImages.ts): same rule, and a switch of their own besides.
  if (CHAT_IMAGE_ACTIONS.has(action)) return handleChatImageAction(action, req, res);
  // Its voice messages (api/_lib/chatVoice.ts): the same, with their own switch.
  if (CHAT_VOICE_ACTIONS.has(action)) return handleChatVoiceAction(action, req, res);
  // The challenge card, in a chat or a group (api/_lib/roomCards.ts): same rule.
  if (ROOM_CARD_ACTIONS.has(action)) return handleRoomCardAction(action, req, res);
  // The player's side of the support (api/_lib/support.ts): same rule, with a switch of its own.
  if (SUPPORT_ACTIONS.has(action)) return handleSupportAction(action, req, res);
  // The groups of the chat (api/_lib/groups.ts): same rule, with a switch of their own.
  if (GROUP_ACTIONS.has(action)) return handleGroupAction(action, req, res);

  // The three privacy settings of the chat, and the states of the friends (api/_lib/chatPrivacy.ts): same rule, with a switch of their own.
  if (PRIVACY_ACTIONS.has(action)) return handlePrivacyAction(action, req, res);

  // Friends of friends (api/_lib/friendSuggestions.ts): always the token's own player.
  if (SUGGESTION_ACTIONS.has(action)) return handleFriendSuggestions(req, res);

  if (await rejectUnlistedAction(req, action, ACTOR_SPECS, PUBLIC_ACTIONS, res)) return;

  if (Object.prototype.hasOwnProperty.call(ACTOR_SPECS, action)) {
    const gate = await enforcePlayerActor(req, res, ACTOR_SPECS[action]);
    if (!gate) return;
    const field = FRIENDSHIP_CHANGES[action];
    if (field && !gate.enforced && !(await actAsTokenPlayer(req, res, field))) return;
  }

  try {
    // ========================================================
    // 0. KHATMA (Quran reading progress)
    // ========================================================
    // POST { action: 'learning-progress', playerId, batch }: the player's own results by surah and by day. batch null only
    // returns what is saved. 503 until SQL 65 has run: the app keeps its batch and shows it from the device.
    if (action === 'learning-progress') {
      const acting = getActingPlayer(req);
      const player = acting ? acting.row : await resolvePlayer(req.body?.playerId);
      if (!player?.id) return res.status(404).json({ error: 'Player not found' });
      const today = streakDayOf();
      const batch = cleanBatch(req.body?.batch, today);
      const { data, error } = batch && !isEmptyLearning(batch)
        ? await supabaseAdmin.rpc('learning_add', { p_player: player.id, p_batch: batch.id, p_surahs: batch.surahs, p_days: batch.days, p_today: today })
        : await supabaseAdmin.from('player_learning').select('surahs, days').eq('player_id', player.id).maybeSingle();
      if (error) {
        console.error('[Learning] not saved:', error.code || error.message);
        return res.status(503).json({ error: 'تعذّر حفظ نتائجك الآن' });
      }
      return res.status(200).json({ learning: cleanLearning(Array.isArray(data) ? data[0] : data, today) });
    }

    // POST { action: 'khatma-progress', playerId, pages: number[] }: pages read since the last
    // report (an empty list just returns the player's own progress, page list included). The server checks them (1..604, not already read, reading-time budget since the last
    // accepted report, daily cap) and merges the accepted ones atomically (khatma_add_pages).
    if (action === 'khatma-progress') {
      const acting = getActingPlayer(req);
      const player = acting ? acting.row : await resolvePlayer(req.body?.playerId);
      if (!player?.id) return res.status(404).json({ error: 'Player not found' });

      const { data: row } = await supabaseAdmin
        .from('player_khatma')
        .select('*')
        .eq('player_id', player.id)
        .maybeSingle();
      const now = Date.now();
      const decision = decideKhatmaPages(row as KhatmaRow | null, req.body?.pages, now);

      let saved: KhatmaRow | null = row as KhatmaRow | null;
      if (decision.accepted.length > 0) {
        const { data, error } = await supabaseAdmin.rpc('khatma_add_pages', {
          p_player: player.id,
          p_pages: decision.accepted,
          p_day: utcDay(now),
        });
        if (error) {
          console.error('[Khatma] khatma_add_pages failed:', error.message);
          return res.status(500).json({ error: 'تعذّر حفظ تقدّم الختمة' });
        }
        saved = (Array.isArray(data) ? data[0] : data) as KhatmaRow;
      }
      return res.status(200).json({
        accepted: decision.accepted,
        deferred: decision.deferred,
        dropped: decision.dropped,
        khatma: khatmaSummary(saved),
      });
    }

    // ========================================================
    // 1. SEARCH PLAYERS
    // ========================================================
    if (action === 'search') {
      const q = String(req.query.q || req.body?.q || '').trim();
      const viewerId = req.query.viewerId || req.body?.viewerId;
      const viewer = await resolvePlayer(viewerId);

      if (!q) {
        return res.status(200).json({ results: [] });
      }

      const cleanQ = q.replace(/^@+/, '');
      const searchPlayers = async (columns: string): Promise<{ data: any[] | null; error: any }> => {
        const baseQuery = () => {
          let q0 = supabaseAdmin
            .from('players')
            .select(columns)
            .eq('isBlocked', false);
          if (viewer) q0 = q0.neq('id', viewer.id);
          return q0;
        };
        try {
          if (/^MT-[A-Z0-9]{4}$/i.test(q)) {
            const r = await baseQuery().ilike('uniquePlayerId', q).limit(15);
            return { data: r.data, error: r.error };
          }
          // Separate escaped .ilike() searches (no string-built .or()); _ ' etc. match literally
          const byUsername = await searchContains(baseQuery, ['username'], cleanQ, 15);
          const byName = await searchContains(baseQuery, ['name'], q, 15);
          const seen = new Set<number>();
          return { data: [...byUsername, ...byName].filter(p => (seen.has(p.id) ? false : (seen.add(p.id), true))).slice(0, 15), error: null };
        } catch (e: any) {
          return { data: null, error: e };
        }
      };

      // Streak columns (08 SQL) when the database has them: a broken streak shows as 0.
      const found = await selectWithStreakColumns(
        'id, name, username, uniquePlayerId, points, cups, streak, activeFrame, equippedNameColor, seerahCompleted, generalCompleted, quranCompleted',
        searchPlayers
      );
      const pendingDeletionIds = await getPendingDeletionPlayerIds(supabaseAdmin);
      const visibleFound = found.data
        ? found.data.filter(p => !pendingDeletionIds.has(Number(p.id)))
        : null;
      const players: any[] | null = visibleFound ? await attachAvatarIds(supabaseAdmin, visibleFound.map(p => withShownStreak(p))) : null;
      const error: any = found.error;
      if (error) {
        console.warn('[Friends Search] Error:', error.message);
        return res.status(200).json({ results: [] });
      }

      // Check friendship status for each result with the viewer
      const friendshipMap = new Map<number, string>();
      if (viewer && players && players.length > 0) {
        const playerIds = players.map(p => p.id);
        const { data: friendships } = await supabaseAdmin
          .from('friendships')
          .select('*')
          .or(`user_id.eq.${viewer.id},friend_id.eq.${viewer.id}`);

        if (friendships) {
          for (const f of friendships) {
            const reqId = Number(f.user_id || f.requesterId);
            const addId = Number(f.friend_id || f.addresseeId);
            if (f.status === 'ACCEPTED') {
              const otherId = reqId === viewer.id ? addId : reqId;
              if (playerIds.includes(otherId)) friendshipMap.set(otherId, 'ACCEPTED');
            } else if (f.status === 'PENDING') {
              if (reqId === viewer.id && playerIds.includes(addId)) {
                friendshipMap.set(addId, 'PENDING_SENT');
              } else if (addId === viewer.id && playerIds.includes(reqId)) {
                friendshipMap.set(reqId, 'PENDING_RECEIVED');
              }
            }
          }
        }
      }

      const hiddenFlag = await hiddenFlagOf((players || []).map((p) => Number(p.id)));
      const results = (players || []).map(p => ({
        ...p,
        ...hiddenFlag(p.id),
        status: friendshipMap.get(p.id) || 'NONE'
      }));

      return res.status(200).json({ results });
    }

    // ========================================================
    // 2. SEND FRIEND REQUEST
    // ========================================================
    if (action === 'send-request') {
      const { requesterId, targetId } = req.body || {};
      const requester = await resolvePlayer(requesterId);
      const target = await resolvePlayer(targetId);

      if (!requester || !target || (await getPendingDeletion(supabaseAdmin, target))) {
        return res.status(404).json({ error: 'لم يتم العثور على اللاعب المطلوب' });
      }

      if (requester.id === target.id) {
        return res.status(400).json({ error: 'لا يمكنك إرسال طلب صداقة لنفسك' });
      }

      // A block either way: a plain refusal that does not say there is a block.
      if (await isBlockedBetween(requester.id, target.id)) {
        return res.status(403).json({ error: SAFETY_MSG.cannotSend });
      }

      // Check existing relationship
      const { data: existingList } = await supabaseAdmin
        .from('friendships')
        .select('*')
        .or(`and(user_id.eq.${requester.id},friend_id.eq.${target.id}),and(user_id.eq.${target.id},friend_id.eq.${requester.id})`);

      const existing = existingList && existingList.length > 0 ? existingList[0] : null;

      if (existing) {
        if (existing.status === 'ACCEPTED') {
          return res.status(200).json({ success: true, message: 'أنتم أصدقاء بالفعل', status: 'ACCEPTED' });
        }
        if (existing.status === 'PENDING') {
          const reqId = Number(existing.user_id || existing.requesterId);
          const addId = Number(existing.friend_id || existing.addresseeId);
          // If the target had already sent request to me, auto-accept!
          if (reqId === target.id && addId === requester.id) {
            const { data: accepted } = await supabaseAdmin
              .from('friendships')
              .update({ status: 'ACCEPTED', updated_at: new Date().toISOString() })
              .eq('id', existing.id)
              .select()
              .single();
            await notifyFriendRequestAccepted(requester, target);
            return res.status(200).json({ success: true, message: 'تم قبول طلب الصداقة المتبادل', status: 'ACCEPTED', friendship: accepted });
          }
          return res.status(200).json({ success: true, message: 'تم إرسال الطلب مسبقاً', status: 'PENDING_SENT' });
        }

        // If DECLINED, reactivate
        const { data: updated } = await supabaseAdmin
          .from('friendships')
          .update({
            user_id: String(requester.id),
            friend_id: String(target.id),
            status: 'PENDING',
            updated_at: new Date().toISOString()
          })
          .eq('id', existing.id)
          .select()
          .single();

        await notifyFriendRequestReceived(requester, target);
        return res.status(200).json({ success: true, message: 'تم إرسال طلب الصداقة بنجاح', status: 'PENDING_SENT', friendship: updated });
      }

      const { data: created, error } = await supabaseAdmin
        .from('friendships')
        .insert({
          user_id: String(requester.id),
          friend_id: String(target.id),
          status: 'PENDING'
        })
        .select()
        .single();

      if (error) {
        console.error('[Friends] Send request error:', error.message);
        return res.status(500).json({ error: 'فشل إرسال طلب الصداقة' });
      }

      await notifyFriendRequestReceived(requester, target);

      return res.status(200).json({
        success: true,
        message: 'تم إرسال طلب الصداقة بنجاح',
        status: 'PENDING_SENT',
        friendship: created
      });
    }

    // ========================================================
    // 3. RESPOND TO FRIEND REQUEST (Accept or Decline)
    // ========================================================
    if (action === 'respond-request') {
      const { viewerId, requesterId, friendshipId, response } = req.body || {};
      const viewer = await resolvePlayer(viewerId);

      if (!viewer) {
        return res.status(401).json({ error: 'المستخدم غير موجود' });
      }

      let friendshipRecord = null;
      if (friendshipId) {
        const { data } = await supabaseAdmin.from('friendships').select('*').eq('id', friendshipId).maybeSingle();
        friendshipRecord = data;
      } else if (requesterId) {
        const otherPlayer = await resolvePlayer(requesterId);
        if (otherPlayer) {
          const { data } = await supabaseAdmin
            .from('friendships')
            .select('*')
            .eq('user_id', String(otherPlayer.id))
            .eq('friend_id', String(viewer.id))
            .eq('status', 'PENDING')
            .maybeSingle();
          friendshipRecord = data;
        }
      }

      const recAddressee = Number(friendshipRecord?.friend_id || friendshipRecord?.addresseeId);
      if (!friendshipRecord || recAddressee !== viewer.id) {
        return res.status(404).json({ error: 'طلب الصداقة غير موجود أو تم معالجته بالفعل' });
      }

      if (response === 'ACCEPT') {
        const { data: updated } = await supabaseAdmin
          .from('friendships')
          .update({ status: 'ACCEPTED', updated_at: new Date().toISOString() })
          .eq('id', friendshipRecord.id)
          .select()
          .single();
        const origRequesterId = friendshipRecord.user_id || friendshipRecord.requesterId;
        const origRequester = origRequesterId ? await resolvePlayer(origRequesterId).catch(() => null) : null;
        if (origRequester) {
          await notifyFriendRequestAccepted(viewer, origRequester);
        }
        return res.status(200).json({ success: true, message: 'تم قبول طلب الصداقة', status: 'ACCEPTED', friendship: updated });
      } else {
        await supabaseAdmin
          .from('friendships')
          .delete()
          .eq('id', friendshipRecord.id);
        return res.status(200).json({ success: true, message: 'تم رفض طلب الصداقة', status: 'DECLINED' });
      }
    }

    // ========================================================
    // 4. REMOVE FRIENDSHIP
    // ========================================================
    if (action === 'remove-friend') {
      const { viewerId, friendId } = req.body || {};
      const viewer = await resolvePlayer(viewerId);
      const friend = await resolvePlayer(friendId);

      if (!viewer) {
        return res.status(404).json({ error: 'اللاعب غير موجود' });
      }

      if (!friend) {
        const orphanId = Number(friendId);
        if (Number.isInteger(orphanId) && orphanId > 0) {
          const { data: deletedRows } = await supabaseAdmin
            .from('friendships')
            .delete()
            .or(`and(user_id.eq.${viewer.id},friend_id.eq.${orphanId}),and(user_id.eq.${orphanId},friend_id.eq.${viewer.id})`)
            .select('id');
          if (Array.isArray(deletedRows) && deletedRows.length > 0) {
            return res.status(200).json({ success: true, message: 'تمت إزالة الصداقة بنجاح' });
          }
        }
        return res.status(404).json({ error: 'اللاعب غير موجود' });
      }

      await supabaseAdmin
        .from('friendships')
        .delete()
        .or(`and(user_id.eq.${viewer.id},friend_id.eq.${friend.id}),and(user_id.eq.${friend.id},friend_id.eq.${viewer.id})`);

      return res.status(200).json({ success: true, message: 'تمت إزالة الصداقة بنجاح' });
    }

    // ========================================================
    // 5. LIST FRIENDS & PENDING REQUESTS (Fully Hydrated)
    // ========================================================
    if (action === 'list') {
      const viewerId = req.query.viewerId || req.body?.viewerId;
      const viewer = await resolvePlayer(viewerId);

      if (!viewer) {
        return res.status(200).json({ friends: [], incomingRequests: [], outgoingRequests: [] });
      }

      // Query friendships where user is either side
      const { data: friendships, error: fErr } = await supabaseAdmin
        .from('friendships')
        .select('*')
        .or(`user_id.eq.${viewer.id},friend_id.eq.${viewer.id}`)
        .order('created_at', { ascending: false });

      if (fErr) {
        console.warn('[Friends List] Supabase error:', fErr.message);
        return res.status(200).json({ friends: [], incomingRequests: [], outgoingRequests: [] });
      }

      // Collect all other player IDs to hydrate their profiles in a single query
      const otherPlayerIds = new Set<number>();
      for (const f of (friendships || [])) {
        const reqId = Number(f.user_id || f.requesterId);
        const addId = Number(f.friend_id || f.addresseeId);
        if (reqId) otherPlayerIds.add(reqId);
        if (addId) otherPlayerIds.add(addId);
      }

      const playerMap = new Map<number, any>();
      let playersFetchOk = true;
      if (otherPlayerIds.size > 0) {
        const { data: players, error: pErr } = await selectWithStreakColumns(
          'id, name, username, uniquePlayerId, points, cups, streak, activeFrame, equippedNameColor, seerahCompleted, generalCompleted, quranCompleted, createdAt',
          (columns) => supabaseAdmin
            .from('players')
            .select(columns)
            .in('id', Array.from(otherPlayerIds))
        );

        if (pErr) {
          playersFetchOk = false;
          console.warn('[Friends List] Failed to load players:', pErr.message);
        } else {
          (await attachAvatarIds(supabaseAdmin, players)).forEach((p: any) => playerMap.set(p.id, withShownStreak(p)));
        }
      }

      const friends: any[] = [];
      const incomingRequests: any[] = [];
      const outgoingRequests: any[] = [];
      const seenFriendIds = new Set<number>();
      const staleFriendshipIds: Array<string | number> = [];
      const pendingDeletionIds = await getPendingDeletionPlayerIds(supabaseAdmin);
      const hiddenFlag = await hiddenFlagOf([...playerMap.keys()].map(Number));

      for (const f of (friendships || [])) {
        const reqId = Number(f.user_id || f.requesterId);
        const addId = Number(f.friend_id || f.addresseeId);
        const requesterData = playerMap.get(reqId);
        const addresseeData = playerMap.get(addId);

        // Omit (and clean up) orphaned friendships where either player account no longer exists.
        if (!requesterData || !addresseeData || reqId === addId) {
          if (playersFetchOk && f.id != null) {
            staleFriendshipIds.push(f.id);
          }
          continue;
        }

        // Hide friendships with pending-deletion players during the 3-day window without deleting rows.
        if (pendingDeletionIds.has(reqId) || pendingDeletionIds.has(addId)) {
          continue;
        }

        if (f.status === 'ACCEPTED') {
          const friendData = reqId === viewer.id ? addresseeData : requesterData;
          if (friendData.id && !seenFriendIds.has(friendData.id) && friendData.id !== viewer.id) {
            seenFriendIds.add(friendData.id);
            friends.push({
              ...friendData,
              ...hiddenFlag(friendData.id),
              friendshipId: f.id,
              since: f.createdAt || f.created_at
            });
          }
        } else if (f.status === 'PENDING') {
          if (addId === viewer.id) {
            incomingRequests.push({
              ...requesterData,
              friendshipId: f.id,
              requestedAt: f.createdAt || f.created_at
            });
          } else if (reqId === viewer.id) {
            outgoingRequests.push({
              ...addresseeData,
              friendshipId: f.id,
              requestedAt: f.createdAt || f.created_at
            });
          }
        }
      }

      if (playersFetchOk && staleFriendshipIds.length > 0) {
        try {
          await supabaseAdmin
            .from('friendships')
            .delete()
            .in('id', staleFriendshipIds);
        } catch (cleanupErr) {
          console.warn('[Friends List] Failed to prune orphaned friendships:', cleanupErr);
        }
      }

      return res.status(200).json({
        uniquePlayerId: viewer.uniquePlayerId,
        friends,
        incomingRequests,
        outgoingRequests
      });
    }

    // ========================================================
    // 6. PUBLIC PLAYER PROFILE
    // ========================================================
    if (action === 'profile') {
      const targetId = req.query.targetId || req.body?.targetId;
      const viewerId = req.query.viewerId || req.body?.viewerId;

      const target = await resolvePlayer(targetId);
      if (!target || (await getPendingDeletion(supabaseAdmin, target))) {
        return res.status(404).json({ error: 'لم يتم العثور على اللاعب' });
      }

      const viewer = viewerId ? await resolvePlayer(viewerId) : null;

      // Check friendship status
      let friendshipStatus = 'NONE';
      let friendshipId: string | number | null = null;
      if (viewer && viewer.id !== target.id) {
        const { data: existingFriendships } = await supabaseAdmin
          .from('friendships')
          .select('*')
          .or(`and(user_id.eq.${viewer.id},friend_id.eq.${target.id}),and(user_id.eq.${target.id},friend_id.eq.${viewer.id})`)
          .limit(1);

        const friendship = existingFriendships && existingFriendships.length > 0 ? existingFriendships[0] : null;
        if (friendship) {
          friendshipId = friendship.id;
          const status = String(friendship.status || '').toUpperCase();
          if (status === 'ACCEPTED') {
            friendshipStatus = 'ACCEPTED';
          } else if (status === 'PENDING') {
            const reqId = Number(friendship.user_id || friendship.requesterId);
            friendshipStatus = reqId === viewer.id ? 'PENDING_SENT' : 'PENDING_RECEIVED';
          }
        }
      }

      // Quran Wird stats from user_wird table in Supabase
      let wirdStats = {
        hasWird: false,
        currentPage: 1,
        pagesPerDay: 4,
        currentSurah: 'الفاتحة',
        completionPercentage: 0,
        isActive: false
      };

      try {
        const uIdVariants = [
          String(target.id),
          target.uniquePlayerId,
          target.username,
          target.username ? target.username.replace(/^@+/, '') : null,
          target.name
        ].filter(Boolean);

        const { data: wirdList } = await supabaseAdmin
          .from('user_wird')
          .select('*')
          .in('user_id', uIdVariants)
          .limit(1);

        const wird = wirdList && wirdList.length > 0 ? wirdList[0] : null;
        if (wird) {
          const curPage = wird.current_page || 1;
          const percentage = Math.min(100, Math.round((curPage / 604) * 100));
          wirdStats = {
            hasWird: true,
            currentPage: curPage,
            pagesPerDay: wird.pages_per_day || 4,
            currentSurah: getSurahFromPage(curPage),
            completionPercentage: percentage,
            isActive: Boolean(wird.is_active)
          };
        }
      } catch (e) {
        console.error('[Friends Profile] Error fetching wird stats:', e);
      }

      // Calculate earned certificates strictly based on actual progress (100% completion only)
      const completedIds = Array.isArray(target.completedChallengeIds) ? target.completedChallengeIds : [];
      const earnedCertificates: any[] = [];

      let ayahCount = 0;
      let surahCount = 0;
      if (completedIds.length > 0) {
        try {
          const { data: challengesRows } = await supabaseAdmin
            .from('challenges')
            .select('id, type')
            .in('id', completedIds);

          if (challengesRows && Array.isArray(challengesRows)) {
            challengesRows.forEach((ch: any) => {
              const chType = String(ch.type || '').toUpperCase();
              if (chType === 'SURAH' || chType === 'SURAH_NAME') {
                surahCount++;
              } else if (chType === 'COMPLETION' || chType === 'STANDARD') {
                ayahCount++;
              }
            });
          }
        } catch (err) {
          console.error('[Friends Profile] Error querying challenges:', err);
        }
      }

      // Achievements and certifications are verified directly from players table
      let seerahCount = (target.seerahCompleted || target.activeFrame === 'seerah') ? 60 : 0;
      let fiqhCount = (target.generalCompleted || target.activeFrame === 'general') ? 100 : 0;

      // Strict Validation: userProgress >= targetGoal
      if (ayahCount >= 100 || (target.quranCompleted && completedIds.length >= 100)) {
        earnedCertificates.push({
          id: 'ayah_100',
          title: 'إتمام 100 سؤال في تحدي إكمال الآية',
          category: 'علوم القرآن',
          scope: 'كامل القرآن الكريم',
          score: '100%',
          icon: '📖',
          serial: `MTN-AY-${target.id}-100`
        });
      }

      if (surahCount >= 50) {
        earnedCertificates.push({
          id: 'surah_50',
          title: 'إتمام 50 سؤالاً في تحدي تحديد اسم السورة',
          category: 'متشابهات السور',
          scope: 'أجزاء عم وتبارك والمفصل',
          score: '100%',
          icon: '🕌',
          serial: `MTN-SRH50-${target.id}-50`
        });
      }

      if (seerahCount >= 60 || target.seerahCompleted || target.activeFrame === 'seerah') {
        earnedCertificates.push({
          id: 'seerah_60',
          title: 'إتمام 60 سؤالاً في السيرة النبوية الشريفة',
          category: 'السيرة النبوية',
          scope: 'العهد المكي والمدني والغزوات',
          score: '100%',
          icon: '📜',
          serial: `MTN-SRH-${target.id}-60`
        });
      }

      if (fiqhCount >= 100 || target.generalCompleted || target.activeFrame === 'general') {
        earnedCertificates.push({
          id: 'figh_quiz',
          title: 'ختم مسابقة الفقه والمعلومات الإسلامية',
          category: 'الفقه الإسلامي',
          scope: 'العبادات والمعاملات',
          score: '100%',
          icon: '⚖️',
          serial: `MTN-FQ-${target.id}-100`
        });
      }

      // Best streak ever: the badge stays after the streak breaks (bestStreak, 08 SQL).
      const streakForBadge = badgeStreak(target);
      if (streakForBadge >= 30) {
        earnedCertificates.push({
          id: 'daily_streak_30',
          title: 'سلسلة 30 يوماً متتالية في التحدي اليومي',
          category: 'المثابرة والهمة',
          scope: 'الشهر القرآني المبارك',
          score: 'سلسلة 30 يوماً',
          icon: '🔥',
          serial: `MTN-ST-${target.id}-30`
        });
      }

      if ((target.points || 0) >= 1000) {
        earnedCertificates.push({
          id: 'speed_1000',
          title: 'المركز الأول و1000 نقطة في تحدي السرعة',
          category: 'تحديات الصدارة',
          scope: 'سرعة البديهة في المتشابهات',
          score: '1,000 نقطة',
          icon: '⚡',
          serial: `MTN-SP-${target.id}-1000`
        });
      }

      return res.status(200).json({
        player: {
          id: target.id,
          name: target.name || 'لاعب',
          username: target.username,
          uniquePlayerId: target.uniquePlayerId,
          points: target.points || 0,
          cups: target.cups || 0,
          streak: withShownStreak(target).streak || 0,
          bestStreak: streakForBadge,
          activeFrame: target.activeFrame,
          equippedNameColor: target.equippedNameColor,
          avatarId: isValidAvatarId(target.avatarId) ? target.avatarId : null,
          seerahCompleted: target.seerahCompleted || false,
          generalCompleted: target.generalCompleted || false,
          quranCompleted: target.quranCompleted || false,
          completedChallengeIds: completedIds,
          createdAt: target.createdAt || target.created_at
        },
        wird: wirdStats,
        khatma: await (async () => {
          try {
            const { data: row } = await supabaseAdmin
              .from('player_khatma')
              .select('read_pages, completed_count, cycle')
              .eq('player_id', target.id)
              .maybeSingle();
            const { readPages: _list, ...summary } = khatmaSummary(row as KhatmaRow | null);
            return summary; // counts only: the page list stays private
          } catch {
            return null; // table not created yet (SQL 04 not run): the card shows nothing
          }
        })(),
        earnedCertificates,
        friendshipStatus,
        friendshipId,
        isSelf: viewer?.id === target.id
      });
    }

    return res.status(400).json({ error: 'الإجراء غير معروف' });
  } catch (error: any) {
    console.error('Friends API Error:', error);
    return res.status(500).json({ error: 'حدث خطأ في معالجة طلب الأصدقاء', details: error.message });
  }
}
