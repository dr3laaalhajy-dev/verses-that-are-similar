/**
 * "دليل التحدي الجماعي": a "؟ دليل" button and the guide window (collapsible sections, RTL).
 * The text is in src/content/groupGuide.ts.
 */
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { BookOpen, ChevronDown, X } from 'lucide-react';
import { GROUP_GUIDE_SECTIONS, GROUP_GUIDE_TITLE } from '../content/groupGuide';

interface GroupGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const GroupGuideModal: React.FC<GroupGuideModalProps> = ({ isOpen, onClose }) => {
  const [openId, setOpenId] = useState<string | null>(GROUP_GUIDE_SECTIONS[0]?.id ?? null);

  useEffect(() => {
    if (!isOpen) return;
    document.body.classList.add('overflow-hidden');
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.classList.remove('overflow-hidden');
      window.removeEventListener('keydown', onKey);
    };
  }, [isOpen, onClose]);

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
    >
      <motion.div
        dir="rtl"
        role="dialog"
        aria-modal="true"
        aria-label={GROUP_GUIDE_TITLE}
        initial={{ opacity: 0, y: 30 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2 }}
        className="relative w-full sm:max-w-xl max-h-[92vh] sm:max-h-[88vh] bg-slate-50 rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden border border-emerald-100 flex flex-col text-right"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative p-4 sm:p-5 bg-gradient-to-r from-emerald-800 via-emerald-700 to-teal-800 text-white shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="absolute top-3.5 left-3.5 p-2 text-white/80 hover:text-white rounded-xl hover:bg-white/10 transition-colors cursor-pointer"
            title="إغلاق"
            aria-label="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
              <BookOpen className="w-5 h-5 text-brand-gold" />
            </div>
            <div>
              <h3 className="text-lg sm:text-xl font-black">{GROUP_GUIDE_TITLE}</h3>
              <p className="text-[11px] sm:text-xs text-emerald-100 font-bold mt-0.5">كل ما تحتاج معرفته قبل أن تبدأ</p>
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-2">
          {GROUP_GUIDE_SECTIONS.map((section) => {
            const isOpenSection = openId === section.id;
            return (
              <div key={section.id} className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setOpenId(isOpenSection ? null : section.id)}
                  aria-expanded={isOpenSection}
                  aria-controls={`group-guide-${section.id}`}
                  className="w-full flex items-center justify-between gap-3 px-4 py-3 text-right cursor-pointer hover:bg-slate-50 transition-colors"
                >
                  <span className="flex items-center gap-2.5 text-sm font-black text-slate-800">
                    <span className="text-base" aria-hidden="true">{section.icon}</span>
                    {section.title}
                  </span>
                  <ChevronDown className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${isOpenSection ? 'rotate-180' : ''}`} />
                </button>
                <AnimatePresence initial={false}>
                  {isOpenSection && (
                    <motion.div
                      id={`group-guide-${section.id}`}
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.18 }}
                      className="overflow-hidden"
                    >
                      <ul className="px-4 pb-4 pt-1 space-y-2 border-t border-slate-100">
                        {section.items.map((item, i) => (
                          <li key={i} className="flex items-start gap-2 text-xs sm:text-sm text-slate-600 font-bold leading-relaxed">
                            <span className="mt-2 w-1.5 h-1.5 rounded-full bg-brand-emerald shrink-0" aria-hidden="true" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
      </motion.div>
    </div>,
    document.body
  );
};

/** The "؟ دليل" button; opens the guide. */
export const GroupGuideButton: React.FC<{ className?: string }> = ({ className = '' }) => {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 text-brand-emerald border border-emerald-200 hover:bg-emerald-100 text-xs font-black transition-all active:scale-95 cursor-pointer shrink-0 ${className}`}
        title="دليل التحدي الجماعي"
      >
        <span className="w-4 h-4 rounded-full bg-brand-emerald text-white text-[10px] leading-4 text-center font-black" aria-hidden="true">؟</span>
        <span>دليل</span>
      </button>
      <GroupGuideModal isOpen={isOpen} onClose={() => setIsOpen(false)} />
    </>
  );
};

export default GroupGuideModal;
