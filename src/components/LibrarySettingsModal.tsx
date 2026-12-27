import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Settings, X, Moon, Sun } from 'lucide-react';
import { useBackLayer } from '../lib/backLayers';

export interface LibrarySettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: {
    darkMode?: boolean;
    [key: string]: any;
  };
  setSettings: (settings: any) => void;
  showReadingMode?: boolean;
}

export const LibrarySettingsModal: React.FC<LibrarySettingsModalProps> = ({
  isOpen,
  onClose,
  settings,
  setSettings,
  showReadingMode = false
}) => {
  useBackLayer(isOpen, onClose);
  // Body scroll lock when modal is open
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

  if (!isOpen) return null;

  return typeof document !== 'undefined' ? createPortal(
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 overflow-y-auto"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            onClick={(e) => e.stopPropagation()}
            className={`relative w-full max-w-lg max-h-[90vh] overflow-y-auto bg-white dark:bg-[#181D21] rounded-3xl shadow-2xl border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 theme-transition ${settings.darkMode ? 'mushaf-dark border-zinc-800' : ''}`}
          >
            <div className="p-6 sm:p-7">
              <div className="flex items-center justify-between pb-4 mb-6 border-b-[0.5px] border-[#efeae0] dark:border-zinc-800">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-2xl bg-[#ecfdf5] dark:bg-emerald-950/40 border border-[#a7f3d0] dark:border-emerald-700/40 flex items-center justify-center text-[#065f46] dark:text-emerald-300">
                    <Settings className="w-5 h-5" />
                  </div>
                  <h2 className="text-lg sm:text-xl font-bold text-[#1c1917] dark:text-zinc-100">إعدادات القراءة</h2>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="إغلاق"
                  className="w-8 h-8 rounded-full bg-[#faf8f2] dark:bg-zinc-800 border-[0.5px] border-[#e7e0cc] dark:border-zinc-700 text-[#57534e] dark:text-zinc-300 hover:bg-[#f1ece0] dark:hover:bg-zinc-700 flex items-center justify-center transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-6 text-right" dir="rtl">
                {/* Dark Mode */}
                <div className="flex items-center justify-between p-4 sm:p-5 bg-[#faf8f2] dark:bg-zinc-900/60 rounded-2xl border-[0.5px] border-[#e7e0cc] dark:border-zinc-800">
                  <div className="flex items-center gap-3.5">
                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors ${settings.darkMode ? 'bg-indigo-500 text-white' : 'bg-[#fef3c7] border border-[#fde68a] text-[#92400e]'}`}>
                      {settings.darkMode ? <Moon className="w-5 h-5" /> : <Sun className="w-5 h-5" />}
                    </div>
                    <div>
                      <h4 className="font-bold text-sm text-[#1c1917] dark:text-zinc-100">الوضع الداكن</h4>
                      <p className="text-xs text-[#78716c] dark:text-zinc-400">قراءة مريحة للعين في الليل</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSettings({ ...settings, darkMode: !settings.darkMode })}
                    className={`w-14 h-8 rounded-full p-1 transition-colors duration-300 relative cursor-pointer ${settings.darkMode ? 'bg-[#064e3b]' : 'bg-[#d6d3cd]'}`}
                    dir="ltr"
                  >
                    <motion.div
                      animate={{ x: settings.darkMode ? 24 : 0 }}
                      transition={{ type: "spring", stiffness: 500, damping: 30 }}
                      className="w-6 h-6 bg-white rounded-full shadow-sm"
                    />
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                className="w-full mt-6 py-3 bg-[#064e3b] hover:bg-[#065f46] dark:bg-emerald-700 dark:hover:bg-emerald-600 text-white rounded-xl font-bold text-sm transition-all active:scale-[0.98] cursor-pointer"
              >
                حفظ التغييرات
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  ) : null;
};

export default LibrarySettingsModal;

