import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, ChevronLeft, Minus, Plus, Search, SendHorizontal } from 'lucide-react';
import { SURAH_AYAHS, findSurahs, readAyahRef, surahName, toDigits, type AyahRef } from '../../lib/chatAyah';
import { Sheet } from '../profile/PlayerSafetySheets';
import type { ChatTheme } from '../../lib/chatStore';
import { AyahCard } from './AyahCard';
import { verseTone } from './chatTheme';

const FIELD = 'bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#1c1917] dark:text-regalGold-100';

/** The surah, then the number of the verse with the verse itself below it. `first`: the surah it opens on. */
export const AyahPicker: React.FC<{ name: string; onSend: (ayah: AyahRef) => void; onClose: () => void; first?: number; theme?: ChatTheme }> = ({ name, onSend, onClose, first, theme = 'mint' }) => {
  const [surah, setSurah] = useState<number | null>(first ?? null);
  const [query, setQuery] = useState('');
  const [number, setNumber] = useState('1');
  const numberField = useRef<HTMLInputElement>(null);
  const found = useMemo(() => findSurahs(query), [query]);
  const count = surah ? SURAH_AYAHS[surah - 1] : 0;
  const ayah = surah && /^\d+$/.test(number) ? readAyahRef({ surah, ayah: Number(number) }) : null;
  const step = (by: number) => setNumber(String(Math.min(count, Math.max(1, (Number(number) || 0) + by))));

  useEffect(() => { if (surah) numberField.current?.select(); }, [surah]);

  return (
    <Sheet title="إرسال آية" icon={<BookOpen className="w-4 h-4 text-[#065f46] dark:text-holyEmerald-400" aria-hidden="true" />} onClose={onClose}>
      {surah === null ? (
        <>
          <label className={`mb-2 h-11 px-3 flex items-center gap-2 rounded-[12px] focus-within:border-[#065f46] dark:focus-within:border-holyEmerald-400 ${FIELD}`}>
            <Search className="w-4 h-4 shrink-0 text-[#78716c] dark:text-regalGold-300/75" aria-hidden="true" />
            <input
              value={query} maxLength={40} onChange={(e) => setQuery(e.target.value)} placeholder="ابحث باسم السورة أو رقمها" aria-label="البحث عن سورة"
              className="flex-1 min-w-0 bg-transparent text-sm text-right placeholder:text-[#a8a29e] focus:outline-none"
            />
          </label>
          <ul aria-label="السور" className="custom-scrollbar h-[46dvh] max-h-[340px] overflow-y-auto divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15">
            {found.map((s) => (
              <li key={s.id}>
                <button type="button" onClick={() => { setSurah(s.id); setNumber('1'); }} className="w-full min-h-12 px-2 flex items-center gap-3 text-right rounded-[10px] hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 cursor-pointer">
                  <span className="w-8 h-8 shrink-0 rounded-full bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-300 text-[11px] font-bold tabular-nums flex items-center justify-center">{s.id}</span>
                  <span className="flex-1 min-w-0 text-sm font-bold text-[#1c1917] dark:text-regalGold-100 truncate">سورة {s.name}</span>
                  <span className="shrink-0 text-[11px] tabular-nums text-[#78716c] dark:text-regalGold-300/75">آياتها {SURAH_AYAHS[s.id - 1]}</span>
                  <ChevronLeft className="w-4 h-4 shrink-0 text-[#a8a29e]" aria-hidden="true" />
                </button>
              </li>
            ))}
            {found.length === 0 && <li className="py-8 text-center text-xs text-[#78716c] dark:text-regalGold-300/75">لا توجد سورة بهذا الاسم أو الرقم.</li>}
          </ul>
        </>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); if (ayah) onSend(ayah); }}>
          <div className="mb-3 flex items-center justify-between gap-2">
            <span className="min-w-0 truncate text-sm font-bold text-[#1c1917] dark:text-regalGold-100">سورة {surahName(surah)}</span>
            <button type="button" onClick={() => setSurah(null)} className={`min-h-9 px-3 shrink-0 rounded-[10px] text-xs font-bold cursor-pointer ${FIELD}`}>تغيير السورة</button>
          </div>
          <label htmlFor="chat-ayah-number" className="mb-1.5 block text-xs font-bold text-[#78716c] dark:text-regalGold-300/75">رقم الآية، من 1 إلى {count}</label>
          <div className="mb-3 flex items-center gap-2">
            <button type="button" onClick={() => step(-1)} disabled={Number(number) <= 1} aria-label="الآية السابقة" className={`w-11 h-11 shrink-0 rounded-[12px] flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-default ${FIELD}`}><Minus className="w-4 h-4" aria-hidden="true" /></button>
            <input
              ref={numberField} id="chat-ayah-number" inputMode="numeric" autoComplete="off" value={number}
              onChange={(e) => setNumber(toDigits(e.target.value).replace(/\D/g, '').slice(0, 3))}
              aria-invalid={!ayah}
              className={`flex-1 min-w-0 h-11 rounded-[12px] text-center text-base font-bold tabular-nums focus:outline-none focus:border-[#065f46] dark:focus:border-holyEmerald-400 ${FIELD}`}
            />
            <button type="button" onClick={() => step(1)} disabled={Number(number) >= count} aria-label="الآية التالية" className={`w-11 h-11 shrink-0 rounded-[12px] flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-default ${FIELD}`}><Plus className="w-4 h-4" aria-hidden="true" /></button>
          </div>
          <div aria-live="polite" className="custom-scrollbar mb-3 max-h-[34dvh] overflow-y-auto">
            {ayah ? <div className={`px-3 py-2.5 rounded-[12px] border-[0.5px] ${verseTone(theme, true)}`}><AyahCard ayah={ayah} theme={theme} /></div> : <p className="py-6 text-center text-xs text-[#78716c] dark:text-regalGold-300/75">اكتب رقماً من 1 إلى {count}.</p>}
          </div>
          <button type="submit" disabled={!ayah} className="w-full min-h-12 rounded-[12px] bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40 disabled:cursor-default">
            <SendHorizontal className="w-4 h-4 rotate-180" aria-hidden="true" />
            <span className="truncate">إرسال إلى {name}</span>
          </button>
        </form>
      )}
    </Sheet>
  );
};
