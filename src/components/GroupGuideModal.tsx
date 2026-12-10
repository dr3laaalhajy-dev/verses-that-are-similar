/**
 * "دليل التحدي الجماعي": a "دليل" button and the guide window (a centered dialog above every
 * layer, collapsible sections, RTL). The text is in src/content/groupGuide.ts.
 */
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  BookOpen, ChevronDown, CircleHelp, Crown, Gamepad2, RotateCcw, Scale, SlidersHorizontal,
  Star, Timer, Trophy, UserPlus, Users, UserX, WifiOff, X, type LucideIcon,
} from 'lucide-react';
import { GROUP_GUIDE_SECTIONS, GROUP_GUIDE_TITLE, type GroupGuideIcon } from '../content/groupGuide';

const SECTION_ICONS: Record<GroupGuideIcon, LucideIcon> = {
  users: Users,
  settings: SlidersHorizontal,
  invite: UserPlus,
  play: Gamepad2,
  points: Star,
  tie: Scale,
  cup: Trophy,
  connection: WifiOff,
  host: Crown,
  timer: Timer,
  kicked: UserX,
  again: RotateCcw,
  faq: CircleHelp,
};

interface GroupGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const GroupGuideModal: React.FC<GroupGuideModalProps> = ({ isOpen, onClose }) => {
  const [openId, setOpenId] = useState<string | null>(GROUP_GUIDE_SECTIONS[0]?.id ?? null);

  // Esc closes; the page behind does not scroll while the guide is open.
  useEffect(() => {
    if (!isOpen) return;
    const html = document.documentElement;
    const prevHtml = html.style.overflow;
    const prevBody = document.body.style.overflow;
    html.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => {
      html.style.overflow = prevHtml;
      document.body.style.overflow = prevBody;
      window.removeEventListener('keydown', onKey);
    };
  }, [isOpen, onClose]);

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100050] flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] px-4 py-6"
      onClick={onClose}
    >
      <motion.div
        dir="rtl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="group-guide-title"
        initial={{ opacity: 0, scale: 0.97 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.16 }}
        style={{ maxHeight: '85dvh' }}
        className="w-full max-w-lg max-h-[85vh] bg-white rounded-3xl shadow-2xl flex flex-col overflow-hidden text-right font-sans"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-100 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-brand-emerald/10 text-brand-emerald flex items-center justify-center shrink-0">
              <BookOpen className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 id="group-guide-title" className="text-base sm:text-lg font-black text-slate-800 truncate">{GROUP_GUIDE_TITLE}</h3>
              <p className="text-xs text-slate-400 font-bold">كل ما تحتاج معرفته قبل أن تبدأ</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer shrink-0"
            title="إغلاق"
            aria-label="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain px-3 sm:px-4 py-3 space-y-1">
          {GROUP_GUIDE_SECTIONS.map((section) => {
            const isOpenSection = openId === section.id;
            const Icon = SECTION_ICONS[section.icon] ?? CircleHelp;
            return (
              <div
                key={section.id}
                className={`rounded-2xl transition-colors ${isOpenSection ? 'bg-slate-50' : ''}`}
              >
                <button
                  type="button"
                  onClick={() => setOpenId(isOpenSection ? null : section.id)}
                  aria-expanded={isOpenSection}
                  aria-controls={`group-guide-${section.id}`}
                  className="w-full flex items-center gap-3 px-3 py-3 text-right rounded-2xl hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <span className="w-8 h-8 rounded-xl bg-brand-emerald/10 text-brand-emerald flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4" strokeWidth={2.2} />
                  </span>
                  <span className={`flex-1 text-sm sm:text-[15px] ${isOpenSection ? 'font-black text-brand-emerald' : 'font-bold text-slate-700'}`}>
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
                      transition={{ duration: 0.16 }}
                      className="overflow-hidden"
                    >
                      <ul className="pr-14 pl-4 pb-4 space-y-2.5">
                        {section.items.map((item, i) => (
                          <li key={i} className="relative text-[13px] sm:text-sm text-slate-600 font-medium leading-7">
                            <span className="absolute -right-3 top-3 w-1 h-1 rounded-full bg-slate-400" aria-hidden="true" />
                            {item}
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

/** The "دليل" button; opens the guide. */
export const GroupGuideButton: React.FC<{ className?: string }> = ({ className = '' }) => {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-brand-emerald/10 text-brand-emerald hover:bg-brand-emerald/15 text-xs font-black transition-colors active:scale-95 cursor-pointer shrink-0 ${className}`}
        title={GROUP_GUIDE_TITLE}
      >
        <CircleHelp className="w-4 h-4" />
        <span>دليل</span>
      </button>
      <GroupGuideModal isOpen={isOpen} onClose={() => setIsOpen(false)} />
    </>
  );
};

/** Header button of the group rooms list: same size as "الرئيسية" / "تحديث", solid brand emerald. */
export const GroupGuideHeaderButton: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className="p-2 sm:p-2.5 rounded-xl bg-brand-emerald text-white font-bold flex items-center gap-1.5 text-xs sm:text-sm border border-brand-emerald shadow-xs hover:bg-emerald-800 hover:border-emerald-800 active:bg-emerald-950 transition-colors cursor-pointer shrink-0 focus:outline-none focus-visible:ring-4 focus-visible:ring-emerald-300/60"
        title={GROUP_GUIDE_TITLE}
        aria-label={GROUP_GUIDE_TITLE}
      >
        <BookOpen className="w-4 h-4" />
        <span>دليل</span>
      </button>
      <GroupGuideModal isOpen={isOpen} onClose={() => setIsOpen(false)} />
    </>
  );
};

export default GroupGuideModal;
