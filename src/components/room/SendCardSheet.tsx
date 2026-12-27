import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Check, Loader2, Search, Send, X } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { newClientId, targetKey, useChat, type ChatPlayer } from '../../lib/chatStore';
import { useGroups } from '../../lib/groupStore';
import { roomCards, type CardTarget } from '../../lib/roomCards';
import { normalizeArabicText } from '../../utils/arabic';
import { PlayerAvatar } from '../common/PlayerAvatar';
import { RetryButton } from '../chat/ChatList';
import { forwardable, forwardableGroups, readFriends } from '../chat/ForwardSheet';
import { GroupIcon } from '../chat/GroupIcon';
import { membersLabel } from '../chat/groupFormat';
import { useBackLayer } from '../../lib/backLayers';

type Sent = 'sending' | 'sent' | { error: string };
const note = 'py-8 text-center text-xs leading-relaxed text-[#78716c] dark:text-regalGold-300/75';

/**
 * From the waiting room, for its host: the challenge card to a friend or to a group, each with its own button and its
 * own answer. What the server refuses for the room itself is said once, above them.
 */
export const SendCardSheet: React.FC<{
  roomId: string;
  /** Who is in the room already: nothing to send them. */
  insideIds: string[];
  onClose: () => void;
  /** Given in the tests. */
  friends?: ChatPlayer[];
}> = ({ roomId, insideIds, onClose, friends: given }) => {
  useBackLayer(true, onClose);
  const app = useApp();
  const { blockedIds } = useChat();
  const { on: groupsOn, groups } = useGroups();
  const [friends, setFriends] = useState<ChatPlayer[] | null | undefined>(given);
  const [query, setQuery] = useState('');
  /** By targetKey: a group is below zero. */
  const [sent, setSent] = useState<Record<number, Sent>>({});
  const [problem, setProblem] = useState<{ text: string; over?: boolean } | null>(null);
  /** One number for each target while this is open: trying again never sends twice. */
  const ids = useRef(new Map<number, string>());
  const box = useRef<HTMLDivElement>(null);
  const here = useRef(true);

  const load = () => { setFriends(undefined); void readFriends(String(app.playerId || '')).then((f) => { if (here.current) setFriends(f); }); };
  useEffect(() => {
    here.current = true;
    if (!given) load();
    box.current?.focus();
    return () => { here.current = false; };
  }, []);

  const [shown, shownGroups] = useMemo(() => {
    const wanted = normalizeArabicText(query).toLowerCase().trim();
    const has = (words: string) => !wanted || normalizeArabicText(words).toLowerCase().includes(wanted);
    return [
      forwardable(friends ?? [], app.blockedPlayers || [], blockedIds).filter((f) => has(`${f.name} ${f.username ?? ''}`)),
      groupsOn ? forwardableGroups(groups).filter((g) => has(g.name)) : [],
    ];
  }, [friends, app.blockedPlayers, blockedIds, groupsOn, groups, query]);

  const send = async (to: CardTarget) => {
    const key = targetKey(to);
    if (sent[key] === 'sending' || sent[key] === 'sent') return;
    if (!ids.current.has(key)) ids.current.set(key, newClientId());
    setProblem(null);
    setSent((now) => ({ ...now, [key]: 'sending' }));
    const answer = await roomCards.send(roomId, to, ids.current.get(key)!);
    if (!here.current) return;
    setSent(({ [key]: before, ...rest }) => (answer.ok ? { ...rest, [key]: 'sent' } : answer.about ? rest : { ...rest, [key]: { error: answer.error! } }));
    if (answer.about) setProblem({ text: answer.error!, over: answer.over });
  };

  const row = (to: CardTarget, name: string, picture: React.ReactNode, under?: string) => {
    const key = targetKey(to);
    const state = sent[key];
    const inside = 'friendId' in to && insideIds.includes(String(to.friendId));
    const error = typeof state === 'object' ? state.error : null;
    return (
      <li key={key} data-card-target={key} className="min-h-14 px-1 py-1.5 flex items-center gap-3">
        {picture}
        <span className="flex-1 min-w-0 text-right">
          <span className="block truncate text-sm font-bold text-[#1c1917] dark:text-regalGold-100"><bdi>{name}</bdi></span>
          {error ? <span role="alert" className="block text-[11px] leading-snug font-bold text-[#b91c1c] dark:text-rose-300">{error}</span>
            : under && <span className="block text-[11px] leading-snug text-[#78716c] dark:text-regalGold-300/75">{under}</span>}
        </span>
        {inside ? <span className="shrink-0 text-xs font-bold text-[#065f46] dark:text-holyEmerald-300">في الغرفة</span>
          : state === 'sent' ? <span role="status" className="shrink-0 min-h-10 px-2 inline-flex items-center gap-1 text-xs font-bold text-[#065f46] dark:text-holyEmerald-300"><Check className="w-4 h-4" aria-hidden="true" />أُرسلت</span>
            : (
              <button
                type="button" onClick={() => void send(to)} disabled={state === 'sending' || problem?.over} aria-label={`إرسال الدعوة إلى ${name}`}
                className="shrink-0 min-h-10 min-w-[76px] px-3 rounded-[12px] bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-default"
              >
                {state === 'sending' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Send className="w-3.5 h-3.5 -scale-x-100" aria-hidden="true" />}<span>إرسال</span>
              </button>
            )}
      </li>
    );
  };
  const list = 'divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15';
  const heading = 'px-1 pt-2 pb-1 text-right text-[11px] font-bold text-[#78716c] dark:text-regalGold-300/75';
  const find = groupsOn && groups.length ? 'ابحث عن صديق أو مجموعة' : 'ابحث عن صديق';

  return (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center sm:p-4 bg-black/50" dir="rtl" onClick={onClose} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      <div
        ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label="دعوة إلى التحدي" data-card-sheet onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md max-h-[88dvh] flex flex-col p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] bg-white dark:bg-obsidian-900 rounded-t-[20px] sm:rounded-[20px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 shadow-xl focus:outline-none"
      >
        <div className="shrink-0 mb-2 flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-bold text-[#1c1917] dark:text-regalGold-100"><Send className="w-4 h-4 -scale-x-100 text-[#065f46] dark:text-holyEmerald-400" aria-hidden="true" />دعوة إلى التحدي</h3>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="w-10 h-10 -ml-1 shrink-0 rounded-full bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#78716c] dark:text-regalGold-200 flex items-center justify-center cursor-pointer"><X className="w-4 h-4" aria-hidden="true" /></button>
        </div>
        <p className="shrink-0 mb-3 text-right text-xs leading-relaxed text-[#57534e] dark:text-regalGold-300/80">تصل الدعوة بطاقةً في المحادثة، ويدخل منها صديقك{groupsOn && ' أو أعضاء المجموعة'} ما دامت الغرفة تنتظر.</p>
        {problem && (
          <p role="alert" className="shrink-0 mb-3 px-3 py-2 flex items-start gap-2 text-right rounded-[12px] bg-[#fee2e2] dark:bg-rose-500/15 text-xs leading-relaxed font-bold text-[#b91c1c] dark:text-rose-300"><AlertCircle className="w-4 h-4 mt-px shrink-0" aria-hidden="true" /><span>{problem.text}</span></p>
        )}
        <label className="shrink-0 mb-1 h-11 px-3 flex items-center gap-2 rounded-[12px] bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 focus-within:border-[#065f46] dark:focus-within:border-holyEmerald-400">
          <Search className="w-4 h-4 shrink-0 text-[#78716c] dark:text-regalGold-300/75" aria-hidden="true" />
          <input
            value={query} maxLength={60} onChange={(e) => setQuery(e.target.value)} placeholder={find} aria-label={find}
            className="flex-1 min-w-0 bg-transparent text-sm text-right text-[#1c1917] dark:text-regalGold-100 placeholder:text-[#a8a29e] focus:outline-none"
          />
        </label>
        <div className="custom-scrollbar flex-1 min-h-[180px] overflow-y-auto overscroll-contain">
          {shownGroups.length > 0 && (
            <>
              <p className={heading}>المجموعات</p>
              <ul aria-label="المجموعات" className={list}>
                {shownGroups.map((g) => row({ groupId: g.groupId }, g.name, <GroupIcon icon={g.icon} color={g.color} className="w-10 h-10" />, membersLabel(g.members)))}
              </ul>
              <p className={heading}>الأصدقاء</p>
            </>
          )}
          {friends === undefined ? <div role="status" aria-label="جاري تحميل الأصدقاء" className="py-10 flex justify-center"><Loader2 className="w-6 h-6 text-[#064e3b] dark:text-holyEmerald-400 animate-spin" /></div>
            : friends === null ? <div className={note}><p className="mb-2">تعذر تحميل الأصدقاء.</p><RetryButton onClick={load} /></div>
              : shown.length === 0 ? <p className={note}>{query.trim() ? 'لا يوجد صديق بهذا الاسم.' : 'لا يوجد أصدقاء يمكن دعوتهم.'}</p>
                : (
                  <ul aria-label="الأصدقاء" className={list}>
                    {shown.map((f) => row({ friendId: Number(f.id) }, f.name, <span className="w-10 h-10 shrink-0 rounded-full overflow-hidden bg-[#064e3b] dark:bg-holyEmerald-600 text-white font-bold text-sm flex items-center justify-center border-[0.5px] border-[#e7e0cc]"><PlayerAvatar avatarId={f.avatarId} name={f.name} /></span>))}
                  </ul>
                )}
        </div>
      </div>
    </div>
  );
};
