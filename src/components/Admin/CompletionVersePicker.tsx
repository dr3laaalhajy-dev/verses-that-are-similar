/** The verses of a surah in order, to make a "complete the verse" question of one after the other. */
import React, { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, ChevronLeft, Copy, Search, X } from 'lucide-react';
import { ALL_QURAN_SURAHS } from '../../services/JuzRepository';
import { verseRows, versesMatching, type VerseRow } from '../../services/completionVerses';
import { GREEN, INK, MUTED } from './StatsCharts';

const Row = memo(function Row({ row, here, onPick }: { row: VerseRow; here: boolean; onPick: (verse: number) => void }) {
  return (
    <li data-verse={row.verse}>
      <button
        type="button"
        disabled={!row.cuttable}
        aria-current={here || undefined}
        onClick={() => onPick(row.verse)}
        className={`w-full flex items-start gap-2.5 p-3 rounded-xl border text-right cursor-pointer disabled:cursor-default disabled:opacity-60 ${
          here
            ? 'border-[#065f46] dark:border-holyEmerald-400 bg-[#d1fae5]/50 dark:bg-holyEmerald-500/15'
            : 'border-[#efeae0] dark:border-regalGold-500/15 bg-white dark:bg-obsidian-900 enabled:hover:border-[#065f46]/50'
        }`}
      >
        <span className={`min-w-8 h-8 px-1.5 rounded-lg flex items-center justify-center shrink-0 text-xs font-bold tabular-nums bg-[#faf8f2] dark:bg-obsidian-850 ${MUTED}`}>{row.verse}</span>
        <span className="flex-1 min-w-0">
          <span className={`block quran-text text-lg leading-loose break-words ${INK}`}>{row.text}</span>
          {row.asked && (
            <span className={`mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-bold ${GREEN}`}>
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              لها سؤال
            </span>
          )}
          {row.askedIn.length > 0 && (
            <span data-asked-elsewhere className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-bold bg-[#fef3c7] text-[#92400e] dark:bg-regalGold-500/15 dark:text-regalGold-300">
              <Copy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              لها سؤال في سورة {row.askedIn.join('، وسورة ')}
            </span>
          )}
          {!row.cuttable && <span className={`block text-[11px] font-bold ${MUTED}`}>كلمة واحدة، لا يمكن قصها</span>}
        </span>
        {row.cuttable && <ChevronLeft className={`w-4 h-4 mt-2 shrink-0 ${MUTED}`} aria-hidden="true" />}
      </button>
    </li>
  );
});

function CompletionVersePicker({ surahId, challenges, at, onPick }: {
  surahId: number;
  challenges: any[];
  /** The verse to show first: the one after the question just saved. */
  at: number;
  onPick: (verse: number) => void;
}) {
  const [query, setQuery] = useState('');
  const wanted = useDeferredValue(query);
  const list = useRef<HTMLUListElement>(null);
  const rows = useMemo(() => verseRows(surahId, challenges), [surahId, challenges]);
  const found = useMemo(() => versesMatching(surahId, wanted), [surahId, wanted]);
  const shown = found ? rows.filter((r) => found.has(r.verse)) : rows;
  const all = !found;

  // Only the list moves, not the page. Again when a search is cleared.
  useEffect(() => {
    const box = list.current;
    if (!box) return;
    const row = all ? box.querySelector<HTMLElement>(`[data-verse="${at}"]`) : null;
    box.scrollTop = row && at > 1 ? row.offsetTop - 8 : 0;
  }, [surahId, at, all]);

  return (
    <section dir="rtl" className="space-y-3 min-w-0" data-verse-picker>
      <p className={`text-xs font-bold ${INK}`}>
        سورة {ALL_QURAN_SURAHS[surahId - 1].name}: لها سؤال {rows.filter((r) => r.asked).length} من {rows.length} آية. اضغط آية لقصها.
      </p>
      <div className="relative">
        <Search className={`absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 ${MUTED}`} aria-hidden="true" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="ابحث في آيات هذه السورة"
          placeholder="ابحث في آيات هذه السورة"
          className={`w-full pl-10 pr-10 py-2.5 rounded-xl bg-white dark:bg-obsidian-900 border border-[#e7e0cc] dark:border-regalGold-500/20 focus:border-[#065f46] outline-none text-sm font-bold text-right ${INK}`}
        />
        {query && (
          <button type="button" onClick={() => setQuery('')} aria-label="مسح البحث" className={`absolute left-1.5 top-1/2 -translate-y-1/2 p-2 cursor-pointer ${MUTED}`}>
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
      <ul ref={list} className="relative max-h-[60vh] overflow-y-auto overscroll-contain space-y-2 custom-scrollbar">
        {shown.map((row) => <Row key={row.verse} row={row} here={row.verse === at} onPick={onPick} />)}
        {!shown.length && <li className={`py-8 text-center text-xs font-bold ${MUTED}`}>لا توجد آية بهذه الكلمات في هذه السورة</li>}
      </ul>
    </section>
  );
}

export default memo(CompletionVersePicker);
