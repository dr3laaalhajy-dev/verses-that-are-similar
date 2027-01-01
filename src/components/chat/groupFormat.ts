/** Words and shapes of the groups: no state, no requests. */
import type { ChatPlayer } from '../../lib/chatStore';
import type { GroupMessage, GroupRole, WhoSends } from '../../lib/groupStore';
import { dayKey } from './chatFormat';

/** Who sends voice messages in a group, in its information. */
export const VOICE_FOR: Record<WhoSends, string> = { none: 'مغلقة، يفتحها القائد', admins: 'للمشرفين فقط', all: 'متاحة للجميع' };
/** Over the field of who may not. */
export const voiceClosedText = (voice: Exclude<WhoSends, 'all'>, role: GroupRole): string => (voice === 'admins' ? 'الرسائل الصوتية هنا للمشرفين فقط'
  : role === 'leader' ? 'الرسائل الصوتية مغلقة. تفتحها من إعدادات المجموعة' : 'الرسائل الصوتية مغلقة في هذه المجموعة. يفتحها القائد');
export const ROLE_LABEL: Record<GroupRole, string> = { leader: 'قائد', admin: 'مشرف', member: 'عضو' };

export function requestsLabel(n: number): string {
  if (n === 1) return 'طلب انضمام واحد';
  if (n === 2) return 'طلبا انضمام';
  return n <= 10 ? `${n} طلبات انضمام` : `${n} طلب انضمام`;
}

export function membersLabel(n: number): string {
  if (n === 1) return 'عضو واحد';
  if (n === 2) return 'عضوان';
  return n <= 10 ? `${n} أعضاء` : `${n} عضواً`;
}

export function votersLabel(n: number): string {
  if (n === 0) return 'لم يصوّت أحد بعد';
  if (n === 1) return 'صوّت لاعب واحد';
  if (n === 2) return 'صوّت لاعبان';
  return n <= 10 ? `صوّت ${n} لاعبين` : `صوّت ${n} لاعباً`;
}

/** Of a question: how many answered, and how many of them were right. null: not told yet. */
export function answeredLabel(n: number, right: number | null): string {
  if (n === 0) return 'لم يجب أحد بعد';
  if (n === 1) return right === null ? 'أجاب لاعب واحد' : right ? 'أجاب لاعب واحد إجابة صحيحة' : 'أجاب لاعب واحد إجابة غير صحيحة';
  const all = n === 2 ? 'أجاب لاعبان' : n <= 10 ? `أجاب ${n} لاعبين` : `أجاب ${n} لاعباً`;
  if (right === null) return all;
  return right === 0 ? `${all}، ولا إجابة صحيحة` : right === n ? `${all}، وكلها إجابات صحيحة` : `${all}، والإجابات الصحيحة ${right}`;
}

const part = (n: number, one: string, two: string, few: string, many: string) => (n === 1 ? one : n === 2 ? two : `${n} ${n % 100 >= 3 && n % 100 <= 10 ? few : many}`);
/** After "بعد": 90 is "دقيقة و30 ثانية". */
export function durationLabel(seconds: number): string {
  const [days, hours, minutes, rest] = [Math.floor(seconds / 86_400), Math.floor((seconds % 86_400) / 3600), Math.floor((seconds % 3600) / 60), seconds % 60];
  return [
    days && part(days, 'يوم', 'يومين', 'أيام', 'يوماً'), hours && part(hours, 'ساعة', 'ساعتين', 'ساعات', 'ساعة'),
    minutes && part(minutes, 'دقيقة', 'دقيقتين', 'دقائق', 'دقيقة'), rest && part(rest, 'ثانية', 'ثانيتين', 'ثوانٍ', 'ثانية'),
  ].filter(Boolean).join(' و');
}

