import React, { useEffect, useState } from 'react';
import { Ban, CircleCheck, CirclePause, Clock, Loader2, LogIn, Swords, UserX } from 'lucide-react';
import { cardModeLabel, isOldCard, roomCards, useCard, type CardState, type CardView } from '../../lib/roomCards';
import { timeLabel } from './chatFormat';

const CLOSED: Partial<Record<CardState, { text: string; Icon: typeof Ban }>> = {
  ended: { text: 'انتهت هذه الدعوة', Icon: Clock },
  kicked: { text: 'أُخرجت من هذه الغرفة', Icon: UserX },
  suspended: { text: 'المجموعة موقوفة من الإدارة', Icon: CirclePause },
  no_card: { text: 'هذه الدعوة غير متاحة', Icon: Ban },
  hidden: { text: 'التحدي الجماعي غير متاح حالياً', Icon: Ban },
};
const count = (n: number, one: string, two: string, few: string, many: string) => (n === 1 ? one : n === 2 ? two : n <= 10 ? `${n} ${few}` : `${n} ${many}`);

/** What it is of: the kind, the questions, the time and who waits. */
export const cardDetails = (v: CardView): string[] => [
  cardModeLabel(v.gameMode),
  v.questionCount ? count(v.questionCount, 'سؤال واحد', 'سؤالان', 'أسئلة', 'سؤالاً') : '',
  v.timePerQuestion ? `${count(v.timePerQuestion, 'ثانية', 'ثانيتان', 'ثوانٍ', 'ثانية')} للسؤال` : '',
  v.players ? `${count(v.players, 'لاعب واحد', 'لاعبان', 'لاعبين', 'لاعباً')} في الغرفة` : '',
].filter(Boolean);

export interface RoomCardProps {
  id: string;
  /** Who sent it: the host. */
  host: string;
  mine: boolean;
  sentAt: string;
  /** The player is in a room now. */
  inRoom?: boolean;
  /** undefined while choosing messages. */
  onJoin?: (id: string) => Promise<void> | void;
}

/** A challenge card inside its bubble, as it is now. The box around it is the one of the bubble. */
export const RoomCard: React.FC<RoomCardProps> = ({ id, host, mine, sentAt, inRoom, onJoin }) => {
  /** Decided once: an old message is not asked about, and does not change while it is read. */
  const [old] = useState(() => isOldCard(sentAt));
  const now = useCard(id);
  const view: CardView = old ? { state: 'ended' } : now;
  const [busy, setBusy] = useState(false);
  useEffect(() => (old ? undefined : roomCards.watch(id)), [id, old]);
  const join = async () => {
    if (busy || !onJoin) return;
    setBusy(true);
    try { await onJoin(id); } finally { setBusy(false); }
  };
  const closed = CLOSED[view.state];
  const details = cardDetails(view);
  const here = view.state === 'ok' && view.inside === true;
  return (
    <div data-room-card={here ? 'inside' : view.state} role="group" aria-label={mine ? 'دعوة إلى تحدٍّ أرسلتها' : `دعوة إلى تحدٍّ من ${host}`} dir="rtl" className="py-0.5 text-right text-[#1c1917] dark:text-regalGold-100">
      <div className="flex items-center gap-2.5">
        <span aria-hidden="true" className={`w-10 h-10 shrink-0 rounded-[12px] flex items-center justify-center ${closed ? 'bg-[#efeae0] dark:bg-obsidian-800 text-[#78716c] dark:text-regalGold-300/75' : 'bg-[#064e3b] dark:bg-holyEmerald-600 text-regalGold-300'}`}>
          <Swords className="w-5 h-5" />
        </span>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-bold leading-snug">دعوة إلى تحدٍّ</p>
          <p className="truncate text-xs leading-relaxed text-[#57534e] dark:text-regalGold-300/80">{mine ? 'أنت المضيف' : <>المضيف: <bdi>{host}</bdi></>}</p>
        </div>
      </div>
      {/* The place of these is kept before the answer comes: the conversation does not move */}
      {!closed && (
        <div className="mt-2 pt-2 min-h-[66px] border-t-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20">
          {view.roomName && <p className="truncate text-[13px] leading-5 font-bold"><bdi>{view.roomName}</bdi></p>}
          {details.length > 0 && <p className="line-clamp-2 text-[11px] leading-[18px] text-[#57534e] dark:text-regalGold-300/80">{details.join('، ')}</p>}
        </div>
      )}
      <div role="status">
        {closed && (
          <p className="mt-2 min-h-10 px-3 py-2 flex items-center justify-center gap-1.5 rounded-[12px] bg-[#f5f1e6] dark:bg-obsidian-800 text-xs font-bold text-[#57534e] dark:text-regalGold-300/80">
            <closed.Icon className="w-4 h-4 shrink-0" aria-hidden="true" /><span>{closed.text}</span>
          </p>
        )}
        {here && (
          <p className="min-h-6 flex items-center justify-center gap-1.5 text-xs font-bold text-[#065f46] dark:text-holyEmerald-300">
            <CircleCheck className="w-4 h-4 shrink-0" aria-hidden="true" /><span>أنت فيها الآن</span>
          </p>
        )}
      </div>
      {!closed && onJoin && !(here && inRoom) && (
        <button
          type="button" onClick={() => void join()} disabled={busy || view.state === 'loading'}
          className="mt-2 w-full min-h-11 px-3 rounded-[12px] bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 disabled:cursor-default"
        >
          {busy || view.state === 'loading' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <LogIn className="w-4 h-4 -scale-x-100" aria-hidden="true" />}
          <span>{here ? 'العودة إلى الغرفة' : 'انضمام'}</span>
        </button>
      )}
      {!closed && !here && <p className="mt-1.5 min-h-4 text-center text-[11px] leading-4 text-[#78716c] dark:text-regalGold-300/75">{view.expiresAt && `متاحة حتى ${timeLabel(view.expiresAt)}`}</p>}
    </div>
  );
};
