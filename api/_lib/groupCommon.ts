/** What the files of the groups share: their messages, their refusals, and who is asking. See groups.ts. */
import type { VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';
import { attachAvatarIds } from './playerAvatar.js';
import { cleanChatBody } from './chat.js';
import { POLL_OPTIONS_MAX, POLL_OPTIONS_MIN, POLL_OPTION_MAX, POLL_QUESTION_MAX } from './chatContent.js';
import { quietly, sendChanged } from './chatLive.js';
import { chatWordKind } from './chatWords.js';
import { must, positive } from './support.js';
import { GROUP_DESCRIPTION_MAX, GROUP_LIMITS, GROUP_NAME_MAX, GROUP_NAME_MIN } from './groupLimits.js';

export const GROUP_MSG = {
  hidden: 'المجموعات غير متاحة حالياً',
  auth: 'سجّل الدخول من جديد أو حدّث التطبيق لفتح المجموعات',
  stopped: 'المجموعات متوقفة مؤقتاً، حاول لاحقاً',
  failed: 'تعذر تنفيذ الطلب، حاول مرة أخرى',
  badRequest: 'طلب غير صالح',
  notFound: 'المجموعة غير موجودة',
  badName: `اسم المجموعة من ${GROUP_NAME_MIN} إلى ${GROUP_NAME_MAX} حرفاً`,
  badDescription: `وصف المجموعة يجب ألا يزيد على ${GROUP_DESCRIPTION_MAX} حرف`,
  badWords: 'غيّر الاسم أو الوصف: فيه كلمة غير مناسبة',
  tooNew: 'يمكنك إنشاء مجموعة بعد يوم من إنشاء حسابك',
  ownsMax: `يمكنك قيادة ${GROUP_LIMITS.maxOwned} مجموعات على الأكثر`,
  tooManyGroups: `يمكنك الاشتراك في ${GROUP_LIMITS.maxJoined} مجموعة على الأكثر`,
  rate: 'حاولت كثيراً، انتظر ثم حاول مرة أخرى',
  createRate: `يمكنك إنشاء ${GROUP_LIMITS.createsPerDay} مجموعات في اليوم على الأكثر، حاول غداً`,
  inviteRate: 'أرسلت دعوات كثيرة اليوم، حاول غداً',
  sendRate: 'الرسائل كثيرة الآن، انتظر قليلاً ثم حاول مرة أخرى',
  forbidden: 'ليس لديك صلاحية لهذا الإجراء',
  suspended: 'أوقفت الإدارة هذه المجموعة',
  full: 'المجموعة ممتلئة',
  alreadyMember: 'هذا اللاعب عضو في المجموعة',
  alreadyInvited: 'أُرسلت دعوة لهذا اللاعب، وتنتظر رده',
  /** Says nothing of a block, a setting, a ban or a refusal. */
  notAllowed: 'لا يمكن إضافة هذا اللاعب',
  cannotLead: 'لا يمكن نقل القيادة إلى هذا اللاعب',
  noMember: 'هذا اللاعب ليس في المجموعة',
  inviteGone: 'الدعوة لم تعد صالحة',
  empty: 'اكتب رسالة أولاً',
  muted: 'كتمك أحد المشرفين، ولا يمكنك الكتابة الآن',
  adminsOnly: 'المشرفون فقط يكتبون في هذه المجموعة',
  slowMode: 'الوضع البطيء مفعّل، انتظر قليلاً قبل رسالتك التالية',
  staffFull: `القادة والمشرفون معاً ${GROUP_LIMITS.maxStaff} على الأكثر`,
  cannotCoLead: 'لا يمكن تعيين هذا اللاعب قائداً',
  cannotAdmin: 'لا يمكن تعيين هذا اللاعب مشرفاً',
  linksOff: 'روابط الدعوة غير متاحة حالياً',
  linkTries: 'فتحت روابط كثيرة خلال وقت قصير. انتظر عشر دقائق ثم حاول مرة أخرى',
  linkRate: 'غيّرت الرابط كثيراً اليوم، حاول غداً',
  /** The same for a wrong link, a stopped one, a ban, a block and an earlier refusal. */
  badLink: 'الرابط غير صالح',
  requestGone: 'هذا الطلب لم يعد قائماً',
  noMessage: 'الرسالة غير موجودة',
  tooLate: 'يمكنك حذف رسالتك عند الجميع خلال ساعة من إرسالها فقط',
  reportRepeated: 'أبلغت عن هذا من قبل، وبلاغك لدى الإدارة',
  reportRate: 'أرسلت بلاغات كثيرة اليوم، حاول غداً',
  evidenceGone: 'حُذفت هذه الرسالة منذ أكثر من ثلاثة أيام، ولم تبق منها نسخة للبلاغ',
  notYourself: 'لا يمكنك تنفيذ هذا على نفسك',
  pollQuestion: `اكتب السؤال، حتى ${POLL_QUESTION_MAX} حرف`,
  pollOptions: `اكتب من ${POLL_OPTIONS_MIN} إلى ${POLL_OPTIONS_MAX} خيارات، كل منها حتى ${POLL_OPTION_MAX} حرفاً`,
  pollRepeated: 'كتبت خيارين متطابقين',
  pollsFull: `يمكن فتح ${GROUP_LIMITS.openPolls} استطلاعات وأسئلة معاً على الأكثر. أغلق واحداً أولاً`,
  pollClosed: 'انتهى الوقت، ولم يعد التصويت أو الجواب ممكناً',
  quizAnswered: 'أجبت عن هذا السؤال من قبل، ولا يمكن تغيير الجواب',
  ownQuiz: 'أنت كتبت هذا السؤال وتعرف جوابه، فلا يمكنك الإجابة عنه',
  pinsFull: `يمكن تثبيت ${GROUP_LIMITS.maxPinned} رسائل على الأكثر. ألغِ تثبيت رسالة أولاً`,
} as const;

/** What the functions of SQL 43, 44, 46, 47, 49 and 51 answer, and what the player is told. */
const REFUSALS: Record<string, [status: number, code: string, message: string]> = {
  invalid: [400, 'GROUP_BAD_REQUEST', GROUP_MSG.badRequest],
  not_found: [404, 'GROUP_NOT_FOUND', GROUP_MSG.notFound],
  too_new: [403, 'GROUP_TOO_NEW', GROUP_MSG.tooNew],
  owns_max: [409, 'GROUP_OWNS_MAX', GROUP_MSG.ownsMax],
  too_many_groups: [409, 'GROUP_JOINED_MAX', GROUP_MSG.tooManyGroups],
  rate_limited: [429, 'GROUP_RATE_LIMIT', GROUP_MSG.rate],
  forbidden: [403, 'GROUP_FORBIDDEN', GROUP_MSG.forbidden],
  suspended: [403, 'GROUP_SUSPENDED', GROUP_MSG.suspended],
  full: [409, 'GROUP_FULL', GROUP_MSG.full],
  already_member: [409, 'GROUP_ALREADY_MEMBER', GROUP_MSG.alreadyMember],
  already_invited: [409, 'GROUP_ALREADY_INVITED', GROUP_MSG.alreadyInvited],
  not_allowed: [403, 'GROUP_NOT_ALLOWED', GROUP_MSG.notAllowed],
  no_member: [404, 'GROUP_NO_MEMBER', GROUP_MSG.noMember],
  gone: [410, 'GROUP_INVITE_GONE', GROUP_MSG.inviteGone],
  muted: [403, 'GROUP_MUTED', GROUP_MSG.muted],
  admins_only: [403, 'GROUP_ADMINS_ONLY', GROUP_MSG.adminsOnly],
  slow_mode: [429, 'GROUP_SLOW_MODE', GROUP_MSG.slowMode],
  staff_full: [409, 'GROUP_STAFF_FULL', GROUP_MSG.staffFull],
  bad_link: [410, 'GROUP_BAD_LINK', GROUP_MSG.badLink],
  request_gone: [410, 'GROUP_REQUEST_GONE', GROUP_MSG.requestGone],
  no_message: [404, 'GROUP_NO_MESSAGE', GROUP_MSG.noMessage],
  too_late: [403, 'GROUP_TOO_LATE', GROUP_MSG.tooLate],
  repeated: [409, 'GROUP_REPORT_REPEATED', GROUP_MSG.reportRepeated],
  evidence_gone: [410, 'GROUP_EVIDENCE_GONE', GROUP_MSG.evidenceGone],
  self: [400, 'GROUP_SELF', GROUP_MSG.notYourself],
  polls_full: [409, 'GROUP_POLLS_FULL', GROUP_MSG.pollsFull],
  closed: [409, 'GROUP_POLL_CLOSED', GROUP_MSG.pollClosed],
  answered: [409, 'GROUP_QUIZ_ANSWERED', GROUP_MSG.quizAnswered],
  own_quiz: [403, 'GROUP_OWN_QUIZ', GROUP_MSG.ownQuiz],
  pins_full: [409, 'GROUP_PINS_FULL', GROUP_MSG.pinsFull],
};
/** An answer that is not listed is a failure, never a success. `own`: another text for one of them. */
export function refusal(result: any, own: Record<string, string> = {}): { status: number; body: any } {
  const status = String(result?.status);
  const [http, code, message] = REFUSALS[status] ?? [];
  if (!http) throw new Error('unknown answer');
  return { status: http, body: { code, error: own[status] ?? message, ...(result.until ? { until: result.until } : {}) } };
}
export function refuse(res: VercelResponse, result: any, own?: Record<string, string>) {
  const { status, body } = refusal(result, own);
  return res.status(status).json(body);
}

export const callGroup = (name: string, args: Record<string, unknown>): Promise<any> => must<any>(supabaseAdmin.rpc(name, args));

type Cleaned = { text: string } | { error: string };
/** Refused for a word, not only warned about as in a message: players who are not in the group yet read them. */
const checked = (text: string): Cleaned => (chatWordKind(text) ? { error: GROUP_MSG.badWords } : { text });
/** On one line, and no invisible characters: they can make one name look like another. */
export function cleanName(value: unknown): Cleaned {
  const name = cleanChatBody(value).replace(/\p{Cf}/gu, '').replace(/\s+/g, ' ').trim();
  return [...name].length < GROUP_NAME_MIN || [...name].length > GROUP_NAME_MAX ? { error: GROUP_MSG.badName } : checked(name);
}
export function cleanDescription(value: unknown): Cleaned {
  const description = cleanChatBody(value);
  return [...description].length > GROUP_DESCRIPTION_MAX ? { error: GROUP_MSG.badDescription } : checked(description);
}

const MAX_PLAYER_ID = 2 ** 31 - 1;
export function playerId(value: unknown): number | null {
  const id = positive(value);
  return id && id <= MAX_PLAYER_ID ? id : null;
}

export interface Place { group: any; mine: any }
/** The group and this player's place in it. null, all the same: no such group, a deleted one, not a member, not a member any more. */
/**
 * A row of group_members as the app knows it. A leader the first one made (SQL 64) is an admin with a mark in the database: here
 * they are a leader like the first. owner: the first leader, who alone makes another, passes the lead on and deletes the group.
 */
export const asLeader = <T extends Record<string, any>>(row: T): T & { owner: boolean } =>
  ({ ...row, owner: row.role === 'leader', role: row.co_leader === true ? 'leader' : row.role });

export async function placeIn(groupId: number | null, me: number): Promise<Place | null> {
  if (!groupId) return null;
  const [group, mine] = await Promise.all([
    must<any>(supabaseAdmin.from('groups').select('*').eq('id', groupId).is('deleted_at', null).maybeSingle()),
    must<any>(supabaseAdmin.from('group_members').select('*').eq('group_id', groupId).eq('player_id', me).eq('status', 'active').maybeSingle()),
  ]);
  return group && mine ? { group, mine: asLeader(mine) } : null;
}

/** The names of today, by id. Who deleted their account is not there: the app says "لاعب محذوف". */
export async function people(ids: unknown[]): Promise<Record<number, any>> {
  const wanted = [...new Set(ids.map(Number).filter((id) => id > 0))];
  if (wanted.length === 0) return {};
  const rows = await must<any[]>(supabaseAdmin.from('players').select('id, name, username, uniquePlayerId').in('id', wanted));
  const shown = await attachAvatarIds<any>(supabaseAdmin, rows);
  return Object.fromEntries(shown.map((p) => [
    Number(p.id), { id: Number(p.id), name: p.name, username: p.username, uniquePlayerId: p.uniquePlayerId, avatarId: p.avatarId ?? null },
  ]));
}

/** The players this one blocked from the profile. What they write is not shown to this player. */
export async function blockedBy(me: number): Promise<number[]> {
  const rows = await must<any[]>(supabaseAdmin.from('player_blocks').select('blocked_id').eq('blocker_id', me));
  return (rows || []).map((r) => Number(r.blocked_id));
}

/** The secret name of the channel of a group. It changes when somebody leaves (SQL 43): who left knows the old one. */
export const groupChannel = (group: any): string | undefined => (/^[0-9a-f]{64}$/.test(group?.live_key ?? '') ? `group-${group.live_key}` : undefined);
export const channelOf = async (groupId: number): Promise<string | undefined> =>
  groupChannel(await must<any>(supabaseAdmin.from('groups').select('*').eq('id', groupId).maybeSingle()));
/** "Something changed", and nothing else. `name`: the name of before a change that gave the group a new one. */
export const signalGroup = (groupId: number, name?: string): Promise<void> => quietly('group signal', async () => {
  const channel = name ?? (await channelOf(groupId));
  if (channel) await sendChanged(channel);
});
