import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Forward, Loader2, Search } from 'lucide-react';
import { toast } from '../../contexts/AppContext';
import { chatStore, newClientId, type ChatPlayer } from '../../lib/chatStore';
import { withoutBlocked, type BlockedPlayer } from '../../lib/playerBlocks';
import { normalizeArabicText } from '../../utils/arabic';
import { CHAT_FORWARD_MAX } from '../../../api/_lib/chatContent';
import { PlayerAvatar } from '../common/PlayerAvatar';
import { Sheet } from '../profile/PlayerSafetySheets';
import { RetryButton } from './ChatList';

/** Who a message can go to: friends, without those I blocked from the profile or in the chat. */
export const forwardable = (friends: ChatPlayer[], blocked: BlockedPlayer[], chatBlockedIds: number[]): ChatPlayer[] =>
  withoutBlocked(friends, blocked).filter((f) => !chatBlockedIds.includes(Number(f.id)));

async function readFriends(viewerId: string): Promise<ChatPlayer[] | null> {
  try {
    const res = await fetch(`/api/friends?action=list&viewerId=${encodeURIComponent(viewerId)}`);
    const data = res.ok ? await res.json() : null;
    return Array.isArray(data?.friends) ? data.friends : null;
  } catch { return null; }
}

const note = 'py-8 text-center text-xs leading-relaxed text-[#78716c] dark:text-regalGold-300/75';

