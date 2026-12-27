import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { HelpCircle, Check, X, Loader2 } from 'lucide-react';
import { supabase } from '../services/supabase';
import { visibleWhoAmISelection } from '../lib/whoAmI';
import { useBackLayer } from '../lib/backLayers';

export interface WhoAmISettingsPayload {
  isSelected: boolean;
  questionsCount: number;
  categories: string[];
  categoryCounts: Record<string, number>;
}

export interface WhoAmISettingsModalProps {
  isOpen?: boolean;
  onClose?: () => void;
  selectedCategories?: string[];
  questionCount?: number;
  availableCategories?: { id?: string; name: string; count?: number; icon?: string }[];
  onSave: (payload: WhoAmISettingsPayload) => void;
  onCancel?: () => void;
  title?: string;
  isEmbedded?: boolean;
}

const DEFAULT_CATEGORIES = [
  'الصحابة',
  'أنبياء ورسل',
  'العلماء',
  'غزوات ومعارك',
  'أمهات المؤمنين',
  'شخصيات إسلامية'
];

export const WhoAmISettingsModal: React.FC<WhoAmISettingsModalProps> = ({
  isOpen,
  onClose,
  selectedCategories: initialCategories = [],
  questionCount: initialCount = 10,
  availableCategories,
  onSave,
  onCancel,
  title = 'إعدادات تحدي من أنا؟',
  isEmbedded = false
}) => {
  useBackLayer(Boolean(isOpen) && !isEmbedded, () => (onCancel || onClose)?.());
  // 1. الفئات المحددة (selectedCategories)
  const [selectedCategories, setSelectedCategories] = useState<string[]>(() => {
    return initialCategories && initialCategories.length > 0 ? initialCategories : [];
  });

  // The categories on screen: the database's list when given (never a made-up default), else
  // the built-in names. Only those can be chosen, counted ("تم تحديد") and saved.
  const categoriesToRender = availableCategories ? availableCategories.map((c) => c.name) : DEFAULT_CATEGORIES;
  const visibleSelected = visibleWhoAmISelection(selectedCategories, categoriesToRender);
  const visibleKey = visibleSelected.join('|');

  // 2. عدد الأسئلة المختار (questionsCount)
  const [selectedCount, setSelectedCount] = useState<number>(initialCount || 10);

  // 3. عدد الأسئلة المتوفرة ديناميكياً وحالة التحميل
  const [availableQuestionsCount, setAvailableQuestionsCount] = useState<number>(0);
  const [isLoadingCount, setIsLoadingCount] = useState<boolean>(false);

  // تحديث القيم عند تغير الـ props
  useEffect(() => {
    if (initialCategories && initialCategories.length > 0) {
      setSelectedCategories(initialCategories);
    }
  }, [initialCategories]);

  useEffect(() => {
    if (initialCount) {
      setSelectedCount(initialCount);
    }
  }, [initialCount]);

  // قفل تمرير الخلفية إذا تم استخدام المكون كنافذة مستقلة
  useEffect(() => {
    if (isOpen && !isEmbedded) {
      document.body.classList.add('overflow-hidden');
    } else if (!isEmbedded) {
      document.body.classList.remove('overflow-hidden');
    }
    return () => {
      if (!isEmbedded) {
        document.body.classList.remove('overflow-hidden');
      }
    };
  }, [isOpen, isEmbedded]);

  // 1. حساب الأسئلة المتوفرة ديناميكياً (Dynamic Count Fetching)
  // يعمل كلما تغيرت مصفوفة selectedCategories
  useEffect(() => {
    let isMounted = true;

    const fetchAvailableCount = async () => {
      if (visibleSelected.length === 0) {
        if (isMounted) setAvailableQuestionsCount(0);
        return;
      }

      setIsLoadingCount(true);
      try {
        // تجهيز الفئات مع معالجة التعريف والتنكير لمطابقة قاعدة البيانات بدقة
        const normalizedCats = Array.from(
          new Set(
            visibleSelected.flatMap((c) => {
              const trimmed = c.trim();
              if (trimmed === 'صحابة' || trimmed === 'الصحابة') return ['الصحابة', 'صحابة'];
              if (trimmed === 'أنبياء ورسل' || trimmed === 'الأنبياء' || trimmed === 'أنبياء')
                return ['أنبياء ورسل', 'الأنبياء', 'أنبياء'];
              if (trimmed === 'غزوات ومعارك' || trimmed === 'الغزوات' || trimmed === 'غزوات')
                return ['غزوات ومعارك', 'الغزوات', 'غزوات'];
              if (trimmed === 'علماء' || trimmed === 'العلماء') return ['العلماء', 'علماء'];
              if (trimmed === 'أمهات المؤمنين') return ['أمهات المؤمنين'];
              if (trimmed === 'شخصيات إسلامية') return ['شخصيات إسلامية'];
              return [trimmed, trimmed.startsWith('ال') ? trimmed.slice(2) : `ال${trimmed}`];
            })
          )
        );

        // استعلام قاعدة البيانات (جدول أسئلة تحدي من أنا: who_am_i_questions)
        const { count, error } = await supabase
          .from('who_am_i_questions')
          .select('*', { count: 'exact', head: true })
          .in('category', normalizedCats);

        if (!error && typeof count === 'number') {
          if (isMounted) setAvailableQuestionsCount(count);
        } else {
          // استعلام بديل عبر API لو حدث أي طارئ في اتصال Supabase المباشر
          const res = await fetch('/api/who-am-i?action=categories');
          if (res.ok) {
            const data = await res.json();
            if (Array.isArray(data.categories)) {
              const total = data.categories
                .filter((cat: any) => normalizedCats.includes(cat.name))
                .reduce((sum: number, cat: any) => sum + (cat.count || 0), 0);
              if (isMounted) setAvailableQuestionsCount(total);
            }
          }
        }
      } catch (err) {
        console.warn('Error fetching WhoAmI questions count:', err);
      } finally {
        if (isMounted) setIsLoadingCount(false);
      }
    };

    fetchAvailableCount();

    return () => {
      isMounted = false;
    };
  }, [visibleKey]);

  // التحقق والقيود: إذا كان العدد المتاح أقل من العدد المختار، يتم تصحيحه للحد الأقصى المتاح
  useEffect(() => {
    if (availableQuestionsCount > 0 && selectedCount > availableQuestionsCount) {
      setSelectedCount(availableQuestionsCount);
    } else if (availableQuestionsCount > 0 && selectedCount < 1) {
      setSelectedCount(1);
    }
  }, [availableQuestionsCount, selectedCount]);

  // معالجة الإدخال الحر لعدد الأسئلة مع التحقق البرمجي
  const handleCountChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawVal = e.target.value;
    if (rawVal === '') {
      setSelectedCount('' as any);
      return;
    }
    const num = parseInt(rawVal, 10);
    if (isNaN(num)) {
      setSelectedCount('' as any);
      return;
    }
    if (availableQuestionsCount > 0 && num > availableQuestionsCount) {
      setSelectedCount(availableQuestionsCount);
    } else {
      setSelectedCount(num);
    }
  };

  // تبديل اختيار فئة
  const handleToggleCategory = (cat: string) => {
    if (visibleSelected.includes(cat)) {
      if (visibleSelected.length > 1) {
        setSelectedCategories(visibleSelected.filter((c) => c !== cat));
      }
    } else {
      setSelectedCategories([...visibleSelected, cat]);
    }
  };

  // حفظ الإعدادات وتمرير الـ Payload
  const handleSave = () => {
    const finalCount = Math.max(1, Number(selectedCount) || 1);
    const counts: Record<string, number> = {};
    if (visibleSelected.length > 0) {
      const baseCount = Math.floor(finalCount / visibleSelected.length);
      let remainder = finalCount % visibleSelected.length;
      visibleSelected.forEach((cat) => {
        counts[cat] = Math.max(1, baseCount + (remainder > 0 ? 1 : 0));
        if (remainder > 0) remainder--;
      });
    }

    onSave({
      isSelected: true,
      questionsCount: finalCount,
      categories: visibleSelected,
      categoryCounts: counts
    });
  };

  const handleCancelClick = () => {
    if (onCancel) onCancel();
    else if (onClose) onClose();
  };


  // المحتوى الداخلي للنموذج
  const formContent = (
    <>
      {/* 1. رأس النافذة */}
      <div className="flex items-center justify-between border-b-[0.5px] border-[#efeae0] dark:border-zinc-800 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#ecfdf5] dark:bg-emerald-950/40 border border-[#a7f3d0] dark:border-emerald-700/40 text-[#065f46] dark:text-emerald-300 flex items-center justify-center shrink-0">
            <HelpCircle className="w-5 h-5" />
          </div>
          <div className="text-right">
            <h3 className="text-base sm:text-lg font-bold text-[#1c1917] dark:text-zinc-100">{title}</h3>
            <p className="text-xs text-[#78716c] dark:text-zinc-400">اختر الفئات وحدد عدد الأسئلة</p>
          </div>
        </div>
        {(onClose || onCancel) && (
          <button
            type="button"
            onClick={handleCancelClick}
            className="w-8 h-8 rounded-full bg-[#faf8f2] dark:bg-zinc-800 border-[0.5px] border-[#e7e0cc] dark:border-zinc-700 text-[#57534e] dark:text-zinc-300 hover:bg-[#f1ece0] dark:hover:bg-zinc-700 flex items-center justify-center transition-colors cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* 2. قسم اختيار الفئات */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <label className="text-xs font-bold text-[#1c1917] dark:text-zinc-200">اختر الفئات المطلوبة للتحدي:</label>
          <span className="text-[10px] font-bold text-[#065f46] dark:text-emerald-300 bg-[#ecfdf5] dark:bg-emerald-950/40 px-2 py-0.5 rounded-full border border-[#a7f3d0] dark:border-emerald-700/40">
            تم تحديد ({visibleSelected.length})
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {categoriesToRender.map((cat) => {
            const isSelected = visibleSelected.includes(cat);
            return (
              <button
                key={cat}
                type="button"
                onClick={() => handleToggleCategory(cat)}
                className={`p-3 rounded-xl border text-right transition-all cursor-pointer flex items-center justify-between active:scale-[0.98] ${
                  isSelected
                    ? 'border-[#064e3b] dark:border-emerald-500 bg-[#ecfdf5] dark:bg-emerald-950/40 text-[#064e3b] dark:text-emerald-200 font-bold'
                    : 'border-[#e7e0cc] dark:border-zinc-700 bg-[#faf8f2] dark:bg-zinc-900/60 text-[#57534e] dark:text-zinc-300 font-medium hover:bg-[#f5f5f4] dark:hover:bg-zinc-800'
                }`}
              >
                <span className="text-xs">{cat}</span>
                {isSelected && <Check className="w-4 h-4 text-[#064e3b] dark:text-emerald-400 shrink-0" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. قسم تحديد عدد الأسئلة (Question Count UI) */}
      <div className="space-y-2 pt-1 border-t border-slate-100">
        <div className="flex items-center justify-between text-xs font-black text-slate-700">
          <div className="flex items-center gap-2">
            <span>حدد عدد الأسئلة:</span>
            <span className="text-[11px] font-bold text-slate-400">
              (المتوفر في الفئات المحددة:{' '}
              <span className="text-indigo-600 font-black">
                {isLoadingCount ? (
                  <span className="inline-flex items-center gap-1">
                    <Loader2 className="w-3 h-3 animate-spin inline" />
                    <span>جاري الحساب...</span>
                  </span>
                ) : (
                  `${availableQuestionsCount} سؤال`
                )}
              </span>
              )
            </span>
          </div>
          <span className="text-indigo-600 font-black text-xs">{selectedCount} أسئلة</span>
        </div>

        {/* حقل الإدخال الحر لعدد الأسئلة */}
        <div className="relative">
          <input
            type="number"
            min={1}
            max={availableQuestionsCount > 0 ? availableQuestionsCount : 1}
            value={selectedCount}
            onChange={handleCountChange}
            onFocus={(e) => {
              e.target.select();
              if (e.target.value === '0') {
                setSelectedCount('' as any);
              }
            }}
            onBlur={(e) => {
              if (e.target.value === '' || Number(e.target.value) < 1) {
                setSelectedCount(1);
              }
            }}
            disabled={!isLoadingCount && availableQuestionsCount === 0}
            className="w-full p-3 bg-slate-50 border border-gray-300 rounded-lg text-center text-lg font-black font-mono text-slate-800 focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/20 transition-all shadow-inner disabled:opacity-50 disabled:cursor-not-allowed"
            placeholder="أدخل عدد الأسئلة"
          />
        </div>

        <div className="flex items-center justify-between text-[11px] font-bold text-slate-400 px-1">
          <span>الحد الأدنى: 1 سؤال</span>
          <span>
            الحد الأقصى المتاح:{' '}
            <strong className="text-indigo-600 font-black">
              {availableQuestionsCount} سؤال
            </strong>
          </span>
        </div>

        {!isLoadingCount && availableQuestionsCount === 0 && (
          <p className="text-[11px] font-bold text-amber-600 bg-amber-50 p-2 rounded-xl border border-amber-200 text-center">
            لا توجد أسئلة متوفرة حالياً في الفئات المحددة. يرجى اختيار فئة أخرى.
          </p>
        )}
      </div>

      {/* 4. أزرار الحفظ والإلغاء */}
      <div className="pt-2 flex items-center gap-2.5">
        <button
          type="button"
          onClick={handleSave}
          disabled={!isLoadingCount && availableQuestionsCount === 0}
          className={`flex-1 py-2.5 text-white rounded-xl font-bold text-sm transition-all flex items-center justify-center gap-2 ${
            !isLoadingCount && availableQuestionsCount === 0
              ? 'bg-zinc-300 dark:bg-zinc-700 cursor-not-allowed'
              : 'bg-[#064e3b] hover:bg-[#065f46] dark:bg-emerald-700 dark:hover:bg-emerald-600 cursor-pointer active:scale-[0.98]'
          }`}
        >
          <Check className="w-4 h-4" />
          <span>حفظ الإعدادات وتفعيل المهارة</span>
        </button>
        <button
          type="button"
          onClick={handleCancelClick}
          className="py-2.5 px-4 bg-[#f5f5f4] hover:bg-[#e7e5e4] text-[#1c1917] border-[0.5px] border-[#e7e0cc] dark:bg-zinc-800 dark:hover:bg-zinc-700 dark:text-zinc-200 dark:border-zinc-700 rounded-xl font-bold text-sm cursor-pointer transition-all active:scale-[0.98]"
        >
          إلغاء
        </button>
      </div>
    </>
  );

  // إذا تم استدعاؤه داخل نافذة مدمجة أصلاً (مثل GroupCreatePage)
  if (isEmbedded) {
    return <div className="space-y-4 text-right" dir="rtl">{formContent}</div>;
  }

  // إذا تم استدعاؤه كنافذة مستقلة بـ Portal
  if (isOpen === false) return null;

  return typeof document !== 'undefined'
    ? createPortal(
        <AnimatePresence>
          {(isOpen === undefined || isOpen) && (
            <div
              className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 overflow-y-auto"
              dir="rtl"
              onClick={handleCancelClick}
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.96, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: 10 }}
                onClick={(e) => e.stopPropagation()}
                className="relative w-full max-w-xl max-h-[90vh] overflow-y-auto bg-white dark:bg-[#181D21] rounded-3xl p-5 sm:p-6 shadow-2xl border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 text-right space-y-5"
              >
                {formContent}
              </motion.div>
            </div>
          )}
        </AnimatePresence>,
        document.body
      )
    : null;
};

export default WhoAmISettingsModal;
