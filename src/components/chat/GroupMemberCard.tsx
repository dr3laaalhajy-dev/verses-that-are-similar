import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Ban, CircleUserRound, Flag, Loader2, Lock, MessageCircle, RotateCw, Swords, UserCheck, UserPlus, X } from 'lucide-react';
import { toast, useApp } from '../../contexts/AppContext';
import { useBackLayer } from '../../lib/backLayers';
import { startChallenge } from '../../lib/chatChallenge';
import { chatStore, useChat, type ChatPlayer } from '../../lib/chatStore';
import type { GroupRole } from '../../lib/groupStore';
import { PlayerAvatar } from '../common/PlayerAvatar';
import { respondToRequest } from '../friends/useFriends';
import { sendFriendRequest, type SearchingPlayer } from '../friends/usePlayerSearch';
import { ROLE_LABEL } from './groupFormat';
import { mutualLabel } from './NewChat';

export type Friendship = 'NONE' | 'PENDING_SENT' | 'PENDING_RECEIVED' | 'ACCEPTED';
export interface MemberFacts { friendship: Friendship; points: number; cups: number; streak: number; mutual: number }

/** What the card shows of a player. null: could not be read. The shared friends are an extra: without them the card still opens. */
export async function readMember(me: number, id: number): Promise<MemberFacts | null> {
  const read = async (query: string) => {
    try {
      const res = await fetch(`/api/friends?${query}`);
      return res.ok ? await res.json() : null;
    } catch { return null; }
  };
  const [profile, shared] = await Promise.all([read(`action=profile&targetId=${id}&viewerId=${me}`), read(`action=friend-mutual&targetId=${id}`)]);
  if (!profile?.player) return null;
  const { points, cups, streak } = profile.player;
  return { friendship: profile.friendshipStatus || 'NONE', points: points || 0, cups: cups || 0, streak: streak || 0, mutual: shared?.mutual || 0 };
}

export type CircleKind = 'chat' | 'add' | 'accept' | 'sent' | 'locked' | 'challenge' | 'profile' | 'report' | 'block' | 'unblock';
/** The circles of a player, in their order. A private conversation is between friends only. */
export function memberCircles(friendship: Friendship | null, { blocked, canChallenge, canReport }: { blocked: boolean; canChallenge: boolean; canReport: boolean }): CircleKind[] {
  const report: CircleKind[] = canReport ? ['report'] : [];
  if (blocked) return ['profile', ...report, 'unblock'];
  const first: CircleKind[] = friendship === null ? []
    : friendship === 'ACCEPTED' ? ['chat', ...(canChallenge ? ['challenge' as const] : [])]
    : [friendship === 'PENDING_SENT' ? 'sent' : friendship === 'PENDING_RECEIVED' ? 'accept' : 'add', 'locked'];
  return [...first, 'profile', ...report, 'block'];
}

/** Each has its own colour. Grey: nothing to press. */
const CIRCLE: Record<CircleKind, { label: string; says: (name: string) => string; Icon: typeof Ban; tone: string; still?: boolean }> = {
  chat: { label: 'محادثة', says: (n) => `محادثة مع ${n}`, Icon: MessageCircle, tone: 'bg-[#0f8a5f] text-white' },
  add: { label: 'إضافة', says: (n) => `إضافة ${n} صديقاً`, Icon: UserPlus, tone: 'bg-[#0f8a5f] text-white' },
  accept: { label: 'قبول', says: (n) => `قبول طلب صداقة ${n}`, Icon: UserCheck, tone: 'bg-[#0f8a5f] text-white' },
  sent: { label: 'أُرسل', says: () => 'أُرسل طلب الصداقة', Icon: UserCheck, tone: 'bg-[#e6e6e3] dark:bg-obsidian-700 text-[#57534e] dark:text-regalGold-200', still: true },
  locked: { label: 'محادثة', says: () => 'المحادثة مقفلة حتى تصبحا صديقين', Icon: Lock, tone: 'bg-[#e6e6e3] dark:bg-obsidian-700 text-[#57534e] dark:text-regalGold-200', still: true },
  challenge: { label: 'تحدٍّ', says: (n) => `دعوة ${n} إلى تحدٍّ`, Icon: Swords, tone: 'bg-[#e0761a] text-white' },
  profile: { label: 'بروفايله', says: (n) => `بروفايل اللعبة: ${n}`, Icon: CircleUserRound, tone: 'bg-[#2f6fd6] text-white' },
  report: { label: 'إبلاغ', says: (n) => `إبلاغ عن ${n}`, Icon: Flag, tone: 'bg-[#7a5bc4] text-white' },
  block: { label: 'حظر', says: (n) => `حظر ${n}`, Icon: Ban, tone: 'bg-[#d33f49] text-white' },
  unblock: { label: 'إلغاء الحظر', says: (n) => `إلغاء حظر ${n}`, Icon: Ban, tone: 'bg-[#d33f49] text-white' },
};

