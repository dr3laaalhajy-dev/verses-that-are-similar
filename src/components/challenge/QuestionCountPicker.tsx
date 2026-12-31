import React from 'react';
import { Info, Lock } from 'lucide-react';
import { COUNT_CHOICES, availableNotice, choiceFor, countChoices } from '../../services/completionBank';
import { HubGroup } from '../hub/HubList';

/** A calm line before the start: fewer questions are stored than were asked for. */
export const AvailableNotice: React.FC<{ available: number }> = ({ available }) => (
  <div
    role="status"
    data-available-notice
    className="mt-2 px-3.5 py-2.5 rounded-xl bg-[#ecfdf5] dark:bg-emerald-500/10 text-[#065f46] dark:text-emerald-300 text-[13px] flex items-center gap-2"
  >
    <Info className="w-4 h-4 shrink-0" aria-hidden="true" />
    <span>{availableNotice(available)}</span>
  </div>
);

export interface QuestionCountPickerProps {
  value: number;
  onChange: (count: number) => void;
  /** How many questions are stored in the choice; without it every count is open. */
  available?: number;
}

/** عدد الأسئلة: مشترك بين التحدي الفردي والغرف. ما لا تكفي له الأسئلة المخزّنة يظهر مقفلاً. */
export const QuestionCountPicker: React.FC<QuestionCountPickerProps> = ({ value, onChange, available }) => {
  const open = countChoices(available);
  const chosen = choiceFor(value, available);
  return (
    <>
      <HubGroup>
        <div className="p-2 grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="عدد الأسئلة">
          {COUNT_CHOICES.map((num) => {
            const on = chosen === num;
            const locked = !open.includes(num);
            return (
              <button
                key={num}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={locked ? `${num} سؤالاً، مقفل` : undefined}
                disabled={locked}
                onClick={() => onChange(num)}
                className={`py-2.5 rounded-xl text-center transition-colors ${
                  locked
                    ? 'bg-[#f5f5f4] dark:bg-obsidian-900 text-[#a8a29e] dark:text-regalGold-300/40 cursor-not-allowed'
                    : on
                      ? 'bg-[#064e3b] text-white cursor-pointer'
                      : 'bg-[#faf8f2] dark:bg-obsidian-850 text-[#1c1917] dark:text-regalGold-100 hover:bg-[#f5f5f4] dark:hover:bg-obsidian-800 cursor-pointer'
                }`}
              >
                <span className="text-lg font-bold block leading-tight">{num}</span>
                {locked
                  ? <Lock className="w-3.5 h-3.5 mx-auto mt-0.5" aria-hidden="true" />
                  : <span className={`text-[11px] ${on ? 'text-white/80' : 'text-[#78716c] dark:text-regalGold-300/75'}`}>{num > 10 ? 'سؤالاً' : 'أسئلة'}</span>}
              </button>
            );
          })}
        </div>
      </HubGroup>
      {available !== undefined && available > 0 && chosen > available && <AvailableNotice available={available} />}
    </>
  );
};
