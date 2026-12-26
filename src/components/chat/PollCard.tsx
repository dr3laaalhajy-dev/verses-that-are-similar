import React, { useEffect, useId, useState } from 'react';
import { Check, CircleCheck, CircleStop, CircleX, Info, Loader2, Lock, Pencil, Timer, Undo2 } from 'lucide-react';
import type { PollText } from '../../../api/_lib/chatContent';
import type { PollResult } from '../../lib/groupStore';
import { dayLabel, timeLabel, untilLabel } from './chatFormat';
import { serverNow } from '../../lib/serverClock';
import { PollLogo } from './PollLogo';
import { answeredLabel, countdown, votersLabel } from './groupFormat';

const MAIN = 'min-h-11 px-3 rounded-[12px] bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-default';
const OTHER = 'min-h-11 px-2 rounded-[12px] bg-white dark:bg-obsidian-800 border-[0.5px] border-[#cfc6ae] dark:border-regalGold-500/30 text-[#1c1917] dark:text-regalGold-100 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-default';
const SMALL = 'mt-2 text-[11px] leading-[18px] text-[#57534e] dark:text-regalGold-300/80';
/** A longer timer than this fires at once. */
const TIMER_MAX = 2 ** 31 - 1;

/** True from the moment of its date, also while the card is on the screen and nothing is asked. */
function useEnded(closesAt: string | null | undefined): boolean {
  const left = () => (closesAt ? Date.parse(closesAt) - serverNow() : Infinity);
  const [, again] = useState(0);
  useEffect(() => {
    const ms = left();
    if (ms <= 0 || ms === Infinity) return undefined;
    const timer = setTimeout(() => again((n) => n + 1), Math.min(ms + 50, TIMER_MAX));
    return () => clearTimeout(timer);
  });
  return left() <= 0;
}

/** What is left, second by second. The card itself is drawn again only at the end. Not read out at each second. */
const Countdown: React.FC<{ closesAt: string }> = ({ closesAt }) => {
  const [, again] = useState(0);
  const ms = Math.max(0, Date.parse(closesAt) - serverNow());
  useEffect(() => {
    if (ms <= 0) return undefined;
    const timer = setTimeout(() => again((n) => n + 1), (ms % 1000) + 10);
    return () => clearTimeout(timer);
  });
  const seconds = Math.ceil(ms / 1000);
  const { days, clock } = countdown(seconds);
  return (
    <span role="timer" aria-label="الوقت المتبقي" data-poll-left={seconds} className={`shrink-0 inline-flex items-center gap-1 px-2 h-6 rounded-full text-xs font-bold tabular-nums ${seconds <= 10 ? 'bg-[#fee2e2] dark:bg-rose-500/15 text-[#b91c1c] dark:text-rose-300' : 'bg-[#f3f1ea] dark:bg-obsidian-800 text-[#065f46] dark:text-holyEmerald-300'}`}>
      <Timer className="w-3.5 h-3.5" aria-hidden="true" />{days && <span>{days} و</span>}<bdi dir="ltr">{clock}</bdi>
    </span>
  );
};

/** Of the players who voted: with several choices the parts are more than the whole. */
export const pollShare = (count: number, voters: number): number => (voters > 0 ? Math.round((count / voters) * 100) : 0);

export function pollState(r: PollResult, ended: boolean): string {
  // Closed early or by its date: the server does not say which
  if (ended || r.closed) return r.closesAt ? `مغلق، وموعد انتهائه ${ended ? `${dayLabel(r.closesAt)} ${timeLabel(r.closesAt)}` : untilLabel(r.closesAt)}` : 'مغلق';
  return r.closesAt ? `مفتوح حتى ${untilLabel(r.closesAt)}` : 'مفتوح بلا موعد';
}

