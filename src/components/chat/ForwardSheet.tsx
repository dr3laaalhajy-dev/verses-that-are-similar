import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Forward, Loader2, Search } from 'lucide-react';
import { toast } from '../../contexts/AppContext';
import { newClientId, targetKey, type ChatPlayer, type ForwardTarget, type Forwarded } from '../../lib/chatStore';
import type { GroupSummary } from '../../lib/groupStore';
import { withoutBlocked, type BlockedPlayer } from '../../lib/playerBlocks';
import { normalizeArabicText } from '../../utils/arabic';
import { CHAT_FORWARD_MAX } from '../../../api/_lib/chatContent';
import { PlayerAvatar } from '../common/PlayerAvatar';
import { Sheet } from '../profile/PlayerSafetySheets';
import { RetryButton } from './ChatList';
import { GroupIcon } from './GroupIcon';
import { membersLabel } from './groupFormat';

/** Who a message can go to: friends, without those I blocked from the profile or in the chat. */
export const forwardable = (friends: ChatPlayer[], blocked: BlockedPlayer[], chatBlockedIds: number[]): ChatPlayer[] =>
  withoutBlocked(friends, blocked).filter((f) => !chatBlockedIds.includes(Number(f.id)));

export async function readFriends(viewerId: string): Promise<ChatPlayer[] | null> {
  try {
    const res = await fetch(`/api/friends?action=list&viewerId=${encodeURIComponent(viewerId)}`);
    const data = res.ok ? await res.json() : null;
    return Array.isArray(data?.friends) ? data.friends : null;
  } catch { return null; }
}

const note = 'py-8 text-center text-xs leading-relaxed text-[#78716c] dark:text-regalGold-300/75';

/** The groups a message can go to. Whether I may write there now is the server's answer, told beside each one. */
export const forwardableGroups = (groups: GroupSummary[]): GroupSummary[] => groups.filter((g) => !g.suspended && !g.hidden);

