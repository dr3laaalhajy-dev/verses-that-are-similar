import React from 'react';
import { Check } from 'lucide-react';
import {
  FONT_FAMILY_OPTIONS,
  FONT_SIZE_LABELS,
  FONT_WEIGHT_OPTIONS,
  type FontFamilyOption,
  type FontSizeOption,
  type FontWeightOption,
} from '../../lib/userPreferences';

export interface FontSettingsPageProps {
  fontFamily: FontFamilyOption;
  fontSize: FontSizeOption;
  fontWeight: FontWeightOption;
  onChange: (next: Partial<{
    fontFamily: FontFamilyOption;
    fontSize: FontSizeOption;
    fontWeight: FontWeightOption;
  }>) => void;
}

const ROW_SAMPLE_FONT_SIZE: Record<FontSizeOption, string> = {
  small: '12px',
  medium: '13.5px',
  large: '15px',
};

const ROW_TITLE_FONT_SIZE: Record<FontSizeOption, string> = {
  small: '14px',
  medium: '15px',
  large: '16.5px',
};

export const FontSettingsPage: React.FC<FontSettingsPageProps> = ({
  fontFamily,
  fontSize,
  fontWeight,
  onChange,
}) => {
  const isBold = fontWeight === 'bold';

  return (
    <div data-font-settings-page className="space-y-4 text-right" dir="rtl">
      {/* 1. Font Size & Font Weight Controls (instant apply on click) */}
      <div className="bg-white dark:bg-[#181D21] rounded-2xl border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 overflow-hidden divide-y-[0.5px] divide-[#efeae0] dark:divide-zinc-800">
        {/* Font Size */}
        <div
          data-settings-row="fontSize"
          className="px-3.5 py-3.5 flex flex-wrap items-center justify-between gap-2.5"
        >
          <div>
            <p className="text-[15px] font-bold text-[#1c1917] dark:text-zinc-100">حجم الخط</p>
            <p className="text-xs text-[#78716c] dark:text-zinc-400 mt-0.5">يتغيّر حجم النصوص في كامل التطبيق فوراً</p>
          </div>
          <div
            role="radiogroup"
            aria-label="حجم الخط"
            className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#faf8f2] dark:bg-zinc-900 border-[0.5px] border-[#e7e0cc] dark:border-zinc-700 shrink-0 mr-auto"
          >
            {FONT_SIZE_LABELS.map((opt) => {
              const active = fontSize === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  data-font-size-option={opt.id}
                  onClick={() => onChange({ fontSize: opt.id })}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    active
                      ? 'bg-[#064e3b] text-white shadow-xs'
                      : 'text-[#57534e] dark:text-zinc-300 hover:bg-white/80 dark:hover:bg-zinc-800'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Font Weight (Normal vs Bold) */}
        <div
          data-settings-row="fontWeight"
          className="px-3.5 py-3.5 flex flex-wrap items-center justify-between gap-2.5"
        >
          <div>
            <p className="text-[15px] font-bold text-[#1c1917] dark:text-zinc-100">عرض الخط</p>
            <p className="text-xs text-[#78716c] dark:text-zinc-400 mt-0.5">اختر بين السمك العادي أو الغامق البارز</p>
          </div>
          <div
            role="radiogroup"
            aria-label="عرض الخط"
            className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#faf8f2] dark:bg-zinc-900 border-[0.5px] border-[#e7e0cc] dark:border-zinc-700 shrink-0 mr-auto"
          >
            {FONT_WEIGHT_OPTIONS.map((opt) => {
              const active = fontWeight === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  data-font-weight-option={opt.id}
                  onClick={() => onChange({ fontWeight: opt.id })}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    active
                      ? 'bg-[#064e3b] text-white shadow-xs'
                      : 'text-[#57534e] dark:text-zinc-300 hover:bg-white/80 dark:hover:bg-zinc-800'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 2. Font Family List with Live Sample Inside Each Option */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between px-1">
          <span className="text-xs font-bold text-[#78716c] dark:text-zinc-400">نوع الخط</span>
          <span className="text-[11px] text-[#78716c] dark:text-zinc-400">اضغط على أي خط لتطبيقه فوراً</span>
        </div>

        <div
          role="radiogroup"
          aria-label="نوع الخط"
          className="bg-white dark:bg-[#181D21] rounded-2xl border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 overflow-hidden divide-y-[0.5px] divide-[#efeae0] dark:divide-zinc-800"
        >
          {FONT_FAMILY_OPTIONS.map((font) => {
            const active = fontFamily === font.id;
            return (
              <button
                key={font.id}
                type="button"
                role="radio"
                aria-checked={active}
                data-font-family-option={font.id}
                onClick={() => onChange({ fontFamily: font.id })}
                className={`w-full text-right px-3.5 py-3.5 flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#ecfdf5]/75 dark:bg-emerald-950/30'
                    : 'hover:bg-[#faf8f2] dark:hover:bg-zinc-900/50'
                }`}
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="text-[#1c1917] dark:text-zinc-100"
                      style={{
                        fontFamily: font.cssFamily,
                        fontSize: ROW_TITLE_FONT_SIZE[fontSize],
                        fontWeight: isBold ? 800 : 700,
                      }}
                    >
                      {font.arabicLabel.replace(' (الافتراضي)', '')}
                    </span>
                    <span className="text-[11px] font-mono text-[#78716c] dark:text-zinc-400" dir="ltr">
                      {font.name}
                    </span>
                    {font.id === 'tajawal' && (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#faf8f2] dark:bg-zinc-900 border-[0.5px] border-[#e7e0cc] dark:border-zinc-700 text-[#78716c] dark:text-zinc-300 font-bold">
                        الافتراضي
                      </span>
                    )}
                  </div>
                  <p
                    className="text-[#57534e] dark:text-zinc-300 leading-relaxed"
                    style={{
                      fontFamily: font.cssFamily,
                      fontSize: ROW_SAMPLE_FONT_SIZE[fontSize],
                      fontWeight: isBold ? 700 : 400,
                    }}
                  >
                    سبحان الله وبحمده، سبحان الله العظيم · متين لحفظ المتشابهات
                  </p>
                </div>

                <span
                  className={`w-6 h-6 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                    active
                      ? 'bg-[#064e3b] border-[#064e3b] text-white'
                      : 'bg-[#faf8f2] dark:bg-zinc-900 border-[#e7e0cc] dark:border-zinc-700 text-transparent'
                  }`}
                >
                  <Check className="w-3.5 h-3.5" strokeWidth={2.6} />
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default FontSettingsPage;
