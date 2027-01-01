import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, animate, motion, useMotionValue } from 'framer-motion';
import { ChevronLeft, RotateCcw } from 'lucide-react';
import { countOne, openDhikr, readGesture, resetCount, turnDhikr, type Tasbih } from '../../lib/tasbih';

const ADHKAR = [
  { text: 'سُبْحَانَ اللَّهِ وَبِحَمْدِهِ', desc: 'مئة مرة تحط بها الخطايا وإن كانت مثل زبد البحر' },
  { text: 'أَسْتَغْفِرُ اللَّهَ وَأَتُوبُ إِلَيْهِ', desc: 'تفريج للهموم وتوسعة للرزق ومغفرة للذنوب' },
  { text: 'اللَّهُمَّ صَلِّ عَلَى مُحَمَّدٍ', desc: 'عشر صلوات من الله ورفع عشر درجات بكل مرة' },
  { text: 'لَا إِلَهَ إِلَّا اللَّهُ وَحْدَهُ لَا شَرِيكَ لَهُ', desc: 'حرز من الشيطان وعتق أربع رقاب وأفضل الذكر' },
  { text: 'سُبْحَانَ اللَّهِ وَالْحَمْدُ لِلَّهِ وَلَا إِلَهَ إِلَّا اللَّهُ وَاللَّهُ أَكْبَرُ', desc: 'أحب الكلام إلى الله وخير مما طلعت عليه الشمس' },
  { text: 'لَا حَوْلَ وَلَا قُوَّةَ إِلَّا بِاللَّهِ', desc: 'كنز من كنوز الجنة ودواء للهم والغم' },
];
const TOTAL = ADHKAR.length;

const arabicDigits = (n: number) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);

const saved = (key: string, below: number): number => {
  try {
    const n = Number(localStorage.getItem(key));
    return Number.isInteger(n) && n >= 0 && n < below ? n : 0;
  } catch {
    return 0;
  }
};

/** The new dhikr comes in the way the finger went: from the left for the next, from the right for the previous. */
const slide = {
  enter: (side: number) => ({ opacity: 0, x: -24 * side }),
  shown: { opacity: 1, x: 0 },
  leave: (side: number) => ({ opacity: 0, x: 24 * side }),
};

