import React from 'react';
import { Check, Loader2, MessageCircle, UserCheck, UserPlus } from 'lucide-react';

interface Props {
  name: string;
  isFriend: boolean;
  /** The player's own request, not answered yet. */
  isSent: boolean;
  /** The chat is shown to players now. */
  chatVisible: boolean;
  isBusy: boolean;
  onAdd: () => void;
  onChat: () => void;
}

const GREEN = 'px-3 py-1.5 bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white rounded-[10px] text-[11px] font-bold transition-colors active:scale-95 flex items-center gap-1 cursor-pointer disabled:opacity-50';

/** What can be done with a player found by the search of the friends window: add, wait, or write to a friend. */
export const SearchResultAction: React.FC<Props> = ({ name, isFriend, isSent, chatVisible, isBusy, onAdd, onChat }) => {
  if (isFriend) {
    return chatVisible ? (
      <button type="button" onClick={onChat} aria-label={`محادثة مع ${name}`} className={GREEN}>
        <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
        <span>محادثة</span>
      </button>
    ) : (
      <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[10px] bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-300 text-[11px] font-bold">
        <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
        <span>صديق</span>
      </span>
    );
  }
  if (isSent) {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[10px] bg-[#fef3c7] dark:bg-amber-500/15 text-[#92400e] dark:text-amber-300 text-[11px] font-bold">
        <Check className="w-3.5 h-3.5" aria-hidden="true" />
        <span>تم الإرسال</span>
      </span>
    );
  }
  return (
    <button type="button" onClick={onAdd} disabled={isBusy} className={GREEN}>
      {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />}
      <span>إضافة صديق</span>
    </button>
  );
};
