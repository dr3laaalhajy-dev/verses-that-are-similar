import React from 'react';
import { Check, X } from 'lucide-react';

/** unopened: the challenge is hidden. doing: it is being played. ready: done, the chest waits. claimed: the points are in. */
export type GiftStage = 'unopened' | 'doing' | 'ready' | 'claimed';

interface GiftTicketProps {
  stage: GiftStage;
  titleId?: string;
  /** The animated chest. It keeps its place in every stage, so its movement is never cut. */
  chest: React.ReactNode;
  challenge: string;
  category?: string;
  attempt: number;
  points: number;
  maxPoints: number;
  /** Ready to read, such as "٢ من ٥". */
  progressText: string;
  progressPercent: number;
  timeLeft: string;
  playLabel: string;
  onReveal: () => void;
  onPlay: () => void;
  onClaim: () => void;
  onClose: () => void;
}

const digits = (n: number | string) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);

const ORDINALS = ['الأولى', 'الثانية', 'الثالثة', 'الرابعة', 'الخامسة', 'السادسة', 'السابعة', 'الثامنة', 'التاسعة', 'العاشرة'];
const attemptName = (n: number) => `المحاولة ${ORDINALS[n - 1] ?? digits(n)}`;

/** The two bites of a ticket, cut out of the edge where its parts meet. */
const bites = (edge: '0' | '100%'): React.CSSProperties => {
  const half = (x: '0' | '100%') => `radial-gradient(circle 11px at ${x} ${edge}, transparent 98%, #000) ${x === '0' ? 'left' : 'right'} / 51% 100% no-repeat`;
  const mask = `${half('0')}, ${half('100%')}`;
  return { mask, WebkitMask: mask };
};

const PAPER = 'bg-[#fffdf8] dark:bg-obsidian-900';
const MUTED = 'text-[#756d62] dark:text-zinc-400';
const MAIN = 'w-full min-h-12 mt-3.5 px-4 py-3 rounded-[15px] bg-[#0b4a39] hover:bg-[#0d5743] dark:bg-emerald-700 dark:hover:bg-emerald-600 text-white text-base font-bold transition-colors active:scale-[0.99] cursor-pointer';

const Line: React.FC<{ id: string; label: string; children: React.ReactNode }> = ({ id, label, children }) => (
  <div data-gift-line={id} className="flex items-center justify-between gap-3 py-1">
    <span className={`text-sm ${MUTED}`}>{label}</span>
    <b className="text-[17px] font-bold tabular-nums">{children}</b>
  </div>
);

/** The window of the daily gift: a gift ticket, the chest above and the reward on the part that tears off. */
export const GiftTicket: React.FC<GiftTicketProps> = (p) => {
  const { stage } = p;
  const title = {
    unopened: 'هدية اليوم',
    doing: p.challenge,
    ready: 'أنجزت تحدي اليوم',
    claimed: 'استلمت هدية اليوم',
  }[stage];
  const under = {
    unopened: 'افتحها لتعرف تحدي اليوم',
    doing: p.attempt > 1 ? attemptName(p.attempt) : 'أكمله لتفتح الصندوق',
    ready: 'افتح الصندوق واستلم مكافأتك',
    claimed: `${p.category ? `${p.category}، ` : ''}من ${attemptName(p.attempt)}`,
  }[stage];

  return (
    <div data-gift-ticket={stage} className="w-full text-[#26231f] dark:text-zinc-100">
      <div className={`relative rounded-t-[26px] px-6 pt-6 pb-6 text-center ${PAPER}`} style={bites('100%')}>
        <button
          type="button"
          onClick={p.onClose}
          aria-label="إغلاق"
          className={`absolute left-3 top-3 z-10 w-11 h-11 rounded-full flex items-center justify-center hover:bg-[#f3eee2] dark:hover:bg-zinc-800 transition-colors cursor-pointer ${MUTED}`}
        >
          <X className="w-5 h-5" aria-hidden="true" />
        </button>
        <div className="w-48 h-48 mx-auto">{p.chest}</div>
        <h3 id={p.titleId} className="text-xl font-bold leading-normal">{title}</h3>
        <p className={`mt-1 text-[15px] leading-relaxed ${MUTED}`}>{under}</p>
      </div>

      <div className={`relative -mt-px rounded-b-[26px] px-6 pt-4 pb-6 ${PAPER}`} style={bites('0')}>
        <span aria-hidden="true" className="absolute top-0 inset-x-5 border-t-2 border-dashed border-[#e5dece] dark:border-zinc-700" />

        {stage === 'claimed' ? (
          <>
            <Line id="earned" label="أُضيف إلى رصيدك">
              <span className="flex items-center gap-1.5 text-[#0b5a45] dark:text-emerald-300">
                <Check className="w-5 h-5" aria-hidden="true" />
                {digits(p.points)} نقطة
              </span>
            </Line>
            <Line id="next" label="الصندوق القادم بعد"><span dir="ltr">{p.timeLeft}</span></Line>
          </>
        ) : (
          <Line id="reward" label="المكافأة">{stage === 'unopened' ? `حتى ${digits(p.maxPoints)}` : digits(p.points)} نقطة</Line>
        )}

        {stage === 'doing' && (
          <>
            <Line id="progress" label="التقدم">{p.progressText}</Line>
            <div
              role="progressbar"
              aria-label="التقدم في تحدي اليوم"
              aria-valuenow={p.progressPercent}
              aria-valuemin={0}
              aria-valuemax={100}
              className="mt-1.5 h-1.5 rounded-full bg-[#ece5d5] dark:bg-zinc-800 overflow-hidden"
            >
              <div className="h-full rounded-full bg-[#0b5a45] dark:bg-emerald-400 transition-[width] duration-500" style={{ width: `${p.progressPercent}%` }} />
            </div>
          </>
        )}

        {stage === 'unopened' && <button type="button" onClick={p.onReveal} className={MAIN}>افتح واكشف التحدي</button>}
        {stage === 'doing' && <button type="button" onClick={p.onPlay} className={MAIN}>{p.playLabel}</button>}
        {stage === 'ready' && <button type="button" onClick={p.onClaim} className={MAIN}>افتح الصندوق</button>}
        {stage === 'claimed' && (
          <button
            type="button"
            onClick={p.onClose}
            className="w-full min-h-12 mt-3.5 px-4 py-3 rounded-[15px] border border-[#e5dece] dark:border-zinc-700 hover:bg-[#f8f3e7] dark:hover:bg-zinc-800 text-base font-bold transition-colors cursor-pointer"
          >
            إغلاق
          </button>
        )}
      </div>
    </div>
  );
};
