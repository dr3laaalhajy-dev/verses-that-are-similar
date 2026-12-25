import React, { useRef, useState } from 'react';
import { ListChecks, Loader2, Plus, SendHorizontal, X } from 'lucide-react';
import {
  POLL_OPTIONS_MAX, POLL_OPTIONS_MIN, POLL_OPTION_MAX, POLL_QUESTION_MAX, pollLine, samePollOption, type PollDuration, type PollText,
} from '../../../api/_lib/chatContent';
import { appConfirm } from '../../lib/appDialog';
import { newClientId } from '../../lib/chatStore';
import type { NewPoll } from '../../lib/groupStore';
import { Pick } from './GroupManage';
import { Sheet } from '../profile/PlayerSafetySheets';

const FIELD = 'w-full rounded-[12px] bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-sm text-right text-[#1c1917] dark:text-regalGold-100 placeholder:text-[#a8a29e] focus:outline-none focus:border-[#065f46] dark:focus:border-holyEmerald-400';
const LABEL = 'mb-1.5 block text-xs font-bold text-[#57534e] dark:text-regalGold-300/80';
const DURATIONS: { value: PollDuration; label: string }[] = [{ value: 'hour', label: 'ساعة' }, { value: 'day', label: 'يوم' }, { value: 'week', label: 'أسبوع' }, { value: 'none', label: 'بلا موعد' }];
const lengthOf = (text: string) => [...pollLine(text)].length;

/** What is to be put right before it is sent, or null. The server checks the same. Empty rows are left out, not an error. */
export function pollProblem({ question, options }: PollText): string | null {
  const filled = options.map(pollLine).filter(Boolean);
  if (!pollLine(question)) return 'اكتب السؤال أولاً';
  if (lengthOf(question) > POLL_QUESTION_MAX) return `السؤال أطول من ${POLL_QUESTION_MAX} حرف`;
  if (filled.length < POLL_OPTIONS_MIN) return 'اكتب خيارين على الأقل';
  if (filled.some((o) => lengthOf(o) > POLL_OPTION_MAX)) return `أحد الخيارات أطول من ${POLL_OPTION_MAX} حرفاً`;
  if (filled.some((o, i) => filled.slice(0, i).some((x) => samePollOption(x, o)))) return 'كتبت الخيار نفسه مرتين';
  return null;
}

/** Near the end, or past it. */
const Left: React.FC<{ text: string; max: number }> = ({ text, max }) => {
  const left = max - lengthOf(text);
  return left > 20 ? null : <p role="status" className={`mt-1 text-[11px] ${left < 0 ? 'font-bold text-[#b91c1c] dark:text-rose-300' : 'text-[#78716c] dark:text-regalGold-300/75'}`}>{left < 0 ? `أطول من المسموح بـ ${-left} حرف` : `بقي ${left} حرف`}</p>;
};

