import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Loader2, Search } from 'lucide-react';
import { chatStore, type ChatMessage, type ChatPlayer, type SearchAnswer } from '../../lib/chatStore';
import { shortText } from '../../lib/chatChallenge';
import { listTimeLabel } from './chatFormat';

const WAIT_MS = 450;
export const SEARCH_NOTE = 'px-6 py-10 text-center text-xs leading-relaxed text-[#78716c] dark:text-regalGold-300/75';

/** Asks once the writing pauses. An answer to older words is dropped. */
export function useSearchAnswer<T>(wanted: string, ask: (words: string) => Promise<SearchAnswer<T>>) {
  const [answer, setAnswer] = useState<SearchAnswer<T> | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setAnswer(null);
    setBusy(wanted.length > 1);
    if (wanted.length < 2) return;
    let old = false;
    const timer = setTimeout(async () => {
      const found = await ask(wanted);
      if (old) return;
      setAnswer(found);
      setBusy(false);
    }, WAIT_MS);
    return () => { old = true; clearTimeout(timer); };
  }, [wanted, ask]);
  return { answer, busy };
}

export const MessageResult: React.FC<{ message: ChatMessage; from: string; onClick: () => void }> = ({ message, from, onClick }) => (
  <li>
    <button type="button" onClick={onClick} className="w-full px-4 py-3 text-right hover:bg-white dark:hover:bg-obsidian-900 cursor-pointer">
      <span className="flex items-baseline justify-between gap-2 text-[11px] text-[#78716c] dark:text-regalGold-300/70">
        <span className="font-bold text-[#065f46] dark:text-holyEmerald-400 truncate">{from}</span>
        <span className="shrink-0 tabular-nums">{listTimeLabel(message.createdAt)}</span>
      </span>
      <span dir="auto" className="mt-1 block text-sm leading-relaxed line-clamp-2 [overflow-wrap:anywhere] text-[#1c1917] dark:text-regalGold-100">{shortText(message.body)}</span>
    </button>
  </li>
);

/** Over the conversation. Choosing a result goes to its message. */
export const ChatSearch: React.FC<{ player: ChatPlayer; onClose: () => void; onChoose: (seq: number) => void }> = ({ player, onClose, onChoose }) => {
  const [text, setText] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const wanted = text.trim();

  useEffect(() => { field.current?.focus({ preventScroll: true }); }, []);
  const ask = useCallback((words: string) => chatStore.search(player.id, words), [player.id]);
  const { answer, busy } = useSearchAnswer(wanted, ask);

  return (
    <div data-chat-search className="absolute inset-0 z-20 flex flex-col bg-[#fdfbf7] dark:bg-obsidian-950">
      <header className="shrink-0 h-[60px] px-3 flex items-center gap-2 bg-white dark:bg-obsidian-900 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
        <button type="button" onClick={onClose} aria-label="رجوع إلى المحادثة" className="w-10 h-10 shrink-0 rounded-full flex items-center justify-center hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 cursor-pointer"><ArrowRight className="w-5 h-5" aria-hidden="true" /></button>
        <label className="flex-1 min-w-0 h-10 px-3 flex items-center gap-2 rounded-full bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 focus-within:border-[#065f46] dark:focus-within:border-holyEmerald-400">
          <Search className="w-4 h-4 shrink-0 text-[#78716c] dark:text-regalGold-300/75" aria-hidden="true" />
          <input
            ref={field} value={text} maxLength={100} enterKeyHint="search" onChange={(e) => setText(e.target.value)}
            placeholder="ابحث في المحادثة" aria-label={`البحث في المحادثة مع ${player.name}`}
            className="flex-1 min-w-0 bg-transparent text-sm text-right text-[#1c1917] dark:text-regalGold-100 placeholder:text-[#a8a29e] focus:outline-none"
          />
        </label>
      </header>
      <div role="status" aria-live="polite" className="custom-scrollbar flex-1 min-h-0 overflow-y-auto">
        {busy ? <div className="py-10 flex justify-center"><Loader2 aria-label="جاري البحث" className="w-6 h-6 text-[#064e3b] dark:text-holyEmerald-400 animate-spin" /></div>
          : !answer ? <p className={SEARCH_NOTE}>اكتب حرفين أو أكثر من الرسالة التي تبحث عنها.</p>
            : answer.error ? <p className={SEARCH_NOTE}>{answer.error}</p>
              : answer.results.length === 0 ? <p className={SEARCH_NOTE}>لا توجد رسالة فيها "{wanted}".</p>
                : (
                  <ul className="divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15">
                    {answer.results.map((m) => (
                      <MessageResult key={m.seq} message={m} from={m.mine ? 'أنت' : player.name} onClick={() => onChoose(m.seq)} />
                    ))}
                    {answer.partial && <li className={SEARCH_NOTE}>هذه أحدث النتائج. اكتب كلمة أدق لتضييق البحث.</li>}
                  </ul>
                )}
      </div>
    </div>
  );
};
