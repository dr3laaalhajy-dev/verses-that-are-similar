import React, { useState, useEffect, useMemo, useId } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X, Moon, Sunrise, Calendar, Sun, Heart, CheckCircle2,
  Share2, Check, BookOpen, Clock, Bell, Copy
} from 'lucide-react';
import {
  IslamicOccasion,
  HijriDateInfo,
  getUpcomingOccasions,
  getHijriDate,
  findOccasionByIdOrKey,
  formatOccasionShareMessage,
  DEFAULT_APP_PUBLIC_URL,
} from '../services/IslamicOccasionsService';
import { copyTextToClipboard } from '../lib/userPreferences';
import { useBackLayer } from '../lib/backLayers';

export interface IslamicOccasionsModalProps {
  isOpen: boolean;
  onClose: () => void;
  occasions?: IslamicOccasion[];
  hijriDate?: HijriDateInfo;
  initialSelectedId?: string | null;
  onOpenMushafPage?: (page: number) => void;
  onOpenAdhkar?: () => void;
}

const OCCASION_ICON_COLORS: Record<IslamicOccasion['type'], { bg: string; fg: string }> = {
  fasting: { bg: '#fef3c7', fg: '#92400e' },
  friday: { bg: '#d1fae5', fg: '#065f46' },
  white_days: { bg: '#dbeafe', fg: '#1e3a8a' },
  eid: { bg: '#ffedd5', fg: '#9a3412' },
  annual_season: { bg: '#d1fae5', fg: '#065f46' },
  dhikr: { bg: '#fef3c7', fg: '#b45309' },
};

