import React, { useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Trash2 } from 'lucide-react';
import { clearRejected, latestRejected, onRejectedChange } from '../../lib/voiceDevLog';

const SHOWN = 8;

/** Development only (see AudioChallengeUI): the words the matcher refused, latest first. */
export const VoiceDevPanel: React.FC = () => {
  const pairs = useSyncExternalStore(onRejectedChange, latestRejected);
  const [isOpen, setIsOpen] = useState(true);

  // In the body: the page's animations would hold a fixed box inside the page, under the bottom bar.
  return createPortal(
    <div dir="rtl" className="fixed bottom-24 left-2 z-40 w-56 rounded-xl bg-slate-900/90 text-white text-[11px] shadow-lg">
      <div className="flex items-center justify-between px-3 py-1.5">
        <button onClick={() => setIsOpen((o) => !o)} aria-expanded={isOpen} className="font-bold">
          سجل الصوت DEV ({pairs.length})
        </button>
        <button onClick={clearRejected} aria-label="مسح السجل"><Trash2 className="w-3.5 h-3.5" /></button>
      </div>
      {isOpen && (
        <div className="px-3 pb-2">
          {pairs.length === 0 && <p className="text-slate-300">لا كلمات مرفوضة بعد</p>}
          {pairs.slice(0, SHOWN).map(({ expected, heard, times }) => (
            <p key={`${expected}|${heard}`} className="flex justify-between gap-2 border-t border-white/10 py-1">
              <span>المتوقع: {expected ? <span className="quran-text !text-sm !leading-normal !text-emerald-300">{expected}</span> : <span className="text-slate-300">لا بطاقة تنتظر</span>}</span>
              <span className="text-amber-300">سُمع: {heard}{times > 1 ? ` ×${times}` : ''}</span>
            </p>
          ))}
        </div>
      )}
    </div>,
    document.body,
  );
};
