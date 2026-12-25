import React, { useEffect, useState } from 'react';
import { Check, Loader2, MessageCircle, UserPlus } from 'lucide-react';
import { toast, useApp } from '../../contexts/AppContext';
import { chatStore } from '../../lib/chatStore';
import { useGroups } from '../../lib/groupStore';
import { withoutBlocked } from '../../lib/playerBlocks';
import { respondToRequest, useFriends } from '../friends/useFriends';
import { EmptyChat, RetryButton } from './ChatList';
import { GroupInviteCards } from './GroupInvites';
import { PlayerRow, ROWS, ScreenHeader } from './NewChat';

const GREEN = 'h-9 px-3 rounded-[10px] bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white text-xs font-bold inline-flex items-center gap-1 transition active:scale-95 cursor-pointer disabled:opacity-50';

/** At the top of Matin Chat, always in the same place: green and with the number when a request waits. */
/** label: the invitations to groups are counted and answered there too. */
export const RequestsButton: React.FC<{ count: number; label?: string; onClick: () => void }> = ({ count, label = 'طلبات الصداقة', onClick }) => (
  <button
    type="button"
    onClick={onClick}
    aria-label={count > 0 ? `${label}، ${count} بانتظار ردك` : label}
    className={`relative mr-auto h-9 px-2.5 shrink-0 rounded-[12px] border-[0.5px] inline-flex items-center gap-1.5 text-xs font-bold whitespace-nowrap transition active:scale-95 cursor-pointer ${
      count > 0
        ? 'bg-[#d1fae5] dark:bg-holyEmerald-500/20 border-[#6ee7b7] dark:border-holyEmerald-500/40 text-[#065f46] dark:text-holyEmerald-200'
        : 'bg-[#faf8f2] dark:bg-obsidian-850 border-[#e7e0cc] dark:border-regalGold-500/20 text-[#57534e] dark:text-regalGold-200'
    }`}
  >
    <UserPlus className="w-4 h-4 max-[359px]:hidden" aria-hidden="true" />
    <span>{label}</span>
    {count > 0 && (
      <span dir="ltr" data-requests-count className="absolute -top-2 -left-1.5 min-w-6 h-5 px-1 rounded-full bg-red-600 text-white text-[11px] leading-none tabular-nums flex items-center justify-center ring-2 ring-white dark:ring-obsidian-900">
        +{Math.min(count, 99)}
      </span>
    )}
  </button>
);

/** In place of the list of the chats. An answered request stays until the screen closes: its friend can be written to at once. */
export const FriendRequests: React.FC = () => {
  const app = useApp();
  const { on: hasGroups } = useGroups();
  const { viewer, incoming, status, retry } = useFriends();
  const [rows, setRows] = useState<any[]>([]);
  const [answers, setAnswers] = useState<Record<string, 'ACCEPT' | 'DECLINE'>>({});
  const [busyId, setBusyId] = useState<number | null>(null);

  useEffect(() => {
    setRows((old) => [
      ...old.filter((r) => answers[r.id] || incoming.some((i) => i.id === r.id)),
      ...incoming.filter((i) => !old.some((r) => r.id === i.id)),
    ]);
  }, [incoming]);

  const answer = async (request: any, response: 'ACCEPT' | 'DECLINE') => {
    setBusyId(request.id);
    const error = await respondToRequest(viewer, request, response);
    setBusyId(null);
    if (error) { toast.error(error); return; }
    setAnswers((old) => ({ ...old, [request.id]: response }));
    app.setPendingFriendRequestsCount?.(incoming.filter((i) => i.id !== request.id && !answers[i.id]).length);
  };

  const shown = withoutBlocked(rows, app.blockedPlayers || []);
  return (
    <>
      <ScreenHeader title={hasGroups ? 'الطلبات والدعوات' : 'طلبات الصداقة'} />
      <GroupInviteCards />
      {shown.length > 0 ? (
        <ul className={`custom-scrollbar flex-1 min-h-0 overflow-y-auto ${ROWS}`}>
          {shown.map((r) => (
            <PlayerRow key={r.id} player={r} onClick={() => app.handleOpenPlayerProfile(r)}>
              {answers[r.id] === 'ACCEPT' ? (
                <button type="button" onClick={() => chatStore.openThread(r)} aria-label={`محادثة مع ${r.name}`} className={GREEN}>
                  <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>محادثة</span>
                </button>
              ) : answers[r.id] === 'DECLINE' ? (
                <span className="shrink-0 text-xs text-[#78716c] dark:text-regalGold-300/75">رُفض الطلب</span>
              ) : (
                <div className="shrink-0 flex items-center gap-1.5">
                  <button type="button" disabled={busyId === r.id} onClick={() => void answer(r, 'ACCEPT')} aria-label={`قبول طلب ${r.name}`} className={GREEN}>
                    {busyId === r.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : <Check className="w-3.5 h-3.5" aria-hidden="true" />}
                    <span>قبول</span>
                  </button>
                  <button
                    type="button" disabled={busyId === r.id} onClick={() => void answer(r, 'DECLINE')} aria-label={`رفض طلب ${r.name}`}
                    className="h-9 px-3 rounded-[10px] bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#57534e] dark:text-regalGold-200 text-xs font-bold transition active:scale-95 cursor-pointer disabled:opacity-50"
                  >
                    رفض
                  </button>
                </div>
              )}
            </PlayerRow>
          ))}
        </ul>
      ) : status === 'loading' ? (
        <div className="flex-1 flex items-center justify-center" role="status" aria-label="جاري تحميل الطلبات"><Loader2 className="w-7 h-7 text-[#064e3b] dark:text-holyEmerald-400 animate-spin" /></div>
      ) : status === 'error' ? (
        <EmptyChat title="تعذر تحميل الطلبات"><RetryButton onClick={retry} /></EmptyChat>
      ) : (
        <EmptyChat title="لا توجد طلبات صداقة" hint="حين يرسل لك لاعب طلباً تجده هنا." />
      )}
      <div className="shrink-0 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
        <button type="button" onClick={() => chatStore.openPanel('add')} className="w-full min-h-12 rounded-[14px] bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition active:scale-[0.98] cursor-pointer">
          <UserPlus className="w-5 h-5" aria-hidden="true" />
          <span>إضافة صديق</span>
        </button>
      </div>
    </>
  );
};
