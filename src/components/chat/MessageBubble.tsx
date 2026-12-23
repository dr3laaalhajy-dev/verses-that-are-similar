import React, { memo } from 'react';
import { AlertCircle, Check, CheckCheck, Clock, MoreVertical, RotateCw } from 'lucide-react';
import type { MessageStatus } from '../../lib/chatStore';
import { useLongPress, type MenuPoint } from './ChatMenu';

export type BubbleStatus = MessageStatus | 'sending' | 'waiting' | 'failed';

const STATUS: Record<BubbleStatus, { label: string; icon: React.ReactNode }> = {
  sending: { label: 'قيد الإرسال', icon: <Clock className="w-3 h-3 text-white/70" aria-hidden="true" /> },
  waiting: { label: 'بانتظار الاتصال', icon: <Clock className="w-3 h-3 text-white/70" aria-hidden="true" /> },
  sent: { label: 'أُرسلت', icon: <Check className="w-3.5 h-3.5 text-white/75" aria-hidden="true" /> },
  delivered: { label: 'وصلت', icon: <CheckCheck className="w-3.5 h-3.5 text-white/75" aria-hidden="true" /> },
  read: { label: 'قُرئت', icon: <CheckCheck className="w-3.5 h-3.5 text-regalGold-400" aria-hidden="true" /> },
  failed: { label: 'لم تُرسل', icon: <AlertCircle className="w-3.5 h-3.5 text-[#fecaca]" aria-hidden="true" /> },
};

export const StatusIcon: React.FC<{ status: BubbleStatus }> = ({ status }) => (
  <span role="img" aria-label={STATUS[status].label} title={STATUS[status].label} className="inline-flex shrink-0">{STATUS[status].icon}</span>
);

export interface MessageBubbleProps {
  body: string;
  mine: boolean;
  time: string;
  /** Mine only. */
  status?: BubbleStatus;
  /** Why it was not sent. */
  error?: string;
  /** The message before it is of the same player: closer, without the pointed corner. */
  joined: boolean;
  /** Given back to onMenu and onRetry: one function for all the bubbles. */
  id: string;
  onMenu: (id: string, at: MenuPoint) => void;
  onRetry?: (id: string) => void;
}

export const MessageBubble: React.FC<MessageBubbleProps> = memo(({ body, mine, time, status, error, joined, id, onMenu, onRetry }) => {
  const press = useLongPress((at) => onMenu(id, at));
  return (
    <div data-message={mine ? 'mine' : 'theirs'} className={`group relative flex flex-col ${mine ? 'items-end' : 'items-start'} ${joined ? 'mt-0.5' : 'mt-2.5'}`}>
      <div className={`flex items-center gap-1 max-w-[84%] sm:max-w-[74%] ${mine ? 'flex-row-reverse' : ''}`}>
        <div
          {...press}
          className={`min-w-0 px-3 py-2 rounded-[16px] shadow-xs ${
            mine
              ? `bg-[#064e3b] dark:bg-holyEmerald-800 text-white ${joined ? '' : 'rounded-tl-[5px]'} ${status === 'failed' ? 'opacity-85' : ''}`
              : `bg-white dark:bg-obsidian-850 text-[#1c1917] dark:text-regalGold-100 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 ${joined ? '' : 'rounded-tr-[5px]'}`
          }`}
        >
          <p dir="auto" className="text-[14.5px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{body}</p>
          <span className={`mt-0.5 flex items-center justify-end gap-1 text-[10px] tabular-nums ${mine ? 'text-white/70' : 'text-[#78716c] dark:text-regalGold-300/70'}`}>
            <span>{time}</span>
            {status && <StatusIcon status={status} />}
          </span>
        </div>
        <button
          type="button"
          aria-label="خيارات الرسالة"
          aria-haspopup="menu"
          onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); onMenu(id, { x: r.left + r.width / 2, y: r.bottom }); }}
          className="pointer-coarse:sr-only w-7 h-7 shrink-0 rounded-full flex items-center justify-center text-[#78716c] dark:text-regalGold-300/75 hover:bg-[#efeae0] dark:hover:bg-obsidian-800 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer"
        >
          <MoreVertical className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
      {status === 'failed' && (
        <button
          type="button"
          onClick={() => onRetry?.(id)}
          className="mt-1 min-h-8 px-2 flex items-center gap-1.5 rounded-[8px] text-[11px] font-bold text-[#b91c1c] dark:text-rose-300 hover:bg-[#fee2e2]/60 dark:hover:bg-rose-500/15 text-right cursor-pointer"
        >
          <RotateCw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{error} · إعادة المحاولة</span>
        </button>
      )}
    </div>
  );
});
MessageBubble.displayName = 'MessageBubble';