export default function IslamicOccasionsModal({
  isOpen,
  onClose,
  occasions,
  hijriDate,
  initialSelectedId,
  onOpenMushafPage,
  onOpenAdhkar,
}: IslamicOccasionsModalProps) {
  useBackLayer(isOpen, onClose);
  const titleId = useId();

  const safeOccasions = useMemo(() => {
    if (Array.isArray(occasions) && occasions.length > 0) return occasions;
    return getUpcomingOccasions(15);
  }, [occasions]);

  const safeHijriDate = useMemo(() => {
    if (hijriDate && hijriDate.formatted) return hijriDate;
    return getHijriDate();
  }, [hijriDate]);

  const [selectedId, setSelectedId] = useState<string>(() => {
    return findOccasionByIdOrKey(safeOccasions, initialSelectedId)?.id || safeOccasions[0]?.id || '';
  });
  const [copied, setCopied] = useState(false);

  // Sync selected occasion whenever modal opens or deep-linked initialSelectedId changes
  useEffect(() => {
    if (!isOpen) return;
    const match = findOccasionByIdOrKey(safeOccasions, initialSelectedId);
    if (match) {
      setSelectedId(match.id);
    } else if (safeOccasions.length > 0) {
      setSelectedId(safeOccasions[0].id);
    }
  }, [isOpen, initialSelectedId, safeOccasions]);

  // Close on Escape key
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const currentOccasion = useMemo(() => {
    return safeOccasions.find((o) => o.id === selectedId) || safeOccasions[0];
  }, [safeOccasions, selectedId]);

  const buildShareText = () => {
    if (!currentOccasion) return '';
    let baseUrl = DEFAULT_APP_PUBLIC_URL;
    if (typeof window !== 'undefined') {
      const origin = window.location.origin || '';
      if (/^https?:\/\//i.test(origin) && !/localhost|127\.0\.0\.1/i.test(origin)) {
        baseUrl = origin;
      }
    }
    return formatOccasionShareMessage(currentOccasion, baseUrl);
  };

  const handleCopy = async () => {
    const text = buildShareText();
    if (!text) return;
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    }
  };

  const handleShare = async () => {
    if (!currentOccasion) return;
    const text = buildShareText();
    if (!text) return;

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: currentOccasion.title,
          text,
        });
        return;
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
      }
    }

    await handleCopy();
  };

  const renderIcon = (type: IslamicOccasion['iconType'], className = 'w-5 h-5') => {
    switch (type) {
      case 'sunrise':
        return <Sunrise className={className} aria-hidden="true" />;
      case 'heart':
        return <Heart className={className} aria-hidden="true" />;
      case 'calendar':
        return <Calendar className={className} aria-hidden="true" />;
      case 'sparkles':
        return <Sun className={className} aria-hidden="true" />;
      default:
        return <Moon className={className} aria-hidden="true" />;
    }
  };

  const iconColors = currentOccasion
    ? OCCASION_ICON_COLORS[currentOccasion.type] || OCCASION_ICON_COLORS.fasting
    : OCCASION_ICON_COLORS.fasting;

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          data-occasions-modal
          className="fixed inset-0 z-[1000] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/45 backdrop-blur-xs"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 cursor-pointer"
            onClick={onClose}
            aria-hidden="true"
          />

          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            transition={{ type: 'spring', damping: 28, stiffness: 280 }}
            className="relative w-full max-w-2xl bg-[#faf8f2] dark:bg-[#151518] rounded-t-[24px] sm:rounded-[24px] shadow-2xl border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 max-h-[92vh] sm:max-h-[86vh] flex flex-col z-10 overflow-hidden text-right overscroll-contain"
            dir="rtl"
          >
            {/* Flat Header Bar (matching SettingsPageBar) */}
            <div className="bg-white dark:bg-[#181D21] border-b-[0.5px] border-[#e7e0cc] dark:border-zinc-800 px-4 py-3 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className="w-[38px] h-[38px] rounded-[11px] flex items-center justify-center shrink-0"
                  style={{ background: '#fef3c7', color: '#92400e' }}
                >
                  <Moon className="w-[18px] h-[18px]" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2
                      id={titleId}
                      className="text-base font-bold text-[#1c1917] dark:text-zinc-100 truncate"
                    >
                      مواسم الطاعات وسُنن الأيام
                    </h2>
                    <span className="text-[10px] px-2 py-0.5 rounded-lg bg-[#d1fae5] dark:bg-emerald-950/60 text-[#065f46] dark:text-emerald-300 font-bold shrink-0">
                      نافلة
                    </span>
                  </div>
                  <p className="text-xs text-[#78716c] dark:text-zinc-400 mt-0.5 flex items-center gap-1.5 truncate">
                    <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>اليوم: {safeHijriDate.dayName} {safeHijriDate.formatted}</span>
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="إغلاق"
                data-occasions-close
                className="w-9 h-9 rounded-full bg-[#faf8f2] hover:bg-[#f5f5f4] dark:bg-zinc-800 dark:hover:bg-zinc-700 border-[0.5px] border-[#e7e0cc] dark:border-zinc-700 text-[#57534e] dark:text-zinc-300 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Chronological Timeline Selector */}
            <div
              data-occasions-timeline
              className="bg-white/80 dark:bg-[#181D21]/80 border-b-[0.5px] border-[#efeae0] dark:border-zinc-800 px-3.5 py-2.5 shrink-0 overflow-x-auto no-scrollbar"
            >
              <div className="flex items-center gap-2 min-w-max">
                <span className="text-[11px] font-medium text-[#78716c] dark:text-zinc-400 shrink-0 ml-1">
                  الترتيب الزمني:
                </span>
                {safeOccasions.map((occ) => {
                  const isSelected = occ.id === currentOccasion?.id;
                  return (
                    <button
                      key={occ.id}
                      type="button"
                      data-occasion-pill={occ.id}
                      aria-pressed={isSelected}
                      onClick={() => setSelectedId(occ.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors flex items-center gap-2 cursor-pointer border-[0.5px] ${
                        isSelected
                          ? 'bg-[#064e3b] dark:bg-emerald-700 text-white border-[#064e3b] dark:border-emerald-700'
                          : 'bg-[#faf8f2] dark:bg-zinc-900 text-[#1c1917] dark:text-zinc-200 border-[#e7e0cc] dark:border-zinc-800 hover:bg-[#f5f5f4] dark:hover:bg-zinc-800'
                      }`}
                    >
                      <span>{occ.title}</span>
                      <span
                        className={`text-[10px] px-1.5 py-0.5 rounded-md font-bold ${
                          isSelected
                            ? 'bg-white/20 text-white'
                            : 'bg-[#fef3c7] dark:bg-amber-950/60 text-[#92400e] dark:text-amber-300'
                        }`}
                      >
                        {occ.timingBadge}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Grouped Settings-Style Body */}
            <div className="p-3.5 sm:p-4 overflow-y-auto space-y-3 flex-1 overscroll-contain">
              {currentOccasion ? (
                <>
                  {/* 1. Occasion Overview Card */}
                  <div
                    data-occasion-hero
                    className="bg-white dark:bg-[#181D21] rounded-2xl border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 p-3.5 sm:p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <div
                          className="w-11 h-11 rounded-[12px] flex items-center justify-center shrink-0"
                          style={{ background: iconColors.bg, color: iconColors.fg }}
                        >
                          {renderIcon(currentOccasion.iconType, 'w-5 h-5')}
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[10px] px-2 py-0.5 rounded-lg bg-[#d1fae5] dark:bg-emerald-950/60 text-[#065f46] dark:text-emerald-300 font-bold">
                              {currentOccasion.categoryLabel}
                            </span>
                            <span className="text-[10px] px-2 py-0.5 rounded-lg bg-[#fef3c7] dark:bg-amber-950/60 text-[#92400e] dark:text-amber-300 font-bold">
                              {currentOccasion.timingBadge}
                            </span>
                          </div>
                          <h3 className="text-[15px] sm:text-base font-bold text-[#1c1917] dark:text-zinc-100 mt-1">
                            {currentOccasion.title}
                          </h3>
                          <p className="text-xs text-[#78716c] dark:text-zinc-400 mt-0.5">
                            {currentOccasion.hijriDateText} · {currentOccasion.gregorianDateText}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={handleShare}
                          data-occasion-share
                          className="px-3 py-2 rounded-xl bg-[#064e3b] hover:bg-[#053e2f] dark:bg-emerald-700 dark:hover:bg-emerald-600 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                          title="مشاركة الرسالة كاملة مع رابط التطبيق"
                        >
                          <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>مشاركة</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleCopy}
                          data-occasion-copy
                          aria-label={copied ? 'تم نسخ الرسالة' : 'نسخ الرسالة'}
                          className="px-2.5 py-2 rounded-xl bg-[#faf8f2] hover:bg-[#f5f5f4] dark:bg-zinc-900 dark:hover:bg-zinc-800 border-[0.5px] border-[#e7e0cc] dark:border-zinc-700 text-[#065f46] dark:text-emerald-400 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                          title="نسخ رسالة المشاركة"
                        >
                          {copied ? (
                            <>
                              <Check className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>تم النسخ</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                              <span className="hidden sm:inline">نسخ</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    <p className="text-xs text-[#57534e] dark:text-zinc-300 bg-[#faf8f2] dark:bg-zinc-900/60 border-[0.5px] border-[#efeae0] dark:border-zinc-800 rounded-xl px-3 py-2">
                      {currentOccasion.shortDescription}
                    </p>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-[11px] text-[#78716c] dark:text-zinc-400">
                        <Bell className="w-3.5 h-3.5 text-[#065f46] dark:text-emerald-400 shrink-0" aria-hidden="true" />
                        <span>يصلك تذكير آلي بفضل هذه المناسبة قبل موعدها بيوم واحد</span>
                      </div>

                      {currentOccasion.type === 'friday' && onOpenMushafPage && (
                        <button
                          type="button"
                          data-occasion-quick-action="kahf"
                          onClick={() => {
                            onClose();
                            onOpenMushafPage(293);
                          }}
                          className="px-3 py-1.5 rounded-xl bg-[#d1fae5]/70 hover:bg-[#d1fae5] dark:bg-emerald-950/60 text-[#065f46] dark:text-emerald-300 text-[11px] font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>قراءة سورة الكهف في المصحف</span>
                        </button>
                      )}

                      {(currentOccasion.id.startsWith('ramadan-') ||
                        currentOccasion.id.startsWith('laylat-qadr-') ||
                        currentOccasion.id.startsWith('shaban-')) &&
                        onOpenMushafPage && (
                          <button
                            type="button"
                            data-occasion-quick-action="mushaf"
                            onClick={() => {
                              onClose();
                              onOpenMushafPage(1);
                            }}
                            className="px-3 py-1.5 rounded-xl bg-[#d1fae5]/70 hover:bg-[#d1fae5] dark:bg-emerald-950/60 text-[#065f46] dark:text-emerald-300 text-[11px] font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>فتح المصحف الشريف</span>
                          </button>
                        )}

                      {(currentOccasion.type === 'dhikr' || currentOccasion.id.startsWith('tashreeq-')) &&
                        onOpenAdhkar && (
                          <button
                            type="button"
                            data-occasion-quick-action="adhkar"
                            onClick={() => {
                              onClose();
                              onOpenAdhkar();
                            }}
                            className="px-3 py-1.5 rounded-xl bg-[#fef3c7]/80 hover:bg-[#fef3c7] dark:bg-amber-950/60 text-[#92400e] dark:text-amber-300 text-[11px] font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>فتح أذكار المسلم</span>
                          </button>
                        )}
                    </div>
                  </div>

                  {/* 2. Hadith Group */}
                  <div>
                    <div className="text-xs text-[#78716c] dark:text-zinc-400 mb-1.5 mx-1.5">
                      الحديث النبوي الشريف
                    </div>
                    <div className="bg-white dark:bg-[#181D21] rounded-2xl border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 overflow-hidden">
                      <div className="px-3.5 py-2.5 border-b-[0.5px] border-[#efeae0] dark:border-zinc-800 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <span
                            className="w-[30px] h-[30px] rounded-[9px] flex items-center justify-center shrink-0"
                            style={{ background: '#dbeafe', color: '#1e3a8a' }}
                          >
                            <BookOpen className="w-4 h-4" aria-hidden="true" />
                          </span>
                          <span className="text-xs font-bold text-[#1c1917] dark:text-zinc-100">
                            الدليل من السنة
                          </span>
                        </div>
                        <span className="text-[11px] px-2 py-0.5 rounded-lg bg-[#fef3c7] dark:bg-amber-950/60 text-[#92400e] dark:text-amber-300 font-bold">
                          {currentOccasion.hadithSource}
                        </span>
                      </div>

                      <div className="px-4 py-3.5">
                        <p className="quran-text text-[15px] sm:text-base font-bold text-[#1c1917] dark:text-zinc-100 leading-loose text-center">
                          {currentOccasion.hadith}
                        </p>
                      </div>

                      {currentOccasion.hadithExplanation && (
                        <div className="px-3.5 py-2.5 border-t-[0.5px] border-[#efeae0] dark:border-zinc-800 bg-[#faf8f2]/70 dark:bg-zinc-900/50 text-xs text-[#57534e] dark:text-zinc-300 leading-relaxed">
                          <strong className="font-bold text-[#1c1917] dark:text-zinc-100">الفائدة: </strong>
                          {currentOccasion.hadithExplanation}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* 3. Virtue & Reward Group */}
                  <div>
                    <div className="text-xs text-[#78716c] dark:text-zinc-400 mb-1.5 mx-1.5">
                      فضل هذه المناسبة وثوابها
                    </div>
                    <div className="bg-white dark:bg-[#181D21] rounded-2xl border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 px-3.5 py-3 flex items-start gap-3">
                      <span
                        className="w-[34px] h-[34px] rounded-[10px] flex items-center justify-center shrink-0 mt-0.5"
                        style={{ background: '#fef3c7', color: '#b45309' }}
                      >
                        <BookOpen className="w-[18px] h-[18px]" aria-hidden="true" />
                      </span>
                      <p className="text-[13px] sm:text-sm text-[#1c1917] dark:text-zinc-200 leading-relaxed">
                        {currentOccasion.virtue}
                      </p>
                    </div>
                  </div>

                  {/* 4. Recommended Sunan Group */}
                  {currentOccasion.recommendedActs && currentOccasion.recommendedActs.length > 0 && (
                    <div>
                      <div className="text-xs text-[#78716c] dark:text-zinc-400 mb-1.5 mx-1.5">
                        كيف تغتنم هذا اليوم؟ (سُنن وأعمال مستحبة)
                      </div>
                      <div className="bg-white dark:bg-[#181D21] rounded-2xl border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 overflow-hidden divide-y-[0.5px] divide-[#efeae0] dark:divide-zinc-800">
                        {currentOccasion.recommendedActs.map((act, i) => (
                          <div key={i} className="px-3.5 py-2.5 flex items-start gap-3">
                            <span
                              className="w-6 h-6 rounded-lg flex items-center justify-center shrink-0 mt-0.5"
                              style={{ background: '#d1fae5', color: '#065f46' }}
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </span>
                            <span className="text-[13px] text-[#1c1917] dark:text-zinc-200 leading-relaxed">
                              {act}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              ) : null}
            </div>

            {/* Clean Footer */}
            <div className="bg-white dark:bg-[#181D21] border-t-[0.5px] border-[#e7e0cc] dark:border-zinc-800 px-4 py-3 flex items-center justify-between gap-3 shrink-0">
              <span className="text-[11px] text-[#78716c] dark:text-zinc-400">
                «مَن دَلَّ على خيرٍ فله مثلُ أجرِ فاعله» (صحيح مسلم)
              </span>
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2 rounded-xl bg-[#064e3b] hover:bg-[#053e2f] dark:bg-emerald-700 dark:hover:bg-emerald-600 text-white text-xs font-bold transition-colors cursor-pointer shrink-0"
              >
                تم
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
