import React from 'react';
import { Check } from 'lucide-react';
import { LEVELS, toggleLevel, type Level } from '../../../api/_lib/questionLevel';
import { questionsWord } from '../../services/completionBank';
import { HubGroup } from '../hub/HubList';

export interface DifficultyPickerProps {
  value: Level[];
  onChange: (levels: Level[]) => void;
  /** How many questions of each difficulty the chosen surahs or juzs hold. */
  counts: Record<Level, number>;
}

/** صعوبة الأسئلة: مشتركة بين التحدي الفردي والغرف. واحدة أو اثنتان أو الثلاث، ولا تُلغى الأخيرة. */
export const DifficultyPicker: React.FC<DifficultyPickerProps> = ({ value, onChange, counts }) => (
  <>
    <HubGroup>
      <div className="p-2 grid grid-cols-3 gap-1.5" role="group" aria-label="صعوبة الأسئلة">
        {LEVELS.map(([level, label]) => {
          const on = value.includes(level);
          const isLast = on && value.length === 1;
          const isEmpty = counts[level] === 0;
          return (
            <button
              key={level}
              type="button"
              data-level={level}
              aria-pressed={on}
              aria-disabled={isLast || undefined}
              onClick={() => { if (!isLast) onChange(toggleLevel(value, level)); }}
              className={`min-h-14 px-1 py-2 rounded-xl text-center border transition-colors ${isLast ? 'cursor-default' : 'cursor-pointer'} ${
                isEmpty
                  ? `border-dashed border-[#d6d3d1] dark:border-regalGold-500/30 bg-[#f5f5f4] dark:bg-obsidian-900 text-[#78716c] dark:text-regalGold-300/75`
                  : on
                    ? 'border-[#064e3b] bg-[#064e3b] text-white'
                    : 'border-transparent bg-[#faf8f2] dark:bg-obsidian-850 text-[#1c1917] dark:text-regalGold-100 hover:bg-[#f5f5f4] dark:hover:bg-obsidian-800'
              }`}
            >
              <span className="flex items-center justify-center gap-1 text-[15px] font-bold leading-tight">
                {on && <Check className="w-4 h-4 shrink-0" aria-hidden="true" />}
                {label}
              </span>
              <span className={`block mt-0.5 text-[11px] ${on && !isEmpty ? 'text-white/80' : 'text-[#78716c] dark:text-regalGold-300/75'}`}>
                {isEmpty ? 'لا توجد أسئلة' : questionsWord(counts[level])}
              </span>
            </button>
          );
        })}
      </div>
    </HubGroup>
    {value.length === 1 && (
      <p className="mt-1.5 px-1.5 text-[11px] text-[#78716c] dark:text-regalGold-300/75">تبقى صعوبة واحدة مختارة على الأقل</p>
    )}
  </>
);
