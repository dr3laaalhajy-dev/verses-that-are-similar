import React from 'react';
import { countChoices } from '../../services/completionBank';
import { HubGroup } from '../hub/HubList';

export interface QuestionCountPickerProps {
  value: number;
  onChange: (count: number) => void;
  /** How many questions there really are; without it every count is offered. */
  available?: number;
}

/** عدد الأسئلة: مشترك بين التحدي الفردي وتحدي الحلقة. */
export const QuestionCountPicker: React.FC<QuestionCountPickerProps> = ({ value, onChange, available }) => (
  <HubGroup>
    <div className="p-2 grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="عدد الأسئلة">
      {countChoices(available).map((num) => {
        const on = value === num;
        return (
          <button
            key={num}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(num)}
            className={`py-2.5 rounded-xl text-center transition-colors cursor-pointer ${
              on
                ? 'bg-[#064e3b] text-white'
                : 'bg-[#faf8f2] dark:bg-obsidian-850 text-[#1c1917] dark:text-regalGold-100 hover:bg-[#f5f5f4] dark:hover:bg-obsidian-800'
            }`}
          >
            <span className="text-lg font-bold block leading-tight">{num}</span>
            <span className={`text-[11px] ${on ? 'text-white/80' : 'text-[#78716c] dark:text-regalGold-300/75'}`}>أسئلة</span>
          </button>
        );
      })}
    </div>
  </HubGroup>
);
