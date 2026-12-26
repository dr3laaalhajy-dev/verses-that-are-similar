import React, { useRef, useState } from 'react';
import { CircleCheck, Loader2, Minus, Plus, SendHorizontal, Timer, X } from 'lucide-react';
import {
  POLL_OPTIONS_MAX, POLL_OPTIONS_MIN, POLL_OPTION_MAX, POLL_QUESTION_MAX, POLL_SECONDS_MAX, POLL_SECONDS_MIN, pollLine, samePollOption, type PollText,
} from '../../../api/_lib/chatContent';
import { appConfirm } from '../../lib/appDialog';
import { newClientId } from '../../lib/chatStore';
import type { NewPoll } from '../../lib/groupStore';
import { PollIcon, QuizIcon } from './PollLogo';
import { durationLabel } from './groupFormat';
import { Sheet } from '../profile/PlayerSafetySheets';

const FIELD = 'w-full rounded-[11px] bg-white dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-sm text-right text-[#1c1917] dark:text-regalGold-100 placeholder:text-[#a8a29e] focus:outline-none focus:border-[#065f46] dark:focus:border-holyEmerald-400';
const BOX = 'p-3 rounded-[14px] bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20';
const LABEL = 'block text-xs font-bold text-[#57534e] dark:text-regalGold-300/80';
const STEP = 'w-11 h-11 shrink-0 rounded-full bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-300 flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-default';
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

/** The seconds of what was typed, also in Arabic digits; null while it is not a time that is taken. */
export function secondsOf(typed: string, unit: 'seconds' | 'minutes'): number | null {
  const plain = typed.trim().replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0));
  const n = /^\d{1,6}$/.test(plain) ? Number(plain) * (unit === 'minutes' ? 60 : 1) : 0;
  return n >= POLL_SECONDS_MIN && n <= POLL_SECONDS_MAX ? n : null;
}

/**
 * Making a poll, or a question with a right answer, written inside the card as the members will see it. create answers null,
 * or what to tell the player: then what was written stays.
 */