/** Quick tasbih: a press anywhere counts, a swipe turns to another dhikr (same direction as the Mushaf). */
export const TasbihCard: React.FC = () => {
  const [now, setNow] = useState<Tasbih>(() => ({ index: saved('tasbihIndex', TOTAL), count: saved('tasbihCount', 101) }));
  const [side, setSide] = useState(1);
  const start = useRef<{ id: number; x: number; y: number } | null>(null);
  /** The finger moved, so the click that a mouse sends after it is not a press. */
  const moved = useRef(false);
  const x = useMotionValue(0);

  useEffect(() => {
    try {
      localStorage.setItem('tasbihIndex', String(now.index));
      localStorage.setItem('tasbihCount', String(now.count));
    } catch {}
  }, [now]);

  const press = () => {
    setSide(1);
    setNow((t) => countOne(t, TOTAL));
    navigator.vibrate?.(25);
  };
  const turn = (to: 'next' | 'prev') => {
    setSide(to === 'next' ? 1 : -1);
    setNow((t) => turnDhikr(t, to, TOTAL));
  };

  const open = (index: number) => {
    setSide(index > now.index ? 1 : -1);
    setNow((t) => openDhikr(t, index));
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (!e.isPrimary || e.button !== 0) return;
    start.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
    moved.current = false;
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    const dx = e.clientX - s.x;
    if (!moved.current) {
      if (readGesture(dx, e.clientY - s.y) === 'press') return;
      moved.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    x.set(Math.max(-40, Math.min(40, dx / 2)));
  };
  const release = (e: React.PointerEvent, cancelled: boolean) => {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    start.current = null;
    animate(x, 0, { duration: 0.16 });
    if (cancelled || !moved.current) return;
    const meant = readGesture(e.clientX - s.x, e.clientY - s.y);
    if (meant === 'next' || meant === 'prev') turn(meant);
  };

  return (
    <div
      data-tasbih-card
      title="انقر للتسبيح، واسحب لتغيير الذكر"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => release(e, false)}
      onPointerCancel={(e) => release(e, true)}
      // detail 0 is the keyboard: always a press.
      onClickCapture={(e) => { if (moved.current && e.detail > 0) e.stopPropagation(); }}
      onClick={press}
      style={{ touchAction: 'pan-y pinch-zoom' }}
      className="group rounded-2xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 p-3 overflow-hidden select-none cursor-pointer [-webkit-tap-highlight-color:transparent]"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="space-y-1 min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-[#78716c] dark:text-regalGold-300/75">الذِّكْرُ الحَالِي:</span>
              <span className="text-[11px] text-[#065f46] dark:text-holyEmerald-300 font-mono font-bold bg-[#d1fae5]/70 dark:bg-holyEmerald-500/15 px-1.5 py-0.5 rounded-md">
                {arabicDigits(now.index + 1)} / {arabicDigits(TOTAL)}
              </span>
            </div>
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); turn('next'); }}
              className="text-[11px] font-medium text-[#78716c] hover:text-[#065f46] dark:text-regalGold-300/75 dark:hover:text-holyEmerald-400 flex items-center gap-0.5 transition-colors px-2 py-1 rounded-lg hover:bg-white dark:hover:bg-obsidian-800 cursor-pointer"
              title="التبديل إلى الذكر التالي"
            >
              <span>الذكر التالي</span>
              <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <motion.div style={{ x }}>
            <AnimatePresence mode="wait" initial={false} custom={side}>
              <motion.div
                key={now.index}
                custom={side}
                variants={slide}
                initial="enter"
                animate="shown"
                exit="leave"
                transition={{ duration: 0.14 }}
                className="space-y-0.5"
              >
                <p className="text-sm sm:text-[15px] font-bold text-[#1c1917] dark:text-regalGold-100">{ADHKAR[now.index].text}</p>
                <p className="text-[11px] text-[#065f46] dark:text-holyEmerald-400">{ADHKAR[now.index].desc}</p>
              </motion.div>
            </AnimatePresence>
          </motion.div>
        </div>

        {/* Its click rises to the card, which counts it: one press, one tasbih. */}
        <button
          type="button"
          aria-label={`تسبيحة، العدد ${arabicDigits(now.count)} من ١٠٠`}
          className="flex flex-col items-center justify-center w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-white dark:bg-obsidian-900 border border-[#e7e0cc] dark:border-holyEmerald-500/40 group-hover:border-[#065f46] dark:group-hover:border-holyEmerald-400 group-active:scale-95 text-[#1c1917] dark:text-regalGold-100 transition-all cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-[#064e3b] focus-visible:outline-offset-2"
        >
          <span className="text-xl sm:text-2xl font-bold text-[#064e3b] dark:text-holyEmerald-300 tabular-nums">{arabicDigits(now.count)}</span>
          <span className="text-[10px] text-[#78716c] dark:text-regalGold-300/70 font-mono -mt-0.5">/ ١٠٠</span>
        </button>
      </div>

      <div className="mt-2 grid grid-cols-[1fr_auto_1fr] items-center">
        {/* Away from the counter, so a quick hand does not reset by mistake. */}
        <button
          type="button"
          data-tasbih-reset
          onClick={(e) => { e.stopPropagation(); setNow(resetCount); }}
          className={`justify-self-start -mr-2 px-2 py-1.5 rounded-lg flex items-center gap-1 text-[11px] font-medium whitespace-nowrap text-[#78716c] hover:text-[#065f46] dark:text-regalGold-300/75 dark:hover:text-holyEmerald-400 hover:bg-white dark:hover:bg-obsidian-800 transition-all cursor-pointer ${now.count ? '' : 'opacity-50'}`}
          title="إرجاع العداد إلى الصفر"
        >
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>تصفير العداد</span>
        </button>
        <div className="flex" role="group" aria-label="اختيار الذكر">
          {ADHKAR.map((dhikr, i) => (
            <button
              key={dhikr.text}
              type="button"
              data-tasbih-dot
              aria-label={dhikr.text}
              aria-current={i === now.index || undefined}
              onClick={(e) => { e.stopPropagation(); open(i); }}
              className="w-6 h-8 flex items-center justify-center cursor-pointer"
            >
              <span className={`rounded-full transition-all ${i === now.index ? 'w-2.5 h-2.5 bg-[#065f46] dark:bg-holyEmerald-400' : 'w-2 h-2 bg-[#065f46]/25 dark:bg-holyEmerald-400/30'}`} />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
