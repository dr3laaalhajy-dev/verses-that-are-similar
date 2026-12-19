import React, { useEffect, useState } from 'react';
import { Check, RotateCcw, Sparkles, Type } from 'lucide-react';
import {
  DEFAULT_USER_PREFERENCES,
  FONT_FAMILY_OPTIONS,
  FONT_SIZE_LABELS,
  FONT_WEIGHT_OPTIONS,
  getFontFamilyMeta,
  type FontFamilyOption,
  type FontSizeOption,
  type FontWeightOption,
} from '../../lib/userPreferences';

export interface FontSettingsPageProps {
  fontFamily: FontFamilyOption;
  fontSize: FontSizeOption;
  fontWeight: FontWeightOption;
  onApply: (next: {
    fontFamily: FontFamilyOption;
    fontSize: FontSizeOption;
    fontWeight: FontWeightOption;
  }) => void;
}

const PREVIEW_SIZE_SCALE: Record<FontSizeOption, { heading: string; body: string; caption: string }> = {
  small: { heading: '15px', body: '13px', caption: '11.5px' },
  medium: { heading: '16.5px', body: '14.5px', caption: '12.5px' },
  large: { heading: '18.5px', body: '16px', caption: '13.5px' },
};

export const FontSettingsPage: React.FC<FontSettingsPageProps> = ({
  fontFamily,
  fontSize,
  fontWeight,
  onApply,
}) => {
  const [draftFamily, setDraftFamily] = useState<FontFamilyOption>(fontFamily);
  const [draftSize, setDraftSize] = useState<FontSizeOption>(fontSize);
  const [draftWeight, setDraftWeight] = useState<FontWeightOption>(fontWeight);

  useEffect(() => {
    setDraftFamily(fontFamily);
    setDraftSize(fontSize);
    setDraftWeight(fontWeight);
  }, [fontFamily, fontSize, fontWeight]);

  const activeMeta = getFontFamilyMeta(draftFamily);
  const scale = PREVIEW_SIZE_SCALE[draftSize];
  const isBold = draftWeight === 'bold';
  const hasUnappliedChanges =
    draftFamily !== fontFamily || draftSize !== fontSize || draftWeight !== fontWeight;
  const isDefault =
    draftFamily === DEFAULT_USER_PREFERENCES.fontFamily &&
    draftSize === DEFAULT_USER_PREFERENCES.fontSize &&
    draftWeight === DEFAULT_USER_PREFERENCES.fontWeight;

  const handleResetDefault = () => {
    setDraftFamily(DEFAULT_USER_PREFERENCES.fontFamily);
    setDraftSize(DEFAULT_USER_PREFERENCES.fontSize);
    setDraftWeight(DEFAULT_USER_PREFERENCES.fontWeight);
  };

  return (
    <div data-font-settings-page className="space-y-4 text-right" dir="rtl">
      {/* 1. Live Font Preview Card */}
      <div
        data-font-preview-card
        className="bg-white dark:bg-[#181D21] rounded-[16px] border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 p-4 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="w-7 h-7 rounded-lg bg-[#ede9fe] dark:bg-violet-950/50 text-[#5b21b6] dark:text-violet-300 flex items-center justify-center shrink-0">
              <Type className="w-4 h-4" />
            </span>
            <span className="text-xs font-bold text-[#78716c] dark:text-zinc-400">معاينة مباشرة لشكل الخط</span>
          </div>
          <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-[#faf8f2] dark:bg-zinc-900 border-[0.5px] border-[#e7e0cc] dark:border-zinc-700 text-[#064e3b] dark:text-emerald-300">
            {activeMeta.name}
          </span>
        </div>

        <div
          className="rounded-xl bg-[#faf8f2] dark:bg-zinc-900/70 border-[0.5px] border-[#efeae0] dark:border-zinc-800 p-3.5 space-y-2 transition-all"
          style={{
            fontFamily: activeMeta.cssFamily,
            fontWeight: isBold ? 700 : 400,
          }}
        >
          <p
            className="text-[#1c1917] dark:text-zinc-100 leading-snug"
            style={{
              fontSize: scale.heading,
              fontWeight: isBold ? 800 : 700,
            }}
          >
            تطبيق متين — ضبط وحفظ متشابهات القرآن الكريم
          </p>
          <p
            className="text-[#57534e] dark:text-zinc-300 leading-relaxed"
            style={{
              fontSize: scale.body,
              fontWeight: isBold ? 700 : 400,
            }}
          >
            سبحان الله وبحمده، سبحان الله العظيم. استعرض شكل القوائم والنصوص والأزرار قبل اعتماد الخط على كامل التطبيق.
          </p>
          <div className="flex items-center justify-between pt-1">
            <span
              className="text-[#78716c] dark:text-zinc-400"
              style={{
                fontSize: scale.caption,
                fontWeight: isBold ? 700 : 500,
              }}
            >
              الحجم: {FONT_SIZE_LABELS.find((s) => s.id === draftSize)?.label} · العرض: {isBold ? 'غامق' : 'عادي'}
            </span>
            <span
              className="px-2.5 py-1 rounded-lg bg-[#064e3b] text-white"
              style={{
                fontSize: scale.caption,
                fontWeight: isBold ? 800 : 700,
              }}
            >
              نموذج زر
            </span>
          </div>
        </div>
      </div>

      {/* 2. Font Size + Font Weight Controls */}
      <div className="bg-white dark:bg-[#181D21] rounded-[16px] border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 overflow-hidden divide-y-[0.5px] divide-[#efeae0] dark:divide-zinc-800">
        {/* Font Size */}
        <div
          data-settings-row="fontSize"
          className="px-3.5 py-3.5 flex flex-wrap items-center justify-between gap-2.5"
        >
          <div>
            <p className="text-[15px] font-bold text-[#1c1917] dark:text-zinc-100">حجم الخط</p>
            <p className="text-xs text-[#78716c] dark:text-zinc-400 mt-0.5">تحديد حجم القراءة والقوائم</p>
          </div>
          <div
            role="radiogroup"
            aria-label="حجم الخط"
            className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#faf8f2] dark:bg-zinc-900 border-[0.5px] border-[#e7e0cc] dark:border-zinc-700 shrink-0 mr-auto"
          >
            {FONT_SIZE_LABELS.map((opt) => {
              const active = draftSize === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  data-font-size-option={opt.id}
                  onClick={() => setDraftSize(opt.id)}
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
              const active = draftWeight === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  data-font-weight-option={opt.id}
                  onClick={() => setDraftWeight(opt.id)}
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

      {/* 3. Font Family List */}
      <div className="space-y-1.5">
        <p className="text-xs font-bold text-[#78716c] dark:text-zinc-400 px-1">نوع الخط</p>
        <div
          role="radiogroup"
          aria-label="نوع الخط"
          className="bg-white dark:bg-[#181D21] rounded-[16px] border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 overflow-hidden divide-y-[0.5px] divide-[#efeae0] dark:divide-zinc-800"
        >
          {FONT_FAMILY_OPTIONS.map((font) => {
            const active = draftFamily === font.id;
            return (
              <button
                key={font.id}
                type="button"
                role="radio"
                aria-checked={active}
                data-font-family-option={font.id}
                onClick={() => setDraftFamily(font.id)}
                className={`w-full text-right px-3.5 py-3 flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#ecfdf5]/70 dark:bg-emerald-950/30'
                    : 'hover:bg-[#faf8f2] dark:hover:bg-zinc-900/50'
                }`}
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="text-[15px] text-[#1c1917] dark:text-zinc-100"
                      style={{
                        fontFamily: font.cssFamily,
                        fontWeight: isBold ? 800 : 700,
                      }}
                    >
                      {font.arabicLabel}
                    </span>
                    <span className="text-[11px] font-mono text-[#78716c] dark:text-zinc-400" dir="ltr">
                      {font.name}
                    </span>
                  </div>
                  <p
                    className="text-xs text-[#57534e] dark:text-zinc-300 truncate"
                    style={{
                      fontFamily: font.cssFamily,
                      fontWeight: isBold ? 700 : 400,
                    }}
                  >
                    الحمد لله رب العالمين · {font.description}
                  </p>
                </div>

                <span
                  className={`w-6 h-6 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                    active
                      ? 'bg-[#064e3b] border-[#064e3b] text-white'
                      : 'bg-[#faf8f2] dark:bg-zinc-900 border-[#e7e0cc] dark:border-zinc-700 text-transparent'
                  }`}
                >
                  <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 4. Confirm & Reset Actions */}
      <div className="flex items-center gap-2.5 pt-1">
        <button
          type="button"
          data-font-confirm-btn
          onClick={() =>
            onApply({
              fontFamily: draftFamily,
              fontSize: draftSize,
              fontWeight: draftWeight,
            })
          }
          className="flex-1 py-3 px-4 rounded-xl bg-[#064e3b] hover:bg-[#065f46] dark:bg-emerald-700 dark:hover:bg-emerald-600 text-white font-bold text-sm transition-all active:scale-[0.98] flex items-center justify-center gap-2 cursor-pointer"
        >
          <Sparkles className="w-4 h-4" />
          <span>{hasUnappliedChanges ? 'تأكيد وتطبيق الخط' : 'الإعدادات الحالية مطبّقة'}</span>
        </button>

        {!isDefault && (
          <button
            type="button"
            data-font-reset-btn
            onClick={handleResetDefault}
            className="py-3 px-3.5 rounded-xl bg-[#f5f5f4] hover:bg-[#e7e5e4] text-[#1c1917] border-[0.5px] border-[#e7e0cc] dark:bg-zinc-800 dark:hover:bg-zinc-700 dark:text-zinc-200 dark:border-zinc-700 font-bold text-xs transition-colors flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>الافتراضي</span>
          </button>
        )}
      </div>
    </div>
  );
};

export default FontSettingsPage;