/** Chooses up to five friends. Those it did not reach stay chosen, each with the reason. */
export const ForwardSheet: React.FC<{
  /** Of the conversation the message is in. */
  fromId: number; seq: number; text: string;
  viewerId: string; blocked: BlockedPlayer[]; chatBlockedIds: number[];
  onClose: () => void;
  /** Given in the tests. */
  friends?: ChatPlayer[];
}> = ({ fromId, seq, text, viewerId, blocked, chatBlockedIds, onClose, friends: given }) => {
  const [friends, setFriends] = useState<ChatPlayer[] | null | undefined>(given);
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<number[]>([]);
  const [failed, setFailed] = useState<ReadonlyMap<number, string>>(new Map());
  const [sending, setSending] = useState(false);
  /** One number for each friend while this is open: trying again never sends twice. */
  const ids = useRef(new Map<number, string>());
  const here = useRef(true);

  const load = () => { setFriends(undefined); void readFriends(viewerId).then((f) => { if (here.current) setFriends(f); }); };
  useEffect(() => {
    here.current = true;
    if (!given) load();
    return () => { here.current = false; };
  }, []);

  const shown = useMemo(() => {
    const wanted = normalizeArabicText(query).toLowerCase().trim();
    return forwardable(friends ?? [], blocked, chatBlockedIds)
      .filter((f) => !wanted || normalizeArabicText(`${f.name} ${f.username ?? ''}`).toLowerCase().includes(wanted));
  }, [friends, blocked, chatBlockedIds, query]);

  const toggle = (id: number) => setChosen((now) => (now.includes(id) ? now.filter((x) => x !== id) : now.length < CHAT_FORWARD_MAX ? [...now, id] : now));
  const send = async () => {
    if (!chosen.length || sending) return;
    setSending(true);
    const to = chosen.map((friendId) => {
      if (!ids.current.has(friendId)) ids.current.set(friendId, newClientId());
      return { friendId, clientId: ids.current.get(friendId)! };
    });
    const { failed: missed, warned } = await chatStore.forward(fromId, seq, to);
    const sent = to.length - missed.size;
    if (sent) toast.success(sent === 1 ? 'أُعيد توجيه الرسالة' : `أُعيد توجيه الرسالة، عدد الأصدقاء: ${sent}`);
    if (warned) toast.info('في الرسالة التي وجّهتها كلمة قد تجرح صديقك. لنحافظ على الكلمة الطيبة.');
    if (!here.current) return;
    if (missed.size === 0) { onClose(); return; }
    setSending(false);
    setFailed(missed);
    setChosen([...missed.keys()]);
  };

  return (
    <Sheet title="إعادة توجيه الرسالة" icon={<Forward className="w-4 h-4 -scale-x-100 text-[#065f46] dark:text-holyEmerald-400" aria-hidden="true" />} onClose={onClose}>
      <p dir="auto" className="mb-3 px-3 py-2 line-clamp-2 [overflow-wrap:anywhere] text-right rounded-[12px] bg-[#f5f1e6] dark:bg-obsidian-850 border-r-[3px] border-[#065f46] dark:border-holyEmerald-400 text-xs leading-relaxed text-[#57534e] dark:text-regalGold-300/80">{text}</p>
      <label className="mb-2 h-11 px-3 flex items-center gap-2 rounded-[12px] bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 focus-within:border-[#065f46] dark:focus-within:border-holyEmerald-400">
        <Search className="w-4 h-4 shrink-0 text-[#78716c] dark:text-regalGold-300/75" aria-hidden="true" />
        <input
          value={query} maxLength={60} onChange={(e) => setQuery(e.target.value)} placeholder="ابحث عن صديق" aria-label="البحث في الأصدقاء"
          className="flex-1 min-w-0 bg-transparent text-sm text-right text-[#1c1917] dark:text-regalGold-100 placeholder:text-[#a8a29e] focus:outline-none"
        />
      </label>
      <div className="custom-scrollbar h-[38dvh] max-h-[300px] overflow-y-auto">
        {friends === undefined ? <div role="status" aria-label="جاري تحميل الأصدقاء" className="py-10 flex justify-center"><Loader2 className="w-6 h-6 text-[#064e3b] dark:text-holyEmerald-400 animate-spin" /></div>
          : friends === null ? <div className={note}><p className="mb-2">تعذر تحميل الأصدقاء.</p><RetryButton onClick={load} /></div>
            : shown.length === 0 ? <p className={note}>{query.trim() ? 'لا يوجد صديق بهذا الاسم.' : 'لا يوجد أصدقاء يمكن التوجيه إليهم.'}</p>
              : (
                <ul aria-label="الأصدقاء" className="divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15">
                  {shown.map((f) => {
                    const id = Number(f.id);
                    const on = chosen.includes(id);
                    return (
                      <li key={id}>
                        <button
                          type="button" role="checkbox" aria-checked={on} disabled={sending || (!on && chosen.length >= CHAT_FORWARD_MAX)} onClick={() => toggle(id)}
                          className={`w-full min-h-14 px-2 flex items-center gap-3 text-right rounded-[10px] cursor-pointer disabled:cursor-default ${on ? 'bg-[#d1fae5]/50 dark:bg-holyEmerald-500/10' : 'hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 disabled:opacity-50'}`}
                        >
                          <span className="w-10 h-10 shrink-0 rounded-full overflow-hidden bg-[#064e3b] dark:bg-holyEmerald-600 text-white font-bold text-sm flex items-center justify-center border-[0.5px] border-[#e7e0cc]"><PlayerAvatar avatarId={f.avatarId} name={f.name} /></span>
                          <span className="flex-1 min-w-0">
                            <span className="block truncate text-sm font-bold text-[#1c1917] dark:text-regalGold-100">{f.name}</span>
                            {failed.has(id) && <span className="block text-[11px] leading-snug font-bold text-[#b91c1c] dark:text-rose-300">{failed.get(id)}</span>}
                          </span>
                          <span aria-hidden="true" className={`w-5 h-5 shrink-0 rounded-full flex items-center justify-center border-[1.5px] ${on ? 'bg-[#064e3b] dark:bg-holyEmerald-600 border-transparent text-white' : 'border-[#a8a29e] dark:border-regalGold-300/50'}`}>{on && <Check className="w-3.5 h-3.5" />}</span>
                        </button>
                      </li>
                    );
                  })}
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