/** What is behind the mark in the corner of the card: until when, what may be chosen, and that no names are shown. */
export function pollNotes(r: PollResult, ended: boolean, quiz: boolean): string[] {
  const open = !ended && !r.closed;
  return [
    pollState(r, ended),
    ...(!open ? [] : quiz ? ['لك جواب واحد، ولا يمكن تغييره بعد إرساله'] : [r.maxChoices > 1 ? `يمكنك اختيار ${r.maxChoices} خيارات على الأكثر`.replace('2 خيارات', 'خيارين') : 'لك خيار واحد', 'يمكنك تغيير صوتك أو سحبه قبل الإغلاق']),
    quiz ? 'لا تظهر أسماء من أجابوا' : 'لا تظهر أسماء المصوّتين',
  ];
}

export interface PollCardProps {
  id: string;
  poll: PollText;
  /** undefined: the server did not say how it stands. The words are still read. */
  result?: PollResult;
  /** All the choices now; [] takes the vote back. False: refused. undefined: this player may not vote. */
  onVote?: (id: string, choices: number[]) => Promise<boolean>;
  /** undefined: this player may not close it. */
  onClose?: (id: string) => Promise<void>;
}

/** A poll inside its bubble, or a question with a right answer: one answer, for good, and then the right one is shown. Numbers only: who voted is told to nobody. */
export const PollCard: React.FC<PollCardProps> = ({ id, poll, result, onVote, onClose }) => {
  const ended = useEnded(result?.closesAt);
  const closed = ended || result?.closed === true;
  const mine = result?.mine ?? [];
  const [picked, setPicked] = useState<number[]>([]);
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [noted, setNoted] = useState(false);
  const notesId = useId();
  const quiz = Boolean(result?.quiz ?? poll.quiz);
  /** The right one, from the server only: after my answer, when it is closed, or because I wrote the question. */
  const right = result?.answer;
  const many = !quiz && (result?.maxChoices ?? 1) > 1;
  const full = many && picked.length >= (result?.maxChoices ?? 1);
  const canVote = Boolean(result && onVote && !closed && !(quiz && right !== undefined));
  /** The choices are fields now: not voted yet, or changing it. */
  const picking = canVote && ((changing && !quiz) || mine.length === 0);
  const send = async (choices: number[]) => {
    if (busy || !onVote) return;
    setBusy(true);
    try { if (await onVote(id, choices)) { setChanging(false); setPicked([]); } } finally { setBusy(false); }
  };
  const close = async () => {
    if (busy || !onClose) return;
    setBusy(true);
    try { await onClose(id); } finally { setBusy(false); }
  };
  const pick = (n: number, on: boolean) => setPicked((now) => (!many ? [n] : !on ? now.filter((x) => x !== n) : full ? now : [...now, n]));
  const kind = quiz ? 'سؤال' : !many ? 'استطلاع' : result!.maxChoices >= poll.options.length ? 'استطلاع، يمكن اختيار أكثر من خيار' : `استطلاع، اختر حتى ${result!.maxChoices}`;
  const same = picked.length === mine.length && picked.every((n) => mine.includes(n));

  return (
    <div data-poll={!result ? 'unknown' : closed ? 'closed' : 'open'} role="group" aria-label={`${quiz ? 'سؤال' : 'استطلاع'}: ${poll.question}`} dir="rtl" className="py-0.5 text-right text-[#1c1917] dark:text-regalGold-100">
      <div className="flex items-start gap-2.5">
        <PollLogo quiz={quiz} closed={closed} />
        <div className="flex-1 min-w-0">
          <p className="text-[11px] leading-4 text-[#57534e] dark:text-regalGold-300/80">{kind}</p>
          <p dir="auto" className="text-right text-sm font-bold leading-relaxed [overflow-wrap:anywhere]">{poll.question}</p>
        </div>
        {result && (
          <button type="button" onClick={() => setNoted((on) => !on)} aria-expanded={noted} aria-controls={noted ? notesId : undefined} aria-label={quiz ? 'تفاصيل السؤال' : 'تفاصيل الاستطلاع'} className="h-11 -mt-2 shrink-0 flex items-center cursor-pointer">
            <span aria-hidden="true" className={`h-7 px-2.5 rounded-full inline-flex items-center gap-1 text-[11px] font-bold ${noted ? 'bg-[#064e3b] dark:bg-holyEmerald-600 text-white' : 'bg-[#e6efea] dark:bg-holyEmerald-500/15 text-[#064e3b] dark:text-holyEmerald-300'}`}><Info className="w-3.5 h-3.5" />تفاصيل</span>
          </button>
        )}
      </div>
      {result && noted && (
        <ul id={notesId} data-poll-notes className="mt-2 px-3 py-2 rounded-[10px] bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 space-y-1 text-[11px] leading-[18px] text-[#44403c] dark:text-regalGold-200">
          {pollNotes(result, ended, quiz).map((note) => <li key={note}>{note}</li>)}
        </ul>
      )}
      <div role={picking && !many ? 'radiogroup' : 'group'} aria-label="الخيارات" className="mt-2.5 space-y-1.5">
        {poll.options.map((option, i) => {
          const n = i + 1;
          const on = picking ? picked.includes(n) : mine.includes(n);
          const count = result?.counts?.[i] ?? 0;
          const isRight = right === n;
          const isWrong = right !== undefined && !isRight && mine.includes(n);
          const share = pollShare(count, result?.voters ?? 0);
          const body = (
            <>
              {result?.counts && (
                <span aria-hidden="true" data-poll-bar={n} style={{ width: `${share}%` }} className={`absolute inset-y-0 right-0 transition-[width] duration-300 motion-reduce:transition-none ${isRight ? 'bg-[#a7f3d0] dark:bg-holyEmerald-500/35' : isWrong ? 'bg-[#fecaca] dark:bg-rose-500/30' : mine.includes(n) ? 'bg-[#c4e6d7] dark:bg-holyEmerald-500/30' : 'bg-[#efece4] dark:bg-obsidian-700'}`} />
              )}
              <span className="relative flex items-start gap-2">
                {right !== undefined ? (
                  <span aria-hidden="true" className="mt-0.5 w-5 h-5 shrink-0">{isRight ? <CircleCheck className="w-5 h-5 text-[#047857] dark:text-holyEmerald-300" /> : isWrong && <CircleX className="w-5 h-5 text-[#b91c1c] dark:text-rose-300" />}</span>
                ) : (picking || mine.length > 0) && (
                  <span aria-hidden="true" className={`mt-0.5 w-5 h-5 shrink-0 flex items-center justify-center border-[1.5px] ${many ? 'rounded-[6px]' : 'rounded-full'} ${
                    on ? 'bg-[#064e3b] dark:bg-holyEmerald-600 border-transparent text-white' : picking ? 'border-[#a8a29e] dark:border-regalGold-300/50' : 'border-transparent'
                  }`}>{on && <Check className="w-3.5 h-3.5" />}</span>
                )}
                <span dir="auto" className={`flex-1 min-w-0 text-right text-[13px] leading-6 [overflow-wrap:anywhere] ${isRight ? 'font-bold text-[#047857] dark:text-holyEmerald-300' : isWrong ? 'font-bold text-[#b91c1c] dark:text-rose-300' : on ? 'font-bold' : ''}`}>{option}</span>
                {isRight && <span className="sr-only">، الجواب الصحيح</span>}
                {!picking && on && <span className="sr-only">{quiz ? '، جوابك' : '، خيارك'}</span>}
                {result?.counts && <span className="shrink-0 text-[11px] leading-6 tabular-nums text-[#57534e] dark:text-regalGold-300/80"><span className="sr-only">، الأصوات: </span><b className="text-[#1c1917] dark:text-regalGold-100">{count}</b> <bdi>({share}%)</bdi></span>}
              </span>
            </>
          );
          const box = `relative block min-h-11 px-2.5 py-2.5 rounded-[12px] overflow-hidden bg-white dark:bg-obsidian-850 border ${isRight ? 'border-[#059669] dark:border-holyEmerald-400' : isWrong ? 'border-[#dc2626] dark:border-rose-400' : on ? 'border-[#064e3b] dark:border-holyEmerald-400' : 'border-[#e5e2da] dark:border-regalGold-500/20'}`;
          return picking ? (
            <label key={n} className={`${box} cursor-pointer has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#065f46] dark:has-[:focus-visible]:ring-holyEmerald-400`}>
              <input type={many ? 'checkbox' : 'radio'} name={`poll-${id}`} checked={on} disabled={busy || (full && !on)} onChange={(e) => pick(n, e.target.checked)} className="absolute top-2 right-2 w-5 h-5 opacity-0 cursor-pointer" />
              {body}
            </label>
          ) : <div key={n} data-poll-mine={on ? n : undefined} className={box}>{body}</div>;
        })}
      </div>
      {picking ? (
        <div className="mt-2 flex gap-2">
          <button type="button" onClick={() => void send(picked)} disabled={busy || picked.length === 0 || (changing && same)} className={`flex-1 ${MAIN}`}>
            {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Check className="w-4 h-4" aria-hidden="true" />}<span>{quiz ? 'إرسال الجواب' : changing ? 'حفظ' : 'تصويت'}</span>
          </button>
          {changing && <button type="button" onClick={() => { setChanging(false); setPicked([]); }} disabled={busy} className={`flex-1 ${OTHER}`}>إلغاء</button>}
        </div>
      ) : canVote && !quiz && (
        <div className="mt-2 flex gap-2">
          <button type="button" onClick={() => { setPicked(mine); setChanging(true); }} disabled={busy} className={`flex-1 ${OTHER}`}><Pencil className="w-4 h-4 shrink-0" aria-hidden="true" />تغيير الصوت</button>
          <button type="button" onClick={() => void send([])} disabled={busy} className={`flex-1 ${OTHER}`}>{busy ? <Loader2 className="w-4 h-4 shrink-0 animate-spin" aria-hidden="true" /> : <Undo2 className="w-4 h-4 shrink-0" aria-hidden="true" />}سحب الصوت</button>
        </div>
      )}
      {quiz && right !== undefined && mine.length > 0 && (
        <p role="status" data-quiz-verdict={mine.includes(right) ? 'right' : 'wrong'} className={`mt-2 px-3 py-2 rounded-[10px] text-xs font-bold leading-relaxed ${mine.includes(right) ? 'bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-200' : 'bg-[#fee2e2] dark:bg-rose-500/15 text-[#b91c1c] dark:text-rose-300'}`}>
          {mine.includes(right) ? 'جوابك صحيح، أحسنت' : <>جوابك غير صحيح. الصحيح: <bdi>{poll.options[right - 1]}</bdi></>}
        </p>
      )}
      {!result ? <p className={SMALL}>تعذر عرض النتيجة الآن.</p> : (
        <div className={`${SMALL} flex flex-wrap items-center gap-x-2 gap-y-1`}>
          {closed ? <span role="status" className="shrink-0 inline-flex items-center gap-1 font-bold"><Lock className="w-3.5 h-3.5" aria-hidden="true" />مغلق</span> : result.closesAt && <Countdown closesAt={result.closesAt} />}
          <span>{quiz
            ? closed && right === undefined ? 'يظهر الجواب الصحيح بعد لحظات' : answeredLabel(result.voters, right ? result.counts?.[right - 1] ?? 0 : null)
            : closed && result.voters === 0 ? 'لم يصوّت أحد' : votersLabel(result.voters)}</span>
        </div>
      )}
      {result && onClose && !closed && (
        <button type="button" onClick={() => void close()} disabled={busy} className="mt-1 w-full min-h-11 rounded-[12px] text-xs font-bold text-[#b91c1c] dark:text-rose-300 flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-default">
          <CircleStop className="w-4 h-4" aria-hidden="true" />{quiz ? 'إغلاق السؤال' : 'إغلاق الاستطلاع'}
        </button>
      )}
    </div>
  );
};