/** Chooses up to five friends and groups together. Those it did not reach stay chosen, each with the reason. */
export const ForwardSheet: React.FC<{
  text: string;
  /** By the store of the conversation or the group the message is in. */
  forward: (to: ForwardTarget[]) => Promise<Forwarded>;
  /** None while the groups are hidden. */
  groups?: GroupSummary[];
  viewerId: string; blocked: BlockedPlayer[]; chatBlockedIds: number[];
  onClose: () => void;
  /** Given in the tests. */
  friends?: ChatPlayer[];
}> = ({ text, forward, groups = [], viewerId, blocked, chatBlockedIds, onClose, friends: given }) => {
  const [friends, setFriends] = useState<ChatPlayer[] | null | undefined>(given);
  const [query, setQuery] = useState('');
  /** By targetKey: a group is below zero. */
  const [chosen, setChosen] = useState<number[]>([]);
  const [failed, setFailed] = useState<ReadonlyMap<number, string>>(new Map());
  const [sending, setSending] = useState(false);
  /** One number for each target while this is open: trying again never sends twice. */
  const ids = useRef(new Map<number, string>());
  const here = useRef(true);

  const load = () => { setFriends(undefined); void readFriends(viewerId).then((f) => { if (here.current) setFriends(f); }); };
  useEffect(() => {
    here.current = true;
    if (!given) load();
    return () => { here.current = false; };
  }, []);

  const [shown, shownGroups] = useMemo(() => {
    const wanted = normalizeArabicText(query).toLowerCase().trim();
    const has = (words: string) => !wanted || normalizeArabicText(words).toLowerCase().includes(wanted);
    return [
      forwardable(friends ?? [], blocked, chatBlockedIds).filter((f) => has(`${f.name} ${f.username ?? ''}`)),
      forwardableGroups(groups).filter((g) => has(g.name)),
    ];
  }, [friends, blocked, chatBlockedIds, groups, query]);

  const toggle = (id: number) => setChosen((now) => (now.includes(id) ? now.filter((x) => x !== id) : now.length < CHAT_FORWARD_MAX ? [...now, id] : now));
  const send = async () => {
    if (!chosen.length || sending) return;
    setSending(true);
    const to = chosen.map((key): ForwardTarget => {
      if (!ids.current.has(key)) ids.current.set(key, newClientId());
      const clientId = ids.current.get(key)!;
      return key < 0 ? { groupId: -key, clientId } : { friendId: key, clientId };
    });
    const { failed: missed, warned } = await forward(to);
    const sent = to.length - missed.size;
    if (sent) toast.success(sent === 1 ? 'أُعيد توجيه الرسالة' : `أُعيد توجيه الرسالة، العدد: ${sent}`);
    if (warned) toast.info('في الرسالة التي وجّهتها كلمة قد تجرح من تصله. لنحافظ على الكلمة الطيبة.');
    if (!here.current) return;
    if (missed.size === 0) { onClose(); return; }
    setSending(false);
    setFailed(missed);
    setChosen([...missed.keys()]);
  };

  const row = (key: number, name: string, picture: React.ReactNode, under?: string) => {
    const on = chosen.includes(key);
    return (
      <li key={key}>
        <button
          type="button" role="checkbox" aria-checked={on} disabled={sending || (!on && chosen.length >= CHAT_FORWARD_MAX)} onClick={() => toggle(key)}
          className={`w-full min-h-14 px-2 flex items-center gap-3 text-right rounded-[10px] cursor-pointer disabled:cursor-default ${on ? 'bg-[#d1fae5]/50 dark:bg-holyEmerald-500/10' : 'hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 disabled:opacity-50'}`}
        >
          {picture}
          <span className="flex-1 min-w-0">
            <span className="block truncate text-sm font-bold text-[#1c1917] dark:text-regalGold-100">{name}</span>
            {failed.has(key) ? <span className="block text-[11px] leading-snug font-bold text-[#b91c1c] dark:text-rose-300">{failed.get(key)}</span>
              : under && <span className="block text-[11px] leading-snug text-[#78716c] dark:text-regalGold-300/75">{under}</span>}
          </span>
          <span aria-hidden="true" className={`w-5 h-5 shrink-0 rounded-full flex items-center justify-center border-[1.5px] ${on ? 'bg-[#064e3b] dark:bg-holyEmerald-600 border-transparent text-white' : 'border-[#a8a29e] dark:border-regalGold-300/50'}`}>{on && <Check className="w-3.5 h-3.5" />}</span>
        </button>
      </li>
    );
  };
  const list = 'divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15';
  const heading = 'px-2 pt-2 pb-1 text-[11px] font-bold text-[#78716c] dark:text-regalGold-300/75';
  const find = groups.length ? 'ابحث عن صديق أو مجموعة' : 'ابحث عن صديق';

  return (
    <Sheet title="إعادة توجيه الرسالة" icon={<Forward className="w-4 h-4 -scale-x-100 text-[#065f46] dark:text-holyEmerald-400" aria-hidden="true" />} onClose={onClose}>
      <p dir="auto" className="mb-3 px-3 py-2 line-clamp-2 [overflow-wrap:anywhere] text-right rounded-[12px] bg-[#f5f1e6] dark:bg-obsidian-850 border-r-[3px] border-[#065f46] dark:border-holyEmerald-400 text-xs leading-relaxed text-[#57534e] dark:text-regalGold-300/80">{text}</p>
      <label className="mb-2 h-11 px-3 flex items-center gap-2 rounded-[12px] bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 focus-within:border-[#065f46] dark:focus-within:border-holyEmerald-400">
        <Search className="w-4 h-4 shrink-0 text-[#78716c] dark:text-regalGold-300/75" aria-hidden="true" />
        <input
          value={query} maxLength={60} onChange={(e) => setQuery(e.target.value)} placeholder={find} aria-label={find}
          className="flex-1 min-w-0 bg-transparent text-sm text-right text-[#1c1917] dark:text-regalGold-100 placeholder:text-[#a8a29e] focus:outline-none"
        />
      </label>
      <div className="custom-scrollbar h-[38dvh] max-h-[300px] overflow-y-auto">
        {shownGroups.length > 0 && (
          <>
            <p className={heading}>المجموعات</p>
            <ul aria-label="المجموعات" className={list}>
              {shownGroups.map((g) => row(targetKey(g), g.name, <GroupIcon icon={g.icon} color={g.color} className="w-10 h-10" iconClass="w-5 h-5" />, membersLabel(g.members)))}
            </ul>
            <p className={heading}>الأصدقاء</p>
          </>
        )}
        {friends === undefined ? <div role="status" aria-label="جاري تحميل الأصدقاء" className="py-10 flex justify-center"><Loader2 className="w-6 h-6 text-[#064e3b] dark:text-holyEmerald-400 animate-spin" /></div>
          : friends === null ? <div className={note}><p className="mb-2">تعذر تحميل الأصدقاء.</p><RetryButton onClick={load} /></div>
            : shown.length === 0 ? <p className={note}>{query.trim() ? 'لا يوجد صديق بهذا الاسم.' : 'لا يوجد أصدقاء يمكن التوجيه إليهم.'}</p>
              : (
                <ul aria-label="الأصدقاء" className={list}>
                  {shown.map((f) => row(Number(f.id), f.name, <span className="w-10 h-10 shrink-0 rounded-full overflow-hidden bg-[#064e3b] dark:bg-holyEmerald-600 text-white font-bold text-sm flex items-center justify-center border-[0.5px] border-[#e7e0cc]"><PlayerAvatar avatarId={f.avatarId} name={f.name} /></span>))}
                </ul>
              )}
      </div>
      <button type="button" disabled={!chosen.length || sending} onClick={() => void send()} className="mt-3 w-full min-h-12 rounded-[12px] bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40 disabled:cursor-default">
        {sending ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Forward className="w-4 h-4 -scale-x-100" aria-hidden="true" />}
        <span>إعادة التوجيه</span>
        <span className="text-xs tabular-nums opacity-80">{chosen.length} من {CHAT_FORWARD_MAX}</span>
      </button>
    </Sheet>
  );
};