/** Making a poll. create answers null, or what to tell the player: then what was written stays. */
export const PollSheet: React.FC<{ create: (poll: NewPoll) => Promise<string | null>; onClose: () => void; onDone: () => void }> = ({ create, onClose, onDone }) => {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState<{ key: number; text: string }[]>([{ key: 1, text: '' }, { key: 2, text: '' }]);
  const [multiple, setMultiple] = useState(false);
  const [duration, setDuration] = useState<PollDuration>('day');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const nextKey = useRef(3);
  const added = useRef(0);
  /** The same number while what is sent is the same: trying again after a lost answer does not make two. */
  const sent = useRef({ what: '', clientId: '' });
  const patch = (key: number, text: string) => { setError(null); setOptions((list) => list.map((o) => (o.key === key ? { ...o, text } : o))); };

  const leave = async () => {
    if (busy) return;
    const written = question.trim() || options.some((o) => o.text.trim());
    if (!written || await appConfirm('لن يُحفظ ما كتبته.', { title: 'ترك الاستطلاع', confirmLabel: 'ترك', cancelLabel: 'متابعة الكتابة' })) onClose();
  };
  const submit = async () => {
    if (busy) return;
    const text: PollText = { question: pollLine(question), options: options.map((o) => pollLine(o.text)).filter(Boolean) };
    const problem = pollProblem(text);
    if (problem) { setError(problem); return; }
    const what = JSON.stringify([text, multiple, duration]);
    if (sent.current.what !== what) sent.current = { what, clientId: newClientId() };
    setBusy(true);
    setError(null);
    const failed = await create({ ...text, multiple, duration, clientId: sent.current.clientId });
    setBusy(false);
    if (failed) setError(failed); else onDone();
  };

  return (
    <Sheet title="استطلاع جديد" icon={<ListChecks className="w-4 h-4 text-[#065f46] dark:text-holyEmerald-400" aria-hidden="true" />} onClose={() => void leave()}>
      <form onSubmit={(e) => { e.preventDefault(); void submit(); }} className="space-y-4">
        <div>
          <label htmlFor="poll-question" className={LABEL}>السؤال</label>
          <textarea id="poll-question" rows={2} dir={question ? 'auto' : 'rtl'} value={question} onChange={(e) => { setQuestion(e.target.value); setError(null); }} placeholder="اكتب سؤالك" className={`px-3.5 py-2.5 resize-none leading-relaxed ${FIELD}`} />
          <Left text={question} max={POLL_QUESTION_MAX} />
        </div>
        <div role="group" aria-label="الخيارات">
          <span className={LABEL}>الخيارات، من {POLL_OPTIONS_MIN} إلى {POLL_OPTIONS_MAX}</span>
          <ul className="space-y-2">
            {options.map((o, i) => (
              <li key={o.key}>
                <div className="flex items-center gap-1">
                  <input
                    value={o.text} dir={o.text ? 'auto' : 'rtl'} onChange={(e) => patch(o.key, e.target.value)} placeholder={`الخيار ${i + 1}`} aria-label={`الخيار ${i + 1}`} autoComplete="off"
                    ref={(el) => { if (el && added.current === o.key) { added.current = 0; el.focus(); } }}
                    // On a phone "next" would send a poll that is not finished
                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.preventDefault(); }}
                    className={`flex-1 min-w-0 h-11 px-3.5 ${FIELD}`}
                  />
                  {options.length > POLL_OPTIONS_MIN && <button type="button" onClick={() => { setError(null); setOptions((list) => list.filter((x) => x.key !== o.key)); }} aria-label={`حذف الخيار ${i + 1}`} className="w-11 h-11 shrink-0 rounded-full flex items-center justify-center text-[#78716c] dark:text-regalGold-300/75 cursor-pointer"><X className="w-4 h-4" aria-hidden="true" /></button>}
                </div>
                <Left text={o.text} max={POLL_OPTION_MAX} />
              </li>
            ))}
          </ul>
          {options.length < POLL_OPTIONS_MAX && (
            <button type="button" onClick={() => { added.current = nextKey.current; const key = nextKey.current; nextKey.current += 1; setOptions((list) => [...list, { key, text: '' }]); }} className="mt-1 min-h-11 px-2 flex items-center gap-1.5 text-xs font-bold text-[#065f46] dark:text-holyEmerald-300 cursor-pointer"><Plus className="w-4 h-4" aria-hidden="true" />إضافة خيار</button>
          )}
        </div>
        <div role="radiogroup" aria-label="كم خياراً يختار اللاعب">
          <span className={LABEL}>كم خياراً يختار اللاعب</span>
          <div className="grid grid-cols-2 gap-2"><Pick on={!multiple} label="خيار واحد" onClick={() => setMultiple(false)} /><Pick on={multiple} label="أكثر من خيار" onClick={() => setMultiple(true)} /></div>
        </div>
        <div role="radiogroup" aria-label="مدة التصويت">
          <span className={LABEL}>مدة التصويت</span>
          <div className="grid grid-cols-2 min-[380px]:grid-cols-4 gap-2">{DURATIONS.map((d) => <Pick key={d.value} on={duration === d.value} label={d.label} onClick={() => setDuration(d.value)} />)}</div>
        </div>
        <p className="text-[11px] leading-relaxed text-[#78716c] dark:text-regalGold-300/75">يرى الأعضاء عدد الأصوات فقط، ولا تظهر أسماء المصوّتين لأحد.</p>
        {error && <p role="alert" className="px-3 py-2 rounded-[10px] bg-[#fee2e2] dark:bg-rose-500/15 text-xs font-bold leading-relaxed text-[#b91c1c] dark:text-rose-300">{error}</p>}
        <button type="submit" disabled={busy} className="w-full min-h-12 rounded-[12px] bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-default">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <SendHorizontal className="w-4 h-4 rotate-180" aria-hidden="true" />}<span>إرسال الاستطلاع</span>
        </button>
      </form>
    </Sheet>
  );
};
