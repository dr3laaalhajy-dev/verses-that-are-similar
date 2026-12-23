import React, { useLayoutEffect, useRef, useState } from 'react';
import { SendHorizontal } from 'lucide-react';
import { CHAT_BODY_MAX, chatStore } from '../../lib/chatStore';

const MAX_HEIGHT = 132;
/** Shown when the end is near. */
const COUNT_FROM = CHAT_BODY_MAX - 100;

/** A phone's keyboard has its own send button beside it: there Enter starts a new line. */
const isTouch = () => typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches === true;

/** Give it key={friendId}: each conversation has its own draft. */
export const Composer: React.FC<{ friendId: number; name: string; onSent: () => void }> = ({ friendId, name, onSent }) => {
  const [text, setText] = useState(() => chatStore.getDraft(friendId));
  const field = useRef<HTMLTextAreaElement>(null);
  const length = [...text.trim()].length;
  const tooLong = length > CHAT_BODY_MAX;

  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT)}px`;
  }, [text]);
  // With a mouse the cursor is ready. On a phone the keyboard would jump over the messages.
  useLayoutEffect(() => { if (!isTouch()) field.current?.focus({ preventScroll: true }); }, []);

  const change = (value: string) => { setText(value); chatStore.setDraft(friendId, value); };
  const send = () => {
    if (length === 0 || tooLong) return;
    void chatStore.send(friendId, text);
    setText('');
    onSent();
  };

  return (
    <form
      onSubmit={(e) => { e.preventDefault(); send(); }}
      className="shrink-0 px-3 pt-2 pb-[max(0.625rem,env(safe-area-inset-bottom))] bg-white dark:bg-obsidian-900 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15"
    >
      {length > COUNT_FROM && (
        <p role="status" className={`mb-1.5 px-1 text-[11px] font-bold ${tooLong ? 'text-[#b91c1c] dark:text-rose-300' : 'text-[#78716c] dark:text-regalGold-300/75'}`}>
          {tooLong ? `الرسالة أطول من المسموح بـ ${length - CHAT_BODY_MAX} حرف` : `بقي ${CHAT_BODY_MAX - length} حرف`}
        </p>
      )}
      <div className="flex items-end gap-2">
        <textarea
          ref={field}
          rows={1}
          dir={text ? 'auto' : 'rtl'}
          value={text}
          onChange={(e) => change(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || isTouch()) return;
            e.preventDefault();
            send();
          }}
          placeholder="اكتب رسالة..."
          aria-label={`رسالة إلى ${name}`}
          className="scrollbar-none flex-1 min-w-0 min-h-11 px-3.5 py-2.5 resize-none rounded-[16px] bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-sm leading-relaxed text-right text-[#1c1917] dark:text-regalGold-100 placeholder:text-[#a8a29e] focus:outline-none focus:border-[#065f46] dark:focus:border-holyEmerald-400 focus:ring-2 focus:ring-[#064e3b]/10"
        />
        <button
          type="submit"
          disabled={length === 0 || tooLong}
          aria-label="إرسال"
          // The field keeps the focus: on a phone the keyboard stays open
          onPointerDown={(e) => e.preventDefault()}
          onMouseDown={(e) => e.preventDefault()}
          className="w-11 h-11 shrink-0 rounded-full bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white flex items-center justify-center transition active:scale-95 cursor-pointer disabled:opacity-40 disabled:cursor-default"
        >
          <SendHorizontal className="w-5 h-5 rotate-180" aria-hidden="true" />
        </button>
      </div>
    </form>
  );
};