/** A countdown: 0:09, 4:59, 1:02:03, and the whole days in words before it. */
export function countdown(seconds: number): { days: string; clock: string } {
  const [days, hours, minutes, rest] = [Math.floor(seconds / 86_400), Math.floor((seconds % 86_400) / 3600), Math.floor((seconds % 3600) / 60), seconds % 60];
  const two = (n: number) => String(n).padStart(2, '0');
  return { days: days ? part(days, 'يوم', 'يومان', 'أيام', 'يوماً') : '', clock: days || hours ? `${hours}:${two(minutes)}:${two(rest)}` : `${minutes}:${two(rest)}` };
}

/** The name of today. Who deleted their account is not in the list of players. */
export const nameOf = (players: Record<number, ChatPlayer>, id: number | null | undefined): string =>
  (id && players[id]?.name) || 'لاعب محذوف';

/** What a system message says to this player. "Removed" also for who was banned: the server does not say which. */
export function systemText(m: Pick<GroupMessage, 'event' | 'actorId' | 'targetId'>, players: Record<number, ChatPlayer>, me: number): string {
  const actor = nameOf(players, m.actorId);
  const target = nameOf(players, m.targetId);
  const [byMe, onMe] = [m.actorId === me, m.targetId === me];
  switch (m.event) {
    case 'created': return byMe ? 'أنشأت المجموعة' : `أنشأ ${actor} المجموعة`;
    case 'joined': return onMe ? 'انضممت إلى المجموعة' : `انضم ${target} إلى المجموعة`;
    case 'added': return onMe ? `أضافك ${actor} إلى المجموعة` : byMe ? `أضفت ${target} إلى المجموعة` : `أضاف ${actor} ${target} إلى المجموعة`;
    case 'left': return `غادر ${target} المجموعة`;
    case 'removed': return `أُزيل ${target} من المجموعة`;
    case 'leader': return onMe ? 'انتقلت إليك قيادة المجموعة' : `انتقلت قيادة المجموعة إلى ${target}`;
    case 'co_leader_on': return onMe ? 'أصبحت قائداً في المجموعة' : `أصبح ${target} قائداً`;
    case 'co_leader_off': return onMe ? 'لم تعد قائداً في المجموعة' : `لم يعد ${target} قائداً`;
    case 'renamed': return byMe ? 'غيّرت اسم المجموعة' : `غيّر ${actor} اسم المجموعة`;
    case 'edited': return byMe ? 'عدّلت بيانات المجموعة' : `عدّل ${actor} بيانات المجموعة`;
    case 'admin_on': return onMe ? 'أصبحت مشرفاً في المجموعة' : `أصبح ${target} مشرفاً`;
    case 'admin_off': return onMe ? 'لم تعد مشرفاً في المجموعة' : `لم يعد ${target} مشرفاً`;
    case 'write_admins': return 'الكتابة الآن للمشرفين فقط';
    case 'write_all': return 'الكتابة الآن لكل الأعضاء';
    // From a newer server than this app
    default: return 'تغيّر شيء في المجموعة';
  }
}

export interface RunItem { kind: string; createdAt: string; senderId?: number; status?: string }
export interface RunPlace { newDay: boolean; first: boolean; last: boolean }
const JOIN_MS = 5 * 60_000;

/**
 * Where each message is in the run of its sender: the name goes over the first, the picture beside the last.
 * A run ends with another sender, a system message, a new day, five minutes of silence, or one that was not sent.
 */
export function runsOf(items: RunItem[]): RunPlace[] {
  const newDay = items.map((m, i) => i === 0 || dayKey(items[i - 1].createdAt) !== dayKey(m.createdAt));
  const first = items.map((m, i) => {
    const before = items[i - 1];
    return m.kind === 'system' || newDay[i] || before.kind === 'system' || before.senderId !== m.senderId || before.status === 'failed'
      || Date.parse(m.createdAt) - Date.parse(before.createdAt) >= JOIN_MS;
  });
  return items.map((_, i) => ({ newDay: newDay[i], first: first[i], last: i === items.length - 1 || first[i + 1] }));
}