export const PollSheet: React.FC<{ create: (poll: NewPoll) => Promise<string | null>; onClose: () => void; onDone: () => void; startQuiz?: boolean }> = ({ create, onClose, onDone, startQuiz = false }) => {
  const [quiz, setQuiz] = useState(startQuiz);
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState<{ key: number; text: string }[]>([{ key: 1, text: '' }, { key: 2, text: '' }]);
  /** The key of the right option. */
  const [right, setRight] = useState<number | null>(null);
  const [most, setMost] = useState(1);
  const [typed, setTyped] = useState('60');
  const [unit, setUnit] = useState<'seconds' | 'minutes'>('minutes');
  const [endless, setEndless] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const nextKey = useRef(3);
  const added = useRef(0);
  /** The same number while what is sent is the same: trying again after a lost answer does not make two. */
  const sent = useRef({ what: '', clientId: '' });
  const patch = (key: number, text: string) => { setError(null); setOptions((list) => list.map((o) => (o.key === key ? { ...o, text } : o))); };
  const filled = options.filter((o) => pollLine(o.text));
  /** Never more than the options that are written. */
  const limit = Math.max(POLL_OPTIONS_MIN, filled.length);
  const maxChoices = quiz ? 1 : Math.min(most, limit);
  const seconds = secondsOf(typed, unit);
  const ends = endless ? 'بلا موعد' : seconds ? `ينتهي بعد ${durationLabel(seconds)}` : 'اكتب المدة';

  const leave = async () => {
    if (busy) return;
    const written = question.trim() || options.some((o) => o.text.trim());
    if (!written || await appConfirm('لن يُحفظ ما كتبته.', { title: quiz ? 'ترك السؤال' : 'ترك الاستطلاع', confirmLabel: 'ترك', cancelLabel: 'متابعة الكتابة' })) onClose();
  };
  const submit = async () => {
    if (busy) return;
    const text = { question: pollLine(question), options: filled.map((o) => pollLine(o.text)) };
    const answer = filled.findIndex((o) => o.key === right) + 1;
    const problem = pollProblem(text) ?? (quiz && !answer ? 'اضغط الدائرة بجانب الجواب الصحيح' : null)
      ?? (!endless && !seconds ? `اكتب المدة رقماً صحيحاً: من ${unit === 'minutes' ? `1 إلى ${POLL_SECONDS_MAX / 60} دقيقة` : `${POLL_SECONDS_MIN} إلى ${POLL_SECONDS_MAX} ثانية`} (أسبوع)` : null);
    if (problem) { setError(problem); return; }
    const poll = { ...text, seconds: endless ? null : seconds, maxChoices, ...(quiz ? { answer } : {}) };
    const what = JSON.stringify(poll);
    if (sent.current.what !== what) sent.current = { what, clientId: newClientId() };
    setBusy(true);
    setError(null);
    const failed = await create({ ...poll, clientId: sent.current.clientId });
    setBusy(false);
    if (failed) setError(failed); else onDone();
  };

  return (
    <Sheet title={quiz ? 'سؤال جديد' : 'استطلاع جديد'} icon={quiz ? <QuizIcon className="w-4 h-4 text-[#065f46] dark:text-holyEmerald-400" aria-hidden="true" /> : <PollIcon className="w-4 h-4 text-[#065f46] dark:text-holyEmerald-400" aria-hidden="true" />} onClose={() => void leave()}>
      <form onSubmit={(e) => { e.preventDefault(); void submit(); }} className="space-y-3">
        <div role="radiogroup" aria-label="النوع" className="flex gap-1 p-1 rounded-[14px] bg-[#f3eee1] dark:bg-obsidian-850">
          {[{ value: false, label: 'استطلاع رأي', Icon: PollIcon }, { value: true, label: 'سؤال وجواب', Icon: QuizIcon }].map(({ value, label, Icon }) => (
            <button key={label} type="button" role="radio" aria-checked={quiz === value} onClick={() => { setQuiz(value); setError(null); }} className={`flex-1 min-h-11 px-2 rounded-[11px] inline-flex items-center justify-center gap-1.5 text-xs font-bold cursor-pointer transition-colors ${quiz === value ? 'bg-[#064e3b] dark:bg-holyEmerald-600 text-white' : 'text-[#57534e] dark:text-regalGold-200'}`}>
              <Icon className="w-4 h-4" aria-hidden="true" />{label}
            </button>
          ))}
        </div>
        <div data-poll-draft className="p-3 rounded-[18px] rounded-bl-[5px] bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e5e2da] dark:border-regalGold-500/20 space-y-2">
          <div>
            <textarea id="poll-question" rows={2} dir={question ? 'auto' : 'rtl'} value={question} onChange={(e) => { setQuestion(e.target.value); setError(null); }} placeholder="اكتب سؤالك هنا" aria-label="السؤال" className={`px-3 py-2.5 resize-none leading-relaxed font-bold ${FIELD}`} />
            <Left text={question} max={POLL_QUESTION_MAX} />
          </div>
          <ul aria-label={`الخيارات، من ${POLL_OPTIONS_MIN} إلى ${POLL_OPTIONS_MAX}`} className="space-y-2">
            {options.map((o, i) => {
              const isRight = quiz && right === o.key;
              return (
                <li key={o.key}>
                  <div className={`flex items-center rounded-[11px] bg-white dark:bg-obsidian-850 border-[1.5px] focus-within:border-[#065f46] dark:focus-within:border-holyEmerald-400 ${isRight ? 'border-[#059669] dark:border-holyEmerald-400' : 'border-[#e5e2da] dark:border-regalGold-500/20'}`}>
                    {quiz ? (
                      <button type="button" aria-pressed={isRight} onClick={() => { setRight(o.key); setError(null); }} aria-label={`الخيار ${i + 1} هو الجواب الصحيح`} className="w-11 h-11 shrink-0 flex items-center justify-center cursor-pointer">
                        {isRight ? <CircleCheck className="w-6 h-6 text-[#059669] dark:text-holyEmerald-300" aria-hidden="true" /> : <span aria-hidden="true" className="w-5 h-5 rounded-full border-[1.5px] border-[#a8a29e] dark:border-regalGold-300/50" />}
                      </button>
                    ) : <span aria-hidden="true" className={`w-5 h-5 mx-3 shrink-0 border-[1.5px] border-[#a8a29e] dark:border-regalGold-300/50 ${maxChoices > 1 ? 'rounded-[6px]' : 'rounded-full'}`} />}
                    <input
                      value={o.text} dir={o.text ? 'auto' : 'rtl'} onChange={(e) => patch(o.key, e.target.value)} placeholder={`الخيار ${i + 1}`} aria-label={`الخيار ${i + 1}`} autoComplete="off"
                      ref={(el) => { if (el && added.current === o.key) { added.current = 0; el.focus(); } }}
                      // On a phone "next" would send a poll that is not finished
                      onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.preventDefault(); }}
                      className="flex-1 min-w-0 h-11 pl-2 bg-transparent text-sm text-right text-[#1c1917] dark:text-regalGold-100 placeholder:text-[#a8a29e] focus:outline-none"
                    />
                    {isRight && <span className="shrink-0 px-2 text-[10px] font-bold text-[#047857] dark:text-holyEmerald-300">الصحيح</span>}
                    {options.length > POLL_OPTIONS_MIN && <button type="button" onClick={() => { setError(null); if (right === o.key) setRight(null); setOptions((list) => list.filter((x) => x.key !== o.key)); }} aria-label={`حذف الخيار ${i + 1}`} className="w-11 h-11 shrink-0 rounded-full flex items-center justify-center text-[#78716c] dark:text-regalGold-300/75 cursor-pointer"><X className="w-4 h-4" aria-hidden="true" /></button>}
                  </div>
                  <Left text={o.text} max={POLL_OPTION_MAX} />
                </li>
              );
            })}
          </ul>
          {options.length < POLL_OPTIONS_MAX && (
            <button type="button" onClick={() => { added.current = nextKey.current; const key = nextKey.current; nextKey.current += 1; setOptions((list) => [...list, { key, text: '' }]); }} className="min-h-11 px-1 flex items-center gap-1.5 text-xs font-bold text-[#065f46] dark:text-holyEmerald-300 cursor-pointer"><Plus className="w-4 h-4" aria-hidden="true" />إضافة خيار</button>
          )}
          <p className="text-[11px] leading-relaxed text-[#065f46] dark:text-holyEmerald-200">{quiz ? 'اضغط الدائرة بجانب الجواب الصحيح' : maxChoices === 1 ? 'اختر خياراً واحداً' : `اختر حتى ${maxChoices}`} · {ends}</p>
        </div>
        <div className={`grid gap-3 ${quiz ? '' : 'grid-cols-1 min-[360px]:grid-cols-2'}`}>
          {!quiz && (
            <div role="group" aria-label="كم خياراً يختار اللاعب" className={BOX}>
              <span className={LABEL}>كم خياراً يختار اللاعب</span>
              <div className="mt-2 flex items-center justify-between">
                <button type="button" disabled={maxChoices >= limit} onClick={() => setMost(maxChoices + 1)} aria-label="زيادة" className={STEP}><Plus className="w-4 h-4" aria-hidden="true" /></button>
                <output aria-live="polite" data-max-choices className="text-xl font-bold tabular-nums text-[#1c1917] dark:text-regalGold-100">{maxChoices}</output>
                <button type="button" disabled={maxChoices <= 1} onClick={() => setMost(maxChoices - 1)} aria-label="إنقاص" className={STEP}><Minus className="w-4 h-4" aria-hidden="true" /></button>
              </div>
            </div>
          )}
          <div className={BOX}>
            <label htmlFor="poll-time" className={LABEL}>المدة</label>
            <div className="mt-2 relative">
              <Timer className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 text-[#065f46] dark:text-holyEmerald-400 pointer-events-none" aria-hidden="true" />
              <input id="poll-time" type="text" inputMode="numeric" autoComplete="off" maxLength={6} disabled={endless} value={endless ? '' : typed} placeholder={endless ? 'بلا موعد' : 'مثل: 30'} onChange={(e) => { setTyped(e.target.value); setError(null); }} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} className={`h-11 pr-9 pl-3 font-bold tabular-nums disabled:opacity-60 ${FIELD}`} />
            </div>
            <div role="radiogroup" aria-label="وحدة المدة" className="mt-2 flex gap-1 p-1 rounded-[12px] bg-[#f3eee1] dark:bg-obsidian-850">
              {([['seconds', 'ثوانٍ'], ['minutes', 'دقائق']] as const).map(([value, label]) => (
                <button key={value} type="button" role="radio" aria-checked={unit === value} disabled={endless} onClick={() => { setUnit(value); setError(null); }} className={`flex-1 min-h-10 rounded-[9px] text-xs font-bold cursor-pointer disabled:opacity-50 disabled:cursor-default ${unit === value ? 'bg-[#064e3b] dark:bg-holyEmerald-600 text-white' : 'text-[#57534e] dark:text-regalGold-200'}`}>{label}</button>
              ))}
            </div>
          </div>
        </div>
        <label className="min-h-11 px-1 flex items-center gap-2.5 text-xs font-bold text-[#57534e] dark:text-regalGold-200 cursor-pointer">
          <input type="checkbox" checked={endless} onChange={(e) => { setEndless(e.target.checked); setError(null); }} className="w-5 h-5 accent-[#065f46]" />بلا موعد، حتى أغلقه بنفسي
        </label>
        <p className="text-[11px] leading-relaxed text-[#78716c] dark:text-regalGold-300/75">{quiz ? 'يجيب اللاعب مرة واحدة، ثم يظهر له إن كان جوابه صحيحاً. لا تظهر أسماء من أجابوا لأحد.' : 'يرى الأعضاء عدد الأصوات فقط، ولا تظهر أسماء المصوّتين لأحد.'}</p>
        {error && <p role="alert" className="px-3 py-2 rounded-[10px] bg-[#fee2e2] dark:bg-rose-500/15 text-xs font-bold leading-relaxed text-[#b91c1c] dark:text-rose-300">{error}</p>}
        <button type="submit" disabled={busy} className="w-full min-h-12 rounded-[12px] bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-default">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <SendHorizontal className="w-4 h-4 rotate-180" aria-hidden="true" />}<span>{quiz ? 'إرسال السؤال' : 'إرسال الاستطلاع'}</span>
        </button>
      </form>
    </Sheet>
  );
};