/** Under the circles: why there is no conversation yet. */
export function memberNote(friendship: Friendship | null, blocked: boolean): string | null {
  if (blocked) return 'حظرت هذا اللاعب';
  if (friendship === 'NONE') return 'المحادثة متاحة للأصدقاء فقط';
  if (friendship === 'PENDING_SENT') return 'تُفتح المحادثة عندما يقبل طلب صداقتك';
  if (friendship === 'PENDING_RECEIVED') return 'أرسل لك طلب صداقة. اقبله لتُفتح المحادثة';
  return null;
}

/** A player pressed in a group: what can be done with them, over the group. The profile of the game is one of the circles. */
export const GroupMemberCard: React.FC<{
  player: ChatPlayer;
  /** undefined: no longer in the group. */
  role?: GroupRole;
  blocked: boolean;
  /** Read before, by the tests. */
  known?: MemberFacts;
  onReport: () => void;
  onBlock: () => void;
  onClose: () => void;
}> = ({ player, role, blocked, known, onReport, onBlock, onClose }) => {
  const app = useApp();
  const { blockedIds } = useChat();
  useBackLayer(true, onClose);
  const me = Number(app.playerId);
  const viewer: SearchingPlayer = { id: app.playerId, name: app.playerName, username: app.playerUsername, uniquePlayerId: app.uniquePlayerId };
  const [facts, setFacts] = useState<MemberFacts | null>(known ?? null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const turn = useRef(0);

  const load = async () => {
    const mine = ++turn.current;
    setFailed(false);
    const read = await readMember(me, player.id);
    if (mine !== turn.current) return;
    if (read) setFacts(read); else setFailed(true);
  };
  // Read again back from the profile (added or removed there), and after a block, which ends the friendship
  const profileOpen = Boolean(app.selectedProfilePlayer);
  useEffect(() => {
    // The server ended the friendship with the block: nothing of it is shown before the new answer
    if (blocked) setFacts((was) => was && { ...was, friendship: 'NONE' });
    if (!profileOpen) void load();
    return () => { turn.current += 1; };
  }, [player.id, blocked, profileOpen]);

  const friendship = facts?.friendship ?? null;
  const become = (to: Friendship) => { turn.current += 1; setFacts((was) => was && { ...was, friendship: to }); };
  const answer = async (work: () => Promise<Friendship | { error: string }>) => {
    if (busy) return;
    setBusy(true);
    const said = await work();
    setBusy(false);
    if (typeof said === 'object') toast.error(said.error); else become(said);
  };
  const press: Partial<Record<CircleKind, () => void>> = {
    chat: () => chatStore.openThread(player),
    challenge: () => startChallenge(app, player),
    add: () => void answer(async () => {
      const said = await sendFriendRequest(viewer, player);
      return 'error' in said ? said : said.status === 'ACCEPTED' ? 'ACCEPTED' : 'PENDING_SENT';
    }),
    accept: () => void answer(async () => {
      const error = await respondToRequest(viewer, { id: player.id }, 'ACCEPT');
      if (error) return { error };
      app.setPendingFriendRequestsCount?.((n: number) => Math.max(0, n - 1));
      return 'ACCEPTED';
    }),
    profile: () => app.handleOpenPlayerProfile(player),
    report: onReport, block: onBlock, unblock: onBlock,
  };

  const circles = memberCircles(friendship, { blocked, canReport: role !== undefined, canChallenge: !app.systemSettings?.hideGroupChallenge && !blockedIds.includes(player.id) });
  const note = memberNote(friendship, blocked);
  const about = [role && ROLE_LABEL[role], facts?.mutual ? mutualLabel(facts.mutual) : null].filter(Boolean).join('، ');
  return (
    <div className="absolute inset-0 z-30 flex items-end bg-black/45" onClick={onClose} dir="rtl">
      <motion.div
        initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }}
        role="dialog" aria-modal="true" aria-label={player.name} data-group-member-card
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-h-[92%] overflow-y-auto px-3.5 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-center bg-white dark:bg-obsidian-900 rounded-t-[28px] shadow-xl"
      >
        <button type="button" onClick={onClose} aria-label="إغلاق" className="absolute top-3 left-3 w-10 h-10 rounded-full flex items-center justify-center text-[#78716c] dark:text-regalGold-200 hover:bg-[#f4f4f1] dark:hover:bg-obsidian-850 cursor-pointer"><X className="w-5 h-5" aria-hidden="true" /></button>
        <div className="mx-auto max-w-sm">
          <span className="mx-auto w-[84px] h-[84px] rounded-full overflow-hidden bg-[#0f766e] text-white font-bold text-3xl flex items-center justify-center"><PlayerAvatar avatarId={player.avatarId} name={player.name} /></span>
          <h3 className="mt-2 text-xl font-bold [overflow-wrap:anywhere] text-[#1c1917] dark:text-regalGold-100">{player.name}</h3>
          <p className="mt-0.5 min-h-5 text-[13px] text-[#6b6b6b] dark:text-regalGold-300/80">{about}{about && player.uniquePlayerId ? '، ' : ''}{player.uniquePlayerId && <bdi className="font-bold">{player.uniquePlayerId}</bdi>}</p>

          <div className="mt-4 flex justify-between gap-1">
            {!facts && !failed && !blocked && (
              <span role="status" aria-label="جاري التحميل" className="flex-1 min-w-0 flex flex-col items-center gap-1.5">
                <span className="w-[52px] h-[52px] rounded-full flex items-center justify-center bg-[#e6e6e3] dark:bg-obsidian-700 text-[#57534e] dark:text-regalGold-200"><Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" /></span>
              </span>
            )}
            {circles.map((kind) => {
              const { label, says, Icon, tone, still } = CIRCLE[kind];
              const waits = busy && (kind === 'add' || kind === 'accept');
              return (
                <button
                  key={kind} type="button" data-member-circle={kind} disabled={still || waits} onClick={press[kind]} aria-label={says(player.name)}
                  className="flex-1 min-w-0 flex flex-col items-center gap-1.5 text-[12px] leading-tight font-bold text-[#1c1917] dark:text-regalGold-100 cursor-pointer disabled:cursor-default enabled:active:scale-95 transition-transform"
                >
                  <span className={`w-[52px] h-[52px] shrink-0 rounded-full flex items-center justify-center ${tone}`}>{waits ? <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" /> : <Icon className="w-[22px] h-[22px]" aria-hidden="true" />}</span>
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
          {note && <p data-member-note className="mt-4 flex items-center justify-center gap-1.5 text-[12.5px] text-[#6b6b6b] dark:text-regalGold-300/80">{blocked ? <Ban className="w-4 h-4 shrink-0" aria-hidden="true" /> : <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />}<span>{note}</span></p>}

          {failed && !facts ? (
            <button type="button" onClick={() => void load()} className="mt-4 w-full min-h-11 rounded-[14px] bg-[#f4f4f1] dark:bg-obsidian-850 flex items-center justify-center gap-2 text-xs font-bold text-[#1c1917] dark:text-regalGold-100 cursor-pointer"><RotateCw className="w-4 h-4" aria-hidden="true" /><span>تعذر تحميل بياناته. حاول مرة أخرى</span></button>
          ) : (
            <dl className="mt-4 grid grid-cols-3 gap-2">
              {([['النقاط', facts?.points], ['الكؤوس', facts?.cups], ['الشعلة', facts?.streak]] as const).map(([label, value]) => (
                <div key={label} className="flex flex-col-reverse rounded-[14px] py-2.5 bg-[#f4f4f1] dark:bg-obsidian-850">
                  <dt className="text-xs text-[#6b6b6b] dark:text-regalGold-300/80">{label}</dt>
                  <dd className="text-lg leading-tight font-bold tabular-nums text-[#1c1917] dark:text-regalGold-100">{value ?? '...'}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </motion.div>
    </div>
  );
};
