import React, { useLayoutEffect, useRef, useState } from 'react';
import { Loader2, SendHorizontal } from 'lucide-react';
import { SUPPORT_TEXT_MAX } from '../../../api/_lib/supportText';
import type { SupportMessage } from '../../lib/supportStore';
import { dayKey, dayLabel, timeLabel } from '../chat/chatFormat';

/** The messages of a support conversation, for the player and for the admin. */
export const SupportMessages: React.FC<{
  messages: SupportMessage[]; mine: 'player' | 'admin'; playerName?: string;
  /** Above the first message, and below the last. */
  top?: React.ReactNode; bottom?: React.ReactNode;
}> = ({ messages, mine, playerName, top, bottom }) => {
  const box = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const last = messages.at(-1)?.seq;
  useLayoutEffect(() => {
    const el = box.current;
    if (el && atEnd.current) el.scrollTop = el.scrollHeight;
  }, [last, bottom]);
  // The keyboard opened, or the field grew: the end stays in view
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(() => { if (atEnd.current) el.scrollTop = el.scrollHeight; });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return (
    <div
      ref={box}
      onScroll={(e) => { const el = e.currentTarget; atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60; }}
      className="custom-scrollbar flex-1 min-h-0 overflow-y-auto px-3 sm:px-4 pb-3"
    >
      {top}
      <div role="log" aria-label="الرسائل">
        {messages.map((m, i) => {
          const before = messages[i - 1];
          const newDay = !before || dayKey(before.createdAt) !== dayKey(m.createdAt);
          const own = m.from === mine;
          const who = own ? undefined : m.from === 'admin' ? m.name : playerName;
          const shownName = who && (newDay || before?.from !== m.from || before?.name !== m.name) ? who : undefined;
          return (
            <React.Fragment key={m.seq}>
              {newDay && (
                <div className="mt-4 mb-1 flex justify-center">
                  <span className="px-3 py-1 rounded-full bg-[#fef3c7] dark:bg-amber-500/15 border-[0.5px] border-[#fde68a] dark:border-amber-500/25 text-[10px] font-bold text-[#92400e] dark:text-amber-300">{dayLabel(m.createdAt)}</span>
                </div>
              )}
              <div data-support-message={m.from} className={`mt-2 flex flex-col ${own ? 'items-end' : 'items-start'}`}>
                {shownName && <span className="mb-0.5 px-1 text-[11px] font-bold text-[#065f46] dark:text-holyEmerald-300">{shownName}</span>}
                <div className={`max-w-[84%] sm:max-w-[74%] px-3 py-2 rounded-[16px] shadow-xs ${
                  own ? 'bg-[#064e3b] dark:bg-holyEmerald-800 text-white rounded-tl-[5px]'
                    : 'bg-white dark:bg-obsidian-850 text-[#1c1917] dark:text-regalGold-100 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 rounded-tr-[5px]'
                }`}>
                  <p dir="auto" className="text-[14.5px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{m.body}</p>
                  <span className={`mt-0.5 block text-left text-[10px] tabular-nums ${own ? 'text-white/70' : 'text-[#78716c] dark:text-regalGold-300/70'}`}>{timeLabel(m.createdAt)}</span>
                </div>
              </div>
            </React.Fragment>
          );
        })}
      </div>
      {bottom}
    </div>
  );
};

/** One number for one text: after a lost answer the same text goes with the same number, and is saved once. */
export function useClientId() {
  const kept = useRef<{ text: string; id: string } | null>(null);
  return (text: string) => {
    if (kept.current?.text !== text) kept.current = { text, id: crypto.randomUUID() };
    return kept.current.id;
  };
}

/** The text stays in the field until the server has it. send answers with the error, or null. */
export const SupportComposer: React.FC<{
  send: (clientId: string, text: string) => Promise<string | null>; quick?: readonly string[];
}> = ({ send, quick }) => {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const clientId = useClientId();
  const clean = text.trim();
  const tooLong = [...clean].length > SUPPORT_TEXT_MAX;
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
  }, [text]);
  const submit = async () => {
    if (!clean || tooLong || sending) return;
    setSending(true);
    setError(null);
    const failed = await send(clientId(clean), clean);
    setSending(false);
    setError(failed);
    // What was written meanwhile stays
    if (!failed) setText((now) => (now.trim() === clean ? '' : now));
  };
  return (
    <form
      onSubmit={(e) => { e.preventDefault(); void submit(); }}
      className="shrink-0 px-3 pt-2 pb-[max(0.625rem,env(safe-area-inset-bottom))] bg-white dark:bg-obsidian-900 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15"
    >
      {quick && (
        <div aria-label="ردود جاهزة" role="group" className="scrollbar-none mb-2 flex gap-1.5 overflow-x-auto">
          {quick.map((q) => (
            <button key={q} type="button" onClick={() => { setText(q); field.current?.focus(); }}
              className="shrink-0 min-h-9 px-3 rounded-full bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[11px] font-bold text-[#57534e] dark:text-regalGold-200 cursor-pointer">{q}</button>
          ))}
        </div>
      )}
      {(error || tooLong) && <p role="alert" className="mb-1.5 px-1 text-[11px] font-bold text-[#b91c1c] dark:text-rose-300">{error ?? `النص أطول من ${SUPPORT_TEXT_MAX} حرف`}</p>}
      <div className="flex items-end gap-2">
        <textarea
          ref={field} rows={1} value={text} dir={text ? 'auto' : 'rtl'}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || window.matchMedia?.('(pointer: coarse)').matches) return;
            e.preventDefault();
            void submit();
          }}
          placeholder="اكتب رسالة..." aria-label="رسالتك"
          className="scrollbar-none flex-1 min-w-0 min-h-11 px-3.5 py-2.5 resize-none rounded-[16px] bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-base sm:text-sm leading-relaxed text-right text-[#1c1917] dark:text-regalGold-100 placeholder:text-[#a8a29e] focus:outline-none focus:border-[#065f46]"
        />
        <button type="submit" disabled={!clean || tooLong || sending} aria-label="إرسال"
          className="w-11 h-11 shrink-0 rounded-full bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white flex items-center justify-center transition active:scale-95 cursor-pointer disabled:opacity-40 disabled:cursor-default">
          {sending ? <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" /> : <SendHorizontal className="w-5 h-5 rotate-180" aria-hidden="true" />}
        </button>
      </div>
    </form>
  );
};
