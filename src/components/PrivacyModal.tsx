import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ShieldCheck, FileText, X, ExternalLink, Check } from 'lucide-react';
import { PrivacyPolicy } from './PrivacyPolicy';
import { TermsOfUse } from './TermsOfUse';
import { useBackLayer } from '../lib/backLayers';

interface PrivacyModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: 'privacy' | 'terms';
  /** The founder shows the Islamic videos to the players. */
  videosShown?: boolean;
  /** The last seen and the privacy settings of the chat are open to the players (row 18). */
  chatPrivacyShown?: boolean;
}

type PolicyTab = 'privacy' | 'terms';

/** The switch options, right to left: terms first, then privacy. */
const TABS: { id: PolicyTab; label: string; Icon: typeof FileText }[] = [
  { id: 'terms', label: 'شروط الاستخدام', Icon: FileText },
  { id: 'privacy', label: 'سياسة الخصوصية', Icon: ShieldCheck },
];

/** A horizontal swipe longer than this (px), and mostly horizontal, changes the page. */
const SWIPE_MIN = 60;

export const PrivacyModal: React.FC<PrivacyModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'privacy',
  videosShown,
  chatPrivacyShown,
}) => {
  useBackLayer(isOpen, onClose);
  const [activeTab, setActiveTab] = useState<PolicyTab>(initialTab);
  const tabRefs = useRef<Record<PolicyTab, HTMLButtonElement | null>>({ terms: null, privacy: null });
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  // Synchronize active tab whenever modal opens or initialTab prop changes
  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
    }
  }, [isOpen, initialTab]);

  // Body scroll lock
  useEffect(() => {
    if (isOpen) {
      document.body.classList.add('overflow-hidden');
    } else {
      document.body.classList.remove('overflow-hidden');
    }
    return () => {
      document.body.classList.remove('overflow-hidden');
    };
  }, [isOpen]);

  // A new page starts at its top.
  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [activeTab]);

  if (!isOpen) return null;

  const selectTab = (tab: PolicyTab, focus = false) => {
    setActiveTab(tab);
    if (focus) tabRefs.current[tab]?.focus();
  };

  // Right to left: the left arrow goes to the option on the left (privacy), the right arrow back.
  const onTabKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowLeft' || e.key === 'End') {
      e.preventDefault();
      selectTab('privacy', true);
    } else if (e.key === 'ArrowRight' || e.key === 'Home') {
      e.preventDefault();
      selectTab('terms', true);
    }
  };

  // Swipe: only a clearly horizontal move; a vertical one stays a scroll.
  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    touchStart.current = t ? { x: t.clientX, y: t.clientY } : null;
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const start = touchStart.current;
    touchStart.current = null;
    const t = e.changedTouches[0];
    if (!start || !t) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) < SWIPE_MIN || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    selectTab(dx < 0 ? 'privacy' : 'terms');
  };

  const indexOfActive = activeTab === 'terms' ? 0 : 1;

  return typeof document !== 'undefined' ? createPortal(
    <AnimatePresence>
      <div
        className="fixed inset-0 z-[1100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-3 sm:p-4"
        onClick={onClose}
      >
        <motion.div
          initial={{ scale: 0.95, opacity: 0, y: 15 }}
          animate={{ scale: 1, opacity: 1, y: 0 }}
          exit={{ scale: 0.95, opacity: 0, y: 15 }}
          transition={{ duration: 0.2 }}
          dir="rtl"
          role="dialog"
          aria-modal="true"
          aria-labelledby="policy-modal-title"
          className="relative w-full max-w-xl max-h-[90vh] bg-[#f7f3e8] rounded-[24px] shadow-2xl overflow-hidden flex flex-col"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Thin green header with room below it for the switch */}
          <div className="bg-[#064e3b] text-white shrink-0 px-4 pt-[13px] pb-[34px]">
            <div className="h-[38px] flex items-center gap-3">
              <div className="w-[38px] h-[38px] rounded-[11px] bg-white flex items-center justify-center shrink-0">
                <img src="/logo.webp" className="w-7 h-7 object-contain" alt="شعار متين" />
              </div>
              <h3 id="policy-modal-title" className="flex-1 text-[17px] font-extrabold">الشروط والخصوصية</h3>
              <button
                type="button"
                onClick={onClose}
                className="w-[34px] h-[34px] rounded-full bg-white/[0.14] hover:bg-white/25 text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                title="إغلاق"
                aria-label="إغلاق"
              >
                <X className="w-[18px] h-[18px]" />
              </button>
            </div>
          </div>

          {/* Pill switch floating over the header's bottom edge */}
          <div className="relative z-10 shrink-0 mx-4 -mt-[22px]">
            <div
              role="tablist"
              aria-label="الشروط والخصوصية"
              className="relative h-[46px] p-1 rounded-full bg-white shadow-[0_6px_18px_rgba(6,78,59,0.18)] grid grid-cols-2"
            >
              <span
                aria-hidden="true"
                className="absolute top-1 bottom-1 right-1 w-[calc(50%-4px)] rounded-full bg-[#064e3b]"
                style={{
                  transform: `translateX(${indexOfActive === 0 ? '0%' : '-100%'})`,
                  transition: 'transform 280ms cubic-bezier(.3,1.3,.5,1)',
                }}
              />
              {TABS.map(({ id, label, Icon }) => {
                const selected = activeTab === id;
                return (
                  <button
                    key={id}
                    ref={(el) => { tabRefs.current[id] = el; }}
                    type="button"
                    role="tab"
                    id={`policy-tab-${id}`}
                    aria-selected={selected}
                    aria-controls="policy-panel"
                    tabIndex={selected ? 0 : -1}
                    onClick={() => selectTab(id)}
                    onKeyDown={onTabKeyDown}
                    className={`relative z-10 h-full rounded-full text-[13px] font-bold whitespace-nowrap flex items-center justify-center gap-1.5 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#064e3b]/40 transition-colors duration-[280ms] ${
                      selected ? 'text-white' : 'text-[#064e3b]/75 hover:text-[#064e3b]'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Scrollable body; a horizontal swipe changes the page */}
          <div
            ref={bodyRef}
            id="policy-panel"
            role="tabpanel"
            aria-labelledby={`policy-tab-${activeTab}`}
            className="flex-1 overflow-y-auto overscroll-contain px-4 pt-4 pb-5 text-right custom-scrollbar touch-pan-y"
            onTouchStart={onTouchStart}
            onTouchEnd={onTouchEnd}
          >
            <div className="flex gap-2 mb-3">
              <span className="px-3 py-1 rounded-full text-xs font-bold bg-[#d1fae5] text-[#064e3b]">مجاني</span>
              <span className="px-3 py-1 rounded-full text-xs font-bold bg-[#d1fae5] text-[#064e3b]">بلا إعلانات</span>
            </div>
            {activeTab === 'privacy' ? <PrivacyPolicy key="privacy" videosShown={videosShown} chatPrivacyShown={chatPrivacyShown} /> : <TermsOfUse key="terms" chatPrivacyShown={chatPrivacyShown} />}
          </div>

          {/* Fixed footer */}
          <div className="shrink-0 px-4 pt-3 pb-3 border-t-[0.5px] border-[#e7e0cc] bg-[#f7f3e8] flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="w-full h-[50px] rounded-2xl bg-[#064e3b] text-white text-base font-bold flex items-center justify-center gap-2 hover:bg-[#065f46] active:scale-[0.99] transition cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#064e3b]/40 focus-visible:ring-offset-2 focus-visible:ring-offset-[#f7f3e8]"
            >
              <Check className="w-5 h-5" />
              <span>فهمت وموافق</span>
            </button>
            <a
              href={activeTab === 'terms' ? '/privacy.html#terms' : '/privacy.html#privacy'}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs font-semibold text-[#78716c] hover:text-[#064e3b] flex items-center gap-1 py-1"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>فتح الصفحة الكاملة في المتصفح</span>
            </a>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>,
    document.body
  ) : null;
};

export default PrivacyModal;
