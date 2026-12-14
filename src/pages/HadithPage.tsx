import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, ChevronLeft, Search, Settings, X } from 'lucide-react';
import { HADITHS, Hadith } from '../services/HadithRepository';
import { HadithLibraryIcon } from '../components/IslamicChallengeEmblems';
import { normalizeArabicWords } from '../utils/normalizeArabic';

export interface HadithPageProps {
  setSelectedHadith: (hadith: Hadith) => void;
  setIsSettingsOpen: (isOpen: boolean) => void;
  handleBackToHome: () => void;
}

const toArabicIndic = (num: number | string): string => {
  const digits = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
  return String(num).replace(/\d/g, (d) => digits[Number(d)] ?? d);
};

interface HadithGroup {
  label: string;
  items: Hadith[];
}

export const HadithPage: React.FC<HadithPageProps> = ({
  setSelectedHadith,
  setIsSettingsOpen,
  handleBackToHome
}) => {
  const [searchQuery, setSearchQuery] = useState('');

  const filteredHadiths = useMemo(() => {
    const raw = searchQuery.trim();
    if (!raw) return HADITHS;

    const normQuery = normalizeArabicWords(raw).join(' ');
    const numericMatch = raw.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660));

    return HADITHS.filter((h) => {
      if (String(h.id) === numericMatch.trim()) return true;
      if (h.title.includes(raw) || h.hadith.includes(raw)) return true;
      if (!normQuery) return false;
      const normTitle = normalizeArabicWords(h.title).join(' ');
      const normBody = normalizeArabicWords(h.hadith).join(' ');
      return normTitle.includes(normQuery) || normBody.includes(normQuery);
    });
  }, [searchQuery]);

  const groups: HadithGroup[] = useMemo(() => {
    if (searchQuery.trim()) {
      return [
        {
          label: `نتائج البحث (${toArabicIndic(filteredHadiths.length)})`,
          items: filteredHadiths
        }
      ];
    }

    const ranges: Array<[number, number, string]> = [
      [1, 10, 'الأحاديث ١ – ١٠'],
      [11, 20, 'الأحاديث ١١ – ٢٠'],
      [21, 30, 'الأحاديث ٢١ – ٣٠'],
      [31, 50, 'الأحاديث ٣١ – ٤٢']
    ];

    return ranges
      .map(([start, end, label]) => ({
        label,
        items: filteredHadiths.filter((h) => h.id >= start && h.id <= end)
      }))
      .filter((g) => g.items.length > 0);
  }, [filteredHadiths, searchQuery]);

  return (
    <motion.div
      key="hadith"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -12 }}
      className="w-full max-w-3xl mx-auto space-y-3.5 pb-28 sm:pb-36 px-0.5 sm:px-2 text-right text-[#1c1917] dark:text-regalGold-100"
      dir="rtl"
    >
      {/* 1. Settings-Aligned Header Card */}
      <div className="bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 p-3.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-12 h-12 rounded-[14px] bg-[#d1fae5]/60 dark:bg-holyEmerald-500/15 border-[0.5px] border-[#065f46]/15 dark:border-holyEmerald-400/25 flex items-center justify-center shrink-0 p-1">
            <HadithLibraryIcon className="w-full h-full" />
          </div>
          <div className="min-w-0">
            <h2 className="text-lg sm:text-xl font-bold text-[#1c1917] dark:text-regalGold-100 truncate">
              الأربعون النووية
            </h2>
            <p className="text-xs text-[#78716c] dark:text-regalGold-300/75 mt-0.5 truncate">
              من جوامع كلم النبي ﷺ • {toArabicIndic(HADITHS.length)} حديثاً
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setIsSettingsOpen(true)}
            className="w-9 h-9 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#57534e] dark:text-regalGold-200 hover:bg-[#f5f5f4] dark:hover:bg-obsidian-800 hover:text-[#064e3b] dark:hover:text-holyEmerald-400 flex items-center justify-center transition-colors active:scale-95 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#064e3b] focus-visible:outline-offset-2"
            title="إعدادات القراءة"
            aria-label="إعدادات القراءة"
          >
            <Settings className="w-[18px] h-[18px]" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={handleBackToHome}
            className="h-9 px-3 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#1c1917] dark:text-regalGold-100 hover:bg-[#f5f5f4] dark:hover:bg-obsidian-800 font-bold text-xs flex items-center gap-1.5 transition-colors active:scale-95 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#064e3b] focus-visible:outline-offset-2"
          >
            <ArrowRight className="w-3.5 h-3.5 text-[#065f46] dark:text-holyEmerald-400" aria-hidden="true" />
            <span>الرئيسية</span>
          </button>
        </div>
      </div>

      {/* 2. Search Bar matching Adhkar & Settings */}
      <search className="block">
        <div className="bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 p-3">
          <div className="relative flex items-center bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 rounded-xl focus-within:bg-white dark:focus-within:bg-obsidian-900 focus-within:border-[#065f46] dark:focus-within:border-holyEmerald-400 focus-within:ring-2 focus-within:ring-[#064e3b]/10 dark:focus-within:ring-holyEmerald-500/15 transition-all group">
            <label htmlFor="hadith-search" className="sr-only">
              ابحث في أحاديث الأربعين النووية
            </label>
            <div
              aria-hidden="true"
              className="pointer-events-none pr-3.5 pl-2 flex items-center text-[#78716c] dark:text-regalGold-300/70 group-focus-within:text-[#065f46] dark:group-focus-within:text-holyEmerald-400 transition-colors shrink-0"
            >
              <Search className="w-[18px] h-[18px]" />
            </div>
            <input
              id="hadith-search"
              name="hadithSearch"
              type="search"
              enterKeyHint="search"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث برقم الحديث أو كلماته... (مثال: الأعمال بالنيات، ١، الحلال)"
              className="w-full min-h-[44px] bg-transparent pl-10 py-2 text-sm sm:text-[15px] font-medium text-[#1c1917] dark:text-regalGold-100 placeholder:text-[#a8a29e] dark:placeholder:text-regalGold-300/50 focus:outline-none [&::-webkit-search-cancel-button]:appearance-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="مسح البحث"
                className="absolute left-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-[#78716c] hover:text-[#b91c1c] hover:bg-[#fee2e2]/60 dark:hover:bg-rose-500/15 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </search>

      {/* 3. Grouped Settings-Style Hadith List */}
      {filteredHadiths.length === 0 ? (
        <div className="py-12 text-center bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 p-6 space-y-3">
          <div className="w-11 h-11 rounded-[12px] bg-[#fef3c7] dark:bg-regalGold-500/15 text-[#92400e] dark:text-regalGold-400 mx-auto flex items-center justify-center">
            <Search className="w-5 h-5" aria-hidden="true" />
          </div>
          <h3 className="text-[15px] font-bold text-[#1c1917] dark:text-regalGold-100">
            لم يتم العثور على أحاديث مطابقة
          </h3>
          <p className="text-xs text-[#78716c] dark:text-regalGold-300/75 max-w-sm mx-auto">
            تأكد من كتابة الكلمة أو رقم الحديث بشكل صحيح
          </p>
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-xs font-bold text-[#065f46] dark:text-holyEmerald-400 hover:bg-[#f5f5f4] cursor-pointer transition-colors"
          >
            عرض جميع الأحاديث
          </button>
        </div>
      ) : (
        <div className="space-y-1">
          {groups.map((group) => (
            <div key={group.label}>
              <div className="text-xs text-[#78716c] dark:text-regalGold-300/75 mt-3 mb-1.5 mx-1.5">
                {group.label}
              </div>
              <div className="bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 overflow-hidden divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15">
                {group.items.map((hadith) => {
                  const snippet = (hadith.hadith || '')
                    .split('\n')
                    .filter((l) => l.trim())
                    .slice(1, 4)
                    .join(' ');

                  return (
                    <button
                      key={hadith.id}
                      type="button"
                      onClick={() => setSelectedHadith(hadith)}
                      className="w-full flex items-center gap-3 px-3.5 py-3 bg-transparent text-right cursor-pointer hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 transition-colors group focus-visible:outline-2 focus-visible:outline-[#064e3b] focus-visible:outline-offset-[-2px]"
                    >
                      <span className="w-[36px] h-[36px] rounded-[10px] bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-400 font-bold text-sm tabular-nums flex items-center justify-center shrink-0">
                        {toArabicIndic(hadith.id)}
                      </span>
                      <span className="flex-1 min-w-0">
                        <span className="block text-[15px] font-medium text-[#1c1917] dark:text-regalGold-100">
                          {hadith.title}
                        </span>
                        {snippet && (
                          <span className="block text-xs text-[#78716c] dark:text-regalGold-300/75 mt-0.5 line-clamp-2 leading-relaxed">
                            {snippet}
                          </span>
                        )}
                      </span>
                      <ChevronLeft
                        className="w-[18px] h-[18px] text-[#a8a29e] shrink-0 group-hover:-translate-x-0.5 transition-transform"
                        aria-hidden="true"
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </motion.div>
  );
};

export default HadithPage;
